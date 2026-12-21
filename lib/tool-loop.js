// Thoth multi-step tool loop (2026-12-18): the real agent loop the
// critiques asked for. The old agent mode planned up to 8 in-app
// actions in ONE shot and never saw any result. Here the brain
// decides ONE step at a time, the server executes an allowlisted
// tool, the observation goes back into the next prompt, and Thoth
// re-plans until the job is done or the step budget runs out.
//
// Tools (server-side, allowlist only — no delete, no email/post/pay,
// no arbitrary fetch/code):
//   web_search    keyed (Brave/Tavily/Serper) or keyless search
//   calculator    exact deterministic math/conversion/date tools
//   vault_list    signed-in seeker's R2 vault listing
//   vault_read    read one of their own vault text files
//   vault_write   save a NEW versioned export to their vault
//   self_check    deterministic quality check on a draft answer
// The final step may also carry the existing allowlisted in-app
// actions (lib/agent.js), which the client executes as before.
//
// Pure core: runToolLoop({task, decide, execute, checkFinal}) with
// injected brain/tool functions, so it is unit-testable with mocks.
// app/api/generate wires in the real brain, search, vault, and calc.
// A deterministic fallbackDecision() drives the same loop when no
// live brain is available, so search/calc/vault tasks still get done
// (and honestly labelled) instead of collapsing to demo chat.

import { sanitizeAction } from './agent.js';
import { needsWebSearch } from './search.js';

export const MAX_TOOL_STEPS = 6;
export const MAX_OUTLINE_STEPS = 8; // Jay runAgent loop max8
export const TOOL_NAMES = ['web_search', 'fetch_page', 'calculator', 'vault_list', 'vault_read', 'vault_write', 'save_outline_section', 'get_outline', 'self_check'];

export const TOOL_SPECS = [
    { name: 'web_search', args: '{query}', does: 'Search the web for current/external facts. Returns numbered sources with snippets; cite them as [1], [2] in the final reply.' },
    { name: 'calculator', args: '{expression}', does: 'Exact math, percentages, tips, unit/temperature conversion, date math. Expression like "123*456+789", "20% of 85", "10 miles to km". Never do arithmetic in your head when this fits.' },
    { name: 'vault_list', args: '{}', does: "List the signed-in seeker's vault files (name, kind, size). Fails honestly if they are not signed in." },
    { name: 'vault_read', args: '{name} or {key}', does: "Read one text file from the seeker's own vault by name (or exact key from vault_list). Their files only." },
    { name: 'vault_write', args: '{name, content}', does: "Save content as a NEW versioned file in the seeker's vault (never overwrites or deletes). Use for summaries, drafts, and deliverables they asked to save." },
    { name: 'fetch_page', args: '{url}', does: 'Fetch one public https page (from search results) and return its text. Private/local/metadata hosts are blocked.' },
    { name: 'save_outline_section', args: '{book, title, content}', does: 'Save ONE outline chapter/section (concrete title + beats) to the signed-in seeker outline store + vault. Call once per chapter.' },
    { name: 'get_outline', args: '{book}', does: 'Read back saved outline sections for a book so chapters never duplicate.' },
    { name: 'self_check', args: '{text}', does: 'Run the deterministic quality check on a draft answer (constraints, repetition, placeholders, invented citations). Fix anything it flags before finishing.' }
];

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Validate + sanitize one tool call. Anything off the allowlist
// (delete_*, send_email, fetch_url, run_code, ...) returns null.
export function sanitizeToolCall(raw) {
    const tool = str(raw?.tool, 40);
    if (!TOOL_NAMES.includes(tool)) return null;
    const a = raw?.args && typeof raw.args === 'object' ? raw.args : {};
    switch (tool) {
        case 'web_search': {
            const query = str(a.query, 200);
            return query ? { tool, args: { query } } : null;
        }
        case 'calculator': {
            const expression = str(a.expression, 200);
            return expression ? { tool, args: { expression } } : null;
        }
        case 'vault_list':
            return { tool, args: {} };
        case 'vault_read': {
            const name = str(a.name, 160);
            const key = str(a.key, 400);
            return name || key ? { tool, args: { ...(name ? { name } : {}), ...(key ? { key } : {}) } } : null;
        }
        case 'vault_write': {
            const content = typeof a.content === 'string' ? a.content.slice(0, 20000) : '';
            if (!content.trim()) return null;
            let name = str(a.name, 120) || 'thoth-note.md';
            if (!/\.(md|txt)$/i.test(name)) name = `${name.replace(/\.[^.]+$/, '')}.md`;
            return { tool, args: { name, content } };
        }
        case 'fetch_page': { const url=str(a.url,500); return url?{tool,args:{url}}:null; }
        case 'save_outline_section': { const title=str(a.title,160); const content=typeof a.content==='string'?a.content.slice(0,12000):''; return title&&content.trim()?{tool,args:{book:str(a.book,120)||'untitled-book',title,content}}:null; }
        case 'get_outline': return {tool,args:{book:str(a.book,120)||'untitled-book'}};
        case 'self_check': {
            const text = str(a.text, 4000);
            return text ? { tool, args: { text } } : null;
        }
        default:
            return null;
    }
}

// One brain decision, from model text (bare/fenced/embedded JSON):
//   {"tool":"web_search","args":{...}}            -> run a tool
//   {"final":"reply text","actions":[...]}       -> finish
// Actions are the existing allowlisted in-app set, sanitized here.
export function parseToolDecision(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const candidates = [];
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.push(fenced[1]);
    candidates.push(text);
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
    for (const candidate of candidates) {
        let parsed;
        try { parsed = JSON.parse(candidate.trim()); } catch { continue; }
        if (!parsed || typeof parsed !== 'object') continue;
        if (Array.isArray(parsed.tools)) { const calls=parsed.tools.slice(0,4).map(sanitizeToolCall).filter(Boolean); if(calls.length) return {kind:'tools',calls}; }
        const call = sanitizeToolCall(parsed);
        if (call) return { kind: 'tool', ...call };
        const reply = str(parsed.final ?? parsed.reply, 4000);
        if (reply) {
            const actions = (Array.isArray(parsed.actions) ? parsed.actions : [])
                .slice(0, 8).map(sanitizeAction).filter(Boolean);
            return { kind: 'final', reply, actions };
        }
    }
    return null;
}

// Does this task need the tool loop (vs the fast one-shot in-app
// planner)? Search/vault/calc/self-check wording, or multi-step
// research-then-save shapes. Plain create/outline/plan stays one-shot.
const TOOL_TASK = /\b(outline|fetch_page|save_outline|get_outline|search|look ?up|google|research|latest|news|current|today|vault|my files?|saved file|read (the|my) file|save .* to (my |the )?vault|calculate|compute|self[- ]?check|verify (your|the) answer)\b/i;
export function detectToolTask(message) {
    // Jay's phone test 2026-12-19: with Agent On, "2026 World Cup
    // winner?" never searched — this regex knew "latest/news" but not
    // event-result/price/weather phrasings, so the one-shot planner
    // answered without sources and Jay had to hunt toggles. Anything
    // needsWebSearch() calls a current fact is a tool task here too.
    return TOOL_TASK.test(String(message || '')) || needsWebSearch(message);
}

export function formatHistory(history) {
    if (!history?.length) return '(no steps yet)';
    return history.map((h, i) => {
        if (h.kind === 'tool') {
            return `Step ${i + 1}: ${h.tool}(${JSON.stringify(h.args).slice(0, 300)}) -> ${h.ok ? 'OK' : 'FAILED'}: ${String(h.observation || '').slice(0, 1200)}`;
        }
        if (h.kind === 'self_check') {
            return `Self-check on your draft final reply flagged: ${h.issues.join(', ')}. Rewrite the final reply fixing exactly that, or run a tool if you need more information.`;
        }
        return `Note: ${String(h.observation || '').slice(0, 600)}`;
    }).join('\n');
}

// Council specialty tool sets: when allowedTools is given, the prompt
// lists ONLY that specialist's tools and runToolLoop refuses the rest.
export function allowedToolSpecs(allowedTools = null) {
    if (!Array.isArray(allowedTools) || !allowedTools.length) return TOOL_SPECS;
    const set = new Set(allowedTools);
    const specs = TOOL_SPECS.filter((t) => set.has(t.name));
    return specs.length ? specs : TOOL_SPECS;
}

export function buildToolLoopPrompt({ task, context = '', history = [], step = 1, maxSteps = MAX_TOOL_STEPS, allowedTools = null }) {
    const lastStep = step >= maxSteps;
    const specs = allowedToolSpecs(allowedTools);
    return `You are Thoth acting as a working agent with real tools. Work the seeker's task step by step: each turn you choose ONE tool call OR finish. After each tool call you will see its result and choose the next step — re-plan from what the result actually says, never assume it succeeded.

Respond with ONLY one JSON object, no prose outside it, in one of these shapes:
{"tool":"<tool name>","args":{...}} OR {"tools":[{"tool":"...","args":{...}},...]} for independent calls in parallel (max 4)
{"final":"your reply to the seeker","actions":[...]}

Tools (ONLY these; never invent others; there is no delete, email, post, pay; fetch_page is https public pages only):
${specs.map((t) => `- ${t.name} ${t.args} — ${t.does}`).join('\n')}

The final "actions" list may carry allowlisted in-app actions the app then executes: create_project, generate_outline, add_chapter, generate_chapter, add_codex, save_note, create_task_plan, summarize_project, build_alchemist_plan, draft_promo, export_manuscript, open_tool, switch_chamber, organize_day. Omit actions (or []) when none are needed.

Rules:
- Step ${step} of at most ${maxSteps}.${lastStep ? ' This is the LAST step: you MUST return {"final":...} now, using what you already have and saying honestly what is missing.' : ' Use a tool when you need facts, exact numbers, or the seeker\'s files; finish as soon as the task is actually done.'}
- Never repeat a tool call with identical args — its result is already below.
- Ground current/external claims in web_search sources and cite [1], [2]. If search failed or was unavailable, say so; never invent current facts or citation numbers.
- Claim only work the tool results show was done. If a tool failed (e.g. vault needs sign-in), tell the seeker plainly and offer the working alternative.
- Obey the seeker's format/length limits in the final reply exactly; no unasked boilerplate.
${context ? `\nContext: ${context}\n` : ''}
Steps so far:
${formatHistory(history)}

Seeker's task: ${task}`;
}

const preview = (s, n = 220) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// The loop. decide({task, history, step, maxSteps}) -> decision object
// (parseToolDecision shape) or raw model text. execute(tool, args) ->
// {ok, text} observation (throwing is treated as a failed tool).
// checkFinal(reply) -> {ok, issues, retryable, fixedText} optional;
// a retryable final goes back for ONE re-plan instead of shipping.
export async function runToolLoop({ task, decide, execute, checkFinal = null, maxSteps = MAX_TOOL_STEPS, maxCorrections = 1, allowedTools = null }) {
    const allowed = Array.isArray(allowedTools) && allowedTools.length
        ? new Set(allowedToolSpecs(allowedTools).map((t) => t.name)) : null;
    const history = [];
    const trace = [];
    const seenCalls = new Set();
    let invalidDecisions = 0;
    let corrections = 0;
    let selfcheck = null;

    for (let step = 1; step <= maxSteps; step += 1) {
        let decision = null;
        try {
            const raw = await decide({ task, history, step, maxSteps });
            decision = typeof raw === 'string' ? parseToolDecision(raw) : raw;
        } catch (err) {
            return { reply: '', actions: [], trace, history, steps: step - 1, stoppedReason: 'decide-failed', error: String(err?.message || err), selfcheck };
        }

        if (!decision || !['tool','tools','final'].includes(decision.kind)) {
            invalidDecisions += 1;
            history.push({ kind: 'note', observation: 'Your previous response was not valid JSON in the required shape. Return ONLY {"tool":...} or {"final":...}.' });
            if (invalidDecisions >= 2) {
                return { reply: '', actions: [], trace, history, steps: step, stoppedReason: 'invalid-decisions', selfcheck };
            }
            continue;
        }

        if (decision.kind === 'final') {
            let reply = String(decision.reply || '').trim();
            if (checkFinal && reply) {
                const checked = checkFinal(reply);
                selfcheck = { issues: checked.issues || [], retried: corrections > 0 };
                if (checked.retryable && corrections < maxCorrections && step < maxSteps) {
                    corrections += 1;
                    history.push({ kind: 'self_check', issues: checked.issues, observation: reply.slice(0, 600) });
                    continue; // re-plan: brain rewrites or gathers more
                }
                if (checked.fixedText) reply = checked.fixedText;
            }
            return { reply, actions: decision.actions || [], trace, history, steps: step, stoppedReason: 'final', selfcheck };
        }

        if (decision.kind === 'tools') {
            const calls=(decision.calls||[]).map(sanitizeToolCall).filter(Boolean).filter((c)=>!allowed||allowed.has(c.tool)).slice(0,4);
            if(!calls.length){invalidDecisions+=1;continue;}
            const results=await Promise.all(calls.map(async(c)=>{
              const sig=`${c.tool}:${JSON.stringify(c.args)}`;
              if(seenCalls.has(sig)) return {c,result:{ok:false,text:'Duplicate call skipped.'}};
              seenCalls.add(sig);
              try{return{c,result:await execute(c.tool,c.args)};}catch(e){return{c,result:{ok:false,text:`Tool failed: ${String(e?.message||e).slice(0,300)}`}};}
            }));
            for(const {c,result} of results){const observation=String(result?.text||'').slice(0,4000);history.push({kind:'tool',tool:c.tool,args:c.args,ok:Boolean(result?.ok),observation});trace.push({step,tool:c.tool,ok:Boolean(result?.ok),summary:preview(observation),status:result?.ok?'done':'failed'});}
            continue;
        }
        const call = sanitizeToolCall(decision);
        if (!call || (allowed && !allowed.has(call.tool))) {
            invalidDecisions += 1;
            history.push({ kind: 'note', observation: `Tool "${decision.tool}" is not allowed for this specialist. Allowed tools: ${allowed ? [...allowed].join(', ') : TOOL_NAMES.join(', ')}.` });
            if (invalidDecisions >= 2) {
                return { reply: '', actions: [], trace, history, steps: step, stoppedReason: 'invalid-decisions', selfcheck };
            }
            continue;
        }

        const signature = `${call.tool}:${JSON.stringify(call.args)}`;
        if (seenCalls.has(signature)) {
            const observation = 'Duplicate call skipped — you already have this exact result above. Choose a different step or finish.';
            history.push({ kind: 'tool', tool: call.tool, args: call.args, ok: false, observation });
            trace.push({ step, tool: call.tool, ok: false, summary: 'duplicate call skipped' });
            continue;
        }
        seenCalls.add(signature);

        let result;
        try {
            result = await execute(call.tool, call.args);
        } catch (err) {
            result = { ok: false, text: `Tool failed: ${String(err?.message || err).slice(0, 300)}` };
        }
        const observation = String(result?.text || (result?.ok ? 'Done.' : 'Failed.')).slice(0, 4000);
        history.push({ kind: 'tool', tool: call.tool, args: call.args, ok: Boolean(result?.ok), observation });
        trace.push({ step, tool: call.tool, ok: Boolean(result?.ok), summary: preview(observation) });
    }

    return { reply: '', actions: [], trace, history, steps: maxSteps, stoppedReason: 'step-budget', selfcheck };
}

// Deterministic driver for when no live brain is available (demo /
// allowance exhausted / local dev). Still a real loop: search, then
// save that result to the vault, then finish — each step reads the
// previous observation. Returns null when it cannot help, so the
// caller falls back to the keyword in-app planner.
export function fallbackDecision(task, history = [], allowedTools = null) {
    const text = String(task || '');
    const can = (tool) => !Array.isArray(allowedTools) || !allowedTools.length || allowedTools.includes(tool);
    const done = (tool) => history.some((h) => h.kind === 'tool' && h.tool === tool);
    const lastOk = [...history].reverse().find((h) => h.kind === 'tool' && h.ok);
    const wantsVaultWrite = /\bsave\b[^.]*\bvault\b|\bvault\b[^.]*\bsave\b/i.test(text);
    const wantsVaultList = /\b(list|show|what('s| is) in)\b[^.]*\bvault\b|\bmy vault files\b/i.test(text);
    const wantsVaultRead = /\b(read|open)\b[^.]*\bvault\b/i.test(text);
    const wantsSearch = /\b(search|look ?up|google|research|latest|news|current|today)\b/i.test(text) || needsWebSearch(text);
    const calcMatch = text.match(/(?:calculate|compute|what is|what's)\s+([-+*/^()%.0-9\s]+)/i)
        || text.match(/(\d+(?:\.\d+)?\s*%\s*of\s*[\d,.]+)/i)
        || text.match(/(\d+(?:\.\d+)?\s*(?:miles?|km|kg|lbs?|meters?|feet|inches|cm|liters?|gallons?)\s+(?:to|in)\s+[a-z]+)/i);

    if (wantsSearch && !done('web_search') && can('web_search')) {
        return { kind: 'tool', tool: 'web_search', args: { query: text.slice(0, 200) } };
    }
    if (calcMatch && !done('calculator') && can('calculator')) {
        return { kind: 'tool', tool: 'calculator', args: { expression: calcMatch[1].trim() } };
    }
    if (wantsVaultList && !done('vault_list') && can('vault_list')) {
        return { kind: 'tool', tool: 'vault_list', args: {} };
    }
    if (wantsVaultRead && !done('vault_read') && can('vault_read')) {
        const nameMatch = text.match(/["“]([^"”]{1,120})["”]/) || text.match(/\b([\w\- ]+\.(?:md|txt|csv|json|ics))\b/i);
        if (nameMatch) return { kind: 'tool', tool: 'vault_read', args: { name: nameMatch[1].trim() } };
        if (!done('vault_list')) return { kind: 'tool', tool: 'vault_list', args: {} };
    }
    if (wantsVaultWrite && !done('vault_write') && can('vault_write')) {
        const content = lastOk?.observation
            || text.replace(/^.*?\bsave\b\s*/i, '').replace(/\s+to (my |the )?vault.*$/i, '').trim();
        if (content) {
            return { kind: 'tool', tool: 'vault_write', args: { name: 'thoth-note.md', content: content.slice(0, 8000) } };
        }
    }
    const observations = history.filter((h) => h.kind === 'tool');
    if (!observations.length) return null;
    if (observations.length === 1 && observations[0].tool === 'web_search' && observations[0].ok) {
        return {
            kind: 'final',
            reply: `Here is what the live search returned, Seeker — my live brain is resting, so these are the sources themselves, not my summary:\n${String(observations[0].observation || '').replace(/^Search backend:[^\n]*\n/, '').slice(0, 2400)}`,
            actions: []
        };
    }
    const lines = observations.map((h) => `${h.ok ? '✅' : '⚠️'} ${h.tool}: ${preview(h.observation, 600)}`);
    return {
        kind: 'final',
        reply: `Done, Seeker — here is what the tools returned:\n${lines.join('\n')}`,
        actions: []
    };
}

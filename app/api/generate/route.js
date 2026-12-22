import { parseAgentPlan, demoAgentPlan, sanitizePlan } from '../../../lib/agent.js';
import { sessionTokenFromRequest, csrfOk, ownerTokenFromRequest } from '../../../lib/session-cookie.js';
import { parseDayPlan, demoDayPlan, formatDayPlan } from '../../../lib/day.js';
import { pickRoute, sseDeltaText, chunkText, GEMINI_MODEL, geminiKey, geminiGenerationConfig, geminiFirst, geminiDeadlineMs, geminiModelFor, noteGeminiFailure, GEMINI_STREAM_FIRST_DELTA_MS, GEMINI_STREAM_DEADLINE_MS } from '../../../lib/brain.js';
import { runTool } from '../../../lib/tools.js';
import { checkAnswer, correctiveSuffix, betterAnswer } from '../../../lib/selfcheck.js';
import { classifyBrainError, emptyReason, fallbackWarning } from '../../../lib/health.js';
import { isIcsText, icsToDayNotes } from '../../../lib/ics.js';
import { AGENT_PRINCIPLES, SYSTEM_PROMPT } from '../../../lib/persona.js';
import { keyedSearch, cleanSearchQuery, relevantResults, rankResults, needsWebSearch, parseBingHtml } from '../../../lib/search.js';
import { sanitizeHistory, buildConversationMemory, formatMemoryBlock } from '../../../lib/memory.js';
import { collectWorkersStream, workersResultText } from '../../../lib/streaming.js';
import { instructionRules, isTechnical, referencesProject } from '../../../lib/prompt.js';
import { cacheGet, cacheSet } from '../../../lib/answer-cache.js';
import { runToolLoop, buildToolLoopPrompt, fallbackDecision, detectToolTask, MAX_TOOL_STEPS, MAX_OUTLINE_STEPS } from '../../../lib/tool-loop.js';
import { OUTLINE_SYSTEM_PROMPT, detectOutlineTask, validateFetchUrl, extractPageText, slugify } from '../../../lib/outline-agent.js';
import { saveOutlineSection, getOutline } from '../../../lib/outline-store.js';
import { sessionEmail } from '../../../lib/account.js';
import { vaultStatus, listFiles, getFile, putVersionedExport } from '../../../lib/vault.js';
import { calc } from '../../../lib/tools.js';
import { kvBinding } from '../../../lib/kv.js';
import { shouldEnsemble, pickBrains, brainTokenCap, runEnsemble, noteEnsembleUsed, estimateNeurons } from '../../../lib/ensemble.js';
import { geminiInCooldown, noteWorkersFailure, workersInCooldown } from '../../../lib/brain.js';
import { restingAnswer } from '../../../lib/fallback.js';
import { verifyOwnerToken, OWNER_TOKEN_HEADER, OWNER_RATE_LIMIT_PER_HOUR } from '../../../lib/owner-access.js';
import { agentById, agentSpecialtyPrompt, routeForAgent } from '../../../lib/agent-council.js';
import { classifyEveryday } from '../../../lib/everyday.js';
import { callExternalBrain, externalBrainsConfigured } from '../../../lib/free-brains.js';

// Thoth generation endpoint.
// Live brain, in order: (1) Cloudflare Workers AI via the AI binding — no
// API key needed, runs on the account's daily free Neuron allocation and
// hard-stops when it is used up on the Workers Free plan; (2) OpenAI if
// OPENAI_API_KEY is set server-side. Without either it returns a built-in
// demo generation, so the studio works out of the box.


const CHAMBERS = {
    speak: { name: 'Speak with Thoth', role: 'everyday agent: day, money, messages, shopping, food, travel, home, work, decisions, writing, coding, creation, fast search', demo: 'Ask me anything — plan your day, draft a message, compare what to buy, price a job, write, code, create, or search current facts with sources.' },
    scribe: { name: 'The Scribe', role: 'writing and manuscript craft: ideas, outlines, chapters, voice', demo: 'In the Scribe chamber we shape the work itself. Tell me your premise in one sentence, and I will help you find its outline, its opening, and its heartbeat. Your Manuscript studio keeps the draft.' },
    codex: { name: 'Codex', role: 'memory and lore: characters, places, timelines, consistency (Seshat, keeper of memory)', demo: 'In the Codex chamber we remember. Name a character, place, or piece of lore and I will help you record it so every chapter stays consistent. The Codex panel holds the entries.' },
    alchemist: { name: 'The Alchemist', role: 'coding and building: plans, scaffolds, debugging, shipping', demo: 'In the Alchemist chamber we transmute ideas into buildable plans. Tell me what you want to build and for whom, and I will lay out the MVP, the stack, and the first tasks.' },
    geometer: { name: 'The Geometer', role: 'sacred geometry and mathematics, taught plainly with patterns and numbers', demo: 'In the Geometer chamber we study pattern: circles, ratios, spirals, and the mathematics underneath creation. Ask me about the golden ratio, the Flower of Life, or any number that haunts you — and I will label fact, tradition, and speculation honestly.' },
    inventor: { name: 'The Inventor', role: 'CREATION specialist: renders real photos (FLUX) and videos (3 rendered frames assembled in-browser) in the Inventor studio, plus prompts, storyboards, scripts and captions', demo: 'In the Inventor chamber we CREATE: describe the scene, tap Render photo or Render video in the studio below the chat, and I will render it right here. For bigger productions I also build the full creation pack.' },
    herald: { name: 'The Herald', role: 'FAST WEB SEARCH specialist: current facts searched live and answered short with citations', demo: 'In the Herald chamber I search the live web first and answer fast with sources. Ask me anything current — news, prices, scores, who won — and I will cite where it came from.' }
};

const MODES = new Set(['outline', 'chapter', 'alchemist', 'speak', 'agent', 'tool_agent', 'organize_day']);
const MAX = 4000;

// Cost guard: when a live OPENAI_API_KEY is set, this public endpoint spends
// the owner's money, so cap live generations per IP per hour (override with
// THOTH_RATE_LIMIT_PER_HOUR). Demo mode is free and unlimited. In-memory
// state resets when the serverless instance recycles, so this raises the bar
// against casual abuse rather than replacing a host-level limit or an
// OpenAI project budget cap.
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

// Owner rights: verified owner (signed-in allowlisted email + scoped
// owner token) skips the public cap, keeping only a high safety
// ceiling. Everyone else keeps the public per-IP limit.
async function isOwnerRequest(request) {
    const ownerToken = ownerTokenFromRequest(request, OWNER_TOKEN_HEADER).token;
    if (!ownerToken) return false;
    try {
        const env = await cfEnv();
        const { token } = sessionTokenFromRequest(request);
        if (!kvBinding(env) || !token) return false;
        const email = await sessionEmail(kvBinding(env), token, Date.now());
        if (!email) return false;
        return Boolean(await verifyOwnerToken(env, ownerToken, { email }));
    } catch { return false; }
}

async function liveRateLimitExceeded(request) {
    const owner = await isOwnerRequest(request);
    const limit = owner ? OWNER_RATE_LIMIT_PER_HOUR : (Number(process.env.THOTH_RATE_LIMIT_PER_HOUR) || 20);
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = ((forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown') + (owner ? ':owner' : '');
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= limit) {
        rateBuckets.set(ip, recent);
        return true;
    }
    recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

function clean(value, fallback = '') {
    if (typeof value !== 'string') return fallback;
    return value.trim().slice(0, MAX);
}

function codexLines(codex, message = '') {
    if (!Array.isArray(codex)) return [];
    const terms = [...new Set((message || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((t) => t.length > 2))];
    const ranked = [...codex].sort((a, b) => {
        const score = (e) => { const hay = `${e?.name || ''} ${e?.details || ''}`.toLowerCase(); return terms.filter((t) => hay.includes(t)).length * 10 + (terms.some((t) => (e?.name || '').toLowerCase().includes(t)) ? 50 : 0); };
        return score(b) - score(a);
    });
    return ranked
        .slice(0, 24)
        .map((e) => ({
            name: clean(e?.name).slice(0, 120),
            category: clean(e?.category, 'Note').slice(0, 60),
            details: clean(e?.details).slice(0, 500)
        }))
        .filter((e) => e.name);
}

function buildPrompt(input) {
    const { mode, title, type, premise, style, arc, summary, previous, idea, context, codex } = input;
    const specialty = agentSpecialtyPrompt(agentById(input.agentId));
    const specialtyBlock = specialty ? `\n\n${specialty}` : '';
    const codexText = codex.length
        ? `\n\nCodex (keep names and facts consistent):\n${codex.map((e) => `- ${e.name} (${e.category}): ${e.details}`).join('\n')}`
        : '';
    if (mode === 'outline') {
        return `Create a manuscript outline for "${title}" (${type}).\nPremise: ${premise}\nStyle: ${style}\nNarrative arc: ${arc}${codexText}\n\nReturn: a one-paragraph promise of the work, then 8-12 chapters, each with a title and 2-3 sentence summary, then a short sample opening paragraph in the requested style. Use Markdown headings.${specialtyBlock}`;
    }
    if (mode === 'chapter') {
        return `Write a chapter draft for "${title}" (${type}).\nPremise: ${premise}\nStyle: ${style}\nNarrative arc: ${arc}\nChapter summary to realise: ${summary}\nPrevious chapter titles/summaries: ${previous || '(none yet)'}${codexText}\n\nWrite 600-900 words of polished draft prose in the requested style, keeping Codex facts consistent. Start with a Markdown chapter heading.${specialtyBlock}`;
    }
    if (mode === 'speak') {
        const everydayEarly = classifyEveryday(input.message);
        const leanMemory = everydayEarly.everyday || String(input.message || '').length < 90;
        const memoryBlock = formatMemoryBlock(buildConversationMemory(input.history, input.message, { lean: leanMemory }));
        const chamber = CHAMBERS[input.chamber] || CHAMBERS.speak;
        const webText = input.webResults?.length
            ? `\n\nWeb search results (answer current/external facts from these sources, cite claims like [1], [2]; do not invent facts beyond them):\n${sourcesBlock(input.webResults)}`
            : input.webUnavailable
                ? '\n\nWeb search was requested/needed but is unavailable right now. Say so plainly and do not present current facts as known; answer only what is timeless or clearly labelled as uncertain.'
                : '';
        const seekerLine = input.seeker?.name
            ? ` The seeker's name is ${input.seeker.name}${input.seeker.plan ? ` (plan: ${input.seeker.plan})` : ''}; use their name sparingly, like a friend.`
            : '';
        const projectLine = input.projectSummary
            ? ` Project state: ${input.projectSummary}.`
            : '';
        // Critique fix: Codex/project context steered technical answers
        // into manuscript metaphors. Inject it only when the seeker is
        // actually talking about their project/work.
        const everyday = everydayEarly;
        const projectRelevant = referencesProject(input.message) || (!everyday.everyday && !isTechnical(input.message) && input.chamber && input.chamber !== 'speak');
        const contextBlock = projectRelevant
            ? `${seekerLine} Current project: "${title}" (${type}). Premise: ${premise || '(none yet)'}.${projectLine}${codexText}`
            : seekerLine;
        return `You are Thoth (${chamber.name}: ${chamber.role}).${specialty ? ` ${specialty}` : ''} Warm and plain-spoken; persona stays subtle unless the seeker is in a creative chamber or asks for creative work. Working principles: ${AGENT_PRINCIPLES} ${instructionRules(input.message)} Default under 160 words and answer first, unless the seeker's limit is tighter or they asked for depth. You help with writing, coding, design/promotion, deep study (label fact/tradition/speculation), everyday business, and personal life (general information only for health; refer medical/legal/serious financial matters to a professional). You have no live email/calendar access yet; day organizing is paste-in. Ask a clarifying question only when the answer truly depends on it; never answer a direct question with only a question. If asked who you are, answer directly and briefly. Codex entries, when provided below, are authoritative for this project only — never use them to define outside/technical terms. For creative pieces give the piece itself without meta commentary. Today's date is ${new Date().toISOString().slice(0,10)}; never present stale web results as latest.${contextBlock}${webText}${memoryBlock}\n\nSeeker says: ${input.message}`;
    }
    return `Act as the Project Alchemist. Turn this idea into a buildable project.\nIdea: ${idea || premise}\nPreferred style/stack: ${style}\nContext: ${context}${codexText}\n\nReturn in Markdown: 1) What we're building and for whom, 2) Core features (MVP first), 3) Suggested stack and why, 4) File/folder scaffold in a code block, 5) First 7 build tasks in order, 6) Risks and open questions. Be concrete and practical.${specialtyBlock}`;
}

function demoGeneration(input) {
    const { mode, title, type, premise, style, arc, summary, idea, context, codex } = input;
    const names = codex.map((e) => e.name);
    const cast = names.length ? names.join(', ') : 'your cast and places (add them in the Codex tab)';
    const styleLine = style || 'a clear, vivid voice';

    if (mode === 'outline') {
        const beats = [
            ['The Threshold', 'The ordinary world cracks open.'],
            ['The Call', 'An invitation that cannot be refused.'],
            ['First Trial', 'A small failure teaches the true rules.'],
            ['The Keeper of Memory', 'An ally reveals what was hidden.'],
            ['The Descent', 'The cost of the journey becomes personal.'],
            ['The Turning', 'A choice reverses everything we assumed.'],
            ['The Reckoning', 'Old debts come due.'],
            ['The Return', 'Home again, but changed — carrying the gift.']
        ];
        return [
            `# ${title} — Outline`,
            '',
            `**Promise:** ${premise || 'A story waiting for its premise — add one in the project settings.'}`,
            `**Form:** ${type} · **Style:** ${styleLine} · **Arc:** ${arc || 'rise, fall, and return'}`,
            `**Codex in play:** ${cast}`,
            '',
            ...beats.flatMap(([name, beat], i) => [
                `## Chapter ${i + 1}: ${name}`,
                `${beat} Written in ${styleLine}, this chapter advances the premise — ${premise || 'the central question'} — and ends on a hook that pulls the reader forward.`,
                ''
            ]),
            '## Sample opening',
            `The first sign was small enough to miss, and ${names[0] || 'our hero'} almost did. But some doors, once noticed, cannot be unnoticed — and this one had been waiting a very long time.`,
            '',
            '_Built-in draft while my live brain rests — ask again later and I will write this in full._'
        ].join('\n');
    }

    if (mode === 'chapter') {
        return [
            `# ${title} — Chapter Draft`,
            '',
            `_${summary || 'A new chapter begins.'}_`,
            '',
            `It began, as these things often do, with a detail that refused to sit quietly. ${names[0] || 'Our protagonist'} turned it over once, twice, the way you test a loose tooth — and felt the whole structure of the day shift.`,
            '',
            `The premise of this work — ${premise || 'the question at its heart'} — was no longer an idea. It was here, in the room, demanding an answer in ${styleLine}.`,
            '',
            names.length
                ? `Around them, the Codex held its breath: ${cast}. Every name carried a debt, a promise, or a warning, and this chapter would call at least one of them due.`
                : 'Add characters and places in the Codex tab, and future drafts will weave them in by name.',
            '',
            'By the final page, nothing had been solved — but everything had changed, which is exactly where a chapter should leave us.',
            '',
            '_Built-in draft while my live brain rests — ask again later and I will write this in full._'
        ].join('\n');
    }

    if (mode === 'speak') {
        // Brain-resting answer (lib/fallback.js): identity/Codex/history
        // recall and cited source extracts instead of a canned chamber
        // blurb. Covers streamed and non-streamed demo paths alike,
        // since both funnel through demoGeneration.
        return restingAnswer(input);
    }
    return [
        `# Project Alchemist — ${title}`,
        '',
        `## What we're building`,
        `${idea || premise || 'Your idea, sharpened into a product.'}`,
        context ? `\nContext: ${context}` : '',
        '',
        '## MVP features',
        '- Core workflow end-to-end (the one thing it must do well)',
        '- Save and reopen work (local-first, then accounts)',
        '- Export/share output',
        '- A landing page that explains it in one sentence',
        '',
        '## Suggested stack',
        `Next.js + Tailwind on Netlify (style: ${styleLine}). One repo, API routes for server work, localStorage first, database when accounts arrive.`,
        '',
        '## Scaffold',
        '```text',
        'app/',
        '  page.jsx            # main studio / home',
        '  api/generate/route.js',
        'components/',
        'lib/',
        'styles/globals.css',
        'README.md',
        '```',
        '',
        '## First 7 build tasks',
        '1. Write the one-sentence promise and who it serves.',
        '2. Sketch the main screen; build it static.',
        '3. Wire the core workflow with demo data.',
        '4. Persist work locally; add export.',
        '5. Add the AI/API integration behind a server route.',
        '6. Polish empty, loading, and error states.',
        '7. Deploy, share with 3 real users, iterate.',
        '',
        `## Risks & open questions`,
        `- Scope creep — protect the MVP. Codex context available: ${cast}.`,
        '- API costs and key safety: keep keys server-side only.',
        '',
        '_Built-in plan while my live brain rests — ask again later and I will build this out in full._'
    ].join('\n');
}


// --- Web search -------------------------------------------------------------
// Free, keyless search: Bing HTML, DuckDuckGo Lite, Wikipedia API
// fallbacks (no API key). Honest limits: these are unofficial scrape
// endpoints — they can rate-limit/bot-challenge or change markup; when it fails we
// say search was unavailable instead of inventing current facts. Keyed
// upgrade (Brave/Tavily/Serper secrets) lives in lib/search.js and runs
// first when configured; this keyless set remains the fallback.
// Only the seeker's query leaves the server — no project/Codex data.

// needsWebSearch lives in lib/search.js (tested there).

function stripTags(html) {
    return html
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/\s+/g, ' ')
        .trim();
}

async function fetchWithTimeout(url, ms = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(url, {
            signal: controller.signal,
            // Plain Mozilla UA: DDG Lite serves a bot-challenge page to
            // bot-identifying user agents (verified locally 2026-12-15).
            headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html,application/json', 'Accept-Language': 'en-US,en;q=0.9' }
        });
    } finally {
        clearTimeout(timer);
    }
}


async function searchHackerNews(query) {
    const res = await fetchWithTimeout(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=5&tags=story`);
    if (!res.ok) throw new Error(`HN ${res.status}`);
    const data = await res.json();
    const results = (data?.hits || []).filter((h) => h.title && h.url).map((h) => ({
        title: h.title.slice(0, 160),
        url: h.url,
        snippet: `${h.created_at ? h.created_at.slice(0, 10) + ' — ' : ''}${h.points || 0} points on Hacker News`
    }));
    if (!results.length) throw new Error('HN returned no results');
    return results;
}

async function searchBing(query) {
    const res = await fetchWithTimeout(`https://www.bing.com/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error(`Bing ${res.status}`);
    const results = parseBingHtml(await res.text());
    if (!results.length) throw new Error('Bing returned no results');
    return results;
}

async function searchDuckDuckGo(query) {
    const res = await fetchWithTimeout(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`);
    if (!res.ok && res.status !== 202) throw new Error(`DDG ${res.status}`);
    const html = await res.text();
    const links = [...html.matchAll(/<a[^>]+class='result-link'[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
    const snippets = [...html.matchAll(/<td[^>]+class='result-snippet'[^>]*>([\s\S]*?)<\/td>/g)];
    const results = links.slice(0, 5).map((m, i) => {
        let url = m[1].replace(/&amp;/g, '&');
        const uddg = url.match(/[?&]uddg=([^&]+)/);
        if (uddg) { try { url = decodeURIComponent(uddg[1]); } catch { /* keep raw */ } }
        if (url.startsWith('//')) url = `https:${url}`;
        return { title: stripTags(m[2]).slice(0, 160), url, snippet: stripTags(snippets[i]?.[1] || '').slice(0, 320) };
    }).filter((r) => r.title && /^https?:\/\//.test(r.url));
    if (!results.length) throw new Error('DDG returned no results');
    return results;
}

async function searchWikipedia(query) {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=4&srsearch=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
    const data = await res.json();
    const results = (data?.query?.search || []).map((r) => ({
        title: r.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
        snippet: stripTags(r.snippet || '').slice(0, 320)
    }));
    if (!results.length) throw new Error('Wikipedia returned no results');
    return results;
}

async function webSearch(rawQuery, env = {}) {
    // Keyed search first when Jay has configured a provider secret
    // (Brave/Tavily/Serper, lib/search.js); keyless below is the
    // always-available fallback. Keyed failure never blocks search.
    const keyed = await keyedSearch(env, rawQuery);
    if (keyed) return keyed;
    // Bing HTML first, then DuckDuckGo Lite, then Wikipedia. From
    // Cloudflare IPs Bing sometimes serves generic portal/junk results,
    // so a backend only wins if its results are actually relevant to
    // the query; otherwise fall through to the next backend.
    const query = cleanSearchQuery(rawQuery);
    const backends = [['hacker-news', searchHackerNews], ['bing-html', searchBing], ['duckduckgo-lite', searchDuckDuckGo], ['wikipedia', searchWikipedia]];
    const settled = await Promise.allSettled(backends.map(([, fn]) => fn(query)));
    const pool = []; const used = [];
    settled.forEach((r, i) => {
        if (r.status !== 'fulfilled') return;
        const relevant = relevantResults(rawQuery, r.value);
        if (relevant.length) used.push(backends[i][0]);
        pool.push(...relevant);
    });
    // Rank across backends (title/phrase/recency, dedupe, domain cap)
    // instead of trusting backend order — HN-first junk no longer wins.
    const merged = rankResults(rawQuery, pool);
    if (merged.length) return { results: merged, backend: used.join('+') };
    return { results: [], backend: null };
}

function sourcesBlock(results) {
    return results.map((r, i) => `[${i + 1}] ${r.title} — ${r.url}${r.snippet ? `\n    ${r.snippet}` : ''}`).join('\n');
}

// Brain routing lives in lib/brain.js: simple questions go to a fast,
// Neuron-cheap model; complex/agent/organize/creative work to the deep
// brain. Env overrides: THOTH_WORKERS_AI_MODEL (deep), THOTH_FAST_MODEL.
// SYSTEM_PROMPT + AGENT_PRINCIPLES live in lib/persona.js (Jay's agent principles).

async function workersAiBinding() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env?.AI || null;
    } catch {
        return null; // local dev / non-Cloudflare host: no binding
    }
}

async function cfEnv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { return process.env; }
}

// Gemini Flash route (Jay's key as Cloudflare secret GEMINI_API_KEY).
// Primary deep brain when configured; free Workers AI is always the
// fallback. Cost guard: existing per-IP hourly live limit applies,
// plus max output tokens per route. Key never leaves the server.
async function callGemini(env, prompt, maxTokens = 1000, reasoningEffort = 'low', deadlineMs = 12000, premium = false) {
    const key = geminiKey(env);
    if (!key) return '';
    const model = geminiModelFor(env, { premium });
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: geminiGenerationConfig(maxTokens, reasoningEffort, env)
        }),
        // Short deadline: a slow Gemini hands off to the free fallback
        // in seconds instead of hanging a seeker for a minute.
        signal: AbortSignal.timeout(deadlineMs)
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const data = await res.json();
    return (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}

async function streamGemini(env, prompt, maxTokens, send, reasoningEffort = 'low', premium = false) {
    const key = geminiKey(env);
    if (!key) return '';
    const model = geminiModelFor(env, { premium });
    const controller = new AbortController();
    const overall = setTimeout(() => controller.abort(), GEMINI_STREAM_DEADLINE_MS);
    let firstDelta = setTimeout(() => controller.abort(), GEMINI_STREAM_FIRST_DELTA_MS);
    try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: geminiGenerationConfig(maxTokens, reasoningEffort, env)
        }),
        signal: controller.signal
    });
    if (!res.ok || !res.body) throw new Error(`Gemini stream ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = ''; let full = '';
    try {
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/); buffer = frames.pop() || '';
        for (const frame of frames) for (const line of frame.split('\n')) {
            if (!line.startsWith('data:')) continue;
            try {
                const data = JSON.parse(line.slice(5).trim());
                const delta = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
                if (delta) { if (firstDelta) { clearTimeout(firstDelta); firstDelta = null; } full += delta; send({ type: 'delta', text: delta }); }
            } catch { /* partial frame */ }
        }
    }
    return full.trim();
    } catch (err) {
        // Deltas already reached the seeker; carry them so the caller
        // finishes with the partial instead of appending a second answer.
        if (err && typeof err === 'object') err.partial = full;
        throw err;
    }
    } finally { clearTimeout(overall); if (firstDelta) clearTimeout(firstDelta); }
}

function workersAiText(result) { return workersResultText(result); }

function aiParams(input, promptOverride, route) {
    const params = {
        messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: promptOverride || buildPrompt(input) }
        ],
        max_tokens: route.maxTokens,
        temperature: route.temperature
    };
    // gpt-oss thinks before speaking; low effort on chat keeps it from
    // hesitating. Only send to models that understand it.
    if (route.reasoningEffort && /gpt-oss/.test(route.model)) {
        params.reasoning_effort = route.reasoningEffort;
    }
    return params;
}

// Multi-brain ensemble: every configured brain (Gemini + Qwen +
// GPT-OSS + Llama) mixed on hard tasks. Returns null when ensemble
// does not apply, so ordinary chat keeps the fast single-brain path.
async function runEnsembleBrains(ai, env, input, route) {
    const decision = shouldEnsemble(input, route, env);
    if (!decision.use) return null;
    const available = new Set();
    if (geminiKey(env) && !geminiInCooldown()) available.add('gemini');
    if (ai && !workersInCooldown()) { available.add('qwen'); available.add('gpt-oss'); available.add('llama'); available.add('gemma'); available.add('glm'); }
    const brains = pickBrains(input, available);
    if (brains.length < 2) return null;
    noteEnsembleUsed();
    const prompt = buildPrompt(input);
    const callers = brains.map((brain) => ({
        brain,
        call: async () => {
            if (brain.kind === 'gemini') {
                try { return await callGemini(env, prompt, brainTokenCap(brain), 'medium', 12000, true); }
                catch (err) { noteGeminiFailure(classifyBrainError(err, 'gemini')); throw err; }
            }
            const params = { messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }], max_tokens: brainTokenCap(brain), temperature: 0.4 };
            if (/gpt-oss/.test(brain.model)) params.reasoning_effort = 'medium';
            try { return workersAiText(await ai.run(brain.model, params)); }
            catch (err) { noteWorkersFailure(classifyBrainError(err, 'workers-ai')); if (!params.reasoning_effort) throw err; delete params.reasoning_effort; return workersAiText(await ai.run(brain.model, params)); }
        }
    }));
    const synthesize = async (mergePrompt) => {
        if (geminiKey(env) && !geminiInCooldown()) {
            try { return await callGemini(env, mergePrompt, 900, 'low', 12000); } catch { /* workers below */ }
        }
        if (!ai) return '';
        return workersAiText(await ai.run(brains.find((b) => b.kind === 'workers')?.model || route.model,
            { messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: mergePrompt }], max_tokens: 900, temperature: 0.3 }));
    };
    const result = await runEnsemble({ question: input.message || '', callers, synthesize });
    if (!result.text) return null;
    return { ...result, reason: decision.reason, brains: brains.map((b) => b.id), estNeurons: estimateNeurons(brains) };
}

async function runWorkersAi(ai, input, promptOverride = null) {
    const route = pickRoute(input, process.env);
    const params = aiParams(input, promptOverride, route);
    try {
        return workersAiText(await ai.run(route.model, params));
    } catch (err) {
        if (!params.reasoning_effort) throw err;
        delete params.reasoning_effort; // older model build: retry plain
        return workersAiText(await ai.run(route.model, params));
    }
}


// Optional free external brains (Groq/OpenRouter/Mistral free tiers,
// DeepSeek only if Jay ever pays): live the moment their secret exists
// in Cloudflare, skipped cleanly until then. See lib/free-brains.js.
async function tryExternalBrain(env, input) {
    if (!externalBrainsConfigured(env).length) return null;
    const route = pickRoute(input, env);
    return callExternalBrain(env, { system: SYSTEM_PROMPT, prompt: buildPrompt(input), maxTokens: route.maxTokens, temperature: route.temperature });
}

// Self-check (8.6): run deterministic quality checks on a live answer;
// one corrective retry on the same brain when the failure is retryable.
// Returns {text, selfcheck:{issues, retried}} — citation fixes always applied.
async function selfChecked(input, firstText, retryFn) {
    const opts = { mode: input.mode, sourceCount: input.webResults?.length || 0, message: input.message || '' };
    let best = checkAnswer(firstText, opts);
    let retried = false;
    if (best.retryable && retryFn) {
        try {
            const again = await retryFn(correctiveSuffix(best.issues));
            if (again) { retried = true; best = betterAnswer(best, checkAnswer(again, opts)); }
        } catch { /* keep first answer */ }
    }
    return { text: best.fixedText, selfcheck: { issues: best.issues, retried } };
}

// Streaming speak replies: our own SSE framing ({type:meta|delta|done})
// over whatever the brain gives us. Live: Workers AI stream:true frames
// are parsed and re-emitted token by token. Fallback: finished text
// (OpenAI or demo) is chunked word-group by word-group. Either way the
// seeker sees words arrive; creation light shows only until first words.
function sseStream(produce) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const send = (obj) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
            try {
                await produce(send);
            } catch {
                try { send({ type: 'error', error: 'The chamber went quiet mid-answer. Please ask again.' }); } catch { /* closed */ }
            } finally {
                try { controller.close(); } catch { /* closed */ }
            }
        }
    });
    return new Response(stream, {
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' }
    });
}

async function streamSpeak(input, searchMeta, withSources) {
    const apiKey = process.env.OPENAI_API_KEY;
    const ai = await workersAiBinding();
    const route = pickRoute(input, process.env);
    const env = await cfEnv();
    return sseStream(async (send) => {
        send({ type: 'meta', ...(searchMeta || {}), model: ai ? route.model : null, tier: route.tier });
        let full = '';
        const reasons = [];
        let geminiRescueTried = false;
        // Audit 2026-12-19: fast-tier chat skipped Gemini, Workers was
        // paid/quota-gated, and the seeker got demo while Gemini was
        // configured and answering non-streamed. Never demo while a
        // configured Gemini has not had a non-streamed rescue attempt.
        const rescueGemini = async () => {
            if (geminiRescueTried || !geminiKey(env) || geminiInCooldown()) return '';
            geminiRescueTried = true;
            try {
                const text = await callGemini(env, buildPrompt(input), route.maxTokens, route.reasoningEffort, 45000);
                if (text) for (const chunk of chunkText(text)) send({ type: 'delta', text: chunk });
                return text || '';
            } catch (err) { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); return ''; }
        };
        // Hard task: mix all configured brains, then stream the merged answer.
        try {
            const ens = await runEnsembleBrains(ai, env, input, route);
            if (ens?.text) {
                const checked = checkAnswer(ens.text, { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
                const text = withSources(checked.fixedText);
                for (const chunk of chunkText(text)) send({ type: 'delta', text: chunk });
                send({ type: 'done', text, source: 'ensemble', tier: route.tier, ensemble: { brains: ens.brains, answered: ens.answers.map((a) => a.id), failed: ens.failed, agreement: ens.agreement, synthesized: ens.synthesized, reason: ens.reason }, selfcheck: { issues: checked.issues, retried: false }, ...(searchMeta || {}) });
                return;
            }
        } catch { /* ensemble never blocks single-brain path */ }
        if (geminiKey(env) && geminiFirst(input, route)) {
            try {
                full = await streamGemini(env, buildPrompt(input), route.maxTokens, send, route.reasoningEffort, route.tier === 'beast');
                if (!full) reasons.push(emptyReason('gemini'));
                if (full) {
                    // Sharper-free fix (live probe 2026-12-21): streamed
                    // answers bypassed the truncation retry and shipped
                    // cut off ("...dedicate your first"). Run the same
                    // selfChecked retry as non-stream; done.text replaces
                    // the partial stream on the client.
                    const checked = await selfChecked(input, full, async (suffix) =>
                        callGemini(env, buildPrompt(input) + suffix, Math.max(route.maxTokens, 1024), route.reasoningEffort, 45000, route.tier === 'beast'));
                    const text = withSources(checked.text);
                    if (text.startsWith(full) && text !== full) send({ type: 'delta', text: text.slice(full.length) });
                    send({ type: 'done', text, source: 'gemini', model: geminiModelFor(env, { premium: route.tier === 'beast' }), tier: route.tier, corrected: text !== withSources(full), selfcheck: checked.selfcheck, ...(searchMeta || {}) });
                    return;
                }
            } catch (err) {
                { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); }
                full = String(err?.partial || '').trim();
                if (!full) {
                    const rescued = await rescueGemini();
                    if (rescued) {
                        const checked = checkAnswer(rescued, { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
                        const text = withSources(checked.fixedText);
                        send({ type: 'done', text, source: 'gemini', model: geminiModelFor(env, { premium: route.tier === 'beast' }), tier: route.tier, rescued: true, selfcheck: { issues: checked.issues, retried: false }, ...(searchMeta || {}) });
                        return;
                    }
                }
                if (full) {
                    // Partial Gemini answer already streamed to the seeker:
                    // finish with it rather than appending a second answer.
                    const text = withSources(full);
                    if (text.startsWith(full) && text !== full) send({ type: 'delta', text: text.slice(full.length) });
                    send({ type: 'done', text, source: 'gemini', model: geminiModelFor(env, { premium: route.tier === 'beast' }), tier: route.tier, partial: true, fallbackReasons: reasons, ...(searchMeta || {}) });
                    return;
                }
            }
        }
        if (ai && !workersInCooldown()) {
            // Workers AI streaming via lib/streaming.js (unit-tested).
            // The old inline loop referenced an undefined `firstDelta`,
            // so every real delta threw and chat fell back to demo.
            let partialSent = '';
            try {
                const params = { ...aiParams(input, null, route), stream: true };
                let raw;
                try { raw = await ai.run(route.model, params); }
                catch { delete params.reasoning_effort; raw = await ai.run(route.model, params); }
                full = await collectWorkersStream(raw, send);
                if (full && raw && typeof raw.getReader !== 'function') {
                    // Model ignored stream:true and returned finished text.
                    for (const chunk of chunkText(full)) send({ type: 'delta', text: chunk });
                }
            } catch (err) {
                { const r = classifyBrainError(err, 'workers-ai'); noteWorkersFailure(r); reasons.push(r); }
                partialSent = String(err?.partial || '').trim();
                full = partialSent;
            }
            if (!full.trim()) {
                // Same working model path as non-streamed calls: if the
                // stream produced nothing, run the identical Workers AI
                // request without stream:true before giving up to demo.
                try {
                    full = await runWorkersAi(ai, input);
                    if (full.trim()) for (const chunk of chunkText(full.trim())) send({ type: 'delta', text: chunk });
                } catch (err) { const r = classifyBrainError(err, 'workers-ai'); noteWorkersFailure(r); reasons.push(r); full = ''; }
            }
            if (full.trim()) {
                const checked = checkAnswer(full.trim(), { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
                const text = withSources(checked.fixedText);
                if (text.startsWith(full.trim()) && text !== full.trim()) send({ type: 'delta', text: text.slice(full.trim().length) });
                send({ type: 'done', text, source: 'workers-ai', model: route.model, tier: route.tier, corrected: text !== withSources(full.trim()), selfcheck: { issues: checked.issues, retried: false }, ...(reasons.length ? { fallbackReasons: reasons } : {}), ...(searchMeta || {}) });
                return;
            }
            if (!reasons.some((r) => r.provider === 'workers-ai')) reasons.push(emptyReason('workers-ai'));
        }
        const rescued = await rescueGemini();
        if (rescued) {
            const checked = checkAnswer(rescued, { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
            const text = withSources(checked.fixedText);
            send({ type: 'done', text, source: 'gemini', model: geminiModelFor(env, { premium: route.tier === 'beast' }), tier: route.tier, rescued: true, selfcheck: { issues: checked.issues, retried: false }, ...(reasons.length ? { fallbackReasons: reasons } : {}), ...(searchMeta || {}) });
            return;
        }
        const external = await tryExternalBrain(env, input).catch(() => null);
        if (external?.text) {
            const checked = checkAnswer(external.text, { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
            const text = withSources(checked.fixedText);
            for (const chunk of chunkText(text)) send({ type: 'delta', text: chunk });
            send({ type: 'done', text, source: external.provider, model: external.model, tier: route.tier, selfcheck: { issues: checked.issues, retried: false }, ...(reasons.length ? { fallbackReasons: reasons } : {}), ...(searchMeta || {}) });
            return;
        }
        // Fallbacks: OpenAI finished text, else demo — chunked live.
        let text = '';
        let source = 'demo';
        if (apiKey) {
            try { text = await callOpenAi(apiKey, buildPrompt(input), 800); source = 'openai'; } catch (err) { reasons.push(classifyBrainError(err, 'openai')); text = ''; }
        }
        if (!text) {
            text = demoGeneration(input);
            if (input.webUnavailable) text += '\n\n(Web search is unavailable right now, so I cannot check current facts.)';
            source = 'demo';
        }
        text = withSources(text);
        for (const chunk of chunkText(text)) {
            send({ type: 'delta', text: chunk });
            await new Promise((r) => setTimeout(r, 18));
        }
        send({ type: 'done', text, source, ...(source === 'demo' ? { warning: fallbackWarning(reasons, 'demo generation'), fallbackReasons: reasons } : {}), ...(searchMeta || {}) });
    });
}


// --- Agent mode -----------------------------------------------------------
// Thoth as a working agent: the model returns a strict JSON plan
// {reply, actions:[{type,args}]} using ONLY allowlisted in-app actions
// (lib/agent.js). The client validates again and executes against the
// seeker's own project state. No delete, no external actions in v1.

function buildAgentPrompt(input, invalidText = '') {
    const ctx = input.agentContext || {};
    const repair = invalidText
        ? `\n\nYour previous answer was not valid JSON in the required shape:\n${invalidText.slice(0, 800)}\nReturn ONLY corrected JSON this time.`
        : '';
    return `You are Thoth acting as a working agent inside the Thoth app.${agentSpecialtyPrompt(agentById(input.agentId)) ? ` ${agentSpecialtyPrompt(agentById(input.agentId))}` : ''} Working principles: ${AGENT_PRINCIPLES} In your reply, claim only the actions in your plan — never claim work is completed that is not in the actions list. The seeker asked you to DO something. Respond with ONLY a JSON object, no prose outside it, in exactly this shape:
{"reply":"one or two warm sentences telling the seeker what you did","actions":[{"type":"...","args":{...}}]}

Allowed action types and args (use ONLY these; never invent others; never delete anything; never email, post, pay, or act outside the app):
- create_project {title,type:"Novel|Memoir|Spiritual book|Course|App idea",premise,style,arc}
- generate_outline {}
- add_chapter {title,summary}
- generate_chapter {chapterTitle,summary}
- add_codex {entries:[{name,category:"Character|Place|Lore|Timeline|Theme|Note",details}]}
- save_note {title,details}
- create_task_plan {title,steps:["...",...]}
- summarize_project {}
- build_alchemist_plan {idea,style,context}
- draft_promo {topic,platform,text} (draft-and-save only; include the drafted text)
- export_manuscript {}
- open_tool {tool:"manuscript|codex|alchemist|meet|pricing|signup|organize"}
- organize_day {text:"only if the seeker pasted email/calendar text in their message; otherwise empty — opens the day organizer"}
- switch_chamber {chamber:"speak|scribe|codex|alchemist|geometer|inventor|herald"}

Plan multi-step work in order (e.g. create_project then add_codex then generate_outline). At most 8 actions. A clear imperative task (create, build, draft, add, write, outline, plan, organize, export, summarize) MUST return at least one action — never ask a clarifying question and never return empty actions for it; decide reasonable defaults. Examples: "Create a book project about X and outline it" -> [create_project, generate_outline]. "Build me a 7-day writing plan" -> [create_task_plan with 7 steps]. "Draft a launch post" -> [draft_promo with full text]. Only if the request truly cannot be done with these actions, return {"reply":"honest explanation of what you cannot do yet and what you can do instead","actions":[]}.

Current project: "${input.title}" (${input.type}). Premise: ${input.premise || '(none yet)'}
Chapters: ${ctx.chapters?.length ? ctx.chapters.join('; ') : '(none)'}
Codex entries: ${ctx.codexNames?.length ? ctx.codexNames.join(', ') : '(none)'}
Has outline: ${ctx.hasOutline ? 'yes' : 'no'}${formatMemoryBlock(buildConversationMemory(input.history, input.message))}

Seeker's task: ${input.message}${repair}`;
}

async function callOpenAi(apiKey, prompt, maxTokens = 900) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
            model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
            temperature: 0.4,
            max_tokens: maxTokens,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT + ' Follow output-format instructions exactly.' },
                { role: 'user', content: prompt }
            ]
        })
    });
    if (!res.ok) throw new Error(`OpenAI ${res.status}`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
}

// --- Multi-step tool loop -------------------------------------------------
// Real agent loop (lib/tool-loop.js): decide one step, execute an
// allowlisted server tool (web search, calculator, the seeker's own
// R2 vault, self-check), feed the observation back, re-plan. Final
// step may carry the usual allowlisted in-app actions for the client.
// Vault tools require the seeker's session (Bearer token, same as
// /api/files) and only ever touch their own hashed prefix; writes are
// new versioned exports — nothing is overwritten or deleted. When no
// live brain is available the deterministic fallbackDecision drives
// the same loop, so search/calc/vault work still gets done honestly.

async function handleToolAgent(request, input) {
    if (await liveRateLimitExceeded(request)) {
        return Response.json({ error: 'Live generation limit reached for this hour. Please try again later.' }, { status: 429 });
    }
    const env = await cfEnv();
    const ai = await workersAiBinding();
    const apiKey = process.env.OPENAI_API_KEY;
    const sources = [];
    const seenSourceUrls = new Set();
    let searchBackend = null;
    const reasons = [];
    let brainSource = '';

    const { token } = sessionTokenFromRequest(request);
    let vaultEmail = null;
    const savedSections=[];
    const outlineTask=detectOutlineTask(input.message);
    let vaultGateChecked = false;
    async function vaultGate() {
        if (!vaultGateChecked) {
            vaultGateChecked = true;
            if (vaultStatus(env).ready && kvBinding(env) && token) {
                vaultEmail = await sessionEmail(kvBinding(env), token, Date.now());
            }
        }
        if (!vaultStatus(env).ready) return { error: 'The vault is not switched on yet — nothing was saved or read.' };
        if (!vaultEmail) return { error: 'Vault tools need the seeker signed in. Ask them to sign in (Join Thoth / account) and retry; do not claim any file was read or saved.' };
        return { email: vaultEmail, bucket: env.THOTH_VAULT };
    }

    async function execute(tool, args) {
        if (tool === 'web_search') {
            const { results, backend } = await webSearch(args.query, env);
            searchBackend = backend;
            for (const r of results) {
                if (!seenSourceUrls.has(r.url)) { seenSourceUrls.add(r.url); sources.push(r); }
            }
            if (!results.length) return { ok: false, text: 'Web search unavailable or no relevant results. Say so plainly; do not invent current facts.' };
            return { ok: true, text: `Search backend: ${backend}. Sources:\n${sourcesBlock(results)}` };
        }
        if (tool === 'calculator') {
            const exact = runTool(args.expression) || runTool(`calculate ${args.expression}`);
            if (exact) return { ok: true, text: exact.text };
            const value = calc(args.expression.replace(/[$,]/g, ''));
            if (value !== null) return { ok: true, text: `${args.expression} = ${value}.` };
            return { ok: false, text: `Could not calculate "${args.expression}" exactly. Rephrase as a plain expression like 123*456+789 or 20% of 85.` };
        }
        if (tool === 'vault_list') {
            const gate = await vaultGate();
            if (gate.error) return { ok: false, text: gate.error };
            const r = await listFiles(gate.bucket, gate.email, { limit: 50 });
            const files = r.json.files || [];
            if (!files.length) return { ok: true, text: 'Vault is empty — no files saved yet.' };
            return { ok: true, text: `Vault files (${files.length}):\n${files.map((f) => `- ${f.name} (${f.kind}, ${f.size} bytes) key=${f.key}`).join('\n')}` };
        }
        if (tool === 'vault_read') {
            const gate = await vaultGate();
            if (gate.error) return { ok: false, text: gate.error };
            let key = args.key || '';
            if (!key) {
                const r = await listFiles(gate.bucket, gate.email, { limit: 100 });
                const files = r.json.files || [];
                const wanted = String(args.name || '').toLowerCase();
                const match = files.find((f) => f.name.toLowerCase() === wanted)
                    || files.find((f) => f.name.toLowerCase().includes(wanted));
                if (!match) return { ok: false, text: `No vault file matching "${args.name}". Files present: ${files.map((f) => f.name).join(', ') || '(none)'}.` };
                key = match.key;
            }
            if (!/\.(md|txt|csv|json|ics)$/i.test(key)) {
                return { ok: false, text: 'That vault file is not a readable text file (md/txt/csv/json/ics only). It can still be downloaded from My Vault.' };
            }
            const r = await getFile(gate.bucket, gate.email, key);
            if (!r.object) return { ok: false, text: 'File not found in your vault.' };
            const text = typeof r.object.text === 'function'
                ? await r.object.text()
                : new TextDecoder().decode(await r.object.arrayBuffer());
            return { ok: true, text: `File "${r.file.name}":\n${String(text).slice(0, 8000)}` };
        }
        if (tool === 'vault_write') {
            const gate = await vaultGate();
            if (gate.error) return { ok: false, text: gate.error };
            const r = await putVersionedExport(gate.bucket, gate.email, { name: args.name, content: args.content });
            if (!r.json.ok) return { ok: false, text: r.json.error || 'Vault save failed.' };
            return { ok: true, text: `Saved "${r.json.file.name}" to the vault as a new version (${r.json.file.size} bytes, version ${r.json.file.version}).` };
        }
        if (tool === 'fetch_page') {
            let url=args.url;
            for(let hop=0;hop<3;hop++){
              const v=validateFetchUrl(url); if(!v.ok) return {ok:false,text:`fetch_page blocked: ${v.error}`};
              const cacheKv=kvBinding(env); const cacheKey=`fetchcache:${v.url}`;
              if(cacheKv){const hit=await cacheKv.get(cacheKey); if(hit) return {ok:true,text:`Page ${v.url} (cached):\n${hit.slice(0,8000)}`};}
              let res; try{res=await fetch(v.url,{redirect:'manual',headers:{'user-agent':'ThothAgent/1.0'},signal:AbortSignal.timeout(8000)});}catch(e){return{ok:false,text:`fetch_page failed: ${String(e?.message||e).slice(0,200)}`};}
              if([301,302,303,307,308].includes(res.status)){const loc=res.headers.get('location'); if(!loc) return{ok:false,text:'Redirect without location.'}; url=new URL(loc,v.url).toString(); continue;}
              if(!res.ok) return {ok:false,text:`fetch_page HTTP ${res.status} for ${v.url}`};
              const ct=res.headers.get('content-type')||''; if(!/text\/|application\/(json|xml)/.test(ct)) return{ok:false,text:`fetch_page blocked content-type ${ct}`};
              const raw=(await res.text()).slice(0,300000); const text=extractPageText(raw,8000);
              if(cacheKv&&text) {try{await cacheKv.put(cacheKey,text,{expirationTtl:3600});}catch{}}
              if(!seenSourceUrls.has(v.url)){seenSourceUrls.add(v.url);sources.push({title:v.host,url:v.url,snippet:text.slice(0,200)});}
              return {ok:true,text:`Page ${v.url}:\n${text}`};
            }
            return {ok:false,text:'fetch_page: too many redirects.'};
        }
        if (tool === 'save_outline_section') {
            const gate=await vaultGate(); const kv=kvBinding(env);
            if(!kv||!vaultEmail) return {ok:false,text:'save_outline_section needs the seeker signed in so the outline is saved to their own store. Do not claim it was saved; include the section in your final summary and ask them to sign in to save.'};
            const rec=await saveOutlineSection(kv,vaultEmail,args);
            let vaultNote='';
            if(!gate.error){const r=await putVersionedExport(gate.bucket,gate.email,{name:`outline-${slugify(args.book)}-${slugify(args.title)}.md`,content:`# ${args.title}\n\n${args.content}`}); if(r.json.ok) vaultNote=` Also saved to vault as ${r.json.file.name}.`;}
            savedSections.push({book:args.book,title:args.title,content:args.content});
            return {ok:true,text:`Saved outline section "${args.title}" for "${args.book}" (${rec.content.length} chars).${vaultNote}`};
        }
        if (tool === 'get_outline') {
            const kv=kvBinding(env); await vaultGate();
            if(!kv||!vaultEmail) return {ok:false,text:'get_outline needs the seeker signed in.'};
            const sections=await getOutline(kv,vaultEmail,args.book);
            return {ok:true,text:sections.length?`Saved outline for "${args.book}" (${sections.length}):\n${sections.map((x,i)=>`${i+1}. ${x.title}`).join('\n')}`:`No saved outline sections yet for "${args.book}".`};
        }
        if (tool === 'self_check') {
            const checked = checkAnswer(args.text, { mode: 'speak', sourceCount: sources.length, message: input.message });
            return {
                ok: checked.ok,
                text: checked.ok
                    ? 'Self-check passed: no issues found.'
                    : `Self-check issues: ${checked.issues.join(', ')}. ${checked.fixedText !== args.text ? `Cleaned text: ${checked.fixedText.slice(0, 1000)}` : 'Fix these before finishing.'}`
            };
        }
        return { ok: false, text: `Tool "${tool}" is not available.` };
    }

    const ctx = input.agentContext || {};
    const context = [
        `Current project: "${input.title}" (${input.type}). Premise: ${input.premise || '(none yet)'}.`,
        `Chapters: ${ctx.chapters?.length ? ctx.chapters.join('; ') : '(none)'}. Codex: ${ctx.codexNames?.length ? ctx.codexNames.join(', ') : '(none)'}.`,
        formatMemoryBlock(buildConversationMemory(input.history, input.message)),
        outlineTask?OUTLINE_SYSTEM_PROMPT:'',
        agentSpecialtyPrompt(agentById(input.agentId))
    ].filter(Boolean).join('\n');

    async function decide({ history, step, maxSteps }) {
        const prompt = buildToolLoopPrompt({ task: input.message, context, history, step, maxSteps, allowedTools: routeForAgent(input.agentId, input.message)?.tools || null });
        let text = '';
        if (ai) {
            try { text = await runWorkersAi(ai, { ...input, mode: 'agent' }, prompt); if (text) brainSource = 'workers-ai'; }
            catch (err) { reasons.push(classifyBrainError(err, 'workers-ai')); }
        }
        if (!text && geminiKey(env)) {
            try { text = await callGemini(env, prompt, 1200); if (text) brainSource = 'gemini'; }
            catch (err) { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); }
        }
        if (!text && apiKey) {
            try { text = await callOpenAi(apiKey, prompt, 1200); if (text) brainSource = 'openai'; }
            catch (err) { reasons.push(classifyBrainError(err, 'openai')); }
        }
        if (text) return text;
        // No live brain this step: deterministic driver, same loop.
        brainSource = brainSource || 'tool-fallback';
        return fallbackDecision(input.message, history, routeForAgent(input.agentId, input.message)?.tools || null);
    }

    const result = await runToolLoop({
        task: input.message,
        decide,
        execute,
        checkFinal: (reply) => checkAnswer(reply, { mode: 'speak', sourceCount: sources.length, message: input.message }),
        maxSteps: outlineTask?MAX_OUTLINE_STEPS:MAX_TOOL_STEPS,
        allowedTools: routeForAgent(input.agentId, input.message)?.tools || null
    });

    let reply = result.reply;
    let actions = result.actions || [];
    if (!reply) {
        // Step budget / unusable decisions: honest synthesis from the
        // trace, or the keyword in-app planner — never a fake success.
        const keyword = demoAgentPlan(input.message, { title: input.title });
        if (keyword?.actions?.length && !result.trace.length) {
            reply = keyword.reply; actions = keyword.actions;
        } else if (result.trace.length) {
            reply = `I worked ${result.trace.length} tool step${result.trace.length === 1 ? '' : 's'} but did not finish cleanly (${result.stoppedReason}). What the tools returned:\n${result.trace.map((t) => `${t.ok ? '✅' : '⚠️'} ${t.tool}: ${t.summary}`).join('\n')}`;
        } else {
            reply = 'I could not turn that into tool work I can do yet. I can search the web, calculate exactly, plan your day/money/work, draft messages, and — when you are signed in — read and save files in your vault.';
        }
    }
    if(savedSections.length && !actions.length){
      actions=[{type:'create_project',args:{title:savedSections[0].book,type:/memoir|testimony/i.test(input.message)?'Memoir':'Novel',premise:input.message.slice(0,800),style:'',arc:''}},
        ...savedSections.slice(0,7).map(x=>({type:'add_chapter',args:{title:x.title,summary:x.content.slice(0,600)}}))];
    }
    const plan = sanitizePlan({ reply, actions }) || { reply, actions: [] };
    return Response.json({
        text: plan.reply,
        plan,
        source: brainSource || 'tool-fallback',
        toolTrace: result.trace,
        toolSteps: result.steps,
        stoppedReason: result.stoppedReason,
        ...(result.selfcheck ? { selfcheck: result.selfcheck } : {}),
        ...(sources.length ? { searched: true, backend: searchBackend, sources } : {}),
        ...(routeForAgent(input.agentId, input.message) ? { agent: routeForAgent(input.agentId, input.message) } : {}),
        ...(reasons.length ? { fallbackReasons: reasons } : {})
    });
}

async function handleAgent(request, input) {
    // Multi-step tool loop for search/vault/calc tasks; the proven
    // one-shot planner below still handles plain in-app tasks fast.
    const specialtyRoute = routeForAgent(input.agentId, input.message);
    if (input.mode === 'tool_agent' || detectToolTask(input.message) || detectOutlineTask(input.message) || specialtyRoute?.search) {
        return handleToolAgent(request, input);
    }
    const apiKey = process.env.OPENAI_API_KEY;
    const ai = await workersAiBinding();
    const fallback = (source, warning, reasons) => {
        const plan = demoAgentPlan(input.message, { title: input.title }) || {
            reply: 'I can do a lot inside the app — plan your day and week, build money/work plans, draft messages and promo copy, create projects, outline, write chapters, and export. Tell me the job and I will get it done. I cannot delete anything, send, post, or pay outside the app yet — those stay drafts for you.',
            actions: []
        };
        return Response.json({ text: plan.reply, plan, source, ...(warning ? { warning } : {}), ...(reasons?.length ? { fallbackReasons: reasons } : {}) });
    };
    const env0 = await cfEnv();
    if (!ai && !apiKey && !geminiKey(env0)) return fallback('demo-agent', fallbackWarning([], 'the built-in agent'));
    if (await liveRateLimitExceeded(request)) {
        return Response.json({ error: 'Live generation limit reached for this hour. Please try again later.' }, { status: 429 });
    }
    let invalidText = '';
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const prompt = buildAgentPrompt(input, invalidText);
            let text = '';
            let source = '';
            const reasons = [];
            const env = await cfEnv();
            if (geminiKey(env) && !ai) {
                try { text = await callGemini(env, prompt, 1600, 'low', 25000, true); source = 'gemini'; if (!text) reasons.push(emptyReason('gemini')); } catch (err) { { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); } }
            }
            if (!text && ai) {
                try { text = await runWorkersAi(ai, input, prompt); source = 'workers-ai'; if (!text) reasons.push(emptyReason('workers-ai')); } catch (err) { reasons.push(classifyBrainError(err, 'workers-ai')); }
            }
            if (!text && apiKey) {
                try { text = await callOpenAi(apiKey, prompt); source = 'openai'; } catch (err) { reasons.push(classifyBrainError(err, 'openai')); }
            }
            if (!text) return fallback('demo-agent', fallbackWarning(reasons, 'the built-in agent'), reasons);
            const plan = parseAgentPlan(text);
            // Regression guard: a clear imperative task must never return
            // empty actions / a clarifying question. If the brain's plan
            // has no usable actions but the keyword planner understands
            // the task, use the keyword plan instead.
            if (plan && plan.actions.length) return Response.json({ text: plan.reply, plan, source, ...(reasons.length ? { fallbackReasons: reasons } : {}) });
            const keyword = demoAgentPlan(input.message, { title: input.title });
            if (keyword && keyword.actions.length) return Response.json({ text: keyword.reply, plan: keyword, source: 'keyword-agent' });
            if (plan) return Response.json({ text: plan.reply, plan, source });
            invalidText = text; // retry once with a repair prompt
        } catch {
            return fallback('demo-agent', 'Thoth\'s live brain is resting; used the built-in agent instead.');
        }
    }
    return fallback('demo-agent', 'The live plan was not usable; used the built-in agent instead.');
}


// --- Day organizer --------------------------------------------------------
// Stage 1: the seeker pastes/imports their own emails or calendar notes.
// Privacy: dayText is processed in-memory for this request only — it is
// never stored, logged, or written anywhere server-side. No passwords,
// ever; account connection (Stage 2) will use official OAuth only.
function buildDayPrompt(input, invalidText = '') {
    const repair = invalidText
        ? `\n\nYour previous answer was not valid JSON in the required shape:\n${invalidText.slice(0, 800)}\nReturn ONLY corrected JSON this time.`
        : '';
    return `You are Thoth, the seeker's everyday agent, organizing their day from emails/calendar notes they pasted. Respond with ONLY a JSON object, no prose outside it, in exactly this shape:
{"summary":"two warm, plain sentences: the shape of the day and where to start","priorities":["top 3-5 things, most important first"],"schedule":[{"time":"9:00 AM","item":"what happens"}],"repliesOwed":[{"who":"person","about":"what they need"}],"deadlines":[{"when":"Friday","what":"what is due"}],"actions":["concrete next actions"]}

Rules: use ONLY facts in the pasted text; never invent meetings, people, times, or deadlines. Empty arrays are fine. Sort schedule by time. Merge duplicates. Flag anything urgent in priorities. Output contract: the six keys above EXACTLY (summary, priorities, schedule, repliesOwed, deadlines, actions) — no renamed keys, no extra keys, no Markdown, no code fences, no commentary before or after. priorities and actions are arrays of plain strings. schedule items are {"time":"9:00 AM","item":"..."}; repliesOwed items {"who":"...","about":"..."}; deadlines items {"when":"...","what":"..."}. Keep every string under 140 characters.

Pasted emails / calendar notes:
"""
${input.dayText}
"""${repair}`;
}

async function handleOrganizeDay(request, input) {
    // Raw .ics pasted straight in: convert to readable notes first so
    // neither the brain nor the built-in organizer sees calendar code.
    // (The import button already converts client-side in local time;
    // this server pass is UTC and only a safety net.)
    if (input.dayText && isIcsText(input.dayText)) {
        const notes = icsToDayNotes(input.dayText, { timeZone: 'UTC' });
        if (notes) input = { ...input, dayText: notes };
    }
    if (!input.dayText || input.dayText.length < 20) {
        return Response.json({ error: 'Paste a little more of your emails or calendar notes so Thoth can organize your day.' }, { status: 400 });
    }
    const fallback = (source, warning, reasons) => {
        const dayPlan = demoDayPlan(input.dayText);
        return Response.json({ text: formatDayPlan(dayPlan), dayPlan, source, ...(warning ? { warning } : {}), ...(reasons?.length ? { fallbackReasons: reasons } : {}) });
    };
    const apiKey = process.env.OPENAI_API_KEY;
    const ai = await workersAiBinding();
    const env0 = await cfEnv();
    if (!ai && !apiKey && !geminiKey(env0)) return fallback('demo-day', fallbackWarning([], 'the built-in organizer'));
    if (await liveRateLimitExceeded(request)) {
        return Response.json({ error: 'Live generation limit reached for this hour. Please try again later.' }, { status: 429 });
    }
    let invalidText = '';
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const prompt = buildDayPrompt(input, invalidText);
            let text = '';
            let source = '';
            const reasons = [];
            const env = await cfEnv();
            if (geminiKey(env) && !ai) {
                try { text = await callGemini(env, prompt, 1600, 'low', 25000, true); source = 'gemini'; if (!text) reasons.push(emptyReason('gemini')); } catch (err) { { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); } }
            }
            if (!text && ai) {
                try { text = await runWorkersAi(ai, input, prompt); source = 'workers-ai'; if (!text) reasons.push(emptyReason('workers-ai')); } catch (err) { reasons.push(classifyBrainError(err, 'workers-ai')); }
            }
            if (!text && apiKey) {
                try { text = await callOpenAi(apiKey, prompt, 1200); source = 'openai'; } catch (err) { reasons.push(classifyBrainError(err, 'openai')); }
            }
            if (!text) return fallback('demo-day', fallbackWarning(reasons, 'the built-in organizer'), reasons);
            const dayPlan = parseDayPlan(text);
            if (dayPlan) return Response.json({ text: formatDayPlan(dayPlan), dayPlan, source });
            invalidText = text;
        } catch {
            return fallback('demo-day', 'Thoth\'s live brain is resting; used the built-in organizer instead.');
        }
    }
    return fallback('demo-day', 'The live plan was not usable; used the built-in organizer instead.');
}

export async function POST(request) {
    if (!csrfOk(request, sessionTokenFromRequest(request).via)) {
        return Response.json({ error: 'That request could not be verified. Please reload Thoth and try again.' }, { status: 403 });
    }
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const mode = clean(body?.mode);
    if (!MODES.has(mode)) {
        return Response.json({ error: "mode must be 'outline', 'chapter', 'alchemist', 'speak', 'agent', 'tool_agent', or 'organize_day'." }, { status: 400 });
    }

    const input = {
        mode,
        title: clean(body?.title, 'Untitled') || 'Untitled',
        type: clean(body?.type, 'Novel'),
        premise: clean(body?.premise),
        style: clean(body?.style),
        arc: clean(body?.arc),
        summary: clean(body?.summary),
        previous: clean(body?.previous),
        idea: clean(body?.idea),
        context: clean(body?.context),
        message: clean(body?.message),
        dayText: typeof body?.dayText === 'string' ? body.dayText.trim().slice(0, 12000) : '',
        agentId: agentById(clean(body?.agentId))?.id || '',
        chamber: CHAMBERS[clean(body?.chamber)] ? clean(body?.chamber) : (agentById(clean(body?.agentId))?.chamber || 'speak'),
        history: sanitizeHistory(body?.history),
        seeker: {
            name: clean(body?.seeker?.name).slice(0, 60),
            plan: ['seeker', 'scribe', 'polymath'].includes(clean(body?.seeker?.plan)) ? clean(body?.seeker?.plan) : ''
        },
        projectSummary: clean(body?.projectSummary).slice(0, 400),
        codex: codexLines(body?.codex, clean(body?.message)),
        agentContext: {
            chapters: Array.isArray(body?.agentContext?.chapters) ? body.agentContext.chapters.slice(0, 20).map((c) => clean(c).slice(0, 160)).filter(Boolean) : [],
            codexNames: Array.isArray(body?.agentContext?.codexNames) ? body.agentContext.codexNames.slice(0, 40).map((c) => clean(c).slice(0, 120)).filter(Boolean) : [],
            hasOutline: body?.agentContext?.hasOutline === true
        },
        webResults: [],
        webUnavailable: false
    };

    if (mode === 'agent' || mode === 'tool_agent') return handleAgent(request, input);
    if (mode === 'organize_day') return handleOrganizeDay(request, input);

    // Deterministic tools: exact math/conversion/date answers, no Neurons.
    if (mode === 'speak') {
        const tool = runTool(input.message);
        if (tool) {
            if (body?.stream === true) {
                return sseStream(async (send) => {
                    send({ type: 'meta', tool: tool.tool });
                    send({ type: 'delta', text: tool.text });
                    send({ type: 'done', text: tool.text, source: 'tool', tool: tool.tool });
                });
            }
            return Response.json({ text: tool.text, source: 'tool', tool: tool.tool });
        }
    }

    // v2 answer cache: identical general question, instant, zero quota.
    if (mode === 'speak' && !input.history?.length && body?.search !== true) {
        const hit = cacheGet(input.message, input.agentId);
        if (hit) return Response.json({ text: hit, source: 'cache' });
    }
    // Web search for speak mode when the question needs current facts or
    // the seeker toggled "Search the web" on.
    let searchMeta = null;
    if (mode === 'speak' && needsWebSearch(input.message, body?.search === true || routeForAgent(input.agentId, input.message)?.search === true)) {
        const { results, backend } = await webSearch(input.message.slice(0, 200), await cfEnv());
        input.webResults = results;
        input.webUnavailable = results.length === 0;
        searchMeta = { searched: true, backend, sources: results };
    }
    const withSources = (text) =>
        input.webResults.length
            ? `${text}\n\nSources:\n${input.webResults.map((r, i) => `[${i + 1}] ${r.title} — ${r.url}`).join('\n')}`
            : text;
    const agentMeta = routeForAgent(input.agentId, input.message);
    const respond = (payload) => {
        if (mode === 'speak' && payload?.text && payload.source && payload.source !== 'demo' && !input.webResults.length && !input.history?.length) cacheSet(input.message, payload.text, input.agentId);
        return Response.json({ ...payload, ...(searchMeta || {}), ...(agentMeta ? { agent: agentMeta } : {}) });
    };

    if (body?.stream === true && mode === 'speak') {
        const aiCheck = await workersAiBinding();
        if ((aiCheck || process.env.OPENAI_API_KEY) && await liveRateLimitExceeded(request)) {
            return Response.json({ error: 'Live generation limit reached for this hour. Please try again later.' }, { status: 429 });
        }
        return streamSpeak(input, searchMeta, withSources);
    }

    const apiKey = process.env.OPENAI_API_KEY;
    const ai = await workersAiBinding();
    const envEarly = await cfEnv();
    if (!ai && !apiKey && !geminiKey(envEarly) && !externalBrainsConfigured(envEarly).length) {
        const demo = demoGeneration(input);
        return respond({
            text: withSources(input.webUnavailable ? `${demo}\n\n(Web search is unavailable right now, so I cannot check current facts.)` : demo),
            source: 'demo',
            warning: fallbackWarning([], 'demo generation')
        });
    }

    if (await liveRateLimitExceeded(request)) {
        return Response.json(
            { error: 'Live generation limit reached for this hour. Please try again later.' },
            { status: 429 }
        );
    }

    const env = envEarly;
    const reasons = [];
    let geminiTried = false;
    if (mode === 'speak') {
        try {
            const ens = await runEnsembleBrains(ai, env, input, pickRoute(input, env));
            if (ens?.text) {
                const checked = checkAnswer(ens.text, { mode: 'speak', sourceCount: input.webResults?.length || 0, message: input.message || '' });
                return respond({ text: withSources(checked.fixedText), source: 'ensemble', ensemble: { brains: ens.brains, answered: ens.answers.map((a) => a.id), failed: ens.failed, agreement: ens.agreement, synthesized: ens.synthesized, reason: ens.reason }, selfcheck: { issues: checked.issues, retried: false } });
            }
        } catch { /* fall through single brain */ }
    }
    if (geminiKey(env) && geminiFirst(input, pickRoute(input, env))) {
        geminiTried = true;
        try {
            const route = pickRoute(input, env);
            const text = await callGemini(env, buildPrompt(input), route.maxTokens, route.reasoningEffort);
            if (text) {
                const checked = await selfChecked(input, text, (fix) => callGemini(env, buildPrompt(input) + fix, route.maxTokens, route.reasoningEffort));
                return respond({ text: withSources(checked.text), source: 'gemini', selfcheck: checked.selfcheck });
            }
            reasons.push(emptyReason('gemini'));
        } catch (err) { { const r = classifyBrainError(err, 'gemini'); noteGeminiFailure(r); reasons.push(r); } }
    }
    if (ai) {
        try {
            const text = await runWorkersAi(ai, input);
            if (text) {
                const checked = await selfChecked(input, text, (fix) => runWorkersAi(ai, input, buildPrompt(input) + fix));
                return respond({ text: withSources(checked.text), source: 'workers-ai', selfcheck: checked.selfcheck, ...(reasons.length ? { fallbackReasons: reasons } : {}) });
            }
            reasons.push(emptyReason('workers-ai'));
            if (!apiKey && !geminiTried && geminiKey(env) && !geminiInCooldown()) {
                try { const text = await callGemini(env, buildPrompt(input), 800, 'low', 45000); if (text) return respond({ text: withSources(text), source: 'gemini', rescued: true, fallbackReasons: reasons }); } catch (err) { reasons.push(classifyBrainError(err, 'gemini')); }
            }
            if (!apiKey) {
                const external = await tryExternalBrain(env, input).catch(() => null);
                if (external?.text) {
                    const checked = checkAnswer(external.text, { mode: input.mode, sourceCount: input.webResults?.length || 0, message: input.message || '' });
                    return respond({ text: withSources(checked.fixedText), source: external.provider, model: external.model, selfcheck: { issues: checked.issues, retried: false }, fallbackReasons: reasons });
                }
                return respond({
                    text: withSources(demoGeneration(input)),
                    source: 'demo',
                    warning: fallbackWarning(reasons, 'demo generation'),
                    fallbackReasons: reasons
                });
            }
        } catch (err) {
            { const r = classifyBrainError(err, 'workers-ai'); noteWorkersFailure(r); reasons.push(r); }
            if (!apiKey && !geminiTried && geminiKey(env) && !geminiInCooldown()) {
                try { const text = await callGemini(env, buildPrompt(input), 800, 'low', 45000); if (text) return respond({ text: withSources(text), source: 'gemini', rescued: true, fallbackReasons: reasons }); } catch (e2) { reasons.push(classifyBrainError(e2, 'gemini')); }
            }
            if (!apiKey) {
                const external = await tryExternalBrain(env, input).catch(() => null);
                if (external?.text) {
                    const checked = checkAnswer(external.text, { mode: input.mode, sourceCount: input.webResults?.length || 0, message: input.message || '' });
                    return respond({ text: withSources(checked.fixedText), source: external.provider, model: external.model, selfcheck: { issues: checked.issues, retried: false }, fallbackReasons: reasons });
                }
                return respond({
                    text: withSources(demoGeneration(input)),
                    source: 'demo',
                    warning: fallbackWarning(reasons, 'demo generation'),
                    fallbackReasons: reasons
                });
            }
            // fall through to OpenAI below
        }
    }

    const externalFinal = await tryExternalBrain(env, input).catch(() => null);
    if (externalFinal?.text) {
        const checked = checkAnswer(externalFinal.text, { mode: input.mode, sourceCount: input.webResults?.length || 0, message: input.message || '' });
        return respond({ text: withSources(checked.fixedText), source: externalFinal.provider, model: externalFinal.model, selfcheck: { issues: checked.issues, retried: false }, ...(reasons.length ? { fallbackReasons: reasons } : {}) });
    }
    if (!apiKey) {
        return respond({ text: withSources(demoGeneration(input)), source: 'demo', warning: fallbackWarning(reasons, 'demo generation'), fallbackReasons: reasons });
    }
    try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
                temperature: 0.8,
                max_tokens: 1400,
                messages: [
                    {
                        role: 'system',
                        content:
                            SYSTEM_PROMPT
                    },
                    { role: 'user', content: buildPrompt(input) }
                ]
            })
        });
        if (!res.ok) {
            return respond({
                text: withSources(demoGeneration(input)),
                source: 'demo',
                warning: `OpenAI request failed (${res.status}); showing demo generation instead.`
            });
        }
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (!text) {
            return respond({
                text: withSources(demoGeneration(input)),
                source: 'demo',
                warning: 'OpenAI returned no text; showing demo generation instead.'
            });
        }
        return respond({ text: withSources(text), source: 'openai' });
    } catch {
        return respond({
            text: withSources(demoGeneration(input)),
            source: 'demo',
            warning: 'Could not reach OpenAI; showing demo generation instead.'
        });
    }
}

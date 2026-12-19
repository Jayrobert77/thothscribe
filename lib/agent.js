// Thoth agent mode: shared plan schema, validation, intent detection and
// the keyword fallback planner. Used by /api/generate (server) and the
// chat client, which is the only place actions actually execute —
// against the seeker's own project state in their browser.
//
// Safety (v1): a strict allowlist of in-app actions only. No delete, no
// emailing/posting/paying or any other external action. Promo copy is
// draft-and-save only.

export const AGENT_ACTIONS = new Set([
    'create_project',
    'generate_outline',
    'add_chapter',
    'generate_chapter',
    'add_codex',
    'save_note',
    'create_task_plan',
    'summarize_project',
    'build_alchemist_plan',
    'draft_promo',
    'export_manuscript',
    'open_tool',
    'switch_chamber',
    'organize_day'
]);

export const AGENT_CHIPS = [
    '🤖 Create a book project about a keeper of forgotten wisdom and outline it',
    '🤖 Build me a 7-day writing plan',
    '🤖 Add my main character to the Codex',
    '🤖 Write chapter 1 of my project',
    '🤖 Draft a launch post for Thoth',
    '📅 Organize my day from my email',
    '🤖 Research the latest on sacred geometry and save a summary to my vault'
];

const PROJECT_TYPES = ['Novel', 'Memoir', 'Spiritual book', 'Course', 'App idea'];
const CODEX_CATEGORIES = ['Character', 'Place', 'Lore', 'Timeline', 'Theme', 'Note'];
const TOOLS = ['manuscript', 'codex', 'alchemist', 'meet', 'pricing', 'signup', 'organize'];
const CHAMBER_KEYS = ['speak', 'scribe', 'codex', 'alchemist', 'geometer', 'inventor', 'herald'];

function str(value, max = 600) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function strList(value, maxItems = 14, maxLen = 220) {
    if (!Array.isArray(value)) return [];
    return value.map((v) => str(v, maxLen)).filter(Boolean).slice(0, maxItems);
}

// Validate + sanitize one action. Returns null for anything not on the
// allowlist or missing its essential args.
export function sanitizeAction(raw) {
    const type = str(raw?.type, 40);
    if (!AGENT_ACTIONS.has(type)) return null;
    const a = raw?.args && typeof raw.args === 'object' ? raw.args : {};
    switch (type) {
        case 'create_project': {
            const title = str(a.title, 140);
            if (!title) return null;
            return { type, args: { title, type: PROJECT_TYPES.includes(a.type) ? a.type : 'Novel', premise: str(a.premise, 800), style: str(a.style, 300), arc: str(a.arc, 300) } };
        }
        case 'add_chapter': {
            const title = str(a.title, 160);
            if (!title) return null;
            return { type, args: { title, summary: str(a.summary, 600) } };
        }
        case 'generate_chapter':
            return { type, args: { chapterTitle: str(a.chapterTitle, 160), summary: str(a.summary, 600) } };
        case 'add_codex': {
            const rawEntries = Array.isArray(a.entries) ? a.entries : [a];
            const entries = rawEntries.slice(0, 6).map((e) => ({
                name: str(e?.name, 120),
                category: CODEX_CATEGORIES.includes(e?.category) ? e.category : 'Note',
                details: str(e?.details, 800)
            })).filter((e) => e.name);
            if (!entries.length) return null;
            return { type, args: { entries } };
        }
        case 'save_note': {
            const title = str(a.title, 140);
            const details = str(a.details || a.text, 1200);
            if (!title && !details) return null;
            return { type, args: { title: title || 'Note from Thoth', details } };
        }
        case 'create_task_plan': {
            const steps = strList(a.steps);
            if (!steps.length) return null;
            return { type, args: { title: str(a.title, 140) || 'Task plan', steps } };
        }
        case 'build_alchemist_plan':
            return { type, args: { idea: str(a.idea, 800), style: str(a.style, 300), context: str(a.context, 600) } };
        case 'draft_promo':
            return { type, args: { topic: str(a.topic, 300), platform: str(a.platform, 60), text: str(a.text, 1200) } };
        case 'organize_day':
            // Opens the day organizer; text only if the seeker pasted it.
            return { type, args: { text: str(a.text, 8000) } };
        case 'open_tool':
            return TOOLS.includes(a.tool) ? { type, args: { tool: a.tool } } : null;
        case 'switch_chamber':
            return CHAMBER_KEYS.includes(a.chamber) ? { type, args: { chamber: a.chamber } } : null;
        default:
            // generate_outline, summarize_project, export_manuscript
            return { type, args: {} };
    }
}

export function sanitizePlan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const actions = (Array.isArray(raw.actions) ? raw.actions : [])
        .slice(0, 8)
        .map(sanitizeAction)
        .filter(Boolean);
    const reply = str(raw.reply, 1200);
    if (!reply && !actions.length) return null;
    return { reply: reply || 'Working on it, Seeker.', actions };
}

// Extract a JSON plan from model text (bare JSON, fenced, or embedded).
export function parseAgentPlan(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const candidates = [];
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.push(fenced[1]);
    candidates.push(text);
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
    for (const candidate of candidates) {
        try {
            const plan = sanitizePlan(JSON.parse(candidate.trim()));
            if (plan) return plan;
        } catch { /* try next candidate */ }
    }
    return null;
}

const ACTION_INTENT = /\b(create|make|build|write|draft|generate|add|save|export|download|summari[sz]e|plan|outline|open|switch|set up|start|prepare|organi[sz]e)\b/i;
const ACTION_OBJECT = /\b(project|book|novel|memoir|course|app|outline|chapter|codex|character|note|plan|task|post|promo|launch|manuscript|export|scaffold|chamber|manuscript studio|alchemist)\b/i;

export function detectAgentIntent(message) {
    const text = (message || '').trim();
    if (!text) return false;
    if (/^🤖/.test(text)) return true;
    if (/organi[sz]e my day/i.test(text)) return true;
    // Multi-step tool tasks (server tool loop): search/vault/calc work.
    if (/\b(search|research|look ?up)\b[^.]*\b(save|vault|summary|summari[sz]e|calculate)\b/i.test(text)) return true;
    if (/\b(save|read|list|show)\b[^.]*\bvault\b|\bvault\b[^.]*\b(save|read|list)\b/i.test(text)) return true;
    return ACTION_INTENT.test(text) && ACTION_OBJECT.test(text);
}

function titleCase(s) {
    return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1));
}

// Keyword fallback planner: used when the live brain is unavailable
// (demo mode / Neurons exhausted) or returns unusable JSON, so common
// commands still get done.
export function demoAgentPlan(message, project = {}) {
    const raw = (message || '').replace(/^🤖\s*/, '').trim();
    const text = raw.toLowerCase();
    const projectTitle = project.title || 'your project';
    const actions = [];
    let reply = '';

    const aboutMatch = raw.match(/\babout\s+(.+?)(?:\s+and\s+(?:outline|write|add|generate)\b|[.!?]*$)/i);
    const wantsCreate = /\b(create|make|start|set up|new)\b/.test(text) && /\b(project|book|novel|memoir|course|app)\b/.test(text);
    const wantsOutline = /\boutline\b/.test(text);
    const wantsChapter = /\b(write|draft|generate)\b/.test(text) && /\bchapter\b/.test(text);
    const wantsCodex = /\b(add|save|record)\b/.test(text) && /\b(codex|character|place|lore)\b/.test(text);
    const wantsPlan = /\b(plan|tasks?|schedule|routine)\b/.test(text) && /\b(build|make|create|give|write|plan)\b/.test(text);
    const wantsPromo = /\b(draft|write|create)\b/.test(text) && /\b(post|promo|launch|pitch|caption)\b/.test(text);
    const wantsExport = /\b(export|download)\b/.test(text);
    const wantsSummary = /\bsummari[sz]e\b/.test(text);
    const wantsAlchemist = /\b(alchemist|scaffold|build plan|app plan)\b/.test(text);
    const wantsNote = /\b(save|add)\b/.test(text) && /\bnote\b/.test(text);

    if (/organi[sz]e my day/i.test(text)) {
        actions.push({ type: 'organize_day', args: { text: '' } });
        reply = 'Opening your day organizer, Seeker — paste your emails or calendar notes (or try the sample inbox) and I will build your priorities, timeline, replies owed, deadlines, and action items. Your pasted text is processed only to build the plan, never stored on the server, and I will never ask for your password.';
    } else if (wantsCreate) {
        const topic = aboutMatch ? aboutMatch[1].replace(/[.!?]+$/, '').trim() : '';
        const type = /\bapp\b/.test(text) ? 'App idea' : /\bmemoir\b/.test(text) ? 'Memoir' : /\bcourse\b/.test(text) ? 'Course' : /\bspiritual\b/.test(text) ? 'Spiritual book' : 'Novel';
        const title = topic ? titleCase(topic.replace(/^(a|an|the)\s+/i, '').slice(0, 60)) : 'Untitled project';
        actions.push({ type: 'create_project', args: { title, type, premise: topic || raw, style: '', arc: '' } });
        reply = `Done — I created “${title}” and made it your active project.`;
        if (wantsOutline) {
            actions.push({ type: 'generate_outline', args: {} });
            reply += ' I also generated its outline in the Manuscript studio.';
        }
    } else if (wantsPlan) {
        const days = Number((text.match(/(\d+)[- ]day/) || [])[1]) || 7;
        const steps = Array.from({ length: Math.min(days, 14) }, (_, i) => {
            const focuses = [
                'Set the intention: write the one-sentence promise of the work',
                'Outline the next three scenes or sections',
                'Draft for 25 focused minutes — quantity over polish',
                'Add one character, place, or idea to the Codex',
                'Revise yesterday’s pages with fresh eyes',
                'Draft the hardest scene first, while energy is high',
                'Rest, reread, and note what the work is teaching you'
            ];
            return `Day ${i + 1}: ${focuses[i % focuses.length]}`;
        });
        actions.push({ type: 'create_task_plan', args: { title: `${days}-day writing plan`, steps } });
        reply = `Your ${days}-day writing plan is saved to “${projectTitle}”. One day, one step — that is how books are finished.`;
    } else if (wantsChapter) {
        const num = (text.match(/chapter\s+(\d+)/) || [])[1];
        actions.push({ type: 'generate_chapter', args: { chapterTitle: num ? `Chapter ${num}` : '', summary: '' } });
        reply = `I drafted ${num ? `chapter ${num}` : 'the next chapter'} of “${projectTitle}” in the Manuscript studio.`;
    } else if (wantsOutline) {
        actions.push({ type: 'generate_outline', args: {} });
        reply = `I generated a fresh outline for “${projectTitle}” in the Manuscript studio.`;
    } else if (wantsCodex) {
        const nameMatch = raw.match(/\b(?:character|place)\s+(?:named|called)\s+([A-Z][\w' -]{1,40})/) || raw.match(/\badd\s+([A-Z][\w' -]{1,40}?)\s+to (?:the|my) codex/i);
        let name = nameMatch ? nameMatch[1].trim() : 'Main Character';
        if (/^(my|the)\s/i.test(name)) name = /\bplace\b/.test(text) ? 'Main Place' : 'Main Character';
        actions.push({
            type: 'add_codex',
            args: { entries: [{ name, category: /\bplace\b/.test(text) ? 'Place' : 'Character', details: `Added by Thoth at the seeker's request. Shape ${name} here: desire, wound, gift, and the choice only they can make.` }] }
        });
        reply = `“${name}” now lives in the Codex of “${projectTitle}”. Open the Codex panel to shape the details.`;
    } else if (wantsPromo) {
        actions.push({ type: 'draft_promo', args: { topic: aboutMatch ? aboutMatch[1] : projectTitle, platform: 'social post', text: '' } });
        reply = 'I drafted the post and saved it to your Codex as a note — draft only, nothing posted. Review and make it yours.';
    } else if (wantsAlchemist) {
        actions.push({ type: 'build_alchemist_plan', args: { idea: aboutMatch ? aboutMatch[1] : '', style: '', context: '' } });
        reply = `The Alchemist plan for “${projectTitle}” is built — MVP, stack, scaffold, and first tasks await in the Alchemist panel.`;
    } else if (wantsExport) {
        actions.push({ type: 'export_manuscript', args: {} });
        reply = `Exporting “${projectTitle}” as Markdown — check your downloads.`;
    } else if (wantsSummary) {
        actions.push({ type: 'summarize_project', args: {} });
        reply = `Here is where “${projectTitle}” stands.`;
    } else if (wantsNote) {
        const note = raw.replace(/^.*?\bnote\b\s*[:\-]?\s*/i, '').trim() || raw;
        actions.push({ type: 'save_note', args: { title: 'Note from Thoth', details: note } });
        reply = 'Saved to your Codex as a note, so it is remembered across chambers.';
    }

    const chamberMatch = text.match(/\b(scribe|codex|alchemist|geometer|inventor|herald)\b/);
    if (/\b(open|switch|go to)\b/.test(text) && chamberMatch && !actions.length) {
        actions.push({ type: 'switch_chamber', args: { chamber: chamberMatch[1] } });
        reply = `Opening the ${titleCase(chamberMatch[1])} chamber.`;
    }

    if (!actions.length) return null;
    return { reply, actions };
}

// Prompt discipline (critique fix 2026-12-18): the seeker's explicit
// instruction outranks persona, chamber flavour, and every default.
// A live test asked "in one sentence, why is R2 useful?" and Thoth
// ignored the constraint, appended a boilerplate Next-step block, and
// described R2 as a semantic vector database for character names —
// persona/Codex steering dragging down factual accuracy. Fixes here:
// detect explicit constraints, keep technical answers plain and
// grounded, and deterministically strip boilerplate the seeker
// never asked for before the answer is shown.

const TECH_HINTS = /\b(r2|vectorize|d1\b|kv\b|durable objects?|workers?|cloudflare|api|sdk|database|sql|object storage|bucket|embedding|vector|oauth|stripe|webhook|deploy|server|backend|frontend|javascript|typescript|python|code|debug|bug|error|429|quota|latency|cache|cdn|dns|domain|ssl|http|json|mcp|llm|model|token|prompt|streaming|websocket|encryption|auth)\b/i;
const PROJECT_HINTS = /\b(my|the|this)\s+(book|novel|story|manuscript|chapter|character|project|codex|premise|plot)\b|\b(codex|chapter|manuscript|protagonist|antagonist)\b/i;

export function isTechnical(message = '') {
    return TECH_HINTS.test(message || '');
}
export function referencesProject(message = '') {
    return PROJECT_HINTS.test(message || '');
}

// Explicit format/length constraints in the seeker's own words.
export function detectConstraints(message = '') {
    const m = message || '';
    const c = { oneSentence: false, maxWords: null, maxSentences: null, noBullets: false, bulletsOnly: false, jsonOnly: false, noNextStep: false };
    if (/\b(in\s+)?(one|a single|1)\s+sentence\b/i.test(m)) { c.oneSentence = true; c.maxSentences = 1; }
    const sent = m.match(/\b(?:in|within|max(?:imum)?|at most|no more than|under)\s+(\d+)\s+sentences?\b/i);
    if (sent) c.maxSentences = Number(sent[1]);
    const words = m.match(/\b(?:in|within|max(?:imum)?|at most|no more than|under)\s+(\d+)\s+words?\b/i);
    if (words) c.maxWords = Number(words[1]);
    if (/\b(no|without)\s+(bullet|list)/i.test(m)) c.noBullets = true;
    if (/\bbullet(s| points)? only\b/i.test(m)) c.bulletsOnly = true;
    if (/\bjson only\b/i.test(m)) c.jsonOnly = true;
    if (/\b(no|without|skip)\s+(the\s+)?(next step|advice|offer|extra|fluff|preamble)/i.test(m)) c.noNextStep = true;
    if (/\bjust (the )?answer\b|\banswer only\b/i.test(m)) c.noNextStep = true;
    return c;
}
export function hasConstraints(c) {
    return Boolean(c && (c.oneSentence || c.maxWords || c.maxSentences || c.noBullets || c.bulletsOnly || c.jsonOnly || c.noNextStep));
}

// Grounding facts for Thoth's own stack, so the model stops mapping
// infrastructure terms onto Codex/manuscript metaphors.
export const STACK_FACTS = [
    'Cloudflare R2 is S3-compatible object storage for files/blobs (uploads, exports, audio) — it is NOT a vector or semantic database.',
    'Cloudflare Vectorize is the vector database for embeddings/semantic search.',
    'Cloudflare D1 is serverless SQLite (structured rows). Workers KV is a key-value store. Durable Objects give per-entity stateful compute/storage.'
].join(' ');

export function instructionRules(message = '') {
    const c = detectConstraints(message);
    const lines = [
        'INSTRUCTION HIERARCHY (highest first): (1) the seeker\'s explicit instruction, format, and length limits in their latest message; (2) factual accuracy; (3) persona/chamber flavour and defaults. Never let (3) override (1) or (2).',
        'Do NOT append a "Next step" section, an offer to help further, or a closing question unless the seeker asked for advice/a plan/a task — and never when they set a length/format limit.',
        'Answer the question asked, only that question. No preamble, no restating it, no boilerplate headings.'
    ];
    if (c.oneSentence || c.maxSentences === 1) lines.push('HARD LIMIT: reply in exactly ONE sentence. Nothing before or after it.');
    else if (c.maxSentences) lines.push(`HARD LIMIT: at most ${c.maxSentences} sentences total.`);
    if (c.maxWords) lines.push(`HARD LIMIT: at most ${c.maxWords} words total. Count roughly and stay under.`);
    if (c.noBullets) lines.push('No bullet lists.');
    if (c.bulletsOnly) lines.push('Bullet points only, no prose paragraphs.');
    if (c.jsonOnly) lines.push('Return valid JSON only — no prose, no code fences.');
    if (isTechnical(message)) {
        lines.push(
            'TECHNICAL QUESTION: persona stays subtle — plain, precise, no Codex/manuscript metaphors, no chamber flavour.',
            `Ground terms correctly. ${STACK_FACTS}`,
            'If you are not sure of a fact and no web results are provided, say you are not sure instead of guessing. Never invent product capabilities, prices, or limits.'
        );
    }
    return lines.join(' ');
}

const NEXT_STEP_BLOCK = /\n\s*(?:\*\*)?next step:?(?:\*\*)?[\s\S]*$/i;

// Sentence splitter that does NOT break on decimal points ($0.15,
// 3.14), abbreviations (Dr., e.g.), initials, or ellipses — the old
// regex truncated "The ball costs $0.15." to "The ball costs $0."
const DOT = '\u0001';
export function splitSentences(text) {
    const protectedText = (text || '')
        .replace(/(\d)\.(\d)/g, `$1${DOT}$2`)
        .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\./gi, (m) => m.replace(/\./g, DOT))
        .replace(/\b([A-Z])\.(?=\s+[A-Z])/g, `$1${DOT}`)
        .replace(/\.\.\./g, `${DOT}${DOT}${DOT}`);
    const parts = protectedText.match(/[^.!?\n]+[.!?]+["')\]]*\s*/g) || [];
    return parts.map((s) => s.split(DOT).join('.'));
}

function firstSentences(text, n) {
    const parts = splitSentences(text);
    if (!parts.length || parts.length <= n) return text.trim();
    return parts.slice(0, n).join('').trim();
}

// Deterministic cleanup of a finished speak answer: strip unasked
// Next-step boilerplate and enforce explicit sentence/word limits.
// Advice/plan requests without constraints keep their next step.
export function enforceConstraints(text, message = '') {
    let out = (text || '').trim();
    if (!out) return out;
    const c = detectConstraints(message);
    const directQuestion = /\?\s*$/.test((message || '').trim());
    if (c.noNextStep || hasConstraints(c) || (directQuestion && isTechnical(message))) {
        out = out.replace(NEXT_STEP_BLOCK, '').trim();
    }
    if (c.maxSentences) out = firstSentences(out, c.maxSentences);
    if (c.maxWords) {
        const words = out.split(/\s+/);
        if (words.length > c.maxWords) out = words.slice(0, c.maxWords).join(' ').replace(/[,;:]$/, '') + '.';
    }
    return out;
}

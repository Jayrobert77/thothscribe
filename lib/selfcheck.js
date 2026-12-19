// Thoth self-checking (road-to-nine 8.6): deterministic answer-quality
// checks that run on every live-brain reply before the seeker sees it.
// No extra Neurons: pure text checks. Retryable failures get ONE retry
// with a corrective prompt on the same brain; citation fixes are applied
// silently. Honest meta ({issues, retried}) rides along in the response
// so quality is observable instead of assumed.

const PLACEHOLDER = /(\[insert\b|\blorem ipsum\b|\bTODO\b|\bXXX+\b|as an AI language model|I am an AI language model)/i;
const REFUSAL = /^(i'?m sorry|i apologize|sorry)[,.!]?\s+(but\s+)?(i (can'?t|cannot|am unable|won'?t)|as an ai)/i;

// Remove citation markers that point past the real source list
// (invented sources). Valid [1]..[sourceCount] stay.
export function stripInvalidCitations(text, sourceCount = 0) {
    if (!text) return text;
    return text.replace(/\[(\d+)\]/g, (m, n) => {
        const i = parseInt(n, 10);
        return i >= 1 && i <= sourceCount ? m : '';
    }).replace(/[ \t]{2,}/g, ' ').replace(/ ([.,;:!?])/g, '$1');
}

function sentences(text) {
    return (text.match(/[^.!?\n]+[.!?]+/g) || []).map((s) => s.trim()).filter(Boolean);
}

// checkAnswer(text, {mode, sourceCount}) -> {ok, issues, retryable, fixedText}
// issues: stable codes. retryable: worth one corrective retry.
import { detectConstraints, enforceConstraints } from './prompt.js';

export function checkAnswer(text, opts = {}) {
    const mode = opts.mode || 'speak';
    const sourceCount = opts.sourceCount || 0;
    const issues = [];
    const raw = (text || '').trim();
    let fixedText = stripInvalidCitations(raw, sourceCount);
    if (mode === 'speak' && opts.message) {
        const enforced = enforceConstraints(fixedText, opts.message);
        if (enforced !== fixedText) { issues.push('constraint-violation'); fixedText = enforced; }
    }
    if (fixedText !== raw) issues.push('invalid-citation');
    if (!raw) return { ok: false, issues: ['empty'], retryable: true, fixedText };

    if (PLACEHOLDER.test(raw)) issues.push('placeholder-leak');

    // Repetition loop: same sentence 3+ times.
    const counts = new Map();
    for (const s of sentences(raw)) {
        const key = s.toLowerCase().replace(/\s+/g, ' ');
        if (key.length < 25) continue;
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    if ([...counts.values()].some((c) => c >= 3)) issues.push('repetition-loop');

    // Truncated mid-thought: ends on a comma or dangling conjunction.
    if (/[,;:]$/.test(raw) || /\b(and|but|or|the|a|to|of|with)$/i.test(raw)) {
        issues.push('truncated');
    }

    if (mode === 'speak') {
        const ss = sentences(raw);
        const questions = ss.filter((s) => s.endsWith('?'));
        // Clarifying-question-only: Thoth must answer first (persona rule).
        if (ss.length && questions.length === ss.length) issues.push('clarifying-only');
        if (REFUSAL.test(raw) && raw.length < 220) issues.push('refusal-only');
        if (raw.length < 12) issues.push('too-short');
    }

    const retryable = issues.some((i) =>
        ['empty', 'clarifying-only', 'refusal-only', 'repetition-loop', 'placeholder-leak', 'too-short'].includes(i));
    return { ok: issues.length === 0, issues, retryable, fixedText };
}

const CORRECTIONS = {
    'empty': 'Your previous answer was empty. Answer fully this time.',
    'clarifying-only': 'Your previous answer only asked clarifying questions. Answer the seeker directly first, in one clear sentence, then support it. Do not reply with only questions.',
    'refusal-only': 'Your previous answer refused without helping. Unless the request is truly unsafe or medical/legal diagnosis, help directly and specifically.',
    'repetition-loop': 'Your previous answer repeated the same sentence. Rewrite it once, cleanly, without repetition.',
    'placeholder-leak': 'Your previous answer contained placeholder text. Rewrite it complete, with real content in every place.',
    'too-short': 'Your previous answer was too short to help. Give a complete, specific answer.',
    'truncated': 'Your previous answer was cut off mid-thought. Finish the thought and end cleanly.',
    'constraint-violation': 'Your previous answer broke the seeker\'s explicit format/length limit or added unasked boilerplate. Obey their limit exactly and add nothing extra.',
    'invalid-citation': 'Only cite sources as [1], [2] matching the numbered web results given; never invent citation numbers.'
};

export function correctiveSuffix(issues) {
    const lines = [...new Set(issues)].map((i) => CORRECTIONS[i]).filter(Boolean);
    return lines.length ? `\n\nSELF-CHECK CORRECTION: ${lines.join(' ')}` : '';
}

// Pick the better of two attempts: fewer issues wins; ties keep first.
export function betterAnswer(a, b) {
    if (!b) return a;
    if (!a) return b;
    return b.issues.length < a.issues.length ? b : a;
}

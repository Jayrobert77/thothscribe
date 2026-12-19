// Thoth conversation memory (2026-12-18).
//
// Before this, Thoth only ever saw the last 6 chat turns, so a long
// session silently forgot earlier decisions, names, preferences, and
// deadlines — the opposite of the "remembers" character Jay asked for.
// Now the client sends up to 60 turns and the server keeps:
//   - the most recent turns verbatim (exact wording, current thread), and
//   - a deterministic, zero-brain-cost digest of the older turns:
//     extractive sentences scored for salience (decisions, preferences,
//     names, dates, money, explicit "remember…") plus relevance to the
//     seeker's current message, so "what did we decide about X?" recalls
//     the right older exchange even in a long conversation.
// Extractive only — nothing is paraphrased or invented; every digest
// line is a sentence actually said, attributed to who said it. If an
// older line conflicts with a recent turn, the prompt tells the brain
// the recent turn wins.

export const MAX_HISTORY_TURNS = 60;
export const RECENT_TURNS = 8;
const MAX_TURN_CHARS = 1200;
const MAX_RECENT_CHARS = 700;
const MAX_DIGEST_CHARS = 1600;
const MAX_DIGEST_LINES = 12;
const MAX_SENTENCE_CHARS = 240;

export function sanitizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .slice(-MAX_HISTORY_TURNS)
        .map((m) => ({
            role: m?.role === 'thoth' ? 'thoth' : 'seeker',
            text: typeof m?.text === 'string' ? m.text.trim().slice(0, MAX_TURN_CHARS) : ''
        }))
        .filter((m) => m.text);
}

const STOP = new Set(('the and for with that this from what when where which who whom whose why how '
    + 'you your yours our ours their they them then than into about over under again once '
    + 'have has had will would shall should can could may might must not but all any each '
    + 'are was were been being does did done make made get got say said tell told know '
    + 'just like really very much many more most other some such only own same too also').split(' '));

function terms(text) {
    return [...new Set(String(text || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ')
        .split(/\s+/).map((t) => t.replace(/^'|'$/g, ''))
        .filter((t) => t.length > 2 && !STOP.has(t)))];
}

// Loose match so "decide" recalls "decided" and "character" recalls
// "characters" without a stemmer dependency.
function termHit(term, hayTerms) {
    return hayTerms.some((h) => h === term
        || (term.length >= 5 && h.startsWith(term.slice(0, 5)))
        || (h.length >= 5 && term.startsWith(h.slice(0, 5))));
}

function sentences(text) {
    return String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/\s+/g, ' ')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 12 && s.length <= 600);
}

const SALIENCE = [
    [/\b(remember|note that|keep in mind|don't forget|do not forget)\b/i, 6],
    [/\b(decided|decision|we agreed|i chose|chosen|going with|final answer|settled)\b/i, 5],
    [/\b(my name is|call me|i am|i'm|i work|i live|my (book|project|business|goal|deadline|budget|audience))\b/i, 4],
    [/\b(prefer|always|never|must|important|priority|deadline|due|by (monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i, 3],
    [/\$\s?[\d,]+|\b\d{4}-\d{2}-\d{2}\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b/i, 3],
    [/"[^"]{3,60}"|“[^”]{3,60}”/, 2],
    [/\b(created|saved|added|outlined|drafted|exported|planned)\b/i, 2]
];

function scoreSentence(sentence, role, queryTerms) {
    let score = role === 'seeker' ? 2 : 0;
    for (const [pattern, weight] of SALIENCE) {
        if (pattern.test(sentence)) score += weight;
    }
    // Named things (capitalized words mid-sentence) are usually the
    // characters, places, and titles a seeker later asks about.
    const names = sentence.slice(1).match(/\b[A-Z][a-z]{2,}\b/g) || [];
    score += Math.min(names.length, 3);
    const hay = terms(sentence);
    const hits = queryTerms.filter((t) => termHit(t, hay)).length;
    score += hits * 4;
    if (sentence.endsWith('?')) score -= 1; // open questions matter less than statements
    return score;
}

// Returns { recent: [{role,text}], digest: string, olderTurns, recalled }
export function buildConversationMemory(history, message = '') {
    const turns = sanitizeHistory(history);
    const recent = turns.slice(-RECENT_TURNS)
        .map((m) => ({ role: m.role, text: m.text.slice(0, MAX_RECENT_CHARS) }));
    const older = turns.slice(0, Math.max(0, turns.length - RECENT_TURNS));
    if (!older.length) return { recent, digest: '', olderTurns: 0, recalled: 0 };

    const queryTerms = terms(message);
    const candidates = [];
    older.forEach((turn, turnIndex) => {
        for (const sentence of sentences(turn.text)) {
            candidates.push({
                turnIndex,
                role: turn.role,
                sentence: sentence.slice(0, MAX_SENTENCE_CHARS),
                score: scoreSentence(sentence, turn.role, queryTerms)
            });
        }
    });

    const seen = new Set();
    const picked = candidates
        .filter((c) => c.score >= 4)
        .sort((a, b) => b.score - a.score || b.turnIndex - a.turnIndex)
        .filter((c) => {
            const key = c.sentence.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 80);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, MAX_DIGEST_LINES)
        .sort((a, b) => a.turnIndex - b.turnIndex); // back to chronological

    let digest = '';
    let recalled = 0;
    for (const c of picked) {
        const line = `- ${c.role === 'thoth' ? 'Thoth' : 'Seeker'}: ${c.sentence}`;
        if (digest.length + line.length + 1 > MAX_DIGEST_CHARS) break;
        digest += (digest ? '\n' : '') + line;
        recalled += 1;
    }
    return { recent, digest, olderTurns: older.length, recalled };
}

// Prompt block shared by speak and agent modes. Empty when there is no
// history at all, so short chats pay no extra tokens.
export function formatMemoryBlock(memory) {
    if (!memory || (!memory.recent?.length && !memory.digest)) return '';
    const parts = [];
    if (memory.digest) {
        parts.push(`Earlier in this conversation (remembered facts and decisions from ${memory.olderTurns} older turns; use them, never invent beyond them; if they conflict with the recent turns below, the recent turns win):\n${memory.digest}`);
    }
    if (memory.recent?.length) {
        parts.push(`Conversation so far:\n${memory.recent.map((m) => `${m.role === 'thoth' ? 'Thoth' : 'Seeker'}: ${m.text}`).join('\n')}`);
    }
    return `\n\n${parts.join('\n\n')}`;
}

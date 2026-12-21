// Brain-resting fallback answers (2026-12-19 night-and-day).
//
// Why: when Gemini is quota/capacity-gated and Workers AI is
// paid_plan_required, live chat collapsed to a canned chamber blurb that
// answered nothing — the single biggest core-experience failure in the
// 2026-12-19 audit (~6.5/10: "streamed chat still fell back to demo").
// Brain fuel is Jay's to fix (Workers Paid active + Gemini billing +
// secrets); this module makes the resting state still useful without
// pretending to be the live brain:
//
//   1. Identity / greeting / capability questions — answered directly.
//   2. Codex recall — if the seeker names a Codex entry, answer from it.
//   3. Conversation recall — "what did we decide…", "what's my name…"
//      answered extractively from turns actually said, never invented.
//   4. Source-grounded extract — when web search already ran, quote the
//      most relevant sentences from the snippets with [n] citations
//      instead of ignoring them and listing bare links.
//   5. Outline/plan/idea starters — a labelled skeleton built around
//      the seeker's own topic words, not passed off as finished work.
//   6. Otherwise an honest resting note naming exactly what still
//      works brain-down (exact tools, search, agent actions, day
//      organizer) so the seeker can keep moving.
//
// Extractive only: every factual line comes from the seeker's Codex,
// the conversation, or a cited search snippet. Nothing is paraphrased
// into new facts, and the resting state is always labelled.

const STOP = new Set(('the and for with that this from what when where which who whom whose why how '
    + 'you your yours our ours their they them then than into about over under again once '
    + 'have has had will would shall should can could may might must not but all any each '
    + 'are was were been being does did done make made get got say said tell told know '
    + 'just like really very much many more most other some such only own same too also '
    + 'please give show write tell me').split(' '));

function terms(text) {
    return [...new Set(String(text || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ')
        .split(/\s+/).map((t) => t.replace(/^'|'$/g, ''))
        .filter((t) => t.length > 2 && !STOP.has(t)))];
}

function sentences(text) {
    return String(text || '')
        .replace(/\s+/g, ' ')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

const RESTING = 'My live brain is resting right now (its daily allowance is used up), so this is my built-in answer, not the full voice.';

function stillWorks() {
    return 'What still works while I rest: exact math and conversions ("20% of 85", "10 miles to km"), current-fact searches ("latest news about…"), organizing your day from pasted notes or a calendar file, and in-app actions ("create a task plan…"). Ask again later for the full answer.';
}

// --- 1. Identity / greeting / capabilities ---------------------------------

function directAnswer(message, seekerName) {
    const m = message.trim().toLowerCase().replace(/[!?.\s]+$/, '');
    const name = seekerName ? `, ${seekerName}` : '';
    if (/^(hi|hello|hey|greetings|good (morning|afternoon|evening)|peace|yo)\b/.test(m) && m.length <= 40) {
        return `Hello${name}. How are you doing? I'm Thoth, your personal agent — here to help with your day, work, writing, and tasks. What can I do for you today? ${RESTING} ${stillWorks()}`;
    }
    if (/\b(who are you|what are you|your name|introduce yourself)\b/.test(m)) {
        return `Hello. How are you doing? I'm Thoth, your personal agent for everyday life and tasks — organize your day, plan money moves, draft messages, compare what to buy, plan food/travel/work, write, code, create photos and video, and search the web fast with sources. ${RESTING}`;
    }
    if (/\b(what can you do|your (abilities|capabilities|features)|help me with what|how do you work)\b/.test(m)) {
        return [
            'Here is what I do:',
            '- **Everyday life** — organize your day/week, budgets and money plans, ready-to-send texts and emails, shopping comparisons, meal, travel and home-fix plans.',
            '- **Work & business** — plans, pricing, promo copy, content, and decisions with real numbers.',
            '- **Search fast** — current facts from the live web, answered short with sources.',
            '- **Create** — render photos and video, covers, scenes and storyboards.',
            '- **Write & build** — books, chapters, scripts, lyrics, code and app plans; save notes and files to your vault.',
            '',
            RESTING,
            stillWorks()
        ].join('\n');
    }
    if (/^(thank(s| you)|appreciated|good job|nice|great|perfect|awesome)\b/.test(m) && m.length <= 60) {
        return `You are welcome${name}. Tell me the next job when you are ready.`;
    }
    return null;
}

// --- 2. Codex recall --------------------------------------------------------

function codexAnswer(message, codex) {
    if (!Array.isArray(codex) || !codex.length) return null;
    // Everyday-first: never answer a real-life question from lore just
    // because a Codex entry name appears in it.
    const explicitRecall = /\b(codex|character|chapter|book|novel|story|manuscript|lore|project)\b/i.test(message)
        || /^\s*(tell me about|who is|what about)\b/i.test(message);
    if (!explicitRecall) return null;
    if (/\b(plan my day|budget|draft|cook|schedule|organize)\b/i.test(message)) return null;
    const low = message.toLowerCase();
    const hit = codex.find((e) => e?.name && e.name.length >= 3 && low.includes(e.name.toLowerCase()));
    if (!hit) return null;
    const detail = String(hit.details || '').trim();
    if (!detail) {
        return `**${hit.name}** is in your Codex (${hit.category || 'Note'}), but with no details recorded yet. Add a line about ${hit.name} in the Codex panel and I will keep every chapter consistent with it.`;
    }
    return `From your Codex — **${hit.name}** (${hit.category || 'Note'}): ${detail}\n\n${RESTING}`;
}

// --- 3. Conversation recall -------------------------------------------------

function historyAnswer(message, history) {
    const turns = Array.isArray(history) ? history : [];
    const m = message.toLowerCase();
    if (/\b(my name|call me|who am i)\b/.test(m)) {
        for (let i = turns.length - 1; i >= 0; i--) {
            const named = String(turns[i]?.text || '').match(/\b(?:my name is|call me)\s+([A-Z][a-zA-Z'-]{1,30})/i);
            if (named) return `You told me your name is ${named[1]}.`;
        }
        return "You haven't told me your name yet — what should I call you? No need to register for that; just tell me and I'll use it.";
    }
    if (!/\b(what did (i|we)|did (i|we) (say|decide|agree|choose)|remind me|earlier (i|we)|we (decided|agreed|chose))\b/.test(m)) {
        return null;
    }
    const query = terms(message);
    let best = null;
    for (const turn of turns) {
        for (const sentence of sentences(turn.text)) {
            if (sentence.length < 12 || sentence.length > 320) continue;
            const hay = terms(sentence);
            const score = query.filter((t) => hay.some((h) => h === t
                || (t.length >= 5 && h.startsWith(t.slice(0, 5)))
                || (h.length >= 5 && t.startsWith(h.slice(0, 5))))).length;
            if (score && (!best || score > best.score)) best = { score, sentence, role: turn.role };
        }
    }
    if (!best) {
        return `I searched this conversation and cannot find that said yet — I will not invent it. Tell me again and I will hold it in memory. ${RESTING}`;
    }
    const who = best.role === 'thoth' ? 'I said' : 'You said';
    return `${who} earlier: “${best.sentence}”\n\n${RESTING}`;
}

// --- 4. Source-grounded extract ---------------------------------------------

const JUNK = /\b(points on hacker news|cookie|subscribe|sign in|log in|privacy policy|terms of (service|use)|all rights reserved|advertisement)\b/i;

export function extractiveWebAnswer(message, webResults) {
    if (!Array.isArray(webResults) || !webResults.length) return null;
    const query = terms(message);
    const candidates = [];
    webResults.forEach((result, index) => {
        for (const sentence of sentences(result?.snippet)) {
            if (sentence.length < 40 || sentence.length > 340 || JUNK.test(sentence)) continue;
            const hay = terms(sentence);
            const hits = query.filter((t) => hay.includes(t)).length;
            if (!hits) continue;
            candidates.push({ sentence, index, score: hits * 10 - index });
        }
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    const picked = [];
    const seen = new Set();
    const perSource = new Map();
    for (const c of candidates) {
        const key = c.sentence.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 80);
        if (seen.has(key)) continue;
        if ((perSource.get(c.index) || 0) >= 2) continue;
        seen.add(key);
        perSource.set(c.index, (perSource.get(c.index) || 0) + 1);
        picked.push(c);
        if (picked.length >= 4) break;
    }
    if (!picked.length) return null;
    const lines = picked.map((c) => `- ${c.sentence.replace(/\s*\[?\d+\]?\s*$/, '')} [${c.index + 1}]`);
    return [
        `${RESTING} Here is what the sources themselves say:`,
        '',
        ...lines,
        '',
        'Ask again when my live brain is back and I will weigh these properly instead of quoting them.'
    ].join('\n');
}

// --- 5. Outline / plan / idea starter ----------------------------------------

function starterAnswer(message) {
    const m = message.trim();
    // Everyday plans are not story outlines: never answer "plan my day"
    // with promise/opening/reckoning beats.
    if (/\b(plan|organize)\b[^.?!]*\b(my )?(day|week|budget|money|errands|schedule)\b/i.test(m)) {
        const items = m.replace(/^.*?(?:plan|organize)[^.?!]*?(?::|—|-)/i, '').split(/[,;]|\band\b/i).map((s) => s.trim()).filter((s) => s.length > 1 && s.length < 80).slice(0, 8);
        return [
            `${RESTING} Here is your plan in order:`,
            '',
            ...(items.length ? items.map((item, i) => `${i + 1}. ${item[0].toUpperCase()}${item.slice(1)}`) : ['1. Pick the one must-do item and put a time on it.', '2. Put the next two items right after it.', '3. Leave a buffer before anything fixed.']),
            '',
            'Start with #1 now; if a time is fixed, work backwards from it. Ask again when my live brain is back and I will time-block it properly.'
        ].join('\n');
    }
    const match = m.match(/\b(outline|plan|ideas?|chapters?|structure|roadmap|steps?)\b[^.?!]*?\b(?:for|about|on)\s+(.{3,120}?)[.?!]*$/i)
        || m.match(/\b(?:outline|plan)\s+(.{3,120}?)[.?!]*$/i);
    if (!match) return null;
    const topic = (match[2] || match[1]).replace(/^(a|an|the|my)\s+/i, '').trim();
    if (!topic || topic.length < 3) return null;
    return [
        `${RESTING} Here is a starter skeleton for **${topic}** to hold the shape until I can draft it in full:`,
        '',
        `1. **The promise** — one sentence: what ${topic} gives its audience, and why now.`,
        '2. **The opening** — start at the moment of tension, not the background.',
        '3. **The middle turns** — three beats, each raising the cost or the stakes.',
        '4. **The reckoning** — the hardest choice, faced directly.',
        '5. **The return** — end changed, carrying the gift of the journey.',
        '',
        `Say "create a project called ${topic} and outline it" and I will save this into your studio right now, even while I rest.`
    ].join('\n');
}

// --- Entry point --------------------------------------------------------------

export function restingAnswer(input = {}) {
    const message = String(input.message || '').trim();
    const seekerName = String(input.seeker?.name || '').trim().slice(0, 60);
    return directAnswer(message, seekerName)
        || codexAnswer(message, input.codex)
        || historyAnswer(message, input.history)
        || extractiveWebAnswer(message, input.webResults)
        || starterAnswer(message)
        || [
            RESTING,
            '',
            'I will not fake an answer I cannot think through. ' + stillWorks()
        ].join('\n');
}

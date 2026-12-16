// Thoth day organizer: shared day-plan schema, sanitizer, formatter and
// the keyword fallback extractor. Used by /api/generate (server) and the
// client, which saves the finished plan to the seeker's own project.
//
// Privacy: pasted email/calendar text is processed in-memory to build the
// plan and is never stored server-side beyond the request. No passwords,
// ever — Stage 1 is paste/import only; account connection comes later
// through official OAuth with the seeker's permission.

function str(value, max = 300) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function strList(value, maxItems = 10, maxLen = 260) {
    if (!Array.isArray(value)) return [];
    return value.map((v) => str(v, maxLen)).filter(Boolean).slice(0, maxItems);
}
function pairList(value, aKey, bKey, maxItems = 10) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, maxItems).map((v) => {
        if (typeof v === 'string') return { [aKey]: '', [bKey]: str(v, 260) };
        return { [aKey]: str(v?.[aKey], 80), [bKey]: str(v?.[bKey] || v?.item || v?.what || v?.about, 260) };
    }).filter((v) => v[bKey]);
}

export function sanitizeDayPlan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const plan = {
        summary: str(raw.summary, 500),
        priorities: strList(raw.priorities, 6),
        schedule: pairList(raw.schedule, 'time', 'item', 12),
        repliesOwed: pairList(raw.repliesOwed, 'who', 'about', 10),
        deadlines: pairList(raw.deadlines, 'when', 'what', 10),
        actions: strList(raw.actions, 12)
    };
    const anything = plan.summary || plan.priorities.length || plan.schedule.length
        || plan.repliesOwed.length || plan.deadlines.length || plan.actions.length;
    return anything ? plan : null;
}

export function parseDayPlan(text) {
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
            const plan = sanitizeDayPlan(JSON.parse(candidate.trim()));
            if (plan) return plan;
        } catch { /* try next candidate */ }
    }
    return null;
}

export function formatDayPlan(plan) {
    if (!plan) return '';
    const lines = [];
    if (plan.summary) lines.push(plan.summary, '');
    if (plan.priorities.length) lines.push('⭐ Top priorities', ...plan.priorities.map((p, i) => `${i + 1}. ${p}`), '');
    if (plan.schedule.length) lines.push('🕐 Today’s timeline', ...plan.schedule.map((s) => `- ${s.time ? `${s.time} — ` : ''}${s.item}`), '');
    if (plan.repliesOwed.length) lines.push('✉️ Replies you owe', ...plan.repliesOwed.map((r) => `- ${r.who ? `${r.who}: ` : ''}${r.about}`), '');
    if (plan.deadlines.length) lines.push('⏰ Deadlines', ...plan.deadlines.map((d) => `- ${d.when ? `${d.when} — ` : ''}${d.what}`), '');
    if (plan.actions.length) lines.push('✅ Action items', ...plan.actions.map((a) => `- ${a}`), '');
    return lines.join('\n').trim();
}

// Keyword fallback: extracts a usable day plan from pasted emails/notes
// when the live brain is unavailable. Honest extraction, no invention.
export function demoDayPlan(text) {
    const raw = (text || '').slice(0, 12000);
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const schedule = [];
    const repliesOwed = [];
    const deadlines = [];
    const actions = [];
    const priorities = [];
    const seen = new Set();
    const push = (list, value, key) => {
        const k = (key || JSON.stringify(value)).toLowerCase();
        if (!seen.has(k)) { seen.add(k); list.push(value); }
    };
    let currentFrom = '';
    let currentSubject = '';

    for (const line of lines) {
        const from = line.match(/^from:\s*(.+)/i);
        const subject = line.match(/^subject:\s*(.+)/i);
        if (from) { currentFrom = from[1].replace(/<[^>]*>/g, '').trim(); continue; }
        if (subject) { currentSubject = subject[1].trim(); continue; }
        const clean = line.replace(/^[-•*]\s+/, '').replace(/^\d+[.)]\s+/, '').slice(0, 240);
        if (clean.length < 8) continue;

        const time = clean.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
        if (time && /\b(meet|call|appointment|standup|session|class|interview|lunch|dinner|zoom|review|at)\b/i.test(clean)) {
            push(schedule, { time: time[1].toUpperCase().replace(/\s+/g, ' '), item: clean.split(/(?<=[.!?])\s/)[0].slice(0, 160) });
        }
        if (/\b(reply|respond|rsvp|confirm|get back|let (me|us) know|waiting on you|your thoughts)\b/i.test(clean)) {
            push(repliesOwed, { who: currentFrom, about: currentSubject || clean });
        }
        if (/\b(due|deadline|expires?)\b/i.test(clean) || /\b(by|before)\s+(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?::\d{2})?\s*(?:am|pm)|the end of)/i.test(clean)) {
            const when = (clean.match(/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i) || [])[1] || '';
            push(deadlines, { when, what: clean });
        }
        if (/\b(please|send|review|pay|submit|book|call|sign|approve|prepare|finish|complete|update|check)\b/i.test(clean)) {
            push(actions, clean);
        }
        if (/\b(urgent|asap|important|priority|today|must|critical)\b/i.test(clean)) {
            push(priorities, currentSubject ? `${currentSubject} — ${clean}` : clean);
        }
    }
    // Subjects with no other signal still deserve a reply slot.
    if (!repliesOwed.length && currentSubject) repliesOwed.push({ who: currentFrom, about: currentSubject });

    const toMins = (t) => { const m = (t || '').match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i); if (!m) return 9999; let h = Number(m[1]) % 12; if (/pm/i.test(m[3])) h += 12; return h * 60 + Number(m[2] || 0); };
    schedule.sort((a, b) => toMins(a.time) - toMins(b.time));
    const plan = sanitizeDayPlan({
        summary: `From what you pasted, Seeker: ${schedule.length} timed item${schedule.length === 1 ? '' : 's'}, ${repliesOwed.length} repl${repliesOwed.length === 1 ? 'y' : 'ies'} owed, ${deadlines.length} deadline${deadlines.length === 1 ? '' : 's'}, ${actions.length} action item${actions.length === 1 ? '' : 's'}. Start with the priorities, protect the timeline, and clear replies in one sitting.`,
        priorities: priorities.slice(0, 5),
        schedule: schedule.slice(0, 12),
        repliesOwed: repliesOwed.slice(0, 10),
        deadlines: deadlines.slice(0, 10),
        actions: actions.slice(0, 12)
    });
    return plan;
}

// Thoth day organizer: shared day-plan schema, sanitizer, formatter and
// the keyword fallback extractor. Used by /api/generate (server) and the
// client, which saves the finished plan to the seeker's own project.
//
// Privacy: pasted email/calendar text is processed in-memory to build the
// plan and is never stored server-side beyond the request. No passwords,
// ever — Stage 1 is paste/import only; account connection comes later
// through official OAuth with the seeker's permission.

function str(value, max = 300) {
    if (typeof value === 'string') return value.trim().slice(0, max);
    if (typeof value === 'number') return String(value).slice(0, max);
    if (value && typeof value === 'object') {
        // Models sometimes wrap items: {title|text|item|name|task: "..."}
        return str(value.title || value.text || value.item || value.name || value.task || value.what || value.about || '', max);
    }
    return '';
}
function strList(value, maxItems = 10, maxLen = 260) {
    if (typeof value === 'string') value = value.split(/\n|;/);
    if (!Array.isArray(value)) return [];
    return value.map((v) => str(v, maxLen)).filter(Boolean).slice(0, maxItems);
}
function splitPair(text, aKey, bKey) {
    // "9:00 AM — standup" / "Devon Blake: invoice" / "Friday - client deck"
    const t = text.match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b\s*(?:—|–|-|:|\|)?\s*(.*)$/i);
    if (t && aKey === 'time' && t[2]) return { time: t[1].toUpperCase().replace(/\s+/g, ' '), item: t[2].slice(0, 260) };
    const m = text.match(/^(.{1,40}?)\s*(?:—|–|-|\|)\s*(.+)$/) || text.match(/^([^:]{1,40}?):\s*(.+)$/);
    if (m) return { [aKey]: m[1].trim().slice(0, 80), [bKey]: m[2].trim().slice(0, 260) };
    return { [aKey]: '', [bKey]: text.slice(0, 260) };
}
function pairList(value, aKey, bKey, maxItems = 10) {
    if (typeof value === 'string') value = value.split(/\n/);
    if (!Array.isArray(value)) return [];
    return value.slice(0, maxItems).map((v) => {
        if (typeof v === 'string') return splitPair(v.trim(), aKey, bKey);
        const a = str(v?.[aKey] || v?.time || v?.when || v?.who || v?.from || v?.sender || v?.date || '', 80);
        const b = str(v?.[bKey] || v?.item || v?.what || v?.about || v?.title || v?.text || v?.task || v?.event || v?.subject || '', 260);
        return { [aKey]: a, [bKey]: b };
    }).filter((v) => v[bKey]);
}
function firstOf(raw, keys) {
    for (const k of keys) if (raw?.[k] !== undefined && raw?.[k] !== null && raw?.[k] !== '') return raw[k];
    return undefined;
}

export function sanitizeDayPlan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    // Unwrap common envelopes: {dayPlan:{...}}, {plan:{...}}, {result:{...}}
    const inner = firstOf(raw, ['dayPlan', 'plan', 'result', 'data', 'output']);
    if (inner && typeof inner === 'object' && !raw.summary && !raw.priorities) raw = inner;
    const plan = {
        summary: str(firstOf(raw, ['summary', 'overview', 'shapeOfDay', 'shape_of_day', 'intro', 'message']), 500),
        priorities: strList(firstOf(raw, ['priorities', 'topPriorities', 'top_priorities', 'priority', 'mostImportant', 'focus']), 6),
        schedule: pairList(firstOf(raw, ['schedule', 'timeline', 'events', 'calendar', 'today', 'agenda']), 'time', 'item', 12),
        repliesOwed: pairList(firstOf(raw, ['repliesOwed', 'replies_owed', 'replies', 'emailsToAnswer', 'owedReplies', 'followUps', 'follow_ups']), 'who', 'about', 10),
        deadlines: pairList(firstOf(raw, ['deadlines', 'dueDates', 'due', 'due_dates']), 'when', 'what', 10),
        actions: strList(firstOf(raw, ['actions', 'actionItems', 'action_items', 'tasks', 'nextSteps', 'next_steps', 'todos', 'toDo']), 12)
    };
    const anything = plan.summary || plan.priorities.length || plan.schedule.length
        || plan.repliesOwed.length || plan.deadlines.length || plan.actions.length;
    return anything ? plan : null;
}

// Last-resort: the brain answered in Markdown sections instead of JSON.
// Parse its own words into the plan shape rather than discarding them.
function parseMarkdownDayPlan(text) {
    const sections = { priorities: [], schedule: [], repliesOwed: [], deadlines: [], actions: [] };
    let current = null;
    const summaryLines = [];
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const head = line.replace(/^#+\s*/, '').replace(/[*_]/g, '').toLowerCase();
        if (/priorit/.test(head) && line.length < 60) { current = 'priorities'; continue; }
        if (/(timeline|schedule|agenda|today)/.test(head) && line.length < 60) { current = 'schedule'; continue; }
        if (/(repl|email)/.test(head) && line.length < 60) { current = 'repliesOwed'; continue; }
        if (/deadline|due/.test(head) && line.length < 60) { current = 'deadlines'; continue; }
        if (/(action|task|next step|to.?do)/.test(head) && line.length < 60) { current = 'actions'; continue; }
        const item = line.replace(/^[-•*]\s+/, '').replace(/^\d+[.)]\s+/, '').replace(/\*\*/g, '').trim();
        if (current && item.length > 2) sections[current].push(item);
        else if (!current && summaryLines.length < 2 && item.length > 20) summaryLines.push(item);
    }
    return sanitizeDayPlan({ summary: summaryLines.join(' '), ...sections });
}

// Salvage fields from truncated/malformed JSON (model ran out of tokens
// mid-object): pull summary + string arrays + pair arrays by regex.
function salvageDayPlan(text) {
    const grabStr = (key) => {
        const m = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
        return m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ') : '';
    };
    const grabArr = (key) => {
        const m = text.match(new RegExp(`"${key}"\\s*:\\s*\\[([\\s\\S]*?)(?:\\]|$)`));
        if (!m) return [];
        const items = [];
        const re = /"((?:[^"\\]|\\.)*)"/g;
        let mm;
        while ((mm = re.exec(m[1])) && items.length < 24) items.push(mm[1].replace(/\\"/g, '"'));
        return items;
    };
    const pairUp = (arr) => {
        // Salvaged pair arrays flatten to [a,b,a,b...] strings.
        const out = [];
        for (let i = 0; i + 1 < arr.length; i += 2) out.push(`${arr[i]} — ${arr[i + 1]}`);
        if (arr.length % 2 === 1 && arr.length > 1) out.push(arr[arr.length - 1]);
        return out.length ? out : arr;
    };
    return sanitizeDayPlan({
        summary: grabStr('summary'),
        priorities: grabArr('priorities'),
        schedule: pairUp(grabArr('schedule')),
        repliesOwed: pairUp(grabArr('repliesOwed')),
        deadlines: pairUp(grabArr('deadlines')),
        actions: grabArr('actions')
    });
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
        // Repair the two most common model JSON slips: trailing commas
        // and smart quotes around keys/values.
        const repaired = candidate.trim()
            .replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'")
            .replace(/,\s*([}\]])/g, '$1');
        try {
            const plan = sanitizeDayPlan(JSON.parse(repaired));
            if (plan && (plan.priorities.length || plan.schedule.length || plan.actions.length)) return plan;
            if (plan && !/^\s*\{/.test(plan.summary)) return plan;
        } catch { /* try next candidate */ }
    }
    if (text.includes('{')) {
        const salvaged = salvageDayPlan(text);
        if (salvaged && (salvaged.priorities.length || salvaged.schedule.length || salvaged.actions.length)) return salvaged;
    }
    const md = parseMarkdownDayPlan(text);
    if (md && /^\s*\{/.test(md.summary)) md.summary = '';
    return md && (md.summary || md.priorities.length || md.schedule.length || md.actions.length) ? md : null;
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

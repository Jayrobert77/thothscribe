// Thoth .ics calendar import (8.3 readiness): turns a seeker's own
// exported calendar file into readable day-organizer notes, entirely
// deterministically — no brain spend, no account connection, no
// password. Used by the client import button and, as a safety net, by
// /api/generate when raw .ics text is pasted into the day organizer.
//
// Handles: line unfolding, escaped text, all-day DATE values, UTC (Z),
// floating local times, TZID= zones, LOCATION/DESCRIPTION/ORGANIZER,
// and simple RRULE expansion (DAILY/WEEKLY, INTERVAL, COUNT, UNTIL,
// EXDATE) inside the requested window. Anything fancier (BYDAY sets,
// monthly/yearly rules) is included once at its DTSTART and labeled
// recurring, never silently invented.

const DAY_MS = 864e5;

function unescapeText(s) {
    return String(s || '')
        .replace(/\\n/gi, ' ')
        .replace(/\\,/g, ',')
        .replace(/\\;/g, ';')
        .replace(/\\\\/g, '\\')
        .trim();
}

// Split "NAME;PARAM=VALUE;...:value" honoring that the value may
// contain colons (URLs, times in text).
function splitLine(line) {
    const colon = line.indexOf(':');
    if (colon < 0) return null;
    const head = line.slice(0, colon).split(';');
    const params = {};
    for (const p of head.slice(1)) {
        const eq = p.indexOf('=');
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return { name: head[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

// Offset (ms) of a time zone at an instant: tzWallClock - utc.
function tzOffsetMs(timeZone, date) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone, hourCycle: 'h23',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        }).formatToParts(date);
        const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
        const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
        return asUtc - Math.floor(date.getTime() / 1000) * 1000;
    } catch {
        return 0;
    }
}

// Wall-clock time in `timeZone` -> UTC instant.
function zonedToUtc(y, mo, d, h, mi, s, timeZone) {
    const guess = Date.UTC(y, mo - 1, d, h, mi, s);
    if (!timeZone) return new Date(guess);
    let utc = guess - tzOffsetMs(timeZone, new Date(guess));
    // One refinement pass for DST edges.
    utc = guess - tzOffsetMs(timeZone, new Date(utc));
    return new Date(utc);
}

// Parse an ICS date/date-time value. Returns {date, allDay} or null.
// Floating times are read as wall clock in `fallbackZone`.
export function parseIcsDate(value, params = {}, fallbackZone = 'UTC') {
    const v = String(value || '').trim();
    let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) {
        // All-day: anchor at noon UTC so the calendar date survives
        // formatting in any zone from UTC-11 to UTC+11.
        return { date: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)), allDay: true };
    }
    m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
    if (!m) return null;
    const [, y, mo, d, h, mi, s, z] = m;
    if (z) return { date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0))), allDay: false };
    const zone = params.TZID || fallbackZone;
    return { date: zonedToUtc(+y, +mo, +d, +h, +mi, +(s || 0), zone), allDay: false };
}

function parseRrule(value) {
    const rule = {};
    for (const part of String(value || '').split(';')) {
        const eq = part.indexOf('=');
        if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).toUpperCase();
    }
    return rule;
}

// Expand one event's occurrences inside [windowStart, windowEnd).
function occurrences(ev, windowStart, windowEnd) {
    const out = [];
    const start = ev.start.date.getTime();
    const push = (t) => { if (t >= windowStart && t < windowEnd) out.push(new Date(t)); };
    if (!ev.rrule) { push(start); return out; }
    const freq = ev.rrule.FREQ;
    if (freq !== 'DAILY' && freq !== 'WEEKLY') { push(start); return out; }
    const step = (freq === 'DAILY' ? DAY_MS : 7 * DAY_MS) * Math.max(1, parseInt(ev.rrule.INTERVAL || '1', 10) || 1);
    const count = parseInt(ev.rrule.COUNT || '0', 10) || Infinity;
    const until = ev.rrule.UNTIL ? parseIcsDate(ev.rrule.UNTIL, {}, 'UTC')?.date.getTime() : Infinity;
    const exdates = new Set(ev.exdates.map((d) => d.getTime()));
    let n = 0;
    for (let t = start; t < windowEnd && n < count && t <= until && n < 400; t += step, n++) {
        if (!exdates.has(t)) push(t);
    }
    return out;
}

// Parse .ics text into events occurring in the window starting at
// `now` (default: today) spanning `days` days. Sorted by start.
export function parseIcs(text, { now = new Date(), days = 7, timeZone = 'UTC' } = {}) {
    const raw = String(text || '');
    if (!raw.includes('BEGIN:VEVENT')) return [];
    // Unfold continuation lines (leading space/tab).
    const lines = raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
    const windowStart = now.getTime() - DAY_MS; // keep earlier-today events
    const windowEnd = now.getTime() + days * DAY_MS;
    const events = [];
    let cur = null;
    for (const line of lines) {
        if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
        if (line === 'END:VEVENT') {
            if (cur?.summary && cur.start) {
                for (const occ of occurrences(cur, windowStart, windowEnd)) {
                    events.push({
                        summary: cur.summary,
                        start: occ,
                        allDay: cur.start.allDay,
                        location: cur.location || '',
                        description: cur.description || '',
                        organizer: cur.organizer || '',
                        recurring: !!cur.rrule
                    });
                    if (events.length >= 200) break;
                }
            }
            cur = null;
            continue;
        }
        if (!cur) continue;
        const parsed = splitLine(line);
        if (!parsed) continue;
        const { name, params, value } = parsed;
        if (name === 'SUMMARY') cur.summary = unescapeText(value).slice(0, 200);
        else if (name === 'DTSTART') cur.start = parseIcsDate(value, params, timeZone);
        else if (name === 'LOCATION') cur.location = unescapeText(value).slice(0, 160);
        else if (name === 'DESCRIPTION') cur.description = unescapeText(value).slice(0, 300);
        else if (name === 'ORGANIZER') cur.organizer = unescapeText(params.CN || value.replace(/^mailto:/i, '')).slice(0, 120);
        else if (name === 'RRULE') cur.rrule = parseRrule(value);
        else if (name === 'EXDATE') {
            for (const v of value.split(',')) {
                const d = parseIcsDate(v, params, timeZone);
                if (d) cur.exdates.push(d.date);
            }
        }
        else if (name === 'STATUS' && value.toUpperCase() === 'CANCELLED') cur.summary = '';
    }
    return events.sort((a, b) => a.start - b.start).slice(0, 60);
}

export function isIcsText(text) {
    return /BEGIN:VCALENDAR/.test(String(text || '')) || /BEGIN:VEVENT/.test(String(text || ''));
}

// Render events as day-organizer notes the existing planner (live or
// built-in) already understands: "9:00 AM — Summary at Location".
export function icsToDayNotes(text, { now = new Date(), days = 7, timeZone = 'UTC' } = {}) {
    const events = parseIcs(text, { now, days, timeZone });
    if (!events.length) return '';
    const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' });
    const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
    const todayLabel = dayFmt.format(now);
    const tomorrowLabel = dayFmt.format(new Date(now.getTime() + DAY_MS));
    const lines = ['Calendar (imported .ics):'];
    let lastDay = '';
    for (const ev of events) {
        const day = dayFmt.format(ev.start);
        if (day !== lastDay) {
            lastDay = day;
            const tag = day === todayLabel ? 'Today' : day === tomorrowLabel ? 'Tomorrow' : day;
            lines.push(`${tag} (${day}):`);
        }
        const when = ev.allDay ? 'All day' : timeFmt.format(ev.start);
        let line = `${when} — ${ev.summary}`;
        if (ev.location) line += ` at ${ev.location}`;
        if (ev.organizer) line += ` (with ${ev.organizer})`;
        if (ev.recurring) line += ' [recurring]';
        lines.push(line);
        if (ev.description) lines.push(`  Note: ${ev.description}`);
    }
    return lines.join('\n');
}

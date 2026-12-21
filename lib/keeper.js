// The Keeper — Thoth's everyday-life agent (Jay, 2026-12-20).
//
// Jay: "We need one to make peoples everyday life easier organize
// their emails. Book appointments may call do the same things that
// you do outline everything that you can do and develop it within
// Thoth."
//
// This is the Muse-style everyday operator inside Thoth: email
// triage + reply drafts, calendar/appointment drafts (.ics download
// + Google Calendar template link), call preparation (script,
// voicemail, follow-up), task/day/week organizing, reminders as
// calendar files, message drafts, money/work/home/travel planning.
//
// Honest gates (never fake an external action):
// - LIVE NOW, no connection needed: paste/import email or .ics ->
//   triage, priorities, replies owed + draft replies; appointment
//   draft -> downloadable .ics / Google Calendar link the seeker
//   confirms; call script + tel: link the seeker taps; task plan.
// - CONNECT-GATED: reading a seeker's own Gmail/Calendar needs
//   per-user OAuth consent (lib/google-oauth.js, OFF until Jay's
//   Google developer app + Google verification for the restricted
//   Gmail scope + secrets). Each user connects only their own
//   account, can revoke anytime, Thoth never asks for a password.
// - APPROVAL-GATED, later stages: creating calendar events
//   (calendar.events scope), sending email (gmail.send scope) —
//   draft first, seeker approves the exact text/recipient/time,
//   then send/book. Never silent, never anyone else's inbox.
// - CALLS: Thoth cannot place phone calls yet (no telephony
//   provider/number/consent flow). Keeper prepares the call and
//   the seeker taps to dial. Do not claim a call was made.

import { demoDayPlan, formatDayPlan } from './day.js';
import { googleOAuthStatus, GOOGLE_SCOPES } from './google-oauth.js';

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const list = (v, max = 12) => (Array.isArray(v) ? v : String(v || '').split(/[\n,;]/))
    .map((x) => clean(x, 160)).filter(Boolean).slice(0, max);

// Everything the Keeper does, with its honest status. This is the
// "outline everything that you can do" Jay asked for — shown in the
// Keeper studio and reported in /api/health.
export const KEEPER_CAPABILITIES = [
    { id: 'email-triage', label: 'Organize email', status: 'live-paste', detail: 'Paste/import your own emails: priorities, replies owed, deadlines, action items, draft replies. Processed to build the plan, not stored server-side.' },
    { id: 'email-connect', label: 'Connect Gmail (your own)', status: 'connect-gated', detail: 'Per-user Google OAuth consent, read-only first. Off until Jay\'s Google developer app + Google verification + secrets land. Revocable anytime; never a password.' },
    { id: 'calendar-import', label: 'Read your calendar file', status: 'live-paste', detail: 'Import a .ics export: next 7 days become your timeline and day plan.' },
    { id: 'appointment-draft', label: 'Book appointments (draft)', status: 'live-draft', detail: 'Keeper builds the appointment: downloadable .ics + Google Calendar link + invite message. You confirm/add it — one tap, no fake booking.' },
    { id: 'appointment-book', label: 'Book directly on your calendar', status: 'approval-gated', detail: 'Later stage: calendar.events OAuth scope; Keeper shows exact title/time/people, you approve, then it creates the event on your own calendar.' },
    { id: 'call-prep', label: 'Prepare calls', status: 'live-draft', detail: 'Opening line, questions, what to ask for, voicemail script, follow-up text/email, tap-to-dial link.' },
    { id: 'call-place', label: 'Place calls for you', status: 'not-yet', detail: 'No telephony provider/number yet. Keeper never claims a call happened; you tap to dial with the script in hand.' },
    { id: 'tasks', label: 'Organize tasks & reminders', status: 'live', detail: 'Brain-dump -> prioritized checklist, next action, time blocks, reminder .ics you can add.' },
    { id: 'day-week', label: 'Plan my day / week', status: 'live', detail: 'Ordered plan from your notes, email, or calendar: first move, timeline, replies, deadlines.' },
    { id: 'messages', label: 'Draft messages & replies', status: 'live-draft', detail: 'Ready-to-send email/text/letter drafts in your voice. Sending stays yours until gmail.send + approval stage.' },
    { id: 'money-work', label: 'Money, work & business', status: 'live', detail: 'Budgets, pricing, offers, follow-ups, meeting prep — real numbers, no guaranteed income.' },
    { id: 'life', label: 'Home, food, travel, shopping', status: 'live', detail: 'Plans, comparisons, checklists and step-by-steps; current prices/facts searched and cited by the Herald route.' },
    { id: 'follow-up', label: 'Follow-ups & deadlines', status: 'live-draft', detail: 'Who owes whom what, by when, with the follow-up draft ready to send.' }
];

export function keeperHealth(env = {}) {
    const g = googleOAuthStatus(env);
    return {
        agent: 'keeper',
        specialty: 'Everyday life — email, calendar, appointments, calls & tasks',
        capabilities: KEEPER_CAPABILITIES.map(({ id, label, status }) => ({ id, label, status })),
        emailCalendarConnect: {
            enabled: g.enabled, configured: g.configured, ready: g.ready,
            missing: g.missing, scopesNow: GOOGLE_SCOPES,
            scopesLater: [
                'https://www.googleapis.com/auth/calendar.events (create events after seeker approval)',
                'https://www.googleapis.com/auth/gmail.send (send only exact approved draft)'
            ],
            nextStep: g.nextStep,
            rule: 'Each seeker connects only their own account with permission; draft-first, approval before any send/book; revocable; never a password, never anyone else\'s inbox.'
        },
        calls: { canPlaceCalls: false, note: 'Call prep + tap-to-dial live; placing calls needs a telephony provider, number, and consent flow — not wired, never faked.' },
        note: 'Keeper live now via paste/import + drafts (.ics, Google Calendar link, call scripts, task plans); direct Gmail/Calendar actions are OAuth + approval gated.'
    };
}

const TASK_KINDS = [
    ['email', /\b(email|inbox|gmail|reply|replies|message from)\b/i],
    ['appointment', /\b(appointment|book|schedule|calendar|meeting|remind|reminder|dentist|doctor visit)\b/i],
    ['call', /\b(call|phone|ring|voicemail|talk to)\b/i],
    ['tasks', /\b(task|to-?do|checklist|errands|organize|priorit)/i],
    ['day', /\b(plan my day|organize my day|my week|today|tomorrow)\b/i]
];
export function classifyKeeperTask(message = '') {
    const text = String(message || '');
    for (const [kind, re] of TASK_KINDS) if (re.test(text)) return kind;
    return 'everyday';
}

export function keeperPromptBlock() {
    return `KEEPER EVERYDAY OPERATOR: Make the seeker's real life easier, Muse-style. Jobs: organize email (priorities, replies owed, deadlines, draft replies), calendar/appointments (exact title, date/time, people, place, reminder; offer the .ics/Google Calendar draft from the Keeper studio), calls (script, questions, voicemail, follow-up; tap-to-dial), tasks/day/week plans, message drafts, money/work/home/travel/shopping plans with real numbers. HONEST GATES: you have no live access to their Gmail/Calendar until they connect their own account with permission (OAuth, not switched on yet) — invite paste/import (.txt/.ics) in Organize my day / Keeper studio, never ask for a password, never read anyone else's inbox. You cannot send email, book directly, or place calls yet: deliver the ready draft/script/.ics and say plainly that they confirm/send/dial. Never claim an external action happened. Draft first; approval before any future send/book.`;
}

// --- Email triage -------------------------------------------------
export function buildEmailTriage(text = '') {
    const plan = demoDayPlan(String(text || '').slice(0, 12000));
    const draftReplies = (plan?.repliesOwed || []).slice(0, 6).map((r) => ({
        who: r.who || '',
        about: r.about || '',
        draft: `Hi${r.who ? ` ${r.who.split(' ')[0]}` : ''},\n\nThanks for this — ${r.about ? `re: ${r.about}. ` : ''}I have it and I'm on it. I'll confirm the next step by [today/tomorrow — edit me].\n\n— [your name]`,
        note: 'Draft only — edit and send it yourself; Thoth does not send email yet.'
    }));
    return { plan, formatted: formatDayPlan(plan), draftReplies };
}

// --- Appointment draft + .ics ------------------------------------
function icsEscape(s) {
    return clean(s, 500).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function icsStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
function foldLine(line) {
    // RFC 5545 folding at 73 octets (ASCII-safe approximation).
    const out = [];
    let rest = line;
    while (rest.length > 73) { out.push(rest.slice(0, 73)); rest = ` ${rest.slice(73)}`; }
    out.push(rest);
    return out.join('\r\n');
}

export function buildAppointmentDraft(input = {}) {
    const title = clean(input.title, 160) || 'Appointment';
    const start = new Date(input.start || input.when || '');
    if (Number.isNaN(start.getTime())) {
        return { ok: false, error: 'Give the appointment a real date and time (for example 2026-12-22T14:00) and Keeper will build the calendar file.' };
    }
    const minutes = Math.min(24 * 60, Math.max(5, Number(input.durationMinutes) || 60));
    const end = new Date(start.getTime() + minutes * 60000);
    const attendees = list(input.attendees, 12);
    const location = clean(input.location, 200);
    const notes = clean(input.notes, 800);
    const reminder = Math.min(7 * 24 * 60, Math.max(0, Number(input.reminderMinutes ?? 60) || 0));
    const uid = `keeper-${start.getTime()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}@thothscribe`;
    const lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Thoth Keeper//Everyday Agent//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
        'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${icsStamp(new Date())}`,
        `DTSTART:${icsStamp(start)}`, `DTEND:${icsStamp(end)}`,
        `SUMMARY:${icsEscape(title)}`
    ];
    if (location) lines.push(`LOCATION:${icsEscape(location)}`);
    const description = [notes, attendees.length ? `With: ${attendees.join(', ')}` : ''].filter(Boolean).join('\n');
    if (description) lines.push(`DESCRIPTION:${icsEscape(description)}`);
    for (const a of attendees) {
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:${a}`);
    }
    if (reminder > 0) {
        lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(title)}`,
            `TRIGGER:-PT${reminder >= 60 && reminder % 60 === 0 ? `${reminder / 60}H` : `${reminder}M`}`, 'END:VALARM');
    }
    lines.push('END:VEVENT', 'END:VCALENDAR');
    const ics = lines.map(foldLine).join('\r\n') + '\r\n';
    const gcal = new URLSearchParams({
        action: 'TEMPLATE', text: title,
        dates: `${icsStamp(start)}/${icsStamp(end)}`,
        details: description, location
    });
    const whenLabel = start.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return {
        ok: true,
        appointment: { title, start: start.toISOString(), end: end.toISOString(), durationMinutes: minutes, attendees, location, notes, reminderMinutes: reminder },
        ics,
        filename: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'appointment'}.ics`,
        googleCalendarUrl: `https://calendar.google.com/calendar/render?${gcal}`,
        inviteDraft: `Hi${attendees.length ? ` ${attendees.join(', ')}` : ''} — confirming ${title} on ${whenLabel}${location ? ` at ${location}` : ''}. Please let me know if that still works.`,
        honestNote: 'Draft built. Download the .ics or tap the Google Calendar link to add it — Thoth books directly only after calendar connect + your approval (later stage).'
    };
}

// --- Call preparation ---------------------------------------------
export function buildCallScript(input = {}) {
    const who = clean(input.who, 120) || 'them';
    const purpose = clean(input.purpose, 300) || 'the reason for the call';
    const outcome = clean(input.desiredOutcome || input.outcome, 300) || 'a clear next step and date';
    const phone = clean(input.phone, 40);
    const questions = list(input.questions, 8);
    const defaultQuestions = [
        `What is the best next step for ${purpose}?`,
        'Who else needs to approve or be involved?',
        'What date/time works, and what should I have ready?',
        'What is the total cost / what is included, in writing?'
    ];
    return {
        ok: true,
        who, purpose, desiredOutcome: outcome,
        opening: `Hi, this is [your name]. I'm calling about ${purpose}. Do you have two minutes?`,
        askFor: `I'm hoping we can land on ${outcome} today.`,
        questions: questions.length ? questions : defaultQuestions,
        ifVoicemail: `Hi, this is [your name] calling about ${purpose}. I'm hoping for ${outcome}. Please call me back at [your number] — thank you.`,
        followUpText: `Hi ${who}, thanks for the call about ${purpose}. Confirming: ${outcome}. Reply here if anything changes.`,
        followUpEmail: `Subject: ${purpose} — next step\n\nHi ${who},\n\nThanks for speaking today. Confirming the next step: ${outcome}.\n\nPlease reply to confirm, or tell me what to adjust.\n\n— [your name]`,
        telUrl: phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : '',
        honestNote: 'Keeper prepared the call; tap to dial. Thoth cannot place calls yet and will never claim it called.'
    };
}

// --- Task organizer ------------------------------------------------
export function buildTaskPlan(input = '') {
    const rawItems = Array.isArray(input) ? input : String(input || '').split(/\r?\n|;/);
    const items = rawItems.map((x) => clean(String(x).replace(/^[-•*☐\d.)\s]+/, ''), 220)).filter((x) => x.length > 2).slice(0, 40);
    const scored = items.map((text) => {
        let score = 0;
        if (/\b(urgent|asap|today|deadline|due|must|critical|overdue)\b/i.test(text)) score += 3;
        if (/\b(call|pay|book|send|reply|confirm|sign|submit)\b/i.test(text)) score += 2;
        if (/\b(tomorrow|this week|friday|monday)\b/i.test(text)) score += 1;
        if (/\b(someday|maybe|idea|later)\b/i.test(text)) score -= 2;
        return { text, score, priority: score >= 3 ? 'now' : score >= 1 ? 'next' : 'later' };
    }).sort((a, b) => b.score - a.score);
    const now = scored.filter((x) => x.priority === 'now');
    const next = scored.filter((x) => x.priority === 'next');
    const later = scored.filter((x) => x.priority === 'later');
    return {
        ok: items.length > 0,
        total: items.length,
        firstMove: scored[0]?.text || '',
        now, next, later,
        checklist: scored.map((x) => `☐ [${x.priority}] ${x.text}`),
        formatted: [
            scored[0] ? `First move: ${scored[0].text}` : '',
            now.length ? `\n🔴 Now\n${now.map((x) => `☐ ${x.text}`).join('\n')}` : '',
            next.length ? `\n🟡 Next\n${next.map((x) => `☐ ${x.text}`).join('\n')}` : '',
            later.length ? `\n⚪ Later\n${later.map((x) => `☐ ${x.text}`).join('\n')}` : ''
        ].filter(Boolean).join('\n')
    };
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, parseIcsDate, icsToDayNotes, isIcsText } from '../lib/ics.js';
import { demoDayPlan } from '../lib/day.js';

const NOW = new Date('2026-12-18T15:00:00Z'); // Friday
const wrap = (events) => `BEGIN:VCALENDAR\nVERSION:2.0\n${events}\nEND:VCALENDAR`;

test('UTC, floating, TZID and all-day starts parse to the right instants', () => {
    assert.equal(parseIcsDate('20261218T170000Z').date.toISOString(), '2026-12-18T17:00:00.000Z');
    assert.equal(parseIcsDate('20261218T090000', {}, 'America/Los_Angeles').date.toISOString(), '2026-12-18T17:00:00.000Z');
    assert.equal(parseIcsDate('20261218T090000', { TZID: 'America/New_York' }).date.toISOString(), '2026-12-18T14:00:00.000Z');
    const allDay = parseIcsDate('20261219');
    assert.equal(allDay.allDay, true);
    assert.equal(allDay.date.toISOString().slice(0, 10), '2026-12-19');
    assert.equal(parseIcsDate('garbage'), null);
});

test('unfolding, escapes, location, organizer; cancelled and past events dropped', () => {
    const ics = wrap([
        'BEGIN:VEVENT', 'SUMMARY:Team standup\\, weekly', 'DTSTART:20261218T173000Z',
        'LOCATION:Studio\\; Room 2', 'ORGANIZER;CN=Maria Chen:mailto:maria@example.com', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:Old meeting', 'DTSTART:20261201T170000Z', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:Cancelled thing', 'DTSTART:20261218T190000Z', 'STATUS:CANCELLED', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:A very long title that was fold', ' ed across lines',
        'DTSTART;VALUE=DATE:20261219', 'END:VEVENT'
    ].join('\n'));
    const events = parseIcs(ics, { now: NOW, timeZone: 'America/Los_Angeles' });
    assert.equal(events.length, 2);
    assert.equal(events[0].summary, 'Team standup, weekly');
    assert.equal(events[0].location, 'Studio; Room 2');
    assert.equal(events[0].organizer, 'Maria Chen');
    assert.equal(events[1].summary, 'A very long title that was folded across lines');
    assert.equal(events[1].allDay, true);
});

test('weekly RRULE expands inside the window, honoring COUNT and EXDATE', () => {
    const ics = wrap([
        'BEGIN:VEVENT', 'SUMMARY:Gym session', 'DTSTART:20261214T170000Z',
        'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE:20261228T170000Z', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:Daily pages', 'DTSTART:20261217T160000Z',
        'RRULE:FREQ=DAILY;UNTIL=20261220T160000Z', 'END:VEVENT'
    ].join('\n'));
    const events = parseIcs(ics, { now: NOW, days: 14 });
    const gym = events.filter((e) => e.summary === 'Gym session').map((e) => e.start.toISOString().slice(0, 10));
    assert.deepEqual(gym, ['2026-12-21']); // Dec 14 past, Dec 28 EXDATE, Jan 4 outside window
    const pages = events.filter((e) => e.summary === 'Daily pages').map((e) => e.start.toISOString().slice(0, 10));
    assert.deepEqual(pages, ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});

test('notes render readable local times grouped by day', () => {
    const ics = wrap([
        'BEGIN:VEVENT', 'SUMMARY:Dentist appointment', 'DTSTART:20261218T233000Z', 'LOCATION:Downtown clinic', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:Launch review', 'DTSTART:20261219T220000Z', 'END:VEVENT'
    ].join('\n'));
    const notes = icsToDayNotes(ics, { now: NOW, timeZone: 'America/Los_Angeles' });
    assert.match(notes, /Today \(Friday, December 18\):/);
    assert.match(notes, /3:30 PM — Dentist appointment at Downtown clinic/);
    assert.match(notes, /Tomorrow \(Saturday, December 19\):/);
    assert.match(notes, /2:00 PM — Launch review/);
});

test('converted notes feed the built-in day organizer as a real timeline', () => {
    const ics = wrap([
        'BEGIN:VEVENT', 'SUMMARY:Team standup meeting', 'DTSTART:20261218T173000Z', 'END:VEVENT',
        'BEGIN:VEVENT', 'SUMMARY:Client review call', 'DTSTART:20261218T220000Z', 'END:VEVENT'
    ].join('\n'));
    const notes = icsToDayNotes(ics, { now: NOW, timeZone: 'America/Los_Angeles' });
    const plan = demoDayPlan(notes);
    assert.ok(plan.schedule.length >= 2, JSON.stringify(plan.schedule));
    assert.match(plan.schedule[0].item, /standup/i);
});

test('non-ics and empty calendars are honest no-ops', () => {
    assert.equal(isIcsText('just some notes'), false);
    assert.equal(isIcsText(wrap('')), true);
    assert.equal(icsToDayNotes(wrap(''), { now: NOW }), '');
    assert.deepEqual(parseIcs('hello', { now: NOW }), []);
});

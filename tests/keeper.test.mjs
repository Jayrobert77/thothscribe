import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    KEEPER_CAPABILITIES, keeperHealth, classifyKeeperTask, keeperPromptBlock,
    buildEmailTriage, buildAppointmentDraft, buildCallScript, buildTaskPlan
} from '../lib/keeper.js';
import { agentById, classifySpecialty } from '../lib/agent-council.js';
import { brainHealth } from '../lib/health.js';

test('Keeper is the everyday-life specialist and Leader routes life jobs to him', () => {
    const keeper = agentById('keeper');
    assert.match(keeper.specialty, /Everyday life — email, calendar, appointments, calls & tasks/);
    assert.match(keeper.prompt, /never ask for a password/i);
    assert.match(keeper.prompt, /cannot send email, book directly, or place calls yet/i);
    assert.equal(classifySpecialty('Organize my emails and book an appointment').id, 'keeper');
    assert.equal(classifySpecialty('Prepare me to call the bank about my appointment').id, 'keeper');
    assert.equal(classifySpecialty('Write chapter 3 of my memoir').id, 'scribe');
    assert.equal(classifyKeeperTask('organize my inbox'), 'email');
    assert.equal(classifyKeeperTask('book an appointment'), 'appointment');
    assert.equal(classifyKeeperTask('call the bank'), 'call');
});

test('capability outline is honest: live drafts vs connect/approval gates', () => {
    const byId = Object.fromEntries(KEEPER_CAPABILITIES.map((c) => [c.id, c]));
    assert.equal(byId['email-triage'].status, 'live-paste');
    assert.equal(byId['appointment-draft'].status, 'live-draft');
    assert.equal(byId['email-connect'].status, 'connect-gated');
    assert.equal(byId['appointment-book'].status, 'approval-gated');
    assert.equal(byId['call-place'].status, 'not-yet');
    const h = keeperHealth({});
    assert.equal(h.emailCalendarConnect.ready, false);
    assert.ok(h.emailCalendarConnect.missing.includes('GOOGLE_CLIENT_ID'));
    assert.match(h.emailCalendarConnect.rule, /only their own account/);
    assert.equal(h.calls.canPlaceCalls, false);
    assert.match(keeperPromptBlock(), /Never claim an external action happened/);
    const health = brainHealth({ AI: {} });
    assert.match(health.version, /\+keeper-everyday\+quota-guardrails\+mission-control\+owner-httponly\+warm-greeting\+v2-think-eval-cache\+checkout-plan-granting\+agent-workflow\+departments-goals\+task-board\+sharper-free\+working-avatar\+render-fix-horde-fallback\+pollinations-fallback\+top-bottom-audit\+voice-outcomes\+same-voice\+voice-quota-consistency$/);
    assert.equal(health.readiness.keeper.agent, 'keeper');
});

test('appointment draft builds a real .ics + Google Calendar link, no fake booking', () => {
    const r = buildAppointmentDraft({
        title: 'Dentist, checkup', start: '2026-12-22T14:00:00Z', durationMinutes: 45,
        attendees: 'Maria, maria@example.com', location: 'Clinic; Suite 2', notes: 'Bring card', reminderMinutes: 60
    });
    assert.equal(r.ok, true);
    assert.match(r.ics, /BEGIN:VCALENDAR/);
    assert.match(r.ics, /DTSTART:20261222T140000Z/);
    assert.match(r.ics, /DTEND:20261222T144500Z/);
    assert.match(r.ics, /SUMMARY:Dentist\\, checkup/);
    assert.match(r.ics, /ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:maria@example\.com/);
    assert.match(r.ics, /TRIGGER:-PT1H/);
    assert.match(r.googleCalendarUrl, /calendar\.google\.com\/calendar\/render/);
    assert.match(r.inviteDraft, /confirming Dentist, checkup/);
    assert.match(r.honestNote, /books directly only after calendar connect/);
    assert.equal(buildAppointmentDraft({ title: 'x' }).ok, false);
});

test('call script prepares the call and never claims Thoth called', () => {
    const r = buildCallScript({ who: 'the bank', phone: '+1 (555) 010-2030', purpose: 'the business account', desiredOutcome: 'a follow-up date' });
    assert.match(r.opening, /calling about the business account/);
    assert.ok(r.questions.length >= 3);
    assert.match(r.ifVoicemail, /call me back/);
    assert.equal(r.telUrl, 'tel:+15550102030');
    assert.match(r.honestNote, /cannot place calls yet/);
});

test('email triage + task plan organize real life deterministically', () => {
    const triage = buildEmailTriage([
        'From: Maria Chen <maria@example.com>',
        'Subject: Launch sign-off today',
        'Please review and approve before our 2:00 PM review call. This is urgent, deadline tomorrow.',
        'From: Devon Blake <devon@example.com>',
        'Subject: Invoice due',
        'Please pay invoice 1042 due tomorrow and reply to confirm.'
    ].join('\n'));
    assert.ok(triage.plan.repliesOwed.length >= 1);
    assert.ok(triage.draftReplies.length >= 1);
    assert.match(triage.draftReplies[0].note, /does not send email yet/);
    assert.match(triage.formatted, /Replies you owe|Top priorities|timeline/);

    const tasks = buildTaskPlan('Someday organize photos\nCall the bank today\nPay invoice due tomorrow\nBook dentist this week');
    assert.equal(tasks.ok, true);
    assert.match(tasks.firstMove, /Call the bank|Pay invoice/);
    assert.ok(tasks.now.length + tasks.next.length >= 2);
    assert.match(tasks.formatted, /First move:/);
});

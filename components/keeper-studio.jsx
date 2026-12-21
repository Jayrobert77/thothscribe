'use client';
import { useEffect, useState } from 'react';
import { KEEPER_CAPABILITIES, buildAppointmentDraft, buildCallScript, buildTaskPlan } from '../lib/keeper.js';

// The Keeper studio (Jay, 2026-12-20): everyday life, Muse-style.
// Live now: appointment draft (.ics + Google Calendar link), call
// script + tap-to-dial, task organizer, capability outline, and the
// honest email/calendar connect status. Nothing here sends email,
// books directly, or places a call — drafts first, seeker confirms.

const TABS = [
    ['appointment', '📅 Appointment'],
    ['call', '📞 Call prep'],
    ['tasks', '✅ Tasks'],
    ['connect', '✉️ Email & calendar'],
    ['all', '🧭 Everything Keeper does']
];

function download(name, text, type = 'text/calendar') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function KeeperStudio({ compact = false }) {
    const [tab, setTab] = useState('appointment');
    const [appt, setAppt] = useState({ title: '', start: '', durationMinutes: 60, attendees: '', location: '', notes: '', reminderMinutes: 60 });
    const [apptResult, setApptResult] = useState(null);
    const [call, setCall] = useState({ who: '', phone: '', purpose: '', desiredOutcome: '' });
    const [callResult, setCallResult] = useState(null);
    const [taskText, setTaskText] = useState('');
    const [taskResult, setTaskResult] = useState(null);
    const [connect, setConnect] = useState(null);
    const [copied, setCopied] = useState('');

    useEffect(() => {
        let live = true;
        fetch('/api/keeper', { cache: 'no-store' })
            .then((r) => r.json())
            .then((d) => { if (live) setConnect(d.keeper?.emailCalendarConnect || null); })
            .catch(() => { if (live) setConnect(null); });
        return () => { live = false; };
    }, []);

    const copy = async (label, text) => {
        try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied(''); }
    };
    const field = 'field w-full';
    const label = 'label';

    return (
        <section aria-label="Keeper everyday studio" className="rounded-3xl border border-amber-300/30 bg-black/80 p-4 text-left sm:p-5">
            <h2 className="!text-2xl text-amber-50">🧭 The Keeper — everyday life</h2>
            <p className="mt-1 text-sm text-stone-300">
                Email, calendar, appointments, calls and tasks — organized. Drafts first:
                you confirm, send, add, or dial. Keeper never fakes an external action.
            </p>
            <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Keeper tools">
                {TABS.map(([id, text]) => (
                    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                        className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${tab === id ? 'border-amber-300/70 bg-amber-300/15 text-amber-100' : 'border-white/15 text-stone-300 hover:bg-white/5'}`}>
                        {text}
                    </button>
                ))}
            </div>

            {tab === 'appointment' && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2"><label className={label} htmlFor="keeper-appt-title">Appointment</label>
                        <input id="keeper-appt-title" className={field} placeholder="Dentist, client meeting, church rehearsal…" value={appt.title} onChange={(e) => setAppt({ ...appt, title: e.target.value })} /></div>
                    <div><label className={label} htmlFor="keeper-appt-start">Date &amp; time</label>
                        <input id="keeper-appt-start" type="datetime-local" className={field} value={appt.start} onChange={(e) => setAppt({ ...appt, start: e.target.value })} /></div>
                    <div><label className={label} htmlFor="keeper-appt-dur">Minutes</label>
                        <input id="keeper-appt-dur" type="number" min="5" step="5" className={field} value={appt.durationMinutes} onChange={(e) => setAppt({ ...appt, durationMinutes: e.target.value })} /></div>
                    <div><label className={label} htmlFor="keeper-appt-who">With (names or emails)</label>
                        <input id="keeper-appt-who" className={field} placeholder="Maria, devon@example.com" value={appt.attendees} onChange={(e) => setAppt({ ...appt, attendees: e.target.value })} /></div>
                    <div><label className={label} htmlFor="keeper-appt-where">Where</label>
                        <input id="keeper-appt-where" className={field} placeholder="Office, phone, Zoom link…" value={appt.location} onChange={(e) => setAppt({ ...appt, location: e.target.value })} /></div>
                    <div className="sm:col-span-2"><label className={label} htmlFor="keeper-appt-notes">Notes</label>
                        <textarea id="keeper-appt-notes" rows={2} className={field} value={appt.notes} onChange={(e) => setAppt({ ...appt, notes: e.target.value })} /></div>
                    <button type="button" className="btn btn-gold min-h-[52px] sm:col-span-2" onClick={() => setApptResult(buildAppointmentDraft(appt))}>
                        📅 Build appointment draft
                    </button>
                    {apptResult && !apptResult.ok && <p className="text-sm text-red-200 sm:col-span-2" role="alert">{apptResult.error}</p>}
                    {apptResult?.ok && (
                        <div className="rounded-2xl border border-teal-300/30 bg-teal-300/[0.07] p-4 sm:col-span-2" aria-live="polite">
                            <p className="font-semibold text-teal-100">✅ {apptResult.appointment.title} — draft ready</p>
                            <p className="mt-1 text-sm text-stone-200">{apptResult.honestNote}</p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button type="button" className="btn btn-gold" onClick={() => download(apptResult.filename, apptResult.ics)}>⬇ Download .ics</button>
                                <a className="btn btn-ghost" href={apptResult.googleCalendarUrl} target="_blank" rel="noreferrer">Add to Google Calendar</a>
                                <button type="button" className="btn btn-ghost" onClick={() => copy('invite', apptResult.inviteDraft)}>{copied === 'invite' ? 'Copied ✓' : 'Copy invite message'}</button>
                            </div>
                            <p className="mt-3 whitespace-pre-wrap text-sm text-stone-300">{apptResult.inviteDraft}</p>
                        </div>
                    )}
                </div>
            )}

            {tab === 'call' && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div><label className={label} htmlFor="keeper-call-who">Who are you calling?</label>
                        <input id="keeper-call-who" className={field} placeholder="Bank, client, church office…" value={call.who} onChange={(e) => setCall({ ...call, who: e.target.value })} /></div>
                    <div><label className={label} htmlFor="keeper-call-phone">Phone (optional)</label>
                        <input id="keeper-call-phone" type="tel" className={field} placeholder="+1 …" value={call.phone} onChange={(e) => setCall({ ...call, phone: e.target.value })} /></div>
                    <div className="sm:col-span-2"><label className={label} htmlFor="keeper-call-why">Why?</label>
                        <input id="keeper-call-why" className={field} placeholder="Book a follow-up, ask about the invoice…" value={call.purpose} onChange={(e) => setCall({ ...call, purpose: e.target.value })} /></div>
                    <div className="sm:col-span-2"><label className={label} htmlFor="keeper-call-outcome">What do you want by the end?</label>
                        <input id="keeper-call-outcome" className={field} placeholder="A date booked, a price in writing…" value={call.desiredOutcome} onChange={(e) => setCall({ ...call, desiredOutcome: e.target.value })} /></div>
                    <button type="button" className="btn btn-gold min-h-[52px] sm:col-span-2" onClick={() => setCallResult(buildCallScript(call))}>
                        📞 Prepare my call
                    </button>
                    {callResult && (
                        <div className="rounded-2xl border border-teal-300/30 bg-teal-300/[0.07] p-4 text-sm text-stone-200 sm:col-span-2" aria-live="polite">
                            <p><strong className="text-teal-100">Open:</strong> {callResult.opening}</p>
                            <p className="mt-2"><strong className="text-teal-100">Ask for:</strong> {callResult.askFor}</p>
                            <ul className="mt-2 list-disc space-y-1 pl-5">{callResult.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
                            <p className="mt-2"><strong className="text-teal-100">Voicemail:</strong> {callResult.ifVoicemail}</p>
                            <p className="mt-2"><strong className="text-teal-100">Follow-up:</strong> {callResult.followUpText}</p>
                            <p className="mt-2 text-stone-400">{callResult.honestNote}</p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                {callResult.telUrl && <a className="btn btn-gold" href={callResult.telUrl}>📞 Tap to dial</a>}
                                <button type="button" className="btn btn-ghost" onClick={() => copy('call', `${callResult.opening}\n${callResult.askFor}\n${callResult.questions.map((q) => `- ${q}`).join('\n')}\nVoicemail: ${callResult.ifVoicemail}`)}>
                                    {copied === 'call' ? 'Copied ✓' : 'Copy script'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {tab === 'tasks' && (
                <div className="mt-4">
                    <label className={label} htmlFor="keeper-tasks">Brain-dump your tasks — one per line</label>
                    <textarea id="keeper-tasks" rows={compact ? 5 : 7} className={field}
                        placeholder={'Call the bank today\nPay invoice due tomorrow\nBook dentist\nSomeday: organize photos'}
                        value={taskText} onChange={(e) => setTaskText(e.target.value.slice(0, 6000))} />
                    <button type="button" className="btn btn-gold mt-3 min-h-[52px] w-full" onClick={() => setTaskResult(buildTaskPlan(taskText))}>
                        ✅ Organize my tasks
                    </button>
                    {taskResult?.ok && (
                        <pre className="mt-3 whitespace-pre-wrap rounded-2xl border border-teal-300/30 bg-teal-300/[0.07] p-4 text-sm text-stone-100" aria-live="polite">{taskResult.formatted}</pre>
                    )}
                    {taskResult && !taskResult.ok && <p className="mt-2 text-sm text-red-200" role="alert">Give Keeper a few tasks, one per line.</p>}
                </div>
            )}

            {tab === 'connect' && (
                <div className="mt-4 space-y-3 text-sm leading-relaxed text-stone-200">
                    <p className="rounded-2xl border border-teal-300/30 bg-teal-300/[0.07] px-4 py-3 text-teal-100">
                        🔒 <strong>Your email stays yours.</strong> Keeper works today from what you paste or import
                        (.txt / .ics in Organize my day) — processed to build your plan, not stored on the server.
                        Thoth will <strong>never ask for your password</strong> and never reads anyone else&apos;s inbox.
                    </p>
                    <p>
                        <strong className="text-amber-100">Connect your own Gmail/Calendar:</strong>{' '}
                        {connect?.ready
                            ? 'ready — consent happens on Google\'s own screen, read-only first, revocable anytime.'
                            : 'not switched on yet. It needs Jay\'s Google developer app, Google verification for the Gmail scope, and the connect secrets — then each person connects only their own account with permission.'}
                    </p>
                    {connect && !connect.ready && connect.missing?.length > 0 && (
                        <p className="text-stone-400">Waiting on: {connect.missing.join(', ')}.</p>
                    )}
                    <p>
                        After connect, stages unlock in order: read-only triage → create calendar events
                        <em> after you approve</em> the exact appointment → send email <em>only</em> the exact draft you approved.
                    </p>
                    <a className="btn btn-ghost inline-flex" href="/api/connect/google">Connect my Google account</a>
                    <p className="text-stone-400">Until it is ready, that link answers honestly instead of pretending — paste/import above works right now.</p>
                </div>
            )}

            {tab === 'all' && (
                <ul className="mt-4 space-y-2.5">
                    {KEEPER_CAPABILITIES.map((c) => (
                        <li key={c.id} className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                            <p className="text-sm font-semibold text-amber-100">{c.label}
                                <span className="ml-2 rounded-full border border-amber-300/40 px-2 py-0.5 text-[11px] uppercase tracking-wide text-amber-200">{c.status}</span>
                            </p>
                            <p className="mt-1 text-sm text-stone-300">{c.detail}</p>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

import {
    KEEPER_CAPABILITIES, keeperHealth, classifyKeeperTask,
    buildEmailTriage, buildAppointmentDraft, buildCallScript, buildTaskPlan
} from '../../../lib/keeper.js';

// Keeper everyday-agent tools (Jay, 2026-12-20). Deterministic, no
// brain spend, no external action: this route never sends email,
// books a calendar, or places a call. It returns drafts the seeker
// confirms (.ics download, Google Calendar link, call script,
// task plan, email triage from pasted text processed in-memory).
// Direct Gmail/Calendar access stays behind per-user OAuth
// (/api/connect/google, off until Google app + verification).

async function env() {
    let e = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        e = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev */ }
    return e;
}

export async function GET() {
    return Response.json(
        { ok: true, keeper: keeperHealth(await env()), capabilities: KEEPER_CAPABILITIES },
        { headers: { 'Cache-Control': 'no-store' } }
    );
}

export async function POST(request) {
    let body = {};
    try { body = await request.json(); } catch { /* empty */ }
    const action = String(body?.action || '').trim();
    const noStore = { headers: { 'Cache-Control': 'no-store' } };

    if (action === 'capabilities') {
        return Response.json({ ok: true, keeper: keeperHealth(await env()), capabilities: KEEPER_CAPABILITIES }, noStore);
    }
    if (action === 'classify') {
        return Response.json({ ok: true, kind: classifyKeeperTask(body.message || '') }, noStore);
    }
    if (action === 'email_triage') {
        const text = String(body.text || '').slice(0, 12000);
        if (text.trim().length < 20) {
            return Response.json({ ok: false, error: 'Paste a little more of your own emails or calendar notes for Keeper to organize.' }, { status: 400, ...noStore });
        }
        return Response.json({ ok: true, ...buildEmailTriage(text) }, noStore);
    }
    if (action === 'appointment') {
        const result = buildAppointmentDraft(body);
        return Response.json(result, { status: result.ok ? 200 : 400, ...noStore });
    }
    if (action === 'call_script') {
        return Response.json(buildCallScript(body), noStore);
    }
    if (action === 'task_plan') {
        const result = buildTaskPlan(body.items ?? body.text ?? '');
        if (!result.ok) {
            return Response.json({ ok: false, error: 'Give Keeper a few tasks, one per line.' }, { status: 400, ...noStore });
        }
        return Response.json(result, noStore);
    }
    return Response.json(
        { ok: false, error: "action must be 'capabilities', 'classify', 'email_triage', 'appointment', 'call_script', or 'task_plan'." },
        { status: 400, ...noStore }
    );
}

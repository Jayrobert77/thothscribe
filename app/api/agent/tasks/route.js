// /api/agent/tasks — durable agent tasks + approval queue.
// POST {task} creates a draft that waits for review (202-style record).
// GET lists the signed-in seeker's queue. POST {action,id,note} approves
// (saves to vault), rejects, requests changes, revises, or archives.
// Session auth + CSRF exactly like /api/files. No external action ever:
// approval saves a Markdown draft to the seeker's own vault only.
import { sessionEmail } from '../../../../lib/account.js';
import { sessionTokenFromRequest, csrfOk } from '../../../../lib/session-cookie.js';
import { kvBinding } from '../../../../lib/kv.js';
import { vaultStatus, putVersionedExport } from '../../../../lib/vault.js';
import {
    validateAgentTask, createAgentTaskRecord, transitionAgentTask,
    saveAgentTask, getAgentTask, listAgentTasks, deterministicDraft, d1Ready, saveAgentTaskD1, getAgentTaskD1, listAgentTasksD1,
    agentWorkflowHealth
} from '../../../../lib/agent-workflow.js';

const noStore = { headers: { 'Cache-Control': 'no-store' } };
const json = (body, status = 200) => Response.json(body, { status, ...noStore });
const buckets = new Map();

async function ctx() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { return { ...process.env }; }
}

async function gate(request) {
    const env = await ctx();
    const store = kvBinding(env);
    if (!store) return { error: json({ ok: false, error: 'Task storage is not switched on yet — nothing was saved.' }, 503) };
    const { token, via } = sessionTokenFromRequest(request);
    if (!csrfOk(request, via)) return { error: json({ ok: false, error: 'That request could not be verified. Please reload Thoth and try again.' }, 403) };
    const email = token ? await sessionEmail(store, token, Date.now()) : null;
    if (!email) return { error: json({ ok: false, error: 'Sign in to use Agent Tasks — your queue follows your account.' }, 401) };
    return { env, store, email };
}

const saveTask=(g,r)=>d1Ready(g.env)?saveAgentTaskD1(g.env.THOTH_DB,g.email,r):saveAgentTask(g.store,g.email,r);
const getTask=(g,id)=>d1Ready(g.env)?getAgentTaskD1(g.env.THOTH_DB,g.email,id):getAgentTask(g.store,g.email,id);
const listTasks=(g)=>d1Ready(g.env)?listAgentTasksD1(g.env.THOTH_DB,g.email):listAgentTasks(g.store,g.email);
function rateLimited(email) {
    const now = Date.now();
    const recent = (buckets.get(email) || []).filter((t) => now - t < 3600000);
    if (recent.length >= 10) { buckets.set(email, recent); return true; }
    recent.push(now); buckets.set(email, recent); return false;
}

// One budgeted brain call through Thoth's existing generate route, so
// routing/quota/owner rules stay in one place. Demo/failure falls back to
// the deterministic Mission draft and says so in draftSource.
async function brainDraft(request, task, note = '') {
    try {
        const origin = new URL(request.url).origin;
        const prompt = `Create a draft for review for this task. Draft only — do not claim anything was sent, posted, booked, or paid. Be concrete and ready to approve.\n\nTask: ${task}${note ? `\n\nRevision requested: ${note}` : ''}`;
        const res = await fetch(`${origin}/api/generate`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                authorization: request.headers.get('authorization') || '',
                cookie: request.headers.get('cookie') || '',
                'x-thoth-request': '1'
            },
            body: JSON.stringify({ mode: 'speak', chamber: 'speak', message: prompt.slice(0, 4000) })
        });
        const data = await res.json().catch(() => ({}));
        const text = String(data.text || '').trim();
        if (res.ok && text && data.source && data.source !== 'demo') {
            return { draft: `# Draft for review\n\n${text}\n\n---\nTask: ${task}\nNothing has been sent or posted — approval saves this draft to your vault.`, source: `brain:${data.source}` };
        }
    } catch { /* deterministic fallback below */ }
    return { draft: deterministicDraft(note ? `${task}\n\nRevision requested: ${note}` : task), source: 'mission-control' };
}

export async function GET(request) {
    const url = new URL(request.url);
    if (url.searchParams.get('health') === '1') {
        return json({ ok: true, agentWorkflow: agentWorkflowHealth(await ctx()) });
    }
    const g = await gate(request); if (g.error) return g.error;
    const id = url.searchParams.get('id');
    if (id) {
        const record = await getTask(g, id);
        return record ? json({ ok: true, task: record }) : json({ ok: false, error: 'Task not found.' }, 404);
    }
    return json({ ok: true, tasks: await listTasks(g) });
}

export async function POST(request) {
    const g = await gate(request); if (g.error) return g.error;
    let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'Invalid JSON.' }, 400); }
    const action = String(body?.action || 'create'); // owner identity comes ONLY from session (g.email); body.userId/email are ignored

    if (action === 'create') {
        const valid = validateAgentTask(body?.task);
        if (!valid.ok) return json({ ok: false, error: valid.error }, valid.status);
        if (rateLimited(g.email)) return json({ ok: false, error: 'Agent task limit reached for this hour. Your queue is saved — try again later.' }, 429);
        const { draft, source } = await brainDraft(request, valid.task);
        const record = createAgentTaskRecord({
            id: crypto.randomUUID(), task: valid.task, draft, draftSource: source
        });
        // Optional Cloudflare Workflows binding: create the durable instance
        // when attached at deploy; absence never blocks the queue.
        if (g.env.AGENT_WORKFLOW && typeof g.env.AGENT_WORKFLOW.create === 'function') {
            try {
                const instance = await g.env.AGENT_WORKFLOW.create({ params: { task: valid.task, taskId: record.id } });
                record.workflowInstanceId = instance?.id || null;
            } catch { record.workflowInstanceId = null; }
        }
        await saveTask(g, record);
        return json({ ok: true, task: record, status: record.status }, 202);
    }

    const record = await getTask(g, String(body?.id || ''));
    if (!record) return json({ ok: false, error: 'Task not found.' }, 404);
    const note = String(body?.note || '').slice(0, 500);

    if (action === 'approve') {
        let vaultFile = null;
        if (vaultStatus(g.env).ready) {
            const saved = await putVersionedExport(g.env.THOTH_VAULT, g.email, {
                name: `agent-task-${record.id.slice(0, 8)}.md`,
                content: `${record.draft}\n\n---\nApproved in Thoth Agent Tasks. Task: ${record.task}\n`
            });
            if (saved.status < 300) vaultFile = saved.json.file;
        }
        const result = transitionAgentTask(record, 'approve', { note, vaultFile });
        if (!result.ok) return json({ ok: false, error: result.error }, result.status);
        await saveTask(g, result.record);
        return json({ ok: true, task: result.record, note: vaultFile ? 'Approved and saved to your vault. Nothing was sent.' : 'Approved and kept in your queue. Vault was unavailable, so nothing was saved there yet.' });
    }

    if (action === 'revise') {
        if (rateLimited(g.email)) return json({ ok: false, error: 'Agent task limit reached for this hour. Try again later.' }, 429);
        const { draft, source } = await brainDraft(request, record.task, note || record.reviewNote);
        const result = transitionAgentTask(record, 'revise', { note, draft, draftSource: source });
        if (!result.ok) return json({ ok: false, error: result.error }, result.status);
        await saveTask(g, result.record);
        return json({ ok: true, task: result.record });
    }

    const result = transitionAgentTask(record, action, { note });
    if (!result.ok) return json({ ok: false, error: result.error }, result.status);
    await saveTask(g, result.record);
    return json({ ok: true, task: result.record });
}

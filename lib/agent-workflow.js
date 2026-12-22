// Durable agent tasks + approval queue (Jay, 2026-12-21).
// Adapted from Jay's Cloudflare Workflow component, not pasted literally:
// Thoth already has auth, brains, Mission Control, and an R2 vault, so the
// workflow state machine lives here and persists through the R2-primary
// hybrid store. Each step is recorded; a draft waits for human review;
// approval saves to the vault. Nothing is sent, posted, booked, or paid.
// If a Cloudflare Workflows binding (AGENT_WORKFLOW) is added at deploy
// time, the route also creates an instance and stores its id — the queue
// works with or without it, and never claims a binding that is absent.
import { analyzeMission, missionMarkdown } from './mission.js';
import { sha256Hex } from './vault.js';

export const AGENT_TASK_MAX_CHARS = 4000;
export const AGENT_TASK_STATUSES = ['needs_review', 'changes_requested', 'approved', 'rejected', 'archived'];
const clean = (v, max = 4000) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const nowIso = (now) => new Date(now).toISOString();

export function validateAgentTask(task) {
    const text = clean(task, AGENT_TASK_MAX_CHARS + 1);
    if (!text) return { ok: false, status: 400, error: 'Give Thoth a task first.' };
    if (text.length > AGENT_TASK_MAX_CHARS) return { ok: false, status: 400, error: `Task must be 1–${AGENT_TASK_MAX_CHARS} characters.` };
    return { ok: true, task: text };
}

export function deterministicDraft(task, mission = analyzeMission(task)) {
    const reply = mission.draftReply ? `\n## Draft reply\n${mission.draftReply}\n` : '';
    return `# Draft for review\n\n**Task:** ${clean(task, 500)}\n\n${missionMarkdown(mission)}${reply}\n## Review note\nThis draft was built by Mission Control without spending brain quota. Approve it to save it to your vault, request changes, or reject it. Nothing has been sent or posted.`;
}

function step(name, status, now, detail = '') {
    return { name, status, at: nowIso(now), ...(detail ? { detail: clean(detail, 240) } : {}) };
}

export function createAgentTaskRecord({ id, task, draft, draftSource = 'mission-control', now = Date.now() }) {
    const mission = analyzeMission(task);
    return {
        id,
        title: clean(task, 90).replace(/\s+/g, ' ') || 'Agent task',
        task: clean(task),
        status: 'needs_review',
        agent: mission.agent,
        kind: mission.kind,
        urgency: mission.urgency,
        draft: clean(draft || deterministicDraft(task, mission), 20000),
        draftSource,
        version: 1,
        workflowInstanceId: null,
        vaultFile: null,
        reviewNote: '',
        steps: [
            step('capture', 'done', now, 'Task received from signed-in seeker'),
            step('classify', 'done', now, `${mission.agent} · ${mission.kind} · urgency ${mission.urgency}`),
            step('generate draft', 'done', now, draftSource),
            step('wait for review', 'waiting', now, 'Human approval required before anything leaves Thoth'),
            step('save approved draft to vault', 'pending', now)
        ],
        history: [{ action: 'created', at: nowIso(now), version: 1 }],
        createdAt: nowIso(now),
        updatedAt: nowIso(now)
    };
}

export function transitionAgentTask(record, action, { note = '', draft = '', draftSource = '', vaultFile = null, now = Date.now() } = {}) {
    if (!record || typeof record !== 'object') return { ok: false, status: 404, error: 'Task not found.' };
    const next = JSON.parse(JSON.stringify(record));
    const reviewStep = next.steps.find((s) => s.name === 'wait for review');
    const vaultStep = next.steps.find((s) => s.name === 'save approved draft to vault');
    if (action === 'approve') {
        if (next.status !== 'needs_review') return { ok: false, status: 409, error: `Only a task waiting for review can be approved (this one is ${next.status}).` };
        next.status = 'approved';
        next.reviewNote = clean(note, 500);
        if (reviewStep) { reviewStep.status = 'done'; reviewStep.at = nowIso(now); reviewStep.detail = 'Approved by seeker'; }
        if (vaultFile) {
            next.vaultFile = vaultFile;
            if (vaultStep) { vaultStep.status = 'done'; vaultStep.at = nowIso(now); vaultStep.detail = vaultFile.key || vaultFile.name || 'Saved to vault'; }
        } else if (vaultStep) { vaultStep.status = 'waiting'; vaultStep.detail = 'Vault unavailable; approved draft kept in queue'; }
    } else if (action === 'reject') {
        if (!['needs_review', 'changes_requested'].includes(next.status)) return { ok: false, status: 409, error: `This task cannot be rejected from ${next.status}.` };
        next.status = 'rejected'; next.reviewNote = clean(note, 500);
        if (reviewStep) { reviewStep.status = 'done'; reviewStep.at = nowIso(now); reviewStep.detail = 'Rejected by seeker'; }
        if (vaultStep) vaultStep.status = 'skipped';
    } else if (action === 'request_changes') {
        if (next.status !== 'needs_review') return { ok: false, status: 409, error: 'Changes can only be requested while a draft waits for review.' };
        if (!clean(note, 500)) return { ok: false, status: 400, error: 'Say what should change.' };
        next.status = 'changes_requested'; next.reviewNote = clean(note, 500);
        if (reviewStep) { reviewStep.status = 'waiting'; reviewStep.at = nowIso(now); reviewStep.detail = 'Changes requested'; }
    } else if (action === 'revise') {
        if (!['needs_review', 'changes_requested'].includes(next.status)) return { ok: false, status: 409, error: `This task cannot be revised from ${next.status}.` };
        next.draft = clean(draft || deterministicDraft(`${next.task}\n\nRevision requested: ${next.reviewNote || note}`), 20000);
        next.draftSource = draftSource || 'mission-control';
        next.version += 1; next.status = 'needs_review';
        next.steps.push(step('generate draft', 'done', now, `${next.draftSource} · version ${next.version}`));
        if (reviewStep) { reviewStep.status = 'waiting'; reviewStep.at = nowIso(now); reviewStep.detail = `Version ${next.version} waiting for review`; }
    } else if (action === 'archive') {
        next.status = 'archived';
    } else {
        return { ok: false, status: 400, error: 'action must be approve, reject, request_changes, revise, or archive.' };
    }
    next.updatedAt = nowIso(now);
    next.history = [...(next.history || []), { action, at: nowIso(now), version: next.version, ...(clean(note, 200) ? { note: clean(note, 200) } : {}) }].slice(-50);
    return { ok: true, record: next };
}

export async function ownerHash(email) {
    return (await sha256Hex(String(email).trim().toLowerCase())).slice(0, 32);
}
export async function agentTaskKeys(email, id = '') {
    const hash = await ownerHash(email);
    return { index: `agent-tasks:${hash}`, record: id ? `agent-task:${hash}:${id}` : null, prefix: `agent-task:${hash}:` };
}

// store: kvBinding() hybrid {get,put,delete,list?}. Index keeps list cheap.
export async function saveAgentTask(store, email, record) {
    const keys = await agentTaskKeys(email, record.id);
    await store.put(keys.record, JSON.stringify(record));
    let ids = [];
    try { ids = JSON.parse(await store.get(keys.index) || '[]'); } catch { ids = []; }
    ids = [record.id, ...ids.filter((x) => x !== record.id)].slice(0, 100);
    await store.put(keys.index, JSON.stringify(ids));
    return record;
}
export async function getAgentTask(store, email, id) {
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(String(id || ''))) return null;
    const keys = await agentTaskKeys(email, id);
    try { return JSON.parse(await store.get(keys.record) || 'null'); } catch { return null; }
}
export async function listAgentTasks(store, email, { limit = 50 } = {}) {
    const keys = await agentTaskKeys(email);
    let ids = [];
    try { ids = JSON.parse(await store.get(keys.index) || '[]'); } catch { ids = []; }
    const records = [];
    for (const id of ids.slice(0, Math.min(limit, 100))) {
        const record = await getAgentTask(store, email, id);
        if (record && record.status !== 'archived') records.push(record);
    }
    return records.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function agentWorkflowHealth(env = {}) {
    const binding = Boolean(env.AGENT_WORKFLOW && typeof env.AGENT_WORKFLOW.create === 'function');
    return {
        enabled: true,
        endpoint: '/api/agent/tasks',
        ui: '☰ Tools → Agent Tasks — draft & approve',
        durableStore: d1Ready(env) ? 'D1 agent_tasks table (owner from session only)' : 'R2-primary hybrid store (per signed-in seeker, email hashed in keys); D1-ready via THOTH_DB', d1Ready: d1Ready(env),
        cloudflareWorkflowsBinding: binding,
        steps: ['capture', 'classify', 'generate draft', 'wait for review', 'save approved draft to vault'],
        honestLimit: binding
            ? 'Cloudflare Workflows instance is created per task; approval still only saves to vault — nothing external is sent.'
            : 'Durable queue/state machine is live in code; the Cloudflare Workflows binding itself is not attached yet, so drafting runs in-request and then waits durably for review. Approval only saves to vault — nothing is sent, posted, booked, or paid.'
    };
}

// D1 adapter: used only when THOTH_DB is bound; otherwise R2 hybrid above.
export function d1Ready(env={}){return Boolean(env.THOTH_DB && typeof env.THOTH_DB.prepare==='function');}
const rowToRecord=(r)=>r?{id:r.id,title:r.title,task:r.task,status:r.status,agent:r.agent,kind:r.kind,urgency:r.urgency,draft:r.draft,draftSource:r.draft_source,version:r.version,workflowInstanceId:r.workflow_instance_id,vaultFile:r.vault_file_json?JSON.parse(r.vault_file_json):null,reviewNote:r.review_note||'',steps:JSON.parse(r.steps_json||'[]'),history:JSON.parse(r.history_json||'[]'),createdAt:r.created_at,updatedAt:r.updated_at}:null;
export async function saveAgentTaskD1(db,email,record){const h=await ownerHash(email);await db.prepare(`INSERT INTO agent_tasks (id,owner_hash,title,task,status,agent,kind,urgency,draft,draft_source,version,workflow_instance_id,vault_file_json,review_note,steps_json,history_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,draft=excluded.draft,draft_source=excluded.draft_source,version=excluded.version,workflow_instance_id=excluded.workflow_instance_id,vault_file_json=excluded.vault_file_json,review_note=excluded.review_note,steps_json=excluded.steps_json,history_json=excluded.history_json,updated_at=excluded.updated_at WHERE agent_tasks.owner_hash=excluded.owner_hash`).bind(record.id,h,record.title,record.task,record.status,record.agent,record.kind,record.urgency,record.draft,record.draftSource,record.version,record.workflowInstanceId,record.vaultFile?JSON.stringify(record.vaultFile):null,record.reviewNote||'',JSON.stringify(record.steps),JSON.stringify(record.history),record.createdAt,record.updatedAt).run();return record;}
export async function getAgentTaskD1(db,email,id){if(!/^[a-zA-Z0-9-]{8,80}$/.test(String(id||'')))return null;const h=await ownerHash(email);return rowToRecord(await db.prepare('SELECT * FROM agent_tasks WHERE id=? AND owner_hash=?').bind(id,h).first());}
export async function listAgentTasksD1(db,email){const h=await ownerHash(email);const r=await db.prepare("SELECT * FROM agent_tasks WHERE owner_hash=? AND status!='archived' ORDER BY updated_at DESC LIMIT 50").bind(h).all();return (r.results||[]).map(rowToRecord);}

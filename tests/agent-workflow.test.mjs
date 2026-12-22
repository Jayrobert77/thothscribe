import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validateAgentTask, createAgentTaskRecord, transitionAgentTask,
    saveAgentTask, getAgentTask, listAgentTasks, agentWorkflowHealth
} from '../lib/agent-workflow.js';
import { brainHealth } from '../lib/health.js';

function fakeStore() {
    const map = new Map();
    return {
        map,
        async get(k) { return map.get(k) ?? null; },
        async put(k, v) { map.set(k, String(v)); },
        async delete(k) { map.delete(k); }
    };
}

test('agent task validation follows Jay component limits', () => {
    assert.equal(validateAgentTask('').ok, false);
    assert.equal(validateAgentTask('x'.repeat(4001)).ok, false);
    assert.equal(validateAgentTask('Draft a follow-up').ok, true);
});

test('created task drafts, classifies, and waits for review', () => {
    const r = createAgentTaskRecord({ id: 'task-12345678', task: 'Email the church invoice: $349 payment and $175 deposit due Friday, please reply to confirm', now: 0 });
    assert.equal(r.status, 'needs_review');
    assert.equal(r.agent, 'Keeper');
    assert.match(r.draft, /Draft for review/);
    assert.match(r.draft, /Nothing has been sent/);
    assert.equal(r.steps.find((s) => s.name === 'wait for review').status, 'waiting');
});

test('approval records vault save; double approval is refused', () => {
    const r = createAgentTaskRecord({ id: 'task-12345678', task: 'Draft a note', now: 0 });
    const approved = transitionAgentTask(r, 'approve', { vaultFile: { key: 'users/x/exports/a.md', name: 'a.md' }, now: 1000 });
    assert.equal(approved.ok, true);
    assert.equal(approved.record.status, 'approved');
    assert.equal(approved.record.steps.at(-1).status, 'done');
    assert.equal(transitionAgentTask(approved.record, 'approve').ok, false);
});

test('request changes then revise bumps version back to review', () => {
    const r = createAgentTaskRecord({ id: 'task-12345678', task: 'Draft a note', now: 0 });
    assert.equal(transitionAgentTask(r, 'request_changes', { note: '' }).ok, false);
    const changes = transitionAgentTask(r, 'request_changes', { note: 'Shorter and warmer' }).record;
    assert.equal(changes.status, 'changes_requested');
    const revised = transitionAgentTask(changes, 'revise', { draft: 'Short warm draft' }).record;
    assert.equal(revised.status, 'needs_review');
    assert.equal(revised.version, 2);
    assert.equal(revised.draft, 'Short warm draft');
});

test('queue persists per seeker with hashed keys and isolation', async () => {
    const store = fakeStore();
    const r = createAgentTaskRecord({ id: 'task-12345678', task: 'Draft a note', now: 0 });
    await saveAgentTask(store, 'Jay@Example.com', r);
    assert.ok([...store.map.keys()].every((k) => !k.includes('jay@example.com')));
    assert.equal((await getAgentTask(store, 'jay@example.com', r.id)).status, 'needs_review');
    assert.equal(await getAgentTask(store, 'other@example.com', r.id), null);
    assert.equal((await listAgentTasks(store, 'jay@example.com')).length, 1);
    assert.equal((await listAgentTasks(store, 'other@example.com')).length, 0);
});

test('health names durable queue and absent Workflows binding honestly', () => {
    const h = agentWorkflowHealth({});
    assert.equal(h.enabled, true);
    assert.equal(h.cloudflareWorkflowsBinding, false);
    assert.match(h.honestLimit, /binding itself is not attached/);
    assert.equal(agentWorkflowHealth({ AGENT_WORKFLOW: { create() {} } }).cloudflareWorkflowsBinding, true);
    const health = brainHealth({});
    assert.match(health.version, /\+agent-workflow\+departments-goals\+task-board\+sharper-free\+working-avatar\+render-fix-horde-fallback\+pollinations-fallback\+top-bottom-audit\+voice-outcomes\+same-voice\+voice-quota-consistency$/);
    assert.equal(health.readiness.agentWorkflow.endpoint, '/api/agent/tasks');
});

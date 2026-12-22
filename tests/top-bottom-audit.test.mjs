import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createAgentTaskRecord, transitionAgentTask } from '../lib/agent-workflow.js';
import { handleAccount } from '../lib/account.js';
import { collectOwnerData } from '../lib/owner.js';
import { brainHealth } from '../lib/health.js';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('Jay workflow lifecycle: queued -> running -> needs_review -> approved', () => {
    const queued = createAgentTaskRecord({ id: 'task-12345678', task: 'Draft a note', status: 'queued', now: 0 });
    assert.equal(queued.status, 'queued');
    assert.equal(queued.prompt, 'Draft a note');
    assert.equal(queued.approved, false);
    assert.equal(transitionAgentTask(queued, 'approve').ok, false);
    const running = transitionAgentTask(queued, 'start_draft').record;
    assert.equal(running.status, 'running');
    const review = transitionAgentTask(running, 'complete_draft', { draft: 'Ready', draftSource: 'test' }).record;
    assert.equal(review.status, 'needs_review');
    const approved = transitionAgentTask(review, 'approve').record;
    assert.equal(approved.status, 'approved');
    assert.equal(approved.approved, true);
});

test('compatibility API, durable-first create, approve validates before vault', () => {
    const route = read('app/api/agent/tasks/route.js');
    assert.match(route, /body\?\.task \?\? body\?\.prompt/);
    assert.ok(route.indexOf("status: 'queued'") < route.indexOf('await brainDraft(request, valid.task)'));
    assert.ok(route.indexOf('const precheck') < route.indexOf('await putVersionedExport'));
    assert.match(read('app/api/tasks/route.js'), /export \{ GET, POST \}/);
    assert.match(read('app/api/tasks/[id]/approve/route.js'), /action: 'approve'/);
    const sql = read('migrations/0001_agent_tasks.sql');
    assert.match(sql, /'queued','running','needs_review'/);
    assert.match(sql, /approved INTEGER NOT NULL GENERATED ALWAYS/);
    assert.match(sql, /tasks_user_created/);
});

test('account registration carries goal into profile and back office', async () => {
    const map = new Map([
        ['signup:a@x.com', JSON.stringify({ name: 'A', email: 'a@x.com', plan: 'scribe', goal: 'Build the company' })]
    ]);
    const kv = {
        async get(k) { return map.get(k) ?? null; },
        async put(k, v) { map.set(k, String(v)); },
        async delete(k) { map.delete(k); },
        async list({ prefix }) { return { keys: [...map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; }
    };
    const registered = await handleAccount(kv, { action: 'register', email: 'a@x.com', password: 'long-enough' });
    assert.equal(registered.json.profile.goal, 'Build the company');
    const owner = await collectOwnerData({ kv, bucket: null, env: {} });
    assert.equal(owner.goals.total, 1);
    assert.equal(owner.accounts.recent[0].goal, 'Build the company');
});

test('task board WorkingAvatar and everyday title are wired', () => {
    const board = read('components/agent-tasks.jsx');
    assert.match(board, /WorkingAvatar/);
    assert.match(board, /I'm working through your tasks/);
    assert.match(board, /queued:/);
    assert.match(board, /running:/);
    assert.match(read('app/layout.jsx'), /Thoth — Your Personal Agent/);
    const api = read('docs/openapi.yaml');
    assert.match(api, /\/api\/mission:/);
    assert.match(api, /\/api\/tasks\/\{id\}\/approve:/);
    assert.doesNotMatch(api, /local-not-deployed/);
});

test('health owner note distinguishes configured from unlocked', () => {
    const health = brainHealth({ THOTH_OWNER_KEY: 'x'.repeat(20), THOTH_OWNER_EMAILS: 'jay@example.com' });
    assert.equal(health.readiness.ownerOffice.configured, true);
    assert.match(health.readiness.ownerOffice.note, /configured; Jay unlocks/);
    assert.match(health.version, /\+top-bottom-audit\+voice-outcomes\+same-voice\+voice-quota-consistency$/);
});

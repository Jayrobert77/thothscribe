import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyBrainError, emptyReason, fallbackWarning, brainHealth } from '../lib/health.js';

test('classifies Gemini auth/quota/model failures from status in message', () => {
    assert.deepEqual(classifyBrainError(new Error('Gemini 403'), 'gemini'), { provider: 'gemini', code: 'auth', status: 403 });
    assert.equal(classifyBrainError(new Error('Gemini 429'), 'gemini').code, 'quota_or_capacity');
    assert.equal(classifyBrainError(new Error('Gemini stream 404'), 'gemini').code, 'model_unavailable');
});

test('classifies Workers AI paid-plan, capacity, timeout, network', () => {
    assert.equal(classifyBrainError(new Error('403: internal error 5035, upgrade to Workers Paid'), 'workers-ai').code, 'paid_plan_required');
    assert.equal(classifyBrainError(new Error('3040: Out of Capacity'), 'workers-ai').code, 'quota_or_capacity');
    assert.equal(classifyBrainError(new Error('request timed out'), 'workers-ai').code, 'timeout');
    assert.equal(classifyBrainError(new Error('fetch failed'), 'gemini').code, 'network');
    assert.equal(classifyBrainError(new Error('something odd'), 'gemini').code, 'unknown');
});

test('fallback warning names the real reasons, deduped', () => {
    const w = fallbackWarning([
        classifyBrainError(new Error('Gemini 403'), 'gemini'),
        classifyBrainError(new Error('Gemini 403'), 'gemini'),
        emptyReason('workers-ai')
    ], 'demo generation');
    assert.match(w, /Gemini key was rejected/);
    assert.match(w, /GEMINI_API_KEY secret in Cloudflare/);
    assert.match(w, /free brain returned no text/);
    assert.equal(w.match(/Gemini key was rejected/g).length, 1);
    assert.match(fallbackWarning([], 'the built-in agent'), /live brain is resting; used the built-in agent/);
});

test('brainHealth reports booleans only and never leaks the key', () => {
    const fakeKey = 'AIzaFAKESECRETVALUE1234567890';
    const h = brainHealth({ GEMINI_API_KEY: fakeKey, AI: {}, SIGNUPS: {} });
    assert.equal(h.ok, true);
    assert.equal(h.status, 'gemini-primary+free-fallback');
    assert.equal(h.gemini.configured, true);
    assert.ok(!JSON.stringify(h).includes(fakeKey));
    assert.ok(!JSON.stringify(h).includes('FAKESECRET'));
});

test('brainHealth honest states: free-only and no-brain', () => {
    const free = brainHealth({ AI: {} });
    assert.match(free.status, /free-only/);
    assert.match(free.nextStep, /GEMINI_API_KEY secret/);
    const none = brainHealth({});
    assert.equal(none.ok, false);
    assert.equal(none.status, 'no-live-brain');
    assert.equal(none.storage.kvBinding, false);
});

test('brainHealth surfaces model routing incl. Kimi paid note', () => {
    const h = brainHealth({ AI: {} });
    assert.match(h.workersAi.models.deep, /gpt-oss-120b/);
    assert.match(h.workersAi.models.beast, /qwen/);
    assert.equal(h.workersAi.kimi.enabled, false);
    assert.match(h.workersAi.kimi.note, /Workers Paid/);
});

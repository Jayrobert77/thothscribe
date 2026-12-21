import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyBudgetOk, dailyBudgetUsed, resetQuotaCounters, quotaHealth, QUOTA_CAPS } from '../lib/quota.js';
import { geminiModelFor, GEMINI_MODEL, GEMINI_LITE_MODEL } from '../lib/brain.js';
import { keyedSearch } from '../lib/search.js';
import { ENSEMBLE_HOURLY_CAP, brainTokenCap, BRAIN_ROSTER } from '../lib/ensemble.js';

test('quota: daily budget caps and resets next UTC day', () => {
  resetQuotaCounters();
  const t0 = Date.UTC(2026, 11, 20, 12);
  assert.equal(dailyBudgetOk('brave', 2, t0), true);
  assert.equal(dailyBudgetOk('brave', 2, t0), true);
  assert.equal(dailyBudgetOk('brave', 2, t0), false);
  assert.equal(dailyBudgetUsed('brave', t0), 2);
  assert.equal(dailyBudgetOk('brave', 2, t0 + 86400000), true);
});

test('quota: gemini lite carries ordinary, premium reserved, env wins', () => {
  assert.equal(geminiModelFor({}), GEMINI_LITE_MODEL);
  assert.equal(geminiModelFor({}, { premium: true }), GEMINI_MODEL);
  assert.equal(geminiModelFor({ GEMINI_MODEL: 'x' }, { premium: true }), 'x');
  assert.equal(geminiModelFor({ THOTH_GEMINI_LITE_MODEL: 'lite-x' }), 'lite-x');
});

test('quota: brave soft cap falls through to keyless (null)', async () => {
  resetQuotaCounters();
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => ({ web: { results: [{ title: 'Cloudflare Workers AI', url: 'https://example.com/a', description: 'Cloudflare Workers AI neurons' }] } }) }; };
  const env = { BRAVE_SEARCH_API_KEY: 'test-key-123456', THOTH_BRAVE_DAILY_CAP: '1' };
  const first = await keyedSearch(env, 'Cloudflare Workers AI', { fetchImpl });
  assert.equal(first.backend, 'brave');
  const second = await keyedSearch(env, 'Cloudflare Workers AI pricing', { fetchImpl });
  assert.equal(second, null);
  assert.equal(calls, 1);
});

test('quota: ensemble and health caps are guardrailed', () => {
  assert.ok(ENSEMBLE_HOURLY_CAP <= 4);
  assert.ok(brainTokenCap(BRAIN_ROSTER.find(b => b.id === 'llama')) <= 400);
  const h = quotaHealth({});
  assert.equal(h.caps.bravePerDay, QUOTA_CAPS.bravePerDay);
  assert.equal(h.allowances.geminiFlashFreePerDay, 20);
});

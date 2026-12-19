import test from 'node:test'; import assert from 'node:assert/strict';
import { ownerGate, ownerConfigured, collectOwnerData } from '../lib/owner.js';

const KEY = 'correct-owner-phrase-123';
const ENV = { THOTH_OWNER_KEY: KEY, THOTH_OWNER_EMAILS: 'masterjay7780@gmail.com', THOTH_R2_ENABLED: '1', THOTH_VAULT: {} };

test('locked until Jay sets a 16+ char owner secret', async () => {
  assert.equal(ownerConfigured({}), false);
  assert.equal(ownerConfigured({ THOTH_OWNER_KEY: 'short' }), false);
  const g = await ownerGate({}, { email: 'masterjay7780@gmail.com', ownerKey: KEY });
  assert.equal(g.ok, false); assert.equal(g.status, 503); assert.equal(g.locked, true);
  assert.match(g.error, /THOTH_OWNER_KEY/);
});

test('gate: sign-in required, allowlist enforced, wrong key refused, owner passes', async () => {
  assert.equal((await ownerGate(ENV, { email: null, ownerKey: KEY })).status, 401);
  assert.equal((await ownerGate(ENV, { email: 'someone@else.com', ownerKey: KEY })).status, 403);
  assert.equal((await ownerGate(ENV, { email: 'masterjay7780@gmail.com', ownerKey: 'wrong-key-wrong-key' })).status, 403);
  assert.equal((await ownerGate(ENV, { email: 'masterjay7780@gmail.com', ownerKey: '' })).status, 403);
  const ok = await ownerGate(ENV, { email: 'MasterJay7780@Gmail.com', ownerKey: KEY });
  assert.equal(ok.ok, true);
});

function fakeKv(entries) {
  const m = new Map(Object.entries(entries));
  return {
    async get(k) { return m.get(k) ?? null; },
    async list({ prefix }) {
      return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
    }
  };
}

test('aggregation: leads/accounts/usage/vault/revenue, no hashes or conversation text', async () => {
  const kv = fakeKv({
    'signup:a@x.com': JSON.stringify({ name: 'Ama', email: 'a@x.com', phone: '+15550001', plan: 'scribe', createdAt: '2026-12-18T00:00:00Z', updatedAt: '2026-12-18T01:00:00Z' }),
    'signup:b@x.com': JSON.stringify({ name: 'Bo', email: 'b@x.com', phone: '+15550002', plan: 'polymath', createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z' }),
    'signup:c@x.com': JSON.stringify({ name: 'Cy', email: 'c@x.com', phone: '+15550003', plan: 'seeker', createdAt: '2026-12-17T00:00:00Z', updatedAt: '2026-12-17T01:00:00Z' }),
    'account:a@x.com': JSON.stringify({ name: 'Ama', email: 'a@x.com', plan: 'scribe', salt: 'SALTSECRET', passwordHash: 'HASHSECRET', createdAt: '2026-12-18T00:00:00Z' }),
    'vault:a@x.com': JSON.stringify({ projects: [{ id: 'p1', title: 'Secret Book' }], conversations: [{ id: 'c1', messages: [{ role: 'seeker', text: 'PRIVATE WORDS' }, { role: 'thoth', text: 'reply' }] }], savedAt: '2026-12-19T02:00:00Z' }),
    'session:abc': JSON.stringify({ email: 'a@x.com', expiresAt: 9999999999999 })
  });
  const bucket = {
    async list() {
      return { truncated: false, objects: [
        { key: 'users/hash1/files/id/notes.pdf', size: 2048, uploaded: '2026-12-19T03:00:00Z', customMetadata: { name: 'notes.pdf', kind: 'upload' } },
        { key: 'users/hash1/exports/book/stamp.md', size: 1024, uploaded: '2026-12-19T04:00:00Z', customMetadata: { name: 'book.md', kind: 'export' } },
        { key: 'users/hash2/voice/x.mp3', size: 512, uploaded: '2026-12-19T05:00:00Z', customMetadata: { name: 'voice.mp3', kind: 'voice' } }
      ] };
    }
  };
  const d = await collectOwnerData({ kv, bucket, env: ENV, now: Date.parse('2026-12-19T06:00:00Z') });
  assert.equal(d.signups.total, 3);
  assert.deepEqual(d.signups.byPlan, { seeker: 1, scribe: 1, polymath: 1 });
  assert.equal(d.signups.recent[0].email, 'b@x.com'); // newest first, lead contact included for owner
  assert.equal(d.signups.recent[0].phone, '+15550002');
  assert.equal(d.accounts.total, 1);
  assert.equal(d.accounts.activeSessions, 1);
  assert.equal(d.usage.projects, 1);
  assert.equal(d.usage.conversations, 1);
  assert.equal(d.usage.messages, 2);
  assert.equal(d.vault.objects, 3);
  assert.equal(d.vault.bytes, 3584);
  assert.equal(d.vault.users, 2);
  assert.equal(d.revenue.paidInterest, 2);
  assert.equal(d.revenue.potentialAnnualIfAllConvert, 108 + 276);
  assert.equal(d.revenue.collected, 0);
  assert.equal(d.revenue.checkout.ready, false);
  const blob = JSON.stringify(d);
  for (const secret of ['HASHSECRET', 'SALTSECRET', 'PRIVATE WORDS', 'Secret Book', 'hash1', KEY]) {
    assert.ok(!blob.includes(secret), `payload must not contain ${secret}`);
  }
});

test('empty store aggregates honestly to zeros', async () => {
  const d = await collectOwnerData({ kv: fakeKv({}), bucket: null, env: {} });
  assert.equal(d.signups.total, 0);
  assert.equal(d.accounts.total, 0);
  assert.equal(d.usage.messages, 0);
  assert.equal(d.vault.ready, false);
  assert.equal(d.health.readiness.ownerOffice.configured, false);
});

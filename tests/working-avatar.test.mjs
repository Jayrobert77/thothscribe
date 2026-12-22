import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motionProfile, messageBars, MIDDLE_OFFICE_IDS } from '../lib/working-avatar.js';
import { AGENT_COUNCIL } from '../lib/agent-council.js';

test('every council avatar moves differently, same pictures', () => {
  const profiles = AGENT_COUNCIL.map(motionProfile);
  assert.equal(new Set(profiles.map(p=>`${p.tempo}/${p.sway}/${p.tilt}/${p.bob}`)).size, AGENT_COUNCIL.length);
  assert.ok(AGENT_COUNCIL.every(a=>a.image.startsWith('/images/agents/')));
  assert.deepEqual(motionProfile(AGENT_COUNCIL[0]), motionProfile(AGENT_COUNCIL[0]));
});
test('message bars rise with voice, idle stays low', () => {
  const p = motionProfile(AGENT_COUNCIL[2]);
  const idle = messageBars(p, 0, 1000), talk = messageBars(p, 1, 1000);
  assert.equal(talk.length, 7);
  assert.ok(Math.max(...talk) > Math.max(...idle) + 0.3);
  assert.ok(talk.every(b=>b>=0 && b<=1));
});
test('middle office avatars wired with message bars', () => {
  assert.equal(MIDDLE_OFFICE_IDS.length, 7);
  const office = readFileSync(new URL('../components/owner-office.jsx', import.meta.url), 'utf8');
  assert.match(office, /middle-office-avatars/); assert.match(office, /WorkingAvatar/);
  const comp = readFileSync(new URL('../components/working-avatar.jsx', import.meta.url), 'utf8');
  assert.match(comp, /message-bars/); assert.match(comp, /agent\.image/);
});

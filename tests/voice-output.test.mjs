import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanForSpeech, chunkForSpeech, normalizationGain, classifyVoiceError, voiceHealth, THOTH_VOICE_PROFILE, auraResetAt, isAuraExhausted } from '../lib/voice-output.js';

test('long replies chunk completely at sentence boundaries', () => {
  const text = Array.from({length: 20}, (_,i)=>`Sentence ${i+1} carries a complete spoken thought for Jay.`).join(' ');
  const chunks = chunkForSpeech(text, 180);
  assert.ok(chunks.length > 3);
  assert.ok(chunks.every(c=>c.length<=180));
  assert.equal(chunks.join(' '), text);
});
test('cleaning removes sources/markdown without mid-word server cut', () => {
  assert.equal(cleanForSpeech('**Hello** Jay.\n\nSources: https://example.com'), 'Hello Jay.');
  const long = `${'word '.repeat(120)}done.`;
  assert.ok(!cleanForSpeech(long, 200).endsWith('wor'));
});
test('normalization lifts quiet audio and caps loud audio', () => {
  assert.ok(normalizationGain(0.25, 0.05) > 1.5);
  assert.ok(normalizationGain(0.99, 0.3) < 1);
  assert.equal(normalizationGain(0,0), 1);
});
test('voice errors classify quota honestly', () => {
  assert.equal(classifyVoiceError(new Error('4006 daily free allocation of neurons')), 'quota_or_capacity');
  assert.equal(voiceHealth({AI:{}}).speaker, 'zeus');
});
test('page defines audio element playback and chunked full-volume fallback', () => {
  const page = readFileSync(new URL('../app/page.jsx', import.meta.url), 'utf8');
  assert.match(page, /function playAudioElement/);
  assert.match(page, /chunkForSpeech\(cleanText\)/);
  assert.match(page, /utter\.volume = THOTH_VOICE_PROFILE\.volume/);
  assert.match(page, /audio\.volume = 1/);
  assert.doesNotMatch(page, /cleanText\.slice\(0, 500\)/);
});

test('one opening voice profile for greeting and every reply', () => {
  assert.deepEqual({ ...THOTH_VOICE_PROFILE }, {
    id: 'opening-zeus', model: '@cf/deepgram/aura-1', speaker: 'zeus',
    rate: 0.95, pitch: 0.85, volume: 1,
    appliesTo: 'opening greeting and every reply'
  });
  const health = voiceHealth({ AI: {} });
  assert.equal(health.profile, 'opening-zeus');
  assert.equal(health.rate, 0.95);
  assert.equal(health.pitch, 0.85);
  assert.equal(health.appliesTo, 'opening greeting and every reply');
});

test('page speech accepts no per-agent rate and locks the session voice', () => {
  const page = readFileSync(new URL('../app/page.jsx', import.meta.url), 'utf8');
  assert.match(page, /async function speakAloud\(text, force = false\)/);
  assert.doesNotMatch(page, /speakAloud\([^)]*rate/);
  assert.doesNotMatch(page, /agent\.rate|activeAgent\?\.rate|routedAgent\?\.rate/);
  assert.match(page, /src\.playbackRate\.value = THOTH_VOICE_PROFILE\.rate/);
  assert.match(page, /utter\.rate = THOTH_VOICE_PROFILE\.rate/);
  assert.match(page, /utter\.pitch = THOTH_VOICE_PROFILE\.pitch/);
  assert.match(page, /browserVoiceRef\.current/);
  assert.match(page, /voiceSourceRef\.current === 'browser'/);
  const route = readFileSync(new URL('../app/api/voice/route.js', import.meta.url), 'utf8');
  assert.match(route, /THOTH_VOICE_PROFILE\.speaker/);
  assert.match(route, /X-Thoth-Voice-Profile/);
});

test('aura quota state keeps cached greeting and novel replies in one voice', () => {
  const now = Date.UTC(2026, 11, 21, 18, 43);
  assert.equal(auraResetAt(now), Date.UTC(2026, 11, 22, 0, 0));
  assert.equal(isAuraExhausted({ exhaustedUntil: auraResetAt(now) }, now), true);
  assert.equal(isAuraExhausted({ exhaustedUntil: now - 1 }, now), false);
  assert.equal(isAuraExhausted(null, now), false);
  const route = readFileSync(new URL('../app/api/voice/route.js', import.meta.url), 'utf8');
  assert.match(route, /voice-state\/aura-quota\.json/);
  assert.match(route, /isAuraExhausted\(quotaState\)/);
  // Quota check must run before the cache is served.
  assert.ok(route.indexOf('isAuraExhausted(quotaState)') < route.indexOf('await getCachedVoice'));
});

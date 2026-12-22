import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanForSpeech, chunkForSpeech, normalizationGain, classifyVoiceError, voiceHealth } from '../lib/voice-output.js';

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
  assert.match(page, /utter\.volume = 1/);
  assert.match(page, /audio\.volume = 1/);
  assert.doesNotMatch(page, /cleanText\.slice\(0, 500\)/);
});

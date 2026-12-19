import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greetingDecision, tapStartsOwnVoice, micErrorMessage, isFatalMicError, voiceInputPath, pickRecorderMime, shouldStopRecording } from '../lib/voice-start.js';
import { validateAudioUpload, parseTranscription, audioToBase64, MAX_AUDIO_BYTES } from '../lib/transcribe.js';

test('auto greeting: ready only when loaded, voice on, not greeted, chat view', () => {
    assert.equal(greetingDecision({ loaded: true, voiceOn: true, alreadyGreeted: false, view: 'chat' }).greet, true);
    assert.equal(greetingDecision({ loaded: false, voiceOn: true }).reason, 'not-loaded');
    assert.equal(greetingDecision({ loaded: true, voiceOn: false }).reason, 'voice-off');
    assert.equal(greetingDecision({ loaded: true, voiceOn: true, alreadyGreeted: true }).reason, 'already-greeted');
    assert.equal(greetingDecision({ loaded: true, voiceOn: true, view: 'vault' }).reason, 'not-chat');
});

test('tap on Talk/voice controls does not double-greet', () => {
    const el = { closest: (sel) => (sel === '[data-no-auto-greet]' ? {} : null) };
    const plain = { closest: () => null };
    assert.equal(tapStartsOwnVoice(el), true);
    assert.equal(tapStartsOwnVoice(plain), false);
    assert.equal(tapStartsOwnVoice(null), false);
    assert.equal(tapStartsOwnVoice({ closest: () => { throw new Error('x'); } }), false);
});

test('mic errors: plain iPhone instructions, fatal vs retryable', () => {
    assert.match(micErrorMessage('not-allowed'), /Settings → Safari → Microphone/);
    assert.match(micErrorMessage('unsupported'), /Type to Thoth/);
    assert.equal(micErrorMessage('aborted'), '');
    assert.equal(isFatalMicError('not-allowed'), true);
    assert.equal(isFatalMicError('audio-capture'), true);
    assert.equal(isFatalMicError('no-speech'), false);
    assert.equal(isFatalMicError('network'), false);
});

test('voice path: recognition first, record fallback, none honest', () => {
    assert.equal(voiceInputPath({ hasRecognition: true, hasMediaRecorder: true, hasGetUserMedia: true }), 'recognition');
    assert.equal(voiceInputPath({ hasRecognition: false, hasMediaRecorder: true, hasGetUserMedia: true }), 'record');
    assert.equal(voiceInputPath({ hasRecognition: false, hasMediaRecorder: true, hasGetUserMedia: false }), 'none');
    assert.equal(voiceInputPath({}), 'none');
});

test('recorder mime: Safari mp4 preferred, Chrome webm fallback', () => {
    assert.equal(pickRecorderMime((m) => m === 'audio/mp4'), 'audio/mp4');
    assert.equal(pickRecorderMime((m) => m.startsWith('audio/webm')), 'audio/webm;codecs=opus');
    assert.equal(pickRecorderMime(() => false), '');
    assert.equal(pickRecorderMime(null), '');
});

test('recorder VAD stop: silence after speech, cap, no-speech give-up', () => {
    const base = { startedAt: 0, lastLoudAt: 2000, heardSpeech: true };
    assert.equal(shouldStopRecording({ ...base, now: 3000 }), false);
    assert.equal(shouldStopRecording({ ...base, now: 3400 }), true);
    assert.equal(shouldStopRecording({ ...base, now: 15000 }), true);
    assert.equal(shouldStopRecording({ startedAt: 0, lastLoudAt: 0, heardSpeech: false, now: 5000 }), false);
    assert.equal(shouldStopRecording({ startedAt: 0, lastLoudAt: 0, heardSpeech: false, now: 8100 }), true);
});

test('transcribe validation: audio only, size cap, Safari empty type ok', () => {
    assert.equal(validateAudioUpload({ type: 'audio/mp4', size: 1000 }).ok, true);
    assert.equal(validateAudioUpload({ type: 'audio/webm;codecs=opus', size: 1000 }).ok, true);
    assert.equal(validateAudioUpload({ type: '', size: 1000 }).ok, true);
    assert.equal(validateAudioUpload({ type: 'image/png', size: 1000 }).status, 415);
    assert.equal(validateAudioUpload({ type: 'audio/mp4', size: 0 }).status, 400);
    assert.equal(validateAudioUpload({ type: 'audio/mp4', size: MAX_AUDIO_BYTES + 1 }).status, 413);
});

test('transcription parse + base64 roundtrip shape', () => {
    assert.deepEqual(parseTranscription({ text: '  hello   Thoth ' }), { text: 'hello Thoth', heard: true });
    assert.deepEqual(parseTranscription({}), { text: '', heard: false });
    assert.deepEqual(parseTranscription(null), { text: '', heard: false });
    assert.equal(audioToBase64(new Uint8Array([104, 105]).buffer), 'aGk=');
});

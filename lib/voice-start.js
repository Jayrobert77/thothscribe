// Auto-voice start helpers (Jay phone test, 2026-12-18 evening).
//
// Jay: "It shouldn't have to click something for it to get it to talk.
// You should do it automatically." Browsers (iOS Safari especially)
// forbid audible autoplay before a user gesture — no code can override
// that. So Thoth now (1) attempts the greeting on load anyway (works
// where the browser allows it, e.g. installed PWA / engaged desktop),
// and (2) treats the FIRST tap/keypress anywhere as the unlock and
// greets immediately, instead of hiding voice behind a button hunt.
// These pure helpers hold the decisions so they are unit-testable.

// Should the automatic greeting play right now?
// state: { loaded, voiceOn, alreadyGreeted, view }
export function greetingDecision(state = {}) {
    if (!state.loaded) return { greet: false, reason: 'not-loaded' };
    if (!state.voiceOn) return { greet: false, reason: 'voice-off' };
    if (state.alreadyGreeted) return { greet: false, reason: 'already-greeted' };
    if (state.view && state.view !== 'chat') return { greet: false, reason: 'not-chat' };
    return { greet: true, reason: 'ready' };
}

// A tap on Talk / Converse / voice-toggle starts its own voice flow;
// the auto-greeting must not talk over it.
export function tapStartsOwnVoice(target) {
    try {
        return Boolean(target?.closest?.('[data-no-auto-greet]'));
    } catch {
        return false;
    }
}

// SpeechRecognition / getUserMedia error -> plain words + whether
// retrying in a loop could ever help. The old code swallowed every
// error as '' and the converse loop retried forever (mic-denied =
// infinite silent loop, which reads as "it didn't open up").
const MIC_MESSAGES = {
    'not-allowed': 'Thoth needs microphone permission to hear you. On iPhone: Settings → Safari → Microphone → Allow, then tap Talk again. You can also type — he still speaks back.',
    'service-not-allowed': 'This browser blocked voice input. On iPhone: Settings → Safari → Microphone → Allow, then tap Talk again. Typing works too.',
    'audio-capture': 'No microphone was found. Check that nothing else is using it, then tap Talk again — or type, and Thoth speaks back.',
    'no-speech': 'Thoth did not hear anything that time. Tap Talk and speak close to the phone.',
    network: 'Voice hearing needs a connection and it dropped. Check your signal and tap Talk again.',
    aborted: '',
    'language-not-supported': 'Voice hearing is not available for this language in this browser. Typing works, and Thoth speaks back.',
    unsupported: 'This browser cannot hear voice input. Type to Thoth instead — he still speaks his answer aloud.'
};

export function micErrorMessage(code) {
    return MIC_MESSAGES[code] ?? 'Thoth could not hear that. Tap Talk to try again, or type — he still speaks back.';
}

// Errors where looping again immediately can never succeed.
export function isFatalMicError(code) {
    return ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'unsupported'].includes(code);
}

// Which voice-input path can this browser use?
// SpeechRecognition first (instant, on-device where available);
// otherwise record + server transcription (iOS Safari MediaRecorder).
export function voiceInputPath(env = {}) {
    if (env.hasRecognition) return 'recognition';
    if (env.hasMediaRecorder && env.hasGetUserMedia) return 'record';
    return 'none';
}

// MediaRecorder mime preference: Safari records mp4/aac, Chrome webm/opus.
export function pickRecorderMime(isTypeSupported) {
    const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/wav'];
    if (typeof isTypeSupported !== 'function') return '';
    return candidates.find((m) => { try { return isTypeSupported(m); } catch { return false; } }) || '';
}

// Silence detection for the record path: stop after `silenceMs` of quiet
// once speech was heard, or at the hard cap. Pure so it is testable.
export function shouldStopRecording({ startedAt, lastLoudAt, heardSpeech, now, silenceMs = 1300, maxMs = 15000, minMs = 600 }) {
    if (now - startedAt >= maxMs) return true;
    if (!heardSpeech) return now - startedAt >= 8000; // nobody spoke: give up, don't hang
    if (now - startedAt < minMs) return false;
    return now - lastLoudAt >= silenceMs;
}

// RMS level that counts as speech for the recorder VAD (analyser bytes
// are centred on 128; rmsLevel in lib/talking-avatar.js returns 0..~0.3).
export const SPEECH_RMS_THRESHOLD = 0.035;

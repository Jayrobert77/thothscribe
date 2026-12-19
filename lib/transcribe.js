// Server transcription helpers (record-path voice input).
//
// Browsers without SpeechRecognition (older Safari, in-app webviews)
// record a short clip with MediaRecorder and POST it to
// /api/transcribe, which runs Cloudflare Workers AI Whisper. Pure
// validation/parsing lives here so it is unit-testable without the
// AI binding. Honest status: built + unit-tested locally; the live
// Whisper call is verified only after deploy (no live calls here).

export const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // ~15s phone clip is far under this
export const STT_MODEL = '@cf/openai/whisper-large-v3-turbo';

const AUDIO_TYPES = /^audio\/(mp4|mpeg|mp3|wav|x-wav|webm|ogg|aac|m4a|x-m4a|flac)(;.*)?$/i;

export function validateAudioUpload({ type = '', size = 0 } = {}) {
    if (!size) return { ok: false, status: 400, error: 'No audio was received. Tap Talk and speak again.' };
    if (size > MAX_AUDIO_BYTES) return { ok: false, status: 413, error: 'That recording was too long. Keep it under about 15 seconds.' };
    // Some Safari versions send an empty/generic type for mp4 recordings;
    // accept those and let Whisper judge, reject clearly non-audio.
    if (type && !AUDIO_TYPES.test(type) && type !== 'application/octet-stream') {
        return { ok: false, status: 415, error: 'That file is not audio Thoth can hear.' };
    }
    return { ok: true };
}

// Workers AI Whisper returns { text, word_count, words, vtt } (turbo)
// or { text } (classic). Anything else is an honest empty result.
export function parseTranscription(result) {
    const text = typeof result?.text === 'string' ? result.text.trim().replace(/\s+/g, ' ') : '';
    return { text, heard: Boolean(text) };
}

export function audioToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

// Thoth's ears for browsers without SpeechRecognition: a short
// MediaRecorder clip (iOS Safari mp4 / Chrome webm) is transcribed by
// Cloudflare Workers AI Whisper. Audio is processed in memory for this
// request only — never stored. Without the AI binding (local dev)
// returns 503 so the client honestly says "type instead".

import { MAX_AUDIO_BYTES, STT_MODEL, audioToBase64, parseTranscription, validateAudioUpload } from '../../../lib/transcribe.js';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimitExceeded(request) {
    const limit = Number(process.env.THOTH_STT_RATE_LIMIT_PER_HOUR) || 120;
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown';
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= limit) { rateBuckets.set(ip, recent); return true; }
    recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

async function cfEnv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env || {};
    } catch { return {}; }
}

export async function POST(request) {
    let form;
    try {
        form = await request.formData();
    } catch {
        return Response.json({ error: 'Send the recording as form data.' }, { status: 400 });
    }
    const file = form.get('audio');
    if (!file || typeof file.arrayBuffer !== 'function') {
        return Response.json({ error: 'No audio was received. Tap Talk and speak again.' }, { status: 400 });
    }
    const check = validateAudioUpload({ type: file.type || '', size: file.size || 0 });
    if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
    if ((file.size || 0) > MAX_AUDIO_BYTES) {
        return Response.json({ error: 'That recording was too long.' }, { status: 413 });
    }

    const env = await cfEnv();
    const ai = env.AI || null;
    if (!ai) {
        return Response.json(
            { error: "Thoth's server hearing is unavailable here; type instead.", fallback: 'type' },
            { status: 503 }
        );
    }
    if (rateLimitExceeded(request)) {
        return Response.json({ error: 'Voice hearing limit reached for this hour; type instead.', fallback: 'type' }, { status: 429 });
    }

    try {
        const buffer = await file.arrayBuffer();
        const model = process.env.THOTH_STT_MODEL || STT_MODEL;
        const result = await ai.run(model, { audio: audioToBase64(buffer) });
        const { text, heard } = parseTranscription(result);
        return Response.json({ text, heard });
    } catch {
        return Response.json(
            { error: "Thoth could not make out that recording. Tap Talk and try again, or type.", fallback: 'type' },
            { status: 502 }
        );
    }
}

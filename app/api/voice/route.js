// Thoth's own voice: server text-to-speech via Cloudflare Workers AI
// (Deepgram Aura). MeloTTS was deprecated 2026-11-20, so Aura is the
// current TTS family. Default @cf/deepgram/aura-1 with the "zeus" speaker
// (deep, authoritative male) at $0.015/1k chars = ~1,364 Neurons/1k chars
// against the shared 10,000 free Neurons/day. Override with
// THOTH_VOICE_MODEL / THOTH_VOICE_SPEAKER (e.g. aura-2-en, double cost).
// Without the AI binding (local dev) returns 503 so the client falls back
// to browser speechSynthesis.

const MAX_CHARS = 500;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimitExceeded(request) {
    const limit = Number(process.env.THOTH_VOICE_RATE_LIMIT_PER_HOUR) || 60;
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown';
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= limit) {
        rateBuckets.set(ip, recent);
        return true;
    }
    recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

async function aiBinding() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env?.AI || null;
    } catch {
        return null;
    }
}

function cleanForSpeech(text) {
    return String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[#*_`>𓂀]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_CHARS);
}

export async function POST(request) {
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }
    const text = cleanForSpeech(body?.text);
    if (!text) return Response.json({ error: 'text is required.' }, { status: 400 });

    const ai = await aiBinding();
    if (!ai) {
        return Response.json(
            { error: "Thoth's server voice is unavailable here; use the browser voice.", fallback: 'browser' },
            { status: 503 }
        );
    }
    if (rateLimitExceeded(request)) {
        return Response.json({ error: 'Voice limit reached for this hour.', fallback: 'browser' }, { status: 429 });
    }

    const model = process.env.THOTH_VOICE_MODEL || '@cf/deepgram/aura-1';
    const speaker = process.env.THOTH_VOICE_SPEAKER || 'zeus';
    try {
        const result = await ai.run(
            model,
            { text, speaker, encoding: 'mp3' },
            { returnRawResponse: true }
        );
        if (result instanceof Response) {
            if (!result.ok) throw new Error(`TTS ${result.status}`);
            return new Response(result.body, {
                headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }
            });
        }
        // Some binding versions return a stream / buffer directly.
        const bodyOut = result instanceof ReadableStream || result instanceof ArrayBuffer ? result : result?.body;
        if (!bodyOut) throw new Error('TTS returned no audio');
        return new Response(bodyOut, {
            headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }
        });
    } catch {
        return Response.json(
            { error: "Thoth's server voice is resting; use the browser voice.", fallback: 'browser' },
            { status: 502 }
        );
    }
}

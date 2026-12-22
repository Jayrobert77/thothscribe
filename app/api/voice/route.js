// Thoth's own voice: server text-to-speech via Cloudflare Workers AI
// (Deepgram Aura). MeloTTS was deprecated 2026-11-20, so Aura is the
// current TTS family. Default @cf/deepgram/aura-1 with the "zeus" speaker
// (deep, authoritative male) at $0.015/1k chars = ~1,364 Neurons/1k chars
// against the shared 10,000 free Neurons/day. Override with
// THOTH_VOICE_MODEL / THOTH_VOICE_SPEAKER (e.g. aura-2-en, double cost).
// Without the AI binding (local dev) returns 503 so the client falls back
// to browser speechSynthesis.

import { getCachedVoice, putCachedVoice, vaultStatus } from '../../../lib/vault.js';
import { sessionTokenFromRequest, csrfOk, ownerTokenFromRequest } from '../../../lib/session-cookie.js';
import { sessionEmail } from '../../../lib/account.js';
import { kvBinding } from '../../../lib/kv.js';
import { verifyOwnerToken, OWNER_TOKEN_HEADER, OWNER_RATE_LIMIT_PER_HOUR } from '../../../lib/owner-access.js';
import { cleanForSpeech as cleanVoiceText, classifyVoiceError, VOICE_CHUNK_CHARS, THOTH_VOICE_PROFILE, auraResetAt, isAuraExhausted } from '../../../lib/voice-output.js';
const MAX_CHARS = VOICE_CHUNK_CHARS; // Aura ~1,364 Neurons/1k chars vs 10k/day shared pool
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

async function rateLimitExceeded(request, env) {
    let owner = false;
    try {
        const { token } = sessionTokenFromRequest(request);
        const email = kvBinding(env) && token ? await sessionEmail(kvBinding(env), token, Date.now()) : null;
        owner = Boolean(email && await verifyOwnerToken(env, ownerTokenFromRequest(request, OWNER_TOKEN_HEADER).token, { email }));
    } catch { owner = false; }
    const limit = owner ? 180 : (Number(process.env.THOTH_VOICE_RATE_LIMIT_PER_HOUR) || 15); // quota guardrail
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = ((forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown') + (owner ? ':owner' : '');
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

async function cfEnv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env || {};
    } catch { return {}; }
}

function cleanForSpeech(text) { return cleanVoiceText(text, MAX_CHARS); }

export async function POST(request) {
    if (!csrfOk(request, sessionTokenFromRequest(request).via)) {
        return Response.json({ error: 'That request could not be verified. Please reload Thoth and try again.' }, { status: 403 });
    }
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }
    const text = cleanForSpeech(body?.text);
    if (!text) return Response.json({ error: 'text is required.' }, { status: 400 });

    const env = await cfEnv(); const ai = env.AI || null;
    if (!ai) {
        return Response.json(
            { error: "Thoth's server voice is unavailable here; use the browser voice.", fallback: 'browser' },
            { status: 503 }
        );
    }
    if (await rateLimitExceeded(request, env)) {
        return Response.json({ error: 'Voice limit reached for this hour.', fallback: 'browser' }, { status: 429 });
    }

    const model = process.env.THOTH_VOICE_MODEL || THOTH_VOICE_PROFILE.model;
    const speaker = process.env.THOTH_VOICE_SPEAKER || THOTH_VOICE_PROFILE.speaker;
    const vault = vaultStatus(env).ready ? env.THOTH_VAULT : null;
    const cacheParts = { text, model, speaker };
    // Same-voice quota state: while Aura Neurons are exhausted, even a
    // cached greeting must fall back to browser voice, matching novel
    // replies, instead of opening in zeus and answering in another voice.
    let quotaState = null;
    if (vault) {
        try {
            const stateObj = await vault.get('voice-state/aura-quota.json');
            if (stateObj) quotaState = JSON.parse(await stateObj.text());
        } catch { quotaState = null; }
    }
    if (isAuraExhausted(quotaState)) {
        return Response.json(
            { error: "Thoth's server voice is resting; use the browser voice.", fallback: 'browser', code: 'quota_or_capacity' },
            { status: 429 }
        );
    }
    if (vault) { try { const hit = await getCachedVoice(vault, 'voice-cache@thoth.local', cacheParts); if (hit) return new Response(hit.body, { headers: { 'Content-Type':'audio/mpeg','Cache-Control':'no-store','X-Thoth-Voice-Cache':'hit','X-Thoth-Voice-Model':model,'X-Thoth-Voice-Speaker':speaker,'X-Thoth-Voice-Profile':THOTH_VOICE_PROFILE.id } }); } catch {} }
    try {
        const result = await ai.run(
            model,
            { text, speaker, encoding: 'mp3' },
            { returnRawResponse: true }
        );
        let audio;
        if (result instanceof Response) {
            if (!result.ok) { let detail=''; try { detail=(await result.text()).slice(0,240); } catch {} throw new Error(`TTS ${result.status} ${detail}`); }
            audio = await result.arrayBuffer();
        } else {
            const bodyOut = result instanceof ReadableStream || result instanceof ArrayBuffer ? result : result?.body;
            if (!bodyOut) throw new Error('TTS returned no audio');
            audio = bodyOut instanceof ArrayBuffer ? bodyOut : await new Response(bodyOut).arrayBuffer();
        }
        if (!audio || audio.byteLength < 800) throw new Error('TTS returned empty audio');
        if (vault) { try { await putCachedVoice(vault, 'voice-cache@thoth.local', cacheParts, audio); } catch {} }
        if (vault && quotaState) { try { await vault.delete('voice-state/aura-quota.json'); } catch {} }
        return new Response(audio, { headers: { 'Content-Type':'audio/mpeg','Cache-Control':'no-store','X-Thoth-Voice-Cache':'miss','X-Thoth-Voice-Model':model,'X-Thoth-Voice-Speaker':speaker,'X-Thoth-Voice-Profile':THOTH_VOICE_PROFILE.id,'X-Thoth-Voice-Chars':String(text.length) } });
    } catch (error) {
        const code = classifyVoiceError(error);
        if (vault && code === 'quota_or_capacity') {
            try {
                await vault.put('voice-state/aura-quota.json',
                    JSON.stringify({ exhaustedUntil: auraResetAt(), at: Date.now() }),
                    { httpMetadata: { contentType: 'application/json' } });
            } catch { /* state is best-effort; client session lock still applies */ }
        }
        return Response.json(
            { error: "Thoth's server voice is resting; use the browser voice.", fallback: 'browser', code },
            { status: code === 'quota_or_capacity' ? 429 : 502 }
        );
    }
}

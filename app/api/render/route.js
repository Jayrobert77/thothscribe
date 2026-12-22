// /api/render — The Inventor renders for real (Jay, 2026-12-20).
// Photo: 1 FLUX.1 schnell frame. Video: 3 frames the browser
// assembles into a downloadable creation-light video (Workers AI has
// no text-to-video model — labelled honestly, never faked).
// Existing AI binding only: no new key, no new spend. Hard rate limit
// because Neurons are shared with brain + voice. Signed-in renders
// also save to the seeker's R2 vault when the vault is ready.
import { validateRenderInput, buildRenderPrompts, videoPack, classifyRenderError, extractImageBase64, hordePayload, extractHordeImage, HORDE_API, HORDE_ANON_KEY, IMAGE_MODEL, NEURONS_PER_IMAGE_EST } from '../../../lib/render.js';
import { sessionTokenFromRequest, csrfOk, ownerTokenFromRequest } from '../../../lib/session-cookie.js';
import { sessionEmail } from '../../../lib/account.js';
import { kvBinding } from '../../../lib/kv.js';
import { vaultStatus, putUpload } from '../../../lib/vault.js';
import { verifyOwnerToken, OWNER_TOKEN_HEADER } from '../../../lib/owner-access.js';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

async function cfEnv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env || {};
    } catch { return {}; }
}

async function caller(request, env) {
    let email = null;
    let owner = false;
    try {
        const { token } = sessionTokenFromRequest(request);
        email = kvBinding(env) && token ? await sessionEmail(kvBinding(env), token, Date.now()) : null;
        owner = Boolean(email && await verifyOwnerToken(env, ownerTokenFromRequest(request, OWNER_TOKEN_HEADER).token, { email }));
    } catch { /* anonymous render still allowed, tighter limit */ }
    return { email, owner };
}

function rateLimited(request, owner, cost) {
    const limit = owner ? 36 : 6; // frames per hour, quota guardrail (FLUX shares Neuron pool)
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = ((forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown') + (owner ? ':owner' : '');
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length + cost > limit) {
        rateBuckets.set(ip, recent);
        return true;
    }
    for (let i = 0; i < cost; i++) recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(bin);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Pollinations Classic fallback: free, no key, Sana model, one image
// per 45s per IP. Prompt travels in the public URL, so health/UI
// label it. Sequential frames respect the pacing rule.
async function pollinationsRender(input, prompts) {
    const sizes = { portrait: [512, 768], square: [768, 768], landscape: [768, 512] };
    const [width, height] = sizes[input.aspect] || sizes.portrait;
    const images = [];
    for (let i = 0; i < prompts.length; i++) {
        if (i > 0) await sleep(46000);
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompts[i].prompt)}?width=${width}&height=${height}&seed=${(input.seed + i) % 1000000}&safe=true`;
        const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
        const mime = res.headers.get('content-type')?.split(';')[0] || '';
        if (!res.ok || !mime.startsWith('image/')) {
            const text = await res.text().catch(() => '');
            throw new Error(`Pollinations failed (${res.status}): ${text.replace(/\s+/g, ' ').slice(0, 180)}`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length < 5000) throw new Error('Pollinations returned a placeholder-sized image.');
        images.push({ beat: prompts[i].beat, prompt: prompts[i].prompt, dataUri: `data:${mime};base64,${bytesToBase64(bytes)}`, mime });
    }
    return { images, model: 'Pollinations Classic · Sana' };
}

// AI Horde fallback: submit all frames first, then poll in parallel.
// Anonymous community queue can be slow, so cap the wait and report
// the real queue error instead of hanging or faking an image.
async function hordeRender(env, input, prompts) {
    const headers = {
        'content-type': 'application/json',
        apikey: env.AI_HORDE_API_KEY || HORDE_ANON_KEY,
        'Client-Agent': 'Thoth:1.0:thothscribe.masterjay7780.workers.dev'
    };
    const jobs = [];
    for (let i = 0; i < prompts.length; i++) {
        const res = await fetch(`${HORDE_API}/generate/async`, {
            method: 'POST',
            headers,
            body: JSON.stringify(hordePayload(prompts[i].prompt, { ...input, seed: input.seed + i })),
            signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.id) throw new Error(`AI Horde submit failed (${res.status}): ${data.message || data.rc || 'no job id'}`);
        jobs.push(data.id);
    }
    const deadline = Date.now() + 105000;
    const images = new Array(prompts.length).fill(null);
    let model = '';
    while (images.some((x) => !x) && Date.now() < deadline) {
        await sleep(3000);
        for (let i = 0; i < jobs.length; i++) {
            if (images[i]) continue;
            const checkRes = await fetch(`${HORDE_API}/generate/check/${jobs[i]}`, { headers, signal: AbortSignal.timeout(10000) });
            const check = await checkRes.json().catch(() => ({}));
            if (check.faulted) throw new Error('AI Horde job faulted in the community queue.');
            if (!check.done) continue;
            const statusRes = await fetch(`${HORDE_API}/generate/status/${jobs[i]}`, { headers, signal: AbortSignal.timeout(15000) });
            const status = await statusRes.json().catch(() => ({}));
            const gen = extractHordeImage(status);
            if (!gen) throw new Error('AI Horde finished without an image.');
            if (gen.censored) throw new Error('AI Horde censored that scene. Reword it and try again.');
            model = gen.model || model;
            let dataUri;
            let mime = 'image/webp';
            if (/^https?:\/\//.test(gen.img)) {
                const imgRes = await fetch(gen.img, { signal: AbortSignal.timeout(20000) });
                if (!imgRes.ok) throw new Error(`AI Horde image download failed (${imgRes.status}).`);
                mime = imgRes.headers.get('content-type')?.split(';')[0] || mime;
                dataUri = `data:${mime};base64,${bytesToBase64(new Uint8Array(await imgRes.arrayBuffer()))}`;
            } else {
                dataUri = `data:${mime};base64,${gen.img}`;
            }
            images[i] = { beat: prompts[i].beat, prompt: prompts[i].prompt, dataUri, mime };
        }
    }
    if (images.some((x) => !x)) throw new Error('AI Horde community queue timed out after 105 seconds. Try again in a moment.');
    return { images, model: model ? `AI Horde · ${model}` : 'AI Horde community GPU' };
}

export async function POST(request) {
    if (!csrfOk(request, sessionTokenFromRequest(request).via)) {
        return Response.json({ ok: false, error: 'That request could not be verified. Please reload Thoth and try again.' }, { status: 403 });
    }
    let body;
    try { body = await request.json(); } catch {
        return Response.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
    }
    const input = validateRenderInput(body);
    if (!input.ok) return Response.json({ ok: false, error: input.error }, { status: input.status });

    const env = await cfEnv();
    const ai = env.AI || null;
    const { email, owner } = await caller(request, env);
    if (rateLimited(request, owner, input.count)) {
        return Response.json({ ok: false, code: 'rate_limited', error: owner ? 'Owner render safety ceiling reached for this hour.' : 'Render limit reached for this hour — it protects the shared free brain allowance. Try again later.' }, { status: 429 });
    }

    let model = env.THOTH_IMAGE_MODEL || IMAGE_MODEL;
    const prompts = buildRenderPrompts(input);
    let images = [];
    let provider = 'cloudflare-workers-ai';
    let fallbackFrom = '';
    try {
        if (!ai) throw new Error('Workers AI binding unavailable');
        for (let i = 0; i < prompts.length; i++) {
            // Live model rejects seed (5006, Jay 2026-12-21) and the
            // old retry masked the real quota error behind it.
            // Prompt-only is the proven contract.
            const result = await ai.run(model, { prompt: prompts[i].prompt });
            const b64 = extractImageBase64(result);
            if (!b64) throw new Error('image model returned no image');
            images.push({
                beat: prompts[i].beat,
                prompt: prompts[i].prompt,
                dataUri: `data:image/jpeg;base64,${b64}`,
                mime: 'image/jpeg'
            });
        }
    } catch (err) {
        const c = classifyRenderError(err);
        fallbackFrom = String(err?.message || err || '').replace(/\s+/g, ' ').slice(0, 240);
        if (c.code === 'safety') {
            return Response.json({ ok: false, code: c.code, error: c.error, detail: fallbackFrom }, { status: c.status });
        }
        try {
            let fallback;
            try {
                fallback = await pollinationsRender(input, prompts);
                provider = 'pollinations';
            } catch (pollErr) {
                try {
                    fallback = await hordeRender(env, input, prompts);
                    provider = 'ai-horde';
                } catch (hordeErr) {
                    throw new Error(`${String(pollErr?.message || pollErr)} | ${String(hordeErr?.message || hordeErr)}`);
                }
            }
            images = fallback.images;
            model = fallback.model;
        } catch (fallbackErr) {
            const detail = `${fallbackFrom} | fallback: ${String(fallbackErr?.message || fallbackErr || '').replace(/\s+/g, ' ').slice(0, 240)}`;
            return Response.json({ ok: false, code: c.code, error: c.error, detail }, { status: c.status });
        }
    }

    // Signed-in: save frames to the seeker's vault (best effort —
    // a vault hiccup never loses the render they already have).
    let saved = [];
    if (email && vaultStatus(env).ready) {
        for (let i = 0; i < images.length; i++) {
            try {
                const bytes = base64ToBytes(images[i].dataUri.split(',')[1]);
                const mime = images[i].mime || 'image/jpeg';
                const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
                const name = `inventor-${images[i].beat}-${input.seed + i}.${ext}`;
                const r = await putUpload(env.THOTH_VAULT, email, {
                    name, body: bytes, size: bytes.length, contentType: mime
                });
                if (r.status === 201) saved.push(r.json.file);
            } catch { /* render still returned */ }
        }
    }

    return Response.json({
        ok: true,
        kind: input.count === 3 ? 'video-frames' : 'photo',
        model,
        provider,
        ...(fallbackFrom ? { fallbackFrom } : {}),
        seed: input.seed,
        style: input.style,
        aspect: input.aspect,
        neuronsEst: provider !== 'cloudflare-workers-ai' ? 0 : NEURONS_PER_IMAGE_EST * images.length,
        images,
        savedToVault: saved,
        ...(input.count === 3 ? { videoPack: videoPack(input) } : {})
    }, { headers: { 'Cache-Control': 'no-store' } });
}

// /api/render — The Inventor renders for real (Jay, 2026-12-20).
// Photo: 1 FLUX.1 schnell frame. Video: 3 frames the browser
// assembles into a downloadable creation-light video (Workers AI has
// no text-to-video model — labelled honestly, never faked).
// Existing AI binding only: no new key, no new spend. Hard rate limit
// because Neurons are shared with brain + voice. Signed-in renders
// also save to the seeker's R2 vault when the vault is ready.
import { validateRenderInput, buildRenderPrompts, videoPack, classifyRenderError, extractImageBase64, IMAGE_MODEL, IMAGE_STEPS, NEURONS_PER_IMAGE_EST } from '../../../lib/render.js';
import { sessionTokenFromRequest, csrfOk } from '../../../lib/session-cookie.js';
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
        owner = Boolean(email && await verifyOwnerToken(env, request.headers.get(OWNER_TOKEN_HEADER) || '', { email }));
    } catch { /* anonymous render still allowed, tighter limit */ }
    return { email, owner };
}

function rateLimited(request, owner, cost) {
    const limit = owner ? 120 : 12; // frames per hour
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
    if (!ai) {
        return Response.json({ ok: false, code: 'no_ai_binding', error: 'Rendering needs the live Thoth app (Workers AI). Here the Inventor can still build the creation pack.' }, { status: 503 });
    }
    const { email, owner } = await caller(request, env);
    if (rateLimited(request, owner, input.count)) {
        return Response.json({ ok: false, code: 'rate_limited', error: owner ? 'Owner render safety ceiling reached for this hour.' : 'Render limit reached for this hour — it protects the shared free brain allowance. Try again later.' }, { status: 429 });
    }

    const model = env.THOTH_IMAGE_MODEL || IMAGE_MODEL;
    const prompts = buildRenderPrompts(input);
    const images = [];
    try {
        for (let i = 0; i < prompts.length; i++) {
            let result;
            try {
                result = await ai.run(model, {
                    prompt: prompts[i].prompt,
                    steps: IMAGE_STEPS,
                    seed: (input.seed + i) % 1000000
                });
            } catch (firstErr) {
                // Some model revisions reject optional params; one
                // prompt-only retry before giving up.
                try {
                    result = await ai.run(model, { prompt: prompts[i].prompt });
                } catch {
                    throw firstErr;
                }
            }
            const b64 = extractImageBase64(result);
            if (!b64) throw new Error('image model returned no image');
            images.push({
                beat: prompts[i].beat,
                prompt: prompts[i].prompt,
                dataUri: `data:image/jpeg;base64,${b64}`
            });
        }
    } catch (err) {
        const c = classifyRenderError(err);
        const detail = String(err?.message || err || '').replace(/\s+/g, ' ').slice(0, 240);
        return Response.json({ ok: false, code: c.code, error: c.error, detail }, { status: c.status });
    }

    // Signed-in: save frames to the seeker's vault (best effort —
    // a vault hiccup never loses the render they already have).
    let saved = [];
    if (email && vaultStatus(env).ready) {
        for (let i = 0; i < images.length; i++) {
            try {
                const bytes = base64ToBytes(images[i].dataUri.split(',')[1]);
                const name = `inventor-${images[i].beat}-${input.seed + i}.jpg`;
                const r = await putUpload(env.THOTH_VAULT, email, {
                    name, body: bytes, size: bytes.length, contentType: 'image/jpeg'
                });
                if (r.status === 201) saved.push(r.json.file);
            } catch { /* render still returned */ }
        }
    }

    return Response.json({
        ok: true,
        kind: input.count === 3 ? 'video-frames' : 'photo',
        model,
        seed: input.seed,
        style: input.style,
        aspect: input.aspect,
        neuronsEst: NEURONS_PER_IMAGE_EST * images.length,
        images,
        savedToVault: saved,
        ...(input.count === 3 ? { videoPack: videoPack(input) } : {})
    }, { headers: { 'Cache-Control': 'no-store' } });
}

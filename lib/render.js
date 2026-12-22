// Inventor real rendering (Jay, 2026-12-20): photo render via
// Cloudflare Workers AI FLUX.1 [schnell] on the existing AI binding —
// no new key, no new spend. Workers AI has no text-to-video model, so
// video is honest creation-light: 3 rendered frames assembled in the
// browser (canvas + MediaRecorder) into a real downloadable video
// with motion and captions. Never claim a text-to-video model ran.
//
// Cost honesty: FLUX.1 schnell is the cheapest Workers AI image model
// (~58 Neurons for a 1024px image at 4 steps against the shared
// 10,000 free Neurons/day pool that also feeds brain + voice). The
// route rate-limits hard so rendering cannot starve chat.

export const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const IMAGE_STEPS = 4;
export const MAX_PROMPT_CHARS = 900;
export const NEURONS_PER_IMAGE_EST = 58;
export const HORDE_API = 'https://stablehorde.net/api/v2';
export const HORDE_ANON_KEY = '0000000000';
export const HORDE_SIZES = {
    square: { width: 512, height: 512 },
    portrait: { width: 512, height: 768 },
    landscape: { width: 768, height: 512 }
};

export const RENDER_STYLES = {
    cinematic: 'cinematic film still, dramatic golden light, shallow depth of field, rich color, ultra detailed',
    photo: 'photorealistic, natural light, sharp focus, true skin texture, editorial photography',
    poster: 'bold poster art, black and gold, dramatic composition, high contrast, print-ready',
    anime: 'anime key visual, clean line art, vibrant color, expressive faces',
    sacred: 'sacred geometry motifs, gold ibis and Egyptian temple detail, black and gold, reverent light'
};

export const RENDER_ASPECTS = {
    square: { label: 'Square 1:1', composition: 'square composition, subject centered with breathing room', width: 1024, height: 1024 },
    portrait: { label: 'Portrait 9:16', composition: 'vertical portrait composition for phone/TikTok, subject large in frame, headroom above', width: 720, height: 1280 },
    landscape: { label: 'Landscape 16:9', composition: 'wide cinematic landscape composition, subject on a rule-of-thirds line', width: 1280, height: 720 }
};

const BLOCKED = [
    /\b(child|children|kid|kids|minor|teen|underage|young girl|young boy)\b[^.]{0,60}\b(sex|nude|naked|erotic|lingerie)\b/i,
    /\b(sex|nude|naked|erotic|lingerie)\b[^.]{0,60}\b(child|children|kid|kids|minor|teen|underage)\b/i
];

export function validateRenderInput(body = {}) {
    const prompt = String(body.prompt || '').replace(/\s+/g, ' ').trim();
    if (prompt.length < 3) return { ok: false, status: 400, error: 'Describe the photo or video scene first — a few words is enough.' };
    if (prompt.length > MAX_PROMPT_CHARS) return { ok: false, status: 400, error: `Keep the scene under ${MAX_PROMPT_CHARS} characters.` };
    if (BLOCKED.some((re) => re.test(prompt))) return { ok: false, status: 400, error: 'Thoth will not render that scene. Describe a different one.' };
    const style = RENDER_STYLES[body.style] ? body.style : 'cinematic';
    const aspect = RENDER_ASPECTS[body.aspect] ? body.aspect : 'portrait';
    const count = body.count === 3 ? 3 : 1;
    const seed = Number.isInteger(body.seed) && body.seed >= 0 && body.seed < 2 ** 31
        ? body.seed
        : Math.floor(Math.random() * 1_000_000_000);
    return { ok: true, prompt, style, aspect, count, seed };
}

// One hero prompt for a photo; three beat prompts for a video so the
// frames tell a story (opening hook -> action -> finale) with the
// same subject/style language in every frame for continuity.
export function buildRenderPrompts({ prompt, style, aspect, count }) {
    const look = `${RENDER_STYLES[style]}, ${RENDER_ASPECTS[aspect].composition}, no text, no watermark, no logo`;
    if (count === 1) return [{ beat: 'hero', prompt: `${prompt}. ${look}` }];
    return [
        { beat: 'opening', prompt: `Opening shot: ${prompt}. Wide establishing view, the moment before it begins. ${look}` },
        { beat: 'action', prompt: `Action shot: ${prompt}. Closer, mid-motion, emotion on faces, energy peak. ${look}` },
        { beat: 'finale', prompt: `Finale shot: ${prompt}. Golden closing moment, subjects looking toward camera, warm resolution. ${look}` }
    ];
}

export function videoPack({ prompt, style, aspect }) {
    const a = RENDER_ASPECTS[aspect];
    return {
        kind: 'creation-light-video',
        honestNote: 'Workers AI has no text-to-video model yet. This video is 3 real FLUX frames rendered in Thoth, assembled in your browser with camera motion and captions — a real downloadable video, not a text-to-video model render.',
        durationSeconds: 7.5,
        width: a.width,
        height: a.height,
        shots: [
            { beat: 'opening', seconds: '0.0-2.5', camera: 'slow push-in', caption: prompt.slice(0, 80) },
            { beat: 'action', seconds: '2.5-5.0', camera: 'gentle pan across', caption: '' },
            { beat: 'finale', seconds: '5.0-7.5', camera: 'slow pull-back, hold', caption: 'Created with Thoth — The Inventor' }
        ],
        style,
        aspect
    };
}

// Workers AI image results have arrived in several shapes across
// model/binding versions: { image: base64 }, { result: { image } },
// a bare base64 string, or raw bytes. Accept all of them so a shape
// change never reads as a provider failure.
export function extractImageBase64(result) {
    if (!result) return '';
    if (typeof result === 'string') return result;
    if (result instanceof Uint8Array || result instanceof ArrayBuffer) {
        const bytes = result instanceof Uint8Array ? result : new Uint8Array(result);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return btoa(bin);
    }
    if (typeof result.image === 'string') return result.image;
    if (result.result) return extractImageBase64(result.result);
    return '';
}

// Free fallback when the shared Workers AI Neuron pool is exhausted
// (live 2026-12-21: FLUX rejected seed with 5006, then prompt-only hit
// 4006 daily-free-allocation). AI Horde is a volunteer community GPU
// network; anonymous key, NSFW off + censor on. The prompt leaves
// Thoth for that network, so the UI/health label it plainly.
export function hordePayload(prompt, { style, aspect, seed }) {
    const size = HORDE_SIZES[aspect] || HORDE_SIZES.portrait;
    return {
        prompt,
        params: {
            sampler_name: 'k_euler_a',
            cfg_scale: 7,
            seed: String(seed),
            height: size.height,
            width: size.width,
            steps: 20,
            n: 1,
            karras: true
        },
        nsfw: false,
        censor_nsfw: true,
        trusted_workers: false,
        shared_workers: false,
        r2: true,
        models: [style === 'anime' ? 'Anything Diffusion' : 'stable_diffusion']
    };
}

export function extractHordeImage(status) {
    const gen = status?.generations?.find((g) => g?.img);
    if (!gen) return null;
    return { img: gen.img, model: gen.model || '', seed: gen.seed || '', censored: Boolean(gen.censored) };
}

export function classifyRenderError(err) {
    const msg = String(err?.message || err || '');
    const status = Number(err?.status) || Number((msg.match(/\b(400|401|403|404|410|429|500|502|503)\b/) || [])[1]) || 0;
if (status === 429 || /quota|neurons|allowance|rate.?limit|3036|3040|4006|daily free allocation/i.test(msg)) {
        return { status: 429, code: 'quota_or_capacity', error: "Today's free Workers AI allowance is used up (it resets at 4pm Pacific). Nothing was charged. Try again after the reset, or ask the Inventor for the creation pack now." };
    }
    if (/5035|workers paid|paid plan/i.test(msg) || status === 403) {
        return { status: 503, code: 'paid_plan_required', error: 'That image model needs the Workers Paid plan on this account. Nothing was charged. The creation pack still works — ask the Inventor for the pack.' };
    }
    if (/5006|unevaluated properties|additional properties/i.test(msg)) {
        return { status: 502, code: 'invalid_model_params', error: 'The image model rejected a render setting. Nothing was charged.' };
    }
    if (status === 410 || status === 404 || /model.*(not found|retired|deprecated|unavailable)/i.test(msg)) {
        return { status: 503, code: 'model_unavailable', error: 'The image model is unavailable right now. Nothing was charged.' };
    }
    if (/safety|content.?policy|flagged|moderation/i.test(msg)) {
        return { status: 400, code: 'safety', error: 'The image model refused that scene. Reword it and try again.' };
    }
    return { status: 502, code: 'provider_error', error: 'The Inventor could not render just now. Nothing was charged — try again in a moment.' };
}

export function renderHealth(env = {}) {
    return {
        photo: {
            ready: Boolean(env.AI),
            model: env.THOTH_IMAGE_MODEL || IMAGE_MODEL,
            steps: IMAGE_STEPS,
            neuronsPerImageEst: NEURONS_PER_IMAGE_EST,
            note: 'Real photo render in Thoth via Workers AI FLUX.1 schnell (prompt-only; live model rejects seed) on the existing AI binding; shares the 10,000 free Neurons/day pool with brain+voice; rate-limited so chat is not starved',
            fallback: 'Pollinations Classic free image API (Sana, no key, 1 image/45s per IP, prompt in public URL) then AI Horde free community GPU network (anonymous, NSFW off/censored; Cloudflare egress IP may be timed out) when Workers AI quota/paid/provider gates block FLUX; result labelled with real provider/model'
        },
        video: {
            ready: Boolean(env.AI),
            kind: 'creation-light-video',
            frames: 3,
            note: 'No text-to-video model on Workers AI: 3 rendered frames assembled in-browser (canvas/MediaRecorder) into a downloadable video with motion+captions. Honest label shown in UI.'
        }
    };
}

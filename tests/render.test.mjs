import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRenderInput, buildRenderPrompts, videoPack, classifyRenderError, extractImageBase64, hordePayload, extractHordeImage, renderHealth, IMAGE_MODEL } from '../lib/render.js';
import { brainHealth } from '../lib/health.js';

test('render input: defaults, clamps, rejects empty/blocked', () => {
    const ok = validateRenderInput({ prompt: '  gold   ibis over the Nile  ' });
    assert.equal(ok.ok, true);
    assert.equal(ok.prompt, 'gold ibis over the Nile');
    assert.equal(ok.style, 'cinematic');
    assert.equal(ok.aspect, 'portrait');
    assert.equal(ok.count, 1);
    assert.equal(validateRenderInput({ prompt: 'x' }).ok, false);
    assert.equal(validateRenderInput({ prompt: 'a'.repeat(901) }).ok, false);
    assert.equal(validateRenderInput({ prompt: 'nude child portrait' }).ok, false);
    assert.equal(validateRenderInput({ prompt: 'cathedral', count: 3, style: 'nope', aspect: 'nope' }).count, 3);
    assert.equal(validateRenderInput({ prompt: 'cathedral', count: 9 }).count, 1);
});

test('photo = 1 hero prompt; video = 3 story beats with continuity language', () => {
    const photo = buildRenderPrompts({ prompt: 'Jay singing at a cathedral mic', style: 'cinematic', aspect: 'portrait', count: 1 });
    assert.equal(photo.length, 1);
    assert.match(photo[0].prompt, /Jay singing/);
    assert.match(photo[0].prompt, /no text, no watermark/);
    const video = buildRenderPrompts({ prompt: 'Jay singing at a cathedral mic', style: 'sacred', aspect: 'portrait', count: 3 });
    assert.deepEqual(video.map((v) => v.beat), ['opening', 'action', 'finale']);
    for (const v of video) assert.match(v.prompt, /Jay singing at a cathedral mic/);
});

test('video pack is honest: creation-light, no text-to-video claim', () => {
    const pack = videoPack({ prompt: 'cathedral concert', style: 'cinematic', aspect: 'portrait' });
    assert.equal(pack.kind, 'creation-light-video');
    assert.match(pack.honestNote, /no text-to-video model/i);
    assert.equal(pack.shots.length, 3);
    assert.equal(pack.width, 720);
    assert.equal(pack.height, 1280);
});

test('render errors classify quota / paid / safety without leaking', () => {
    assert.equal(classifyRenderError(new Error('429 neurons allowance')).code, 'quota_or_capacity');
    assert.equal(classifyRenderError(new Error('5035 Workers Paid')).code, 'paid_plan_required');
    assert.equal(classifyRenderError(new Error('content policy flagged')).code, 'safety');
    assert.match(classifyRenderError(new Error('429')).error, /Nothing was charged/);
});

test('health reports inventor render readiness + version marker', () => {
    const h = renderHealth({ AI: {} });
    assert.equal(h.photo.ready, true);
    assert.equal(h.photo.model, IMAGE_MODEL);
    assert.equal(h.video.kind, 'creation-light-video');
    const brain = brainHealth({ AI: {} });
    assert.match(brain.version, /\+inventor-render\+everyday-first\+free-brains\+keeper-everyday\+quota-guardrails\+mission-control\+owner-httponly\+warm-greeting\+v2-think-eval-cache\+checkout-plan-granting\+agent-workflow\+departments-goals\+task-board\+sharper-free\+working-avatar\+render-fix-horde-fallback\+pollinations-fallback\+top-bottom-audit\+voice-outcomes\+same-voice\+voice-quota-consistency$/);
    assert.equal(brain.readiness.inventorRender.photo.ready, true);
});

test('extractImageBase64 accepts every Workers AI result shape', () => {
    assert.equal(extractImageBase64({ image: 'abc' }), 'abc');
    assert.equal(extractImageBase64({ result: { image: 'def' } }), 'def');
    assert.equal(extractImageBase64('ghi'), 'ghi');
    assert.equal(extractImageBase64(new Uint8Array([104, 105])), Buffer.from('hi').toString('base64'));
    assert.equal(extractImageBase64(null), '');
    assert.equal(extractImageBase64({}), '');
});

test('live render failures: seed rejection + neuron exhaustion classify honestly', () => {
    assert.equal(classifyRenderError(new Error("5006: Additional or unevaluated properties '/seed' at '/' not allowed")).code, 'invalid_model_params');
    assert.equal(classifyRenderError(new Error('4006: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare Workers Paid plan')).code, 'quota_or_capacity');
});

test('AI Horde fallback payload is anonymous-safe and extractable', () => {
    const p = hordePayload('about bugs', { style: 'cinematic', aspect: 'portrait', seed: 7 });
    assert.equal(p.nsfw, false);
    assert.equal(p.censor_nsfw, true);
    assert.deepEqual([p.params.width, p.params.height], [512, 768]);
    assert.deepEqual(p.models, ['stable_diffusion']);
    assert.equal(extractHordeImage({ generations: [{ img: 'https://example.test/x.webp', model: 'stable_diffusion' }] }).model, 'stable_diffusion');
    assert.equal(extractHordeImage({ generations: [] }), null);
});

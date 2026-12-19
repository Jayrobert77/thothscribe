import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectWorkersStream, workersResultText } from '../lib/streaming.js';
import { JS_SANDBOX_WORKER_SOURCE } from '../lib/js-sandbox.js';
import security from '../lib/security-headers.cjs';

const enc = new TextEncoder();
function sseStreamOf(frames) {
    return new ReadableStream({
        start(controller) {
            for (const f of frames) controller.enqueue(enc.encode(f));
            controller.close();
        }
    });
}

test('Workers stream: deltas forwarded and full text returned (firstDelta bug regression)', async () => {
    const sent = [];
    const raw = sseStreamOf([
        'data: {"response":"Hello "}\n\n',
        'data: {"choices":[{"delta":{"content":"seeker"}}]}\r\n\r\n',
        'data: [DONE]\n\n'
    ]);
    const full = await collectWorkersStream(raw, (o) => sent.push(o));
    assert.equal(full, 'Hello seeker');
    assert.deepEqual(sent.map((s) => s.text), ['Hello ', 'seeker']);
});

test('Workers stream: reasoning deltas hidden, split frames reassembled', async () => {
    const sent = [];
    const raw = sseStreamOf([
        'data: {"choices":[{"delta":{"reasoning_content":"secret"}}]}\n\ndata: {"resp',
        'onse":"shown"}\n\n'
    ]);
    assert.equal(await collectWorkersStream(raw, (o) => sent.push(o)), 'shown');
    assert.ok(!sent.some((s) => s.text.includes('secret')));
});

test('Workers stream: plain finished-text result passes through', async () => {
    assert.equal(await collectWorkersStream({ response: ' whole answer ' }, () => {}), 'whole answer');
    assert.equal(workersResultText({ choices: [{ message: { content: 'x' } }] }), 'x');
    assert.equal(await collectWorkersStream(null, () => {}), '');
});

test('Workers stream: first-delta timeout throws with empty partial', async () => {
    const raw = new ReadableStream({ start() { /* never emits */ } });
    await assert.rejects(
        collectWorkersStream(raw, () => {}, { firstDeltaMs: 30, deadlineMs: 1000 }),
        (err) => /timeout/.test(err.message) && err.partial === ''
    );
});

test('Workers stream: mid-stream error carries partial already sent', async () => {
    let sent = [];
    const raw = new ReadableStream({
        start(controller) {
            controller.enqueue(enc.encode('data: {"response":"part "}\n\n'));
            setTimeout(() => controller.error(new Error('boom 503')), 10);
        }
    });
    await assert.rejects(
        collectWorkersStream(raw, (o) => sent.push(o)),
        (err) => err.partial === 'part '
    );
    assert.equal(sent[0].text, 'part ');
});

test('security headers: CSP present, no unsafe-eval, framing denied, mic self only', () => {
    const map = Object.fromEntries(security.SECURITY_HEADERS.map((h) => [h.key, h.value]));
    assert.match(map['Content-Security-Policy'], /default-src 'self'/);
    assert.match(map['Content-Security-Policy'], /frame-ancestors 'none'/);
    assert.match(map['Content-Security-Policy'], /connect-src 'self'/);
    assert.match(map['Content-Security-Policy'], /worker-src 'self'/);
    assert.ok(!map['Content-Security-Policy'].includes('unsafe-eval'));
    assert.equal(map['X-Content-Type-Options'], 'nosniff');
    assert.equal(map['X-Frame-Options'], 'DENY');
    assert.match(map['Permissions-Policy'], /microphone=\(self\)/);
    assert.match(map['Permissions-Policy'], /camera=\(\)/);
    // next.config and public/_headers carry the same set
    const cfg = readFileSync(new URL('../next.config.js', import.meta.url), 'utf8');
    assert.match(cfg, /SECURITY_HEADERS/);
    const headersFile = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
    assert.match(headersFile, /Content-Security-Policy: default-src 'self'/);
});

test('run js sandbox: worker source removes network, page has no new Function', () => {
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'Worker']) {
        assert.ok(JS_SANDBOX_WORKER_SOURCE.includes(`'${name}'`), name);
    }
    assert.ok(!JS_SANDBOX_WORKER_SOURCE.includes('localStorage'));
    const page = readFileSync(new URL('../app/page.jsx', import.meta.url), 'utf8');
    assert.ok(!page.includes('new Function'));
    assert.match(page, /runJsSandboxed/);
});

test('route: streaming fallback uses collectWorkersStream + non-stream retry before demo', () => {
    const route = readFileSync(new URL('../app/api/generate/route.js', import.meta.url), 'utf8');
    assert.match(route, /collectWorkersStream\(raw, send\)/);
    // non-stream retry sits between stream attempt and demo fallback
    const streamIdx = route.indexOf('collectWorkersStream(raw, send)');
    const retryIdx = route.indexOf('full = await runWorkersAi(ai, input);', streamIdx);
    const demoIdx = route.indexOf('// Fallbacks: OpenAI finished text, else demo', streamIdx);
    assert.ok(streamIdx > 0 && retryIdx > streamIdx && demoIdx > retryIdx);
    // the undefined-variable bug pattern is gone from the workers block
    assert.ok(!route.slice(streamIdx, demoIdx).includes('if (firstDelta)'));
});

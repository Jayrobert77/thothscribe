// Streaming helpers for /api/generate (2026-12-18 critique fix).
//
// Root cause of the live "browser chat falls back to demo" bug: the
// Workers AI streaming fallback in the route referenced an undefined
// `firstDelta` variable, so the first real delta threw a ReferenceError
// before it was appended, the catch swallowed it, and the seeker got the
// canned demo reply even though the same prompt worked non-streamed.
// This module owns that loop so it is unit-testable with fake streams.

import { sseDeltaText } from './brain.js';

export const WORKERS_STREAM_FIRST_DELTA_MS = 25000;
export const WORKERS_STREAM_DEADLINE_MS = 60000;

function timeoutError(label) {
    const err = new Error(`${label} timeout`);
    err.code = 'timeout';
    return err;
}

// Extract finished text from a non-stream Workers AI result (some model
// builds ignore stream:true and return the whole object).
export function workersResultText(result) {
    if (!result || typeof result !== 'object') return '';
    if (typeof result.response === 'string') return result.response.trim();
    const choice = result.choices?.[0]?.message?.content;
    if (typeof choice === 'string') return choice.trim();
    if (typeof result.output_text === 'string') return result.output_text.trim();
    const parts = (result.output || [])
        .filter((o) => o?.type === 'message' || o?.content)
        .flatMap((o) => (Array.isArray(o.content) ? o.content : []))
        .map((c) => c?.text || '')
        .filter(Boolean);
    return parts.join('\n').trim();
}

// Consume a Workers AI stream:true result, forwarding each text delta to
// send({type:'delta',text}) as it arrives. Returns the full text.
// - Plain (non-stream) results are returned as finished text.
// - First-delta and overall deadlines bound the wait; on timeout the
//   reader is cancelled and an error with .partial (text already sent)
//   is thrown so the caller can finish with the partial instead of
//   appending a second, different answer after visible deltas.
// - Any mid-stream error likewise carries .partial.
export async function collectWorkersStream(raw, send, {
    firstDeltaMs = WORKERS_STREAM_FIRST_DELTA_MS,
    deadlineMs = WORKERS_STREAM_DEADLINE_MS
} = {}) {
    if (!raw || typeof raw.getReader !== 'function') {
        return workersResultText(raw);
    }
    const reader = raw.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    const started = Date.now();
    let firstDeltaAt = null;

    const emitFrame = (frame) => {
        for (const line of frame.split('\n')) {
            const trimmed = line.replace(/\r$/, '');
            if (!trimmed.startsWith('data:')) continue;
            const delta = sseDeltaText(trimmed.slice(5).trim());
            if (delta) {
                if (firstDeltaAt === null) firstDeltaAt = Date.now();
                full += delta;
                send({ type: 'delta', text: delta });
            }
        }
    };

    try {
        for (;;) {
            const budget = firstDeltaAt === null
                ? Math.min(firstDeltaMs, deadlineMs) - (Date.now() - started)
                : deadlineMs - (Date.now() - started);
            if (budget <= 0) throw timeoutError(firstDeltaAt === null ? 'workers-ai first-delta' : 'workers-ai stream');
            let timer;
            const { done, value } = await Promise.race([
                reader.read(),
                new Promise((_, reject) => { timer = setTimeout(() => reject(timeoutError('workers-ai stream')), budget); })
            ]).finally(() => clearTimeout(timer));
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() || '';
            for (const frame of frames) emitFrame(frame);
        }
        if (buffer) emitFrame(buffer);
        return full.trim();
    } catch (err) {
        try { await reader.cancel(); } catch { /* already closed */ }
        if (err && typeof err === 'object') err.partial = full;
        throw err;
    }
}

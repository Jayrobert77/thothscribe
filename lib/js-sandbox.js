// Sandboxed `run js:` execution (2026-12-18 critique fix).
//
// Before: chat code ran via new Function in the page itself, where it
// could read localStorage — including the signed-in seeker's session
// token. Now the code runs in a throwaway same-origin Worker: no DOM, no
// localStorage/sessionStorage, no cookies, and the network entry points
// are removed before user code runs. The worker is terminated on
// completion or after the timeout, so an infinite loop cannot wedge
// the page. The worker script is served by app/api/js-sandbox-worker with its
// own worker-only CSP (default-src 'none'; script-src 'unsafe-eval';
// connect-src 'none'), because a blob worker would inherit the page
// CSP and eval would be blocked there. Page CSP: worker-src 'self'.

export const JS_SANDBOX_TIMEOUT_MS = 3000;

// Worker prelude + runner. Kept as a string so tests can assert the
// isolation properties without a browser.
export const JS_SANDBOX_WORKER_SOURCE = `
'use strict';
// Remove network + nested-worker entry points before user code runs.
for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'SharedWorker']) {
    try { Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false }); } catch { try { self[name] = undefined; } catch {} }
}
const logs = [];
const fakeConsole = { log: (...a) => logs.push(a.map(String).join(' ')) };
self.onmessage = async (event) => {
    const code = String(event.data?.code || '');
    try {
        const fn = new Function('console', '"use strict"; return (async () => { ' + code + ' })()');
        const result = await fn(fakeConsole);
        self.postMessage({ ok: true, logs, result: result === undefined ? null : (typeof result === 'object' ? JSON.stringify(result) : String(result)) });
    } catch (err) {
        self.postMessage({ ok: false, logs, error: String(err?.message || err) });
    }
};
`;

// Run seeker code in the sandbox. Resolves {logs, result} or rejects
// with an Error whose message is safe to show in chat.
export function runJsSandboxed(code, { timeoutMs = JS_SANDBOX_TIMEOUT_MS } = {}) {
    return new Promise((resolve, reject) => {
        let worker;
        try {
            worker = new Worker('/api/js-sandbox-worker');
        } catch {
            reject(new Error('sandboxed JavaScript is unavailable in this browser'));
            return;
        }
        const cleanup = () => {
            clearTimeout(timer);
            try { worker.terminate(); } catch { /* already gone */ }
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
        worker.onmessage = (event) => {
            cleanup();
            const data = event.data || {};
            if (data.ok) resolve({ logs: data.logs || [], result: data.result });
            else {
                const err = new Error(data.error || 'JavaScript error');
                err.logs = data.logs || [];
                reject(err);
            }
        };
        worker.onerror = (event) => {
            cleanup();
            reject(new Error(event.message || 'JavaScript error'));
        };
        worker.postMessage({ code: String(code || '') });
    });
}

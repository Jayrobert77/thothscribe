import { JS_SANDBOX_WORKER_SOURCE } from '../../../lib/js-sandbox.js';

// Serves the `run js:` sandbox worker script with a worker-only CSP.
// The page CSP has no 'unsafe-eval' (by design), and a blob worker
// would inherit it and refuse to evaluate seeker code. This dedicated
// same-origin worker gets exactly what it needs and nothing else:
// eval for the seeker's snippet, no network, no nested workers, and
// (as a Worker) no DOM/localStorage/session-token access at all.
export async function GET() {
    return new Response(JS_SANDBOX_WORKER_SOURCE, {
        headers: {
            'Content-Type': 'text/javascript; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'",
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'same-origin'
        }
    });
}

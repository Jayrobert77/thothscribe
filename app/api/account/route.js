// Thoth accounts + cloud memory endpoint. Thin HTTP wrapper over
// lib/account.js: binding lookup, per-IP rate limit, Bearer token.
// Storage is the existing SIGNUPS KV namespace — no new deploy config.

import { handleAccount } from '../../../lib/account.js';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimitExceeded(request, action) {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown';
    // Credential attempts are tight; cloud saves are frequent by design
    // (debounced autosave) so they get a much wider lane.
    const credential = action === 'register' || action === 'login';
    const key = `${credential ? 'cred' : 'data'}:${ip}`;
    const limit = credential ? 30 : 600;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= limit) {
        rateBuckets.set(key, recent);
        return true;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    return false;
}

async function accountsKv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        return getCloudflareContext()?.env?.SIGNUPS || null;
    } catch {
        return null;
    }
}

export async function POST(request) {
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
    }
    if (body?.website) return Response.json({ ok: true }); // honeypot
    if (rateLimitExceeded(request, body?.action)) {
        return Response.json(
            { ok: false, error: 'Too many attempts from here this hour. Please try again later.' },
            { status: 429 }
        );
    }
    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    try {
        const { status, json } = await handleAccount(await accountsKv(), body, token);
        return Response.json(json, { status });
    } catch {
        return Response.json(
            { ok: false, error: 'Accounts could not be reached just now. Your work on this device is untouched.' },
            { status: 502 }
        );
    }
}

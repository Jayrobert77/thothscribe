// GET /api/owner — Jay's back office data. Owner-only: signed-in
// session + THOTH_OWNER_KEY secret header (+ THOTH_OWNER_EMAILS
// allowlist when set). See lib/owner.js for the gate and the privacy
// shape (no password hashes, no conversation content). Locked with
// setup instructions until Jay sets the owner secret in Cloudflare.
import { sessionEmail } from '../../../lib/account.js';
import { ownerGate, collectOwnerData, OWNER_KEY_HEADER } from '../../../lib/owner.js';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimitExceeded(request) {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown';
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= 60) { rateBuckets.set(ip, recent); return true; }
    recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

export async function GET(request) {
    if (rateLimitExceeded(request)) {
        return Response.json({ ok: false, error: 'Too many back-office attempts from here this hour. Please try again later.' }, { status: 429 });
    }
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev: process.env only, bindings absent */ }

    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const email = env.SIGNUPS && token ? await sessionEmail(env.SIGNUPS, token, Date.now()) : null;
    const gate = await ownerGate(env, { email, ownerKey: request.headers.get(OWNER_KEY_HEADER) || '' });
    if (!gate.ok) {
        return Response.json(
            { ok: false, locked: Boolean(gate.locked), error: gate.error },
            { status: gate.status, headers: { 'Cache-Control': 'private, no-store' } }
        );
    }
    try {
        const data = await collectOwnerData({ kv: env.SIGNUPS || null, bucket: env.THOTH_VAULT || null, env });
        return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch {
        return Response.json(
            { ok: false, error: 'Back office data could not be gathered just now. Nothing was changed — try Refresh.' },
            { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        );
    }
}

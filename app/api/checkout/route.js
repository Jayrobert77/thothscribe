import { checkoutStatus, validateCheckoutInput, createCheckoutSession } from '../../../lib/checkout.js';

// POST /api/checkout {plan, billing, email?} — Stripe-hosted checkout
// readiness. Behind THOTH_CHECKOUT_ENABLED, OFF by default: until
// Jay's Stripe account is secured and products/prices/secrets are set
// (test mode first), this returns an honest 503 — pre-subscription
// only, no card form, nothing charged. When ready it returns a Stripe
// Checkout URL; card details never touch Thoth's server.
export async function POST(request) {
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev */ }
    let body = {};
    try { body = await request.json(); } catch { body = {}; }
    const input = validateCheckoutInput(body);
    if (!input.ok) return Response.json({ ok: false, error: input.error }, { status: 400 });
    const status = checkoutStatus(env);
    if (!status.ready) {
        return Response.json({
            ok: false,
            error: 'Checkout is coming soon — reserve your place with pre-subscription. No card is taken and nothing is charged today.',
            checkout: { enabled: status.enabled, configured: status.configured, missing: status.missing }
        }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    try {
        const origin = new URL(request.url).origin;
        const session = await createCheckoutSession(env, input, origin);
        return Response.json({ ok: true, url: session.url, mode: status.mode },
            { headers: { 'Cache-Control': 'no-store' } });
    } catch {
        return Response.json({ ok: false, error: 'Checkout could not start just now — nothing was charged. Try again soon.' },
            { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
}

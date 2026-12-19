import { checkoutStatus, verifyStripeSignature } from '../../../../lib/checkout.js';

// POST /api/checkout/webhook — Stripe webhook readiness. Verifies the
// Stripe signature before trusting anything; without
// STRIPE_WEBHOOK_SECRET it refuses (503) rather than accepting
// unverified events. Plan granting is deliberately not wired yet (see
// lib/checkout.js): verified events are acknowledged with
// handled:false so test-mode wiring can be proven without silently
// pretending a seeker's plan changed.
export async function POST(request) {
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev */ }
    if (!String(env.STRIPE_WEBHOOK_SECRET || '').trim()) {
        return Response.json({ ok: false, error: 'Checkout webhooks are not switched on yet.' },
            { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    const payload = await request.text();
    const valid = await verifyStripeSignature(
        payload, request.headers.get('stripe-signature') || '', env.STRIPE_WEBHOOK_SECRET
    );
    if (!valid) {
        return Response.json({ ok: false, error: 'Invalid webhook signature.' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    let event = null;
    try { event = JSON.parse(payload); } catch { event = null; }
    const status = checkoutStatus(env);
    return Response.json({
        ok: true,
        received: true,
        handled: false,
        eventType: typeof event?.type === 'string' ? event.type.slice(0, 80) : null,
        mode: status.mode,
        note: 'Signature verified. Plan granting is not wired yet — verify account linking in Stripe test mode first.'
    }, { headers: { 'Cache-Control': 'no-store' } });
}

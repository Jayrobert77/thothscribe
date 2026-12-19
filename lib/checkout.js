// Thoth checkout readiness (road-to-nine 9.0, 2026-12-18).
//
// Honest state: NO real checkout yet. Paid plans are pre-subscription
// (reserve a place, no card, nothing charged) and the UI says so. This
// module is the Stripe-shaped scaffolding behind a flag, OFF by
// default, so turning payments on later is configuration + verification
// rather than a rebuild. Nothing here charges anyone: the checkout
// route refuses (503) until every prerequisite is present, and even
// then it only creates a Stripe-hosted Checkout Session — card details
// never touch Thoth's server.
//
// Prerequisites before THOTH_CHECKOUT_ENABLED=1 may be set:
//   STRIPE_SECRET_KEY        (Jay's Stripe account, secured with a
//                             backup two-step method first; test key
//                             before live key)
//   STRIPE_WEBHOOK_SECRET    (endpoint signing secret)
//   STRIPE_PRICE_SCRIBE_MONTHLY / _ANNUAL
//   STRIPE_PRICE_POLYMATH_MONTHLY / _ANNUAL
//   THOTH_CHECKOUT_SUCCESS_URL / THOTH_CHECKOUT_CANCEL_URL (optional;
//                             defaults derive from the request origin)
// Plan granting on webhook is deliberately NOT wired yet: it needs the
// account-linking decision (which seeker paid) verified in test mode
// first. The webhook route verifies signatures and acknowledges, but
// reports handled:false instead of silently pretending a plan changed.

export const PAID_PLANS = {
    scribe: { name: 'Scribe', monthly: 12, annualPerMonth: 9 },
    polymath: { name: 'Polymath', monthly: 29, annualPerMonth: 23 }
};
export const BILLING_PERIODS = ['monthly', 'annual'];

const PRICE_VARS = {
    'scribe:monthly': 'STRIPE_PRICE_SCRIBE_MONTHLY',
    'scribe:annual': 'STRIPE_PRICE_SCRIBE_ANNUAL',
    'polymath:monthly': 'STRIPE_PRICE_POLYMATH_MONTHLY',
    'polymath:annual': 'STRIPE_PRICE_POLYMATH_ANNUAL'
};

export function checkoutStatus(env = {}) {
    const enabled = env.THOTH_CHECKOUT_ENABLED === '1' || env.THOTH_CHECKOUT_ENABLED === 'true';
    const missing = [];
    if (!String(env.STRIPE_SECRET_KEY || '').trim()) missing.push('STRIPE_SECRET_KEY');
    if (!String(env.STRIPE_WEBHOOK_SECRET || '').trim()) missing.push('STRIPE_WEBHOOK_SECRET');
    for (const name of Object.values(PRICE_VARS)) {
        if (!String(env[name] || '').trim()) missing.push(name);
    }
    const key = String(env.STRIPE_SECRET_KEY || '');
    const mode = key.startsWith('sk_test_') || key.startsWith('rk_test_') ? 'test'
        : key.startsWith('sk_live_') || key.startsWith('rk_live_') ? 'live'
            : key ? 'unknown' : null;
    const configured = missing.length === 0;
    return {
        enabled,
        configured,
        ready: enabled && configured,
        mode,
        missing,
        nextStep: !enabled
            ? 'Off by design: pre-subscription only, no card taken, nothing charged. Secure Jay\'s Stripe account (backup two-step method), create products/prices in test mode, set the secrets, then flip the flag.'
            : configured
                ? `Flag on, prerequisites present (${mode} mode). Verify a full test-mode purchase + webhook before using a live key.`
                : `Flag is on but prerequisites are missing: ${missing.join(', ')}.`
    };
}

export function validateCheckoutInput(body) {
    const plan = String(body?.plan || '').trim().toLowerCase();
    const billing = String(body?.billing || 'monthly').trim().toLowerCase();
    if (!PAID_PLANS[plan]) return { ok: false, error: 'Choose the Scribe or Polymath plan.' };
    if (!BILLING_PERIODS.includes(billing)) return { ok: false, error: 'Choose monthly or annual billing.' };
    const email = String(body?.email || '').trim().toLowerCase().slice(0, 160);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return { ok: false, error: 'That email does not look complete — check it and try again.' };
    }
    return { ok: true, plan, billing, email };
}

// Stripe Checkout Session form payload (pure, unit-testable).
export function checkoutSessionForm(env, { plan, billing, email }, origin) {
    const form = new URLSearchParams({
        mode: 'subscription',
        'line_items[0][price]': env[PRICE_VARS[`${plan}:${billing}`]],
        'line_items[0][quantity]': '1',
        success_url: env.THOTH_CHECKOUT_SUCCESS_URL || `${origin}/?checkout=success`,
        cancel_url: env.THOTH_CHECKOUT_CANCEL_URL || `${origin}/?checkout=cancelled`,
        'metadata[plan]': plan,
        'metadata[billing]': billing,
        allow_promotion_codes: 'true'
    });
    if (email) form.set('customer_email', email);
    return form;
}

// Create a Stripe-hosted Checkout Session. Only called when
// checkoutStatus().ready. Returns {id, url}; the browser redirects to
// Stripe — Thoth never sees card details.
export async function createCheckoutSession(env, input, origin, { fetchImpl = fetch } = {}) {
    const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: checkoutSessionForm(env, input, origin),
        signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`Stripe checkout ${res.status}`);
    const data = await res.json();
    if (!data.id || !data.url) throw new Error('Stripe checkout returned no session URL');
    return { id: data.id, url: data.url };
}

// Stripe webhook signature verification (t=...,v1=... HMAC-SHA256 over
// `${t}.${payload}`), with timestamp tolerance. Pure + injectable clock.
export async function verifyStripeSignature(payload, header, secret, { nowSeconds, toleranceSeconds = 300 } = {}) {
    if (!payload || !header || !secret) return false;
    const parts = Object.fromEntries(String(header).split(',').map((p) => {
        const i = p.indexOf('=');
        return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }));
    const timestamp = Number(parts.t);
    if (!timestamp || !parts.v1) return false;
    const now = nowSeconds ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > toleranceSeconds) return false;
    const key = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
    const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (expected.length !== parts.v1.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i);
    return diff === 0;
}

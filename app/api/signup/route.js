// Thoth registration / pre-subscription signup.
// Stores signups in Cloudflare KV (binding SIGNUPS), keyed by email, so
// re-registering updates the plan instead of duplicating. Paid plans are
// pre-subscription only: this reserves a place, checkout is not live, and
// no card is ever collected here. If the KV binding is absent (local dev,
// or namespace not created yet) we say so honestly with stored:false —
// the client must not claim registration succeeded.

import { kvBinding } from '../../../lib/kv.js';

const PLANS = new Set(['seeker', 'scribe', 'polymath']);
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimitExceeded(request) {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : '') || request.headers.get('x-real-ip') || 'unknown';
    const now = Date.now();
    const recent = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= 10) {
        rateBuckets.set(ip, recent);
        return true;
    }
    recent.push(now);
    rateBuckets.set(ip, recent);
    return false;
}

async function signupsKv() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const e=getCloudflareContext()?.env||{}; return kvBinding(e);
    } catch {
        return null;
    }
}

function validateSignup(body) {
    const name = String(body?.name || '').trim().slice(0, 80);
    const email = String(body?.email || '').trim().toLowerCase().slice(0, 160);
    const phoneRaw = String(body?.phone || '').trim().slice(0, 32);
    const phone = phoneRaw.replace(/[^\d+]/g, '');
    const plan = String(body?.plan || 'seeker').toLowerCase();
    const goal = String(body?.goal || '').trim().slice(0, 500);
    const errors = {};
    if (!name) errors.name = 'Please tell Thoth your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'That email does not look complete — check it and try again.';
    if (phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15) {
        errors.phone = 'Please add a phone number with area code (7–15 digits).';
    }
    if (!PLANS.has(plan)) errors.plan = 'Choose Seeker, Scribe, or Polymath.';
    if (body?.consent !== true) errors.consent = 'Please tick the box so we may send Thoth updates.';
    return { name, email, phone, plan, goal, errors };
}

export async function POST(request) {
    let body;
    try {
        body = await request.json();
    } catch {
        return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }
    // Honeypot: real seekers never fill this hidden field.
    if (body?.website) return Response.json({ ok: true, stored: false });

    const { name, email, phone, plan, goal, errors } = validateSignup(body);
    if (Object.keys(errors).length) {
        return Response.json({ error: 'Please fix the highlighted fields.', fields: errors }, { status: 400 });
    }
    if (rateLimitExceeded(request)) {
        return Response.json({ error: 'Too many signups from here this hour. Please try again later.' }, { status: 429 });
    }

    const kv = await signupsKv();
    if (!kv) {
        return Response.json(
            {
                ok: false,
                stored: false,
                error: 'Registration storage is not switched on yet — your place is not saved. Please try again soon.'
            },
            { status: 503 }
        );
    }

    try {
        const key = `signup:${email}`;
        const existingRaw = await kv.get(key);
        const existing = existingRaw ? JSON.parse(existingRaw) : null;
        const record = {
            name,
            email,
            phone,
            plan,
            goal: goal || existing?.goal || '',
            department: 'front-office',
            receivedAt: new Date().toISOString(),
            consent: true,
            createdAt: existing?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            source: 'thoth-web'
        };
        await kv.put(key, JSON.stringify(record));
        return Response.json({ ok: true, stored: true, received: true, department: 'front-office', plan, goal: record.goal, updated: Boolean(existing) });
    } catch {
        return Response.json(
            { ok: false, stored: false, error: 'Registration could not be saved just now. Please try again.' },
            { status: 502 }
        );
    }
}

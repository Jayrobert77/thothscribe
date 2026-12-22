// Thoth back office (Jay, 2026-12-19): front office is the plain
// talking face seekers meet; back office is where Jay receives the
// data — signups/leads, accounts, cloud-library usage, vault files,
// brain health, and revenue readiness.
//
// Owner-only, two factors, because account emails are not verified yet
// (registering claims an email), so an email allowlist alone could be
// claimed by someone else first:
//   1. a signed-in Thoth session (Bearer token), and
//   2. the THOTH_OWNER_KEY secret (16+ chars, set by Jay himself in
//      Cloudflare Variables and Secrets, never in chat), sent as the
//      X-Thoth-Owner-Key header and compared timing-safe via hashes.
//   3. if THOTH_OWNER_EMAILS is set, the session email must be listed.
// Without the secret the back office is locked (503) and says exactly
// how to switch it on. No data is returned before the gate passes.
//
// Privacy shape: signup contact details ARE the lead data Jay asked to
// receive, so they are included for the owner. Password hashes/salts
// are never read into the result, and conversation/project CONTENT is
// never included — only counts (projects, conversations, messages).
import { brainHealth } from './health.js';
import { checkoutStatus, PAID_PLANS } from './checkout.js';
import { vaultStatus } from './vault.js';
import { departmentSummary } from './departments.js';
import { ownerEmails } from './owner-emails.js';

// Re-exported for existing importers (lib/owner-access.js). Parsing and
// the Thoth_scribe_ alias fallback live in lib/owner-emails.js.
export { ownerEmails };

export const OWNER_KEY_HEADER = 'x-thoth-owner-key';
const MAX_KEYS_PER_PREFIX = 2000;
const MAX_VALUE_READS = 1000;
const MAX_R2_OBJECTS = 2000;
const PLANS = ['seeker', 'scribe', 'polymath'];

export function ownerConfigured(env = {}) {
    return String(env.THOTH_OWNER_KEY || '').trim().length >= 16;
}

async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

// Gate check. Returns { ok:true, email } or { ok:false, status, error }.
export async function ownerGate(env = {}, { email = null, ownerKey = '' } = {}) {
    if (!ownerConfigured(env)) {
        return {
            ok: false, status: 503, locked: true,
            error: 'Back office is locked: no owner key is set yet. In Cloudflare → thothscribe → Settings → Variables and Secrets, add a Secret named THOTH_OWNER_KEY (a long phrase only you know, 16+ characters) and THOTH_OWNER_EMAILS with your email, then redeploy preserving secrets. Never paste the key in chat.'
        };
    }
    if (!email) return { ok: false, status: 401, error: 'Sign in to your Thoth account first, then enter your owner key.' };
    const allowed = ownerEmails(env);
    if (allowed.length && !allowed.includes(String(email).toLowerCase())) {
        return { ok: false, status: 403, error: 'This account is not the owner account for the back office.' };
    }
    const [given, expected] = await Promise.all([
        sha256Hex(String(ownerKey || '')),
        sha256Hex(String(env.THOTH_OWNER_KEY).trim())
    ]);
    if (!ownerKey || !timingSafeEqual(given, expected)) {
        return { ok: false, status: 403, error: 'Owner key did not match. Check it and try again.' };
    }
    return { ok: true, email: String(email).toLowerCase() };
}

async function listKvKeys(kv, prefix) {
    if (!kv || typeof kv.list !== 'function') return { keys: [], truncated: false, unavailable: true };
    const keys = [];
    let cursor;
    let truncated = false;
    do {
        const page = await kv.list({ prefix, cursor, limit: 1000 });
        for (const k of page.keys || []) keys.push(k.name);
        cursor = page.list_complete ? undefined : page.cursor;
        if (keys.length >= MAX_KEYS_PER_PREFIX) { truncated = Boolean(cursor) || keys.length > MAX_KEYS_PER_PREFIX; break; }
    } while (cursor);
    return { keys: keys.slice(0, MAX_KEYS_PER_PREFIX), truncated };
}

async function readKvValues(kv, keys) {
    const read = keys.slice(0, MAX_VALUE_READS);
    const values = [];
    for (let i = 0; i < read.length; i += 50) {
        const batch = await Promise.all(read.slice(i, i + 50).map(async (key) => {
            try {
                const raw = await kv.get(key);
                return raw ? JSON.parse(raw) : null;
            } catch { return null; }
        }));
        values.push(...batch.filter(Boolean));
    }
    return { values, sampled: keys.length > read.length };
}

const byPlan = (rows) => Object.fromEntries(PLANS.map((p) => [p, rows.filter((r) => r.plan === p).length]));
const recentFirst = (rows, field) => [...rows].sort((a, b) => String(b[field] || '').localeCompare(String(a[field] || '')));
const clean = (v, n = 160) => String(v || '').slice(0, n);

// Aggregate everything Jay receives. kv = SIGNUPS namespace,
// bucket = THOTH_VAULT R2 (may be null). Pure over injected bindings
// so it is unit-testable with fakes.
export async function collectOwnerData({ kv = null, bucket = null, env = {}, now = Date.now() } = {}) {
    const [signupKeys, accountKeys, vaultKeys, sessionKeys] = await Promise.all([
        listKvKeys(kv, 'signup:'), listKvKeys(kv, 'account:'),
        listKvKeys(kv, 'vault:'), listKvKeys(kv, 'session:')
    ]);
    const [signupsRead, accountsRead, vaultsRead] = await Promise.all([
        readKvValues(kv, signupKeys.keys),
        readKvValues(kv, accountKeys.keys),
        readKvValues(kv, vaultKeys.keys)
    ]);

    const signups = signupsRead.values.map((s) => ({
        name: clean(s.name, 80), email: clean(s.email), phone: clean(s.phone, 32),
        plan: PLANS.includes(s.plan) ? s.plan : 'seeker', goal: clean(s.goal,500), department: clean(s.department||'front-office',40), receivedAt:s.receivedAt||s.updatedAt||null,
        createdAt: s.createdAt || null, updatedAt: s.updatedAt || null
    }));
    // Pick fields explicitly — passwordHash/salt never enter the result.
    const accounts = accountsRead.values.map((a) => ({
        name: clean(a.name, 80), email: clean(a.email),
        plan: PLANS.includes(a.plan) ? a.plan : 'seeker',
        createdAt: a.createdAt || null
    }));

    // Cloud-library usage: counts only, never project/conversation text.
    let projects = 0; let conversations = 0; let messages = 0; let lastSyncAt = null;
    for (const v of vaultsRead.values) {
        projects += Array.isArray(v.projects) ? v.projects.length : 0;
        const convs = Array.isArray(v.conversations) ? v.conversations : [];
        conversations += convs.length;
        messages += convs.reduce((sum, c) => sum + (Array.isArray(c.messages) ? c.messages.length : 0), 0);
        if (v.savedAt && (!lastSyncAt || v.savedAt > lastSyncAt)) lastSyncAt = v.savedAt;
    }

    // R2 vault files: totals + kinds + recent names. Keys carry a user
    // hash prefix; only the distinct-user count is reported, not keys.
    const vault = { ready: vaultStatus(env).ready, objects: 0, bytes: 0, users: 0, byKind: {}, recent: [], truncated: false };
    if (bucket && typeof bucket.list === 'function') {
        const objects = [];
        let cursor;
        do {
            const page = await bucket.list({ cursor, limit: 1000 });
            objects.push(...(page.objects || []));
            cursor = page.truncated ? page.cursor : undefined;
            if (objects.length >= MAX_R2_OBJECTS) { vault.truncated = Boolean(cursor); break; }
        } while (cursor);
        const users = new Set();
        for (const o of objects.slice(0, MAX_R2_OBJECTS)) {
            if (String(o.key || '').startsWith('store/')) continue; // hybrid account store, not seeker files
            vault.objects += 1;
            vault.bytes += Number(o.size) || 0;
            const parts = String(o.key || '').split('/');
            if (parts[0] === 'users' && parts[1]) users.add(parts[1]);
            const kind = o.customMetadata?.kind || parts[2] || 'file';
            vault.byKind[kind] = (vault.byKind[kind] || 0) + 1;
        }
        vault.users = users.size;
        vault.recent = [...objects]
            .sort((a, b) => String(b.uploaded || '').localeCompare(String(a.uploaded || '')))
            .slice(0, 15)
            .map((o) => ({
                name: clean(o.customMetadata?.name || String(o.key || '').split('/').pop(), 120),
                kind: o.customMetadata?.kind || 'file',
                size: Number(o.size) || 0,
                uploaded: o.uploaded || o.customMetadata?.createdAt || null
            }));
    }

    const signupPlans = byPlan(signups);
    const paidInterest = signupPlans.scribe + signupPlans.polymath;
    // Annual value IF every paid pre-subscriber converts — interest,
    // not revenue. Collected stays $0 until checkout is live+verified.
    const potentialAnnual = signupPlans.scribe * PAID_PLANS.scribe.annualPerMonth * 12
        + signupPlans.polymath * PAID_PLANS.polymath.annualPerMonth * 12;
    const checkout = checkoutStatus(env);

    return {
        ok: true,
        generatedAt: new Date(now).toISOString(),
        departments: departmentSummary({signups,accounts,vaultObjects:vault.objects}),
        goals:{total:signups.filter(s=>s.goal).length,recent:recentFirst(signups.filter(s=>s.goal),'updatedAt').slice(0,25)},
        signups: {
            total: signupKeys.keys.length, byPlan: signupPlans,
            recent: recentFirst(signups, 'updatedAt').slice(0, 25),
            truncated: signupKeys.truncated || signupsRead.sampled
        },
        accounts: {
            total: accountKeys.keys.length, byPlan: byPlan(accounts),
            activeSessions: sessionKeys.keys.length,
            recent: recentFirst(accounts, 'createdAt').slice(0, 25),
            truncated: accountKeys.truncated || accountsRead.sampled
        },
        usage: {
            cloudLibraries: vaultKeys.keys.length,
            projects, conversations, messages, lastSyncAt,
            note: 'Counts are cloud-synced libraries (signed-in seekers). Live per-message counting is not tracked server-side yet, so this is a floor, not a total.',
            truncated: vaultKeys.truncated || vaultsRead.sampled
        },
        vault,
        health: brainHealth(env),
        revenue: {
            collected: 0,
            paidInterest,
            potentialAnnualIfAllConvert: potentialAnnual,
            checkout: {
                enabled: checkout.enabled, configured: checkout.configured,
                ready: checkout.ready, mode: checkout.mode,
                missing: checkout.missing, nextStep: checkout.nextStep
            },
            note: 'Paid plans are pre-subscription interest only — no card taken, $0 collected — until Stripe checkout passes a real test purchase.'
        }
    };
}

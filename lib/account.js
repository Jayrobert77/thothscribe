// Thoth accounts + cloud memory (road-to-nine step 8.0).
//
// Storage: the existing SIGNUPS KV namespace, three key families:
//   account:<email>  profile + salted PBKDF2 password hash (never plain)
//   session:<sha256(token)>  { email, expiresAt } with KV TTL
//   vault:<email>    the seeker's cloud copy { projects, conversations,
//                    activeId, savedAt }
// Pure core: handleAccount(kv, body, token) so it is unit-testable with a
// fake KV. The API route only adds HTTP, rate limiting, and the binding.
//
// Honest limits (v1): no email verification and no password reset yet —
// there is no mail sender wired. Registering claims that email for
// sign-in; the UI says so plainly and tells seekers to keep their
// password safe. A pre-subscription signup under the same email keeps
// its plan label. Nothing here takes payment or touches anyone's email.

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MAX_VAULT_CHARS = 1_000_000;
const PBKDF2_ITERATIONS = 50_000;
const PLANS = new Set(['seeker', 'scribe', 'polymath']);

const enc = new TextEncoder();

export function normalizeEmail(value) {
    return String(value || '').trim().toLowerCase().slice(0, 160);
}

export function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function b64url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(text) {
    const bin = atob(String(text).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, saltB64, iterations) {
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64url(saltB64), iterations },
        key,
        256
    );
    return b64url(new Uint8Array(bits));
}

function timingSafeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

async function makeSession(kv, email, now) {
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const expiresAt = now + SESSION_TTL_SECONDS * 1000;
    await kv.put(`session:${await sha256Hex(token)}`, JSON.stringify({ email, expiresAt }), {
        expirationTtl: SESSION_TTL_SECONDS
    });
    return { token, expiresAt };
}

export async function sessionEmail(kv, token, now) {
    if (!token || typeof token !== 'string' || token.length > 200) return null;
    const raw = await kv.get(`session:${await sha256Hex(token)}`);
    if (!raw) return null;
    try {
        const session = JSON.parse(raw);
        if (!session.email || session.expiresAt <= now) return null;
        return session.email;
    } catch {
        return null;
    }
}

function publicProfile(account) {
    return { email: account.email, name: account.name || '', plan: account.plan || 'seeker' };
}

// Keep only well-formed projects/conversations; cap counts and total size
// so one vault can never balloon KV or break another device's load.
export function sanitizeVault(body) {
    const projects = (Array.isArray(body?.projects) ? body.projects : [])
        .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.title === 'string')
        .slice(0, 50);
    const conversations = (Array.isArray(body?.conversations) ? body.conversations : [])
        .filter((c) => c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.messages))
        .slice(0, 50)
        .map((c) => ({ ...c, messages: c.messages.slice(-200) }));
    const vault = {
        projects,
        conversations,
        activeId: typeof body?.activeId === 'string' ? body.activeId.slice(0, 80) : null
    };
    if (JSON.stringify(vault).length > MAX_VAULT_CHARS) return null;
    return vault;
}

const fail = (status, error) => ({ status, json: { ok: false, error } });

// kv: { get(key), put(key, value, opts?), delete(key) }
export async function handleAccount(kv, body, token = '', now = Date.now()) {
    if (!kv) return fail(503, 'Accounts storage is not switched on yet — nothing was saved. Please try again soon.');
    const action = String(body?.action || '');

    if (action === 'register' || action === 'login') {
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');
        if (!validEmail(email)) return fail(400, 'That email does not look complete — check it and try again.');
        if (password.length < 8 || password.length > 200) {
            return fail(400, 'Choose a password of at least 8 characters.');
        }
        const rawAccount = await kv.get(`account:${email}`);
        let account = null;
        try { account = rawAccount ? JSON.parse(rawAccount) : null; } catch { account = null; }

        if (action === 'register') {
            if (account) return fail(409, 'An account with that email already exists — sign in instead.');
            const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
            // Carry over a Join Thoth pre-subscription under the same email.
            let plan = 'seeker';
            let signupName = '';
            try {
                const rawSignup = await kv.get(`signup:${email}`);
                const signup = rawSignup ? JSON.parse(rawSignup) : null;
                if (signup && PLANS.has(signup.plan)) plan = signup.plan;
                if (signup?.name) signupName = String(signup.name).slice(0, 80);
            } catch { /* signup link is best-effort */ }
            account = {
                email,
                name: String(body.name || '').trim().slice(0, 80) || signupName,
                plan,
                salt,
                iterations: PBKDF2_ITERATIONS,
                passwordHash: await hashPassword(password, salt, PBKDF2_ITERATIONS),
                createdAt: new Date(now).toISOString()
            };
            await kv.put(`account:${email}`, JSON.stringify(account));
        } else {
            // Generic failure: never reveal whether the email exists.
            if (!account) return fail(401, 'Email or password did not match. Try again.');
            const candidate = await hashPassword(password, account.salt, account.iterations || PBKDF2_ITERATIONS);
            if (!timingSafeEqual(candidate, account.passwordHash)) {
                return fail(401, 'Email or password did not match. Try again.');
            }
        }
        const session = await makeSession(kv, email, now);
        const rawVault = await kv.get(`vault:${email}`);
        let cloudSavedAt = null;
        try { cloudSavedAt = rawVault ? JSON.parse(rawVault).savedAt || null : null; } catch { cloudSavedAt = null; }
        return {
            status: 200,
            json: { ok: true, token: session.token, expiresAt: session.expiresAt, profile: publicProfile(account), cloudSavedAt }
        };
    }

    const email = await sessionEmail(kv, token, now);
    if (!email) return fail(401, 'Your session has ended — sign in again.');

    if (action === 'logout') {
        await kv.delete(`session:${await sha256Hex(token)}`);
        return { status: 200, json: { ok: true } };
    }

    if (action === 'me') {
        const rawAccount = await kv.get(`account:${email}`);
        if (!rawAccount) return fail(401, 'Your session has ended — sign in again.');
        const rawVault = await kv.get(`vault:${email}`);
        let cloudSavedAt = null;
        try { cloudSavedAt = rawVault ? JSON.parse(rawVault).savedAt || null : null; } catch { cloudSavedAt = null; }
        return { status: 200, json: { ok: true, profile: publicProfile(JSON.parse(rawAccount)), cloudSavedAt } };
    }

    if (action === 'save') {
        const vault = sanitizeVault(body);
        if (!vault) return fail(413, 'Your library is too large for cloud saving right now — export a Markdown copy, then trim old conversations.');
        // KV put budget guard (2026-12-17: free tier's 1,000 puts/day ran
        // out and blocked all writes until reset). Autosave fires often;
        // if the vault content is unchanged, skip the put entirely and
        // report the existing savedAt. Reads are far cheaper than puts.
        const rawExisting = await kv.get(`vault:${email}`);
        if (rawExisting) {
            try {
                const existing = JSON.parse(rawExisting);
                const { savedAt: existingSavedAt, ...existingVault } = existing;
                if (JSON.stringify(existingVault) === JSON.stringify(vault)) {
                    return {
                        status: 200,
                        json: { ok: true, savedAt: existingSavedAt, unchanged: true, projects: vault.projects.length, conversations: vault.conversations.length }
                    };
                }
            } catch { /* unreadable existing copy: overwrite below */ }
        }
        const savedAt = new Date(now).toISOString();
        await kv.put(`vault:${email}`, JSON.stringify({ ...vault, savedAt }));
        return {
            status: 200,
            json: { ok: true, savedAt, projects: vault.projects.length, conversations: vault.conversations.length }
        };
    }

    if (action === 'load') {
        const rawVault = await kv.get(`vault:${email}`);
        if (!rawVault) return { status: 200, json: { ok: true, vault: null } };
        try {
            return { status: 200, json: { ok: true, vault: JSON.parse(rawVault) } };
        } catch {
            return fail(502, 'Your cloud copy could not be read just now. Your work on this device is untouched.');
        }
    }

    return fail(400, 'Unknown account action.');
}

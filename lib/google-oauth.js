// Thoth per-user Google email/calendar OAuth readiness (8.3, 2026-12-18).
//
// Stage 2 of the day organizer: each seeker connects THEIR OWN Google
// account with permission. This is scaffolding behind a flag, OFF by
// default. Nothing here accesses anyone's email: the start/callback
// routes refuse (503, honest reason) until Jay has created a Google
// developer app, Google has verified the Gmail scope, and every
// prerequisite below is set as a Cloudflare secret/var. Thoth never
// asks for a password; consent happens on Google's own screen and the
// seeker can revoke it in their Google account at any time.
//
// Prerequisites (all required before the flag may be turned on):
//   THOTH_GOOGLE_OAUTH_ENABLED=1          (feature flag, default off)
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   (Jay's Google dev app)
//   GOOGLE_OAUTH_REDIRECT_URI             (exact callback URL registered
//                                          in the Google dev app)
//   THOTH_TOKEN_ENCRYPTION_KEY            (base64 32-byte key; refresh
//                                          tokens are stored AES-GCM
//                                          encrypted in KV, never plain)
//   SIGNUPS KV binding                    (encrypted token storage)
// Gmail readonly is a restricted scope: Google verification is required
// before the public can use it. Until then, paste/.ics import is the
// honest working path and the UI must keep saying so.

export const GOOGLE_SCOPES = [
    'openid',
    'email',
    'profile',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/calendar.readonly'
];

const REQUIRED = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI', 'THOTH_TOKEN_ENCRYPTION_KEY'];

export function googleOAuthStatus(env = {}) {
    const enabled = env.THOTH_GOOGLE_OAUTH_ENABLED === '1' || env.THOTH_GOOGLE_OAUTH_ENABLED === 'true';
    const missing = REQUIRED.filter((name) => !String(env[name] || '').trim());
    if (!env.SIGNUPS) missing.push('SIGNUPS KV binding');
    const configured = missing.length === 0;
    return {
        enabled,
        configured,
        ready: enabled && configured,
        scopes: GOOGLE_SCOPES,
        missing,
        nextStep: !enabled
            ? 'Off by design. Needs Jay\'s Google developer app + Google verification for the Gmail readonly scope; paste/.ics day organizing works today.'
            : configured
                ? 'Flag on and prerequisites present.'
                : `Flag is on but prerequisites are missing: ${missing.join(', ')}.`
    };
}

function b64url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes = 32) {
    return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

// PKCE (RFC 7636) S256 pair. Verifier stays server-side (state cookie /
// KV), only the challenge goes to Google.
export async function pkcePair() {
    const verifier = randomToken(48);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: b64url(new Uint8Array(digest)), method: 'S256' };
}

export function googleAuthUrl(env, { state, codeChallenge }) {
    const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: env.GOOGLE_OAUTH_REDIRECT_URI,
        response_type: 'code',
        scope: GOOGLE_SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256'
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

// Exchange an authorization code for tokens. Only called from the
// callback route after state validation and only when status.ready.
// fetchImpl is injectable for tests. Tokens are returned to the caller
// for immediate encryption; they must never be logged or sent to the
// browser.
export async function exchangeGoogleCode(env, code, codeVerifier, { fetchImpl = fetch } = {}) {
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: env.GOOGLE_OAUTH_REDIRECT_URI,
            grant_type: 'authorization_code',
            code_verifier: codeVerifier
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) throw new Error(`Google token exchange ${res.status}`);
    const data = await res.json();
    if (!data.access_token) throw new Error('Google token exchange returned no access token');
    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || '',
        expiresIn: Number(data.expires_in) || 3600,
        scope: data.scope || ''
    };
}

// AES-GCM encryption for tokens at rest. Key: base64 32 bytes from
// THOTH_TOKEN_ENCRYPTION_KEY. Output is base64url(iv || ciphertext).
async function encryptionKey(env) {
    const raw = atob(String(env.THOTH_TOKEN_ENCRYPTION_KEY || '').replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    if (bytes.length !== 32) throw new Error('THOTH_TOKEN_ENCRYPTION_KEY must be base64-encoded 32 bytes');
    return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptToken(env, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv }, await encryptionKey(env), new TextEncoder().encode(String(plaintext))
    );
    const joined = new Uint8Array(iv.length + cipher.byteLength);
    joined.set(iv);
    joined.set(new Uint8Array(cipher), iv.length);
    return b64url(joined);
}

export async function decryptToken(env, encoded) {
    const joined = Uint8Array.from(
        atob(String(encoded).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)
    );
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: joined.slice(0, 12) }, await encryptionKey(env), joined.slice(12)
    );
    return new TextDecoder().decode(plain);
}

import { googleOAuthStatus, exchangeGoogleCode, encryptToken } from '../../../../../lib/google-oauth.js';

// GET /api/connect/google/callback — Google OAuth redirect target.
// Gated exactly like the start route: with the flag off or any
// prerequisite missing this refuses before any token exchange, so no
// email/calendar access can happen by accident. When ready, it
// validates state + PKCE from the httpOnly cookie, exchanges the code,
// and stores ONLY AES-GCM-encrypted tokens in KV (never plaintext,
// never sent to the browser). Reading mail/calendar is a later step
// that must ship with its own seeker-visible disconnect control.
export async function GET(request) {
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev */ }
    const status = googleOAuthStatus(env);
    if (!status.ready) {
        return Response.json({
            ok: false,
            error: 'Google connect is not switched on yet — nothing was connected and no email was accessed.'
        }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    const url = new URL(request.url);
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const cookie = (request.headers.get('cookie') || '')
        .split(';').map((c) => c.trim()).find((c) => c.startsWith('thoth_google_oauth='));
    let saved = null;
    try { saved = cookie ? JSON.parse(decodeURIComponent(cookie.slice('thoth_google_oauth='.length))) : null; } catch { saved = null; }
    if (!code || !saved || !state || state !== saved.state) {
        return Response.json({ ok: false, error: 'That connect link expired or did not match — start again from Organize my day.' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    try {
        const tokens = await exchangeGoogleCode(env, code, saved.verifier);
        const record = {
            scope: tokens.scope,
            expiresAt: Date.now() + tokens.expiresIn * 1000,
            accessTokenEnc: await encryptToken(env, tokens.accessToken),
            refreshTokenEnc: tokens.refreshToken ? await encryptToken(env, tokens.refreshToken) : '',
            connectedAt: new Date().toISOString()
        };
        // Keyed by a hash of the refresh/access token material is wrong;
        // account linking (which seeker) must be decided before launch.
        // Until then store under the state hash with a short TTL so the
        // flow can be verified in Google's test mode without retaining
        // usable credentials long-term.
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
        const key = `google-pending:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
        await env.SIGNUPS.put(key, JSON.stringify(record), { expirationTtl: 3600 });
        return new Response(null, {
            status: 302,
            headers: {
                Location: '/?google=connected-pending-link',
                'Set-Cookie': 'thoth_google_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/api/connect/google; Max-Age=0',
                'Cache-Control': 'no-store'
            }
        });
    } catch {
        return Response.json({ ok: false, error: 'Google connect did not finish — nothing was stored. Try again, or paste/import in Organize my day.' },
            { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
}

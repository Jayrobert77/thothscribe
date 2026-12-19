import { googleOAuthStatus, googleAuthUrl, pkcePair, randomToken } from '../../../../lib/google-oauth.js';

// GET /api/connect/google — start per-user Google email/calendar
// connect (Stage 2 day organizer). Behind THOTH_GOOGLE_OAUTH_ENABLED,
// OFF by default: until Jay's Google developer app exists, Google has
// verified the Gmail readonly scope, and every prerequisite secret is
// set, this returns an honest 503 and touches no one's email. Paste /
// .ics import in Organize my day is the working path today.
export async function GET() {
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev */ }
    const status = googleOAuthStatus(env);
    if (!status.ready) {
        return Response.json({
            ok: false,
            error: 'Connecting your own Gmail/Calendar is not switched on yet. Paste or import (.txt/.ics) in Organize my day — that works now, and Thoth never asks for your password.',
            googleOAuth: { enabled: status.enabled, configured: status.configured, missing: status.missing }
        }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    const state = randomToken(32);
    const { verifier, challenge } = await pkcePair();
    // State + PKCE verifier ride in a short-lived httpOnly cookie; the
    // callback validates both before exchanging the code.
    const cookieValue = encodeURIComponent(JSON.stringify({ state, verifier }));
    return new Response(null, {
        status: 302,
        headers: {
            Location: googleAuthUrl(env, { state, codeChallenge: challenge }),
            'Set-Cookie': `thoth_google_oauth=${cookieValue}; HttpOnly; Secure; SameSite=Lax; Path=/api/connect/google; Max-Age=600`,
            'Cache-Control': 'no-store'
        }
    });
}

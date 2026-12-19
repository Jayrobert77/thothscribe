// Security headers for every Thoth response (2026-12-18 critique fix:
// the live site served no CSP or standard security headers).
// CommonJS so next.config.js can require it; tests import it too.
//
// CSP notes, matched to what the app actually loads:
// - Next.js hydration needs inline scripts ('unsafe-inline'); there is
//   NO 'unsafe-eval' — `run js:` no longer uses new Function in the
//   page, it runs in an isolated same-origin Worker (lib/js-sandbox.js).
// - Google Fonts stylesheet + font files are the only third-party loads.
// - TTS audio and downloads use blob:/data: media; API calls are
//   same-origin only (connect-src 'self'), so injected code cannot
//   exfiltrate to an external host even if it ran.
// - microphone=(self) keeps Talk/converse working; camera, geolocation
//   and payment are denied outright.
const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'self'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'"
].join('; ');

const SECURITY_HEADERS = [
    { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), microphone=(self)' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }
];

module.exports = { CONTENT_SECURITY_POLICY, SECURITY_HEADERS };

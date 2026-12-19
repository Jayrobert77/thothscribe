const { SECURITY_HEADERS } = require('./lib/security-headers.cjs');

/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true,
    // CSP + standard security headers on every route (API included).
    // Definitions and rationale: lib/security-headers.cjs.
    async headers() {
        return [
            { source: '/:path*', headers: SECURITY_HEADERS },
            // Static CSS/JS must never be served as octet-stream
            // (Chrome ignores stylesheets with a wrong MIME + nosniff).
            { source: '/_next/static/css/:path*', headers: [{ key: 'Content-Type', value: 'text/css; charset=utf-8' }] },
            { source: '/_next/static/chunks/:path*', headers: [{ key: 'Content-Type', value: 'application/javascript; charset=utf-8' }] },
            {
                // Sandbox worker script: worker-only CSP (see route file).
                // Must come after the general rule so it wins for CSP.
                source: '/api/js-sandbox-worker',
                headers: [{
                    key: 'Content-Security-Policy',
                    value: "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'"
                }]
            }
        ];
    }
};

module.exports = nextConfig;

// Makes Cloudflare bindings available during `next dev` (OpenNext for
// Cloudflare). No-op in production builds.
if (process.env.NODE_ENV === 'development') {
    const { initOpenNextCloudflareForDev } = require('@opennextjs/cloudflare');
    initOpenNextCloudflareForDev();
}

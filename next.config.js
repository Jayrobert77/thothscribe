/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true
};

module.exports = nextConfig;

// Makes Cloudflare bindings available during `next dev` (OpenNext for
// Cloudflare). No-op in production builds.
if (process.env.NODE_ENV === 'development') {
    const { initOpenNextCloudflareForDev } = require('@opennextjs/cloudflare');
    initOpenNextCloudflareForDev();
}

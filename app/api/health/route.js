import { brainHealth } from '../../../lib/health.js';

// GET /api/health — zero-cost brain/config check: no AI call (no
// Neurons), no KV read/write (no put budget), no secret values.
// Answers "is Jay's Gemini key actually in Cloudflare yet, and which
// models will answer?" before anyone burns a live probe.
export async function GET() {
    let env = process.env;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        env = { ...process.env, ...(getCloudflareContext()?.env || {}) };
    } catch { /* local dev: process.env only, bindings absent */ }
    return Response.json(brainHealth(env), {
        headers: { 'Cache-Control': 'no-store' }
    });
}

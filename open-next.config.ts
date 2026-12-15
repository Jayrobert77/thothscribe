import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// Default (static-assets) incremental cache: Thoth's pages are static or
// fully dynamic and nothing uses ISR/revalidation, so no R2/KV cache or
// queue bindings are needed. If ISR is added later, configure an R2
// incremental cache here and add the matching binding to wrangler.jsonc.
export default defineCloudflareConfig();

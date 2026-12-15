# Thoth deployment

Thoth is a Next.js app deployed on **Cloudflare Workers** from
`Jayrobert77/thothscribe` (main branch), using the OpenNext Cloudflare
adapter (`@opennextjs/cloudflare`) with Wrangler. (Earlier Netlify and
Vercel plans were dropped; Jay chose Cloudflare on 2026-12-14.)

## How it is wired

- `wrangler.jsonc` — Worker name `thothscribe`, entry `.open-next/worker.js`,
  static assets from `.open-next/assets` (binding `ASSETS`),
  `nodejs_compat` flag, and the `WORKER_SELF_REFERENCE` service binding
  OpenNext requires (its `service` must match the Worker name).
- `open-next.config.ts` — default OpenNext Cloudflare config. Thoth's pages
  are static or fully dynamic with no ISR/revalidation, so no R2/KV cache
  or queue bindings are needed.
- `next.config.js` — calls `initOpenNextCloudflareForDev()` in development
  only, so Cloudflare bindings are available during `next dev`.
- `public/_headers` — immutable caching for `/_next/static/*`.

## Commands

```bash
npm install
npm run dev        # local Next.js dev server
npm run build      # plain next build
npm run preview    # OpenNext build + local Workers preview (wrangler dev)
npm run deploy     # OpenNext build + deploy to Cloudflare Workers
npm run upload     # OpenNext build + upload a version without deploying
```

`npm run deploy` requires being signed in to Cloudflare
(`npx wrangler login`) with an account that can create Workers. The first
deploy creates the `thothscribe` Worker and its `workers.dev` URL.

## Environment variables and secrets

- First launch: none — demo mode works without a key.
- Optional later, for live AI at `/api/generate`:
  - `OPENAI_API_KEY` — server-side only, added as a **secret**
    (`npx wrangler secret put OPENAI_API_KEY` or the Workers dashboard),
    never committed to this repository and never as a plain-text var in
    `wrangler.jsonc`.
  - `OPENAI_MODEL` and `THOTH_RATE_LIMIT_PER_HOUR` — optional plain vars.
- Before adding a live key: rotate/revoke any previously exposed keys and
  set a budget cap on the OpenAI project. The in-app per-IP cost guard is
  in-memory per Worker instance, so the budget cap is the real protection.

## Verify after deploy

- Homepage loads with the Thoth portraits.
- Speak with Thoth replies (demo mode expected without a key); microphone
  and voice output depend on the visitor's browser.
- `POST /api/generate` with `{"mode":"speak","message":"hello"}` returns a
  reply with `{ source: 'demo' }` when no key is set.
- `/manifest.webmanifest`, `/apple-icon`, and `/pwa-icon/192` load, so the
  site can be added to a phone home screen.
- Legacy starter routes (e.g. `/edge`, `/revalidation`) redirect to `/`.

## Legacy files

`netlify.toml` and `netlify/` remain from the earlier Netlify attempt and
are ignored by Cloudflare. They can be removed in a later cleanup.

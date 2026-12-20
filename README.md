# Thoth — AI Codex Builder & Manuscript Engine

Thoth is a creative studio for writers and builders, named for Thoth (wisdom) and Seshat (memory and writing). It grows out of the original Thoth's Quill design — Project Alchemist, Manuscript Scribe, chapter generator, and Discern Creation Path — unified into one app where a project lives and grows instead of being a one-shot prompt box.

## Features

- **Discern Creation Path** — describe your goal; Thoth recommends Writing vs Code/App and sets up the project form.
- **Projects library** — novels, memoirs, spiritual books, courses, and app ideas, autosaved in the browser (`localStorage`, key `thoth-projects-v1`), with a seeded sample project.
- **Manuscript** — generate an outline, edit it, add chapters, and generate chapter drafts from summaries (previous chapters are sent for continuity).
- **Codex** — characters, places, lore, timeline, themes, and notes with search. Codex entries are sent as context to every generation so names and facts stay consistent.
- **Project Alchemist** — idea + style + context → MVP features, suggested stack, file scaffold, and first build tasks, saved on the project.
- **Export** — download any project (codex, outline, chapters, alchemist plan) as Markdown. Live word count included.
- **Speak with Thoth** — chat by typing or microphone (where the browser supports it) and hear slower, deeper spoken replies informed by the active project and Codex. Demo replies work with no key; live replies need a server-side key.
- **Portraits & installable shell** — Jay's five black-and-gold Thoth portraits, a web app manifest, Thoth icon, and theme color so the live site can be added to a phone home screen.

## Generation: demo mode vs live AI

`POST /api/generate` accepts `{ mode: 'outline' | 'chapter' | 'alchemist', title, type, premise, style, arc, summary, previous, idea, context, codex }`.

- **With `OPENAI_API_KEY` set** in the server environment, it calls OpenAI chat completions server-side (model: `OPENAI_MODEL`, default `gpt-4o-mini`) and returns `{ text, source: 'openai' }`.
- **Without a key**, it returns `{ text, source: 'demo' }` — a built-in generation woven from your premise, style, and Codex names, so the studio works out of the box.
- If OpenAI errors, it falls back to demo generation with a `warning` field. The key is never sent to the browser.
- **Cost guard:** with a live key set, `/api/generate` caps live generations per IP per hour (default 30, override with `THOTH_RATE_LIMIT_PER_HOUR`) and returns HTTP 429 past the cap. Demo mode is unlimited. This is an in-memory, per-instance guard — pair it with a budget cap on the OpenAI project for real protection.

## Local development

```bash
npm install
npm run dev        # http://localhost:3000
```

Optional live AI: create `.env.local` (git-ignored) with:

```env
OPENAI_API_KEY=your-key-here
# OPENAI_MODEL=gpt-4o-mini
```

## Deploying to Cloudflare

Thoth deploys to **Cloudflare Workers** via the OpenNext Cloudflare adapter (`@opennextjs/cloudflare`) and Wrangler; see `DEPLOYMENT.md` for the full wiring. In short:

```bash
npm install
npm run preview    # OpenNext build + local Workers preview
npm run deploy     # OpenNext build + deploy (needs `npx wrangler login`)
```

Demo mode works with no environment variables, so the first launch needs no API key. For live AI later, add `OPENAI_API_KEY` as a Cloudflare secret (`npx wrangler secret put OPENAI_API_KEY`) — never in code or in the repo — after rotating any previously exposed key and setting a budget cap at OpenAI.

After deploying, verify: the homepage and portraits load, Speak with Thoth replies (demo mode is expected without a key), `POST /api/generate` returns `{ source: 'demo' }` without a key, and `/manifest.webmanifest` is served.

The old Netlify files (`netlify.toml`, `netlify/`) are legacy and ignored by Cloudflare.

## Security

**Never commit API keys or secrets** — not in code, READMEs, or `.env` files. Use environment variables (`.env.local` locally, host settings in production). If a key has ever been committed or shared, treat it as exposed: rotate/revoke it first, then remove it from the repo.

## Roadmap

1. Accounts and cloud saving (projects currently live in one browser).
2. Full manuscript editor with inline AI (continue, rewrite, continuity check against the Codex).
3. Alchemist export to a new GitHub repository.
4. Collaboration, comments, and DOCX/PDF/ePub export.
5. Templates per project type and bring-your-own-API-key.

## Live app

https://thothscribe.masterjay7780.workers.dev

## Copyright

Copyright (c) 2026 Jeremiah Johnson (Jay). All rights reserved.

Thoth is proprietary software. No part of this code, design, artwork, text,
audio, video, name, or branding may be copied, modified, distributed, or
used to create derivative works without the prior written permission of the
copyright owner. Viewing this repository does not grant any license. See
[LICENSE](LICENSE).

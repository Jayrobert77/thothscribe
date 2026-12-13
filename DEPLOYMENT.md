# Thoth deployment

Thoth is a Next.js app deployed on Netlify from this repository.

- Build command: `npm run build`
- Publish directory: `.next`
- Netlify auto-applies its Next.js runtime for Next.js 13.5+; do not pin `@netlify/plugin-nextjs` in `netlify.toml`.
- Optional environment variable: `OPENAI_API_KEY` (server-side only) enables live AI generation at `/api/generate`. Without it, Thoth runs in demo generation mode.
- Never commit API keys to this repository.

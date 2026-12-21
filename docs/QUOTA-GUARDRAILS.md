# Thoth quota guardrails — don't run out of free (2026-12-20)

## The walls, plainly
| Pool | Free allowance | What burns it | Guardrail now |
|---|---|---|---|
| Workers AI Neurons | 10,000/day, all models, resets 00:00 UTC (4pm Pacific) | chat, ensemble, Aura voice (~1,364/1k chars), FLUX renders | fast routing, ensemble 4/hr + smaller caps, voice 15/hr public + 400 chars, render 6 frames/hr public |
| KV | 1,000 writes/deletes/lists/day each | accounts, sessions, saves, lists | writes already in R2; list() cached 5 min |
| Gemini 3.8 Flash | ~20 req/day free per project | deep chat (was primary for everything = 429 wall) | reserved for outline/chapter/beast/ensemble |
| Gemini Flash-Lite | ~500 req/day free | ordinary chat | now the everyday Gemini |
| Brave Search | $5 credit/mo ≈ 1,000 searches, then $5/1,000 | Herald/current facts | soft cap 25/day (~750/mo), dedupe, keyless fallback after |
| Groq free (optional) | ~10/min, 100/day, 200k tok/day per model | external brain | 429 cooldown 15 min |

Soft caps are per-isolate; hard stops are the dashboard steps below.

## Jay steps (one time, ~10 min total)
1. **Workers Paid $5/mo — the real fix.** Cloudflare dashboard →
   Workers & Pages → Plans → Workers Paid → confirm it literally
   shows **active** (a card on file is not the plan). Then set a
   monthly spend limit (e.g. $10) so overage can never surprise:
   past 10k Neurons/day it's $0.011/1,000 Neurons — pennies at
   Thoth's size — and KV daily walls become monthly allowances.
   This also unlocks Kimi if Jay ever flips it on.
2. **Brave $0 hard stop.** Brave Search API dashboard → set prepaid
   amount / auto-reload limit to **$0** so only the $5 monthly
   credit can ever be spent; requests stop instead of charging.
3. **Groq free key (optional, biggest free add).** console.groq.com
   → sign up (no card) → API Keys → create key → Cloudflare →
   thothscribe → Settings → Variables and Secrets → Add Secret
   `GROQ_API_KEY` → Deploy. Never paste the key in chat. Thoth
   speaks to it automatically once the secret exists.
4. **Gemini billing (optional).** AI Studio → billing on the same
   project as the existing key lifts Flash from 20/day to Tier 1
   (~10,000/day). Not required now that Lite carries ordinary work.

## Env knobs
`THOTH_BRAVE_DAILY_CAP`, `THOTH_ENSEMBLE_HOURLY_CAP` (or
`THOTH_ENSEMBLE=off`), `THOTH_RATE_LIMIT_PER_HOUR`,
`THOTH_VOICE_RATE_LIMIT_PER_HOUR`, `GEMINI_MODEL` (forces one model
for everything), `THOTH_GEMINI_LITE_MODEL`.

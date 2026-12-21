# deploy44 quota-guardrails (built locally 2026-12-20, NOT deployed)
Jay: don't run out of free. Audit + guardrails, no visual change.
- Gemini: Flash-Lite (~500/day free) ordinary; 3.8 Flash (~20/day) reserved outline/chapter/beast/ensemble. GEMINI_MODEL override wins.
- Brave: 25/day soft cap (~750/mo inside $5 credit), in-flight dedupe, keyless fallback.
- Neurons: ensemble 4/hr + token caps 400/550; voice public 15/hr, owner 180, 400 chars; render public 6 frames/hr, owner 36; generate public 20/hr, owner ceiling 240.
- KV: list() 5-min cache (writes already R2-primary).
- Groq: note corrected (10/min, 100/day), 429 cooldown 15m.
- Health: readiness.quota + gemini lite/premium; version +quota-guardrails.
- Docs: docs/QUOTA-GUARDRAILS.md (Workers Paid active + spend limit, Brave $0 prepaid, Groq key steps).
Forecast: 4-6 cards, R2 staging, preserve all secret_text incl Thoth, Thoth_scribe_, THOTH_OWNER_KEY, Brave keys + AI/KV/R2/ASSETS + SEARCH_PROVIDER=brave. After deploy: health version ends +quota-guardrails, one budgeted everyday probe naming model (expect Flash-Lite or Workers), owner intact.

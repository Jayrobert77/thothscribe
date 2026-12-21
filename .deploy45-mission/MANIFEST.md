# deploy45 — Mission Control + Top-10 roadmap
Local only, not deployed. Awaiting Jay screenshot go-ahead.
Files: lib/mission.js, app/api/mission/route.js, components/mission-control.jsx, app/page.jsx (Tools button/view/header), lib/health.js (+mission-control, readiness.missionControl), tests/mission.test.mjs, docs/TOP-10-SMARTER.md.
Forecast: 4–6 approval cards (staging push, fetch worker, main deploy, cleanup), up to ~8 fix cycle. R2 staging, secret-scan, preserve all secret_text incl Thoth, Thoth_scribe_, THOTH_OWNER_KEY, Brave + AI/KV/R2/ASSETS + SEARCH_PROVIDER=brave.
Verify after: health ends +mission-control, owner alias intact, POST /api/mission sample, Jay phone-tests Tools→Mission Control sample.

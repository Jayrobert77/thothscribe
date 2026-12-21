# Deploy 43 — Keeper everyday-life agent (built locally, NOT deployed)

Jay 2026-12-20: "We need one to make peoples everyday life easier
organize their emails. Book appointments may call do the same things
that you do outline everything that you can do and develop it
within Thoth."

Coordination: built AFTER deploy42 (everyday-first + Inventor
render) package was snapshotted (.deploy42/package-*.b64, 04:28 UTC);
deploy42 files untouched. This tree now includes deploy42 + Keeper,
so if deploy42 has not landed yet, one deploy ships both; if it has,
this is the next 4–6 card deploy.

## Built
- `lib/keeper.js`: capability outline with honest statuses,
  keeperHealth (OAuth readiness, future scopes, calls gate),
  classifyKeeperTask, keeperPromptBlock, buildEmailTriage
  (plan + draft replies), buildAppointmentDraft (real .ics with
  VALARM/attendees + Google Calendar template URL + invite draft),
  buildCallScript (opening/questions/voicemail/follow-ups/tel:),
  buildTaskPlan (now/next/later, first move).
- `components/keeper-studio.jsx`: tabs Appointment / Call prep /
  Tasks / Email & calendar / Everything Keeper does. Shown in chat
  when Keeper is the active agent and inside Organize my day.
  Download .ics, Google Calendar link, copy invite/script,
  tap-to-dial, live connect-status from /api/keeper.
- `app/api/keeper/route.js`: GET capabilities/health; POST
  capabilities|classify|email_triage|appointment|call_script|
  task_plan. Deterministic, no brain spend, no external action.
- `lib/agent-council.js`: Keeper specialty is now "Everyday life —
  email, calendar, appointments, calls & tasks" with tools,
  starters, keywords, honest-gate prompt; Council Leader routes
  life jobs to Keeper.
- `app/page.jsx`: KeeperStudio import + chat/organize integration;
  sidebar/header "🧭 Keeper — everyday life". Clean first screen
  preserved.
- `lib/persona.js`: Keeper named as everyday agent with gates.
- `lib/health.js`: version ends `+keeper-everyday`,
  `readiness.keeper` (capabilities, connect missing/next step,
  calls gate).
- `docs/openapi.yaml`: /api/keeper + /api/connect/google paths.
- `tests/keeper.test.mjs` (+ render version assertion updated).

## Honest gates (in UI, prompt, health, API)
- Live now: paste/import email + .ics triage, draft replies,
  appointment draft (.ics/Google link), call prep + tap-to-dial,
  task/day/week plans, message drafts, money/work/life plans.
- Connect-gated: own Gmail/Calendar read needs per-user OAuth —
  Jay's Google developer app + Google verification (restricted
  Gmail scope) + GOOGLE_CLIENT_ID/SECRET, GOOGLE_OAUTH_REDIRECT_URI,
  THOTH_TOKEN_ENCRYPTION_KEY, THOTH_GOOGLE_OAUTH_ENABLED=1.
  Each user only their own account, revocable, never a password.
- Approval-gated later: calendar.events create + gmail.send, exact
  draft shown and approved first. Account-linking for tokens also
  must ship before launch (callback stores pending only today).
- Calls: cannot place calls (no telephony provider/number/consent
  flow). Prep + tap-to-dial only, never claim a call happened.

## Verified
- Tests 189/189 (5 new Keeper tests).
- `npm run build` clean, /api/keeper route present.
- Local prod smoke (fresh port): home 200; health ends
  `+keeper-everyday`, keeper specialty present, connect ready
  false; POST appointment -> ok + dentist.ics with VCALENDAR;
  POST call_script -> ok + tel: link; /api/connect/google ->
  honest not-switched-on refusal.
- Proof sheet composed from Keeper asset + built copy (headless
  Chrome blocked in VM, not a live screenshot):
  ~/workspace/thoth/keeper-proof/keeper-everyday-proof.png
- Jay phone test after deploy: Council -> Keeper -> Work with him
  (studio tabs), Organize my day paste, appointment .ics download,
  call script; confirm owner unlock still works.

## Deploy forecast
4–6 approval cards (GitHub staging push, fetch worker, main deploy,
cleanup), up to ~8 with one fix cycle. R2 staging, secret-scan
first, preserve ALL secret_text bindings (Thoth, Thoth_scribe_,
THOTH_OWNER_KEY, Brave keys) + AI/KV/R2/ASSETS +
SEARCH_PROVIDER=brave. Confirm Jay present to approve. After
deploy: health ends `+keeper-everyday`, readiness.keeper present,
owner still configured via alias, 1 budgeted Keeper chat probe.

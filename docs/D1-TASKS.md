# D1 tasks — ready, not required today
Current live store: R2-primary hybrid (per signed-in seeker, email hashed).
When Jay creates a D1 database and binds it as `THOTH_DB`, `/api/agent/tasks`
uses `agent_tasks` (migration `migrations/0001_agent_tasks.sql`) automatically;
no body `userId` is ever trusted — owner comes only from the session cookie.
Approve works only from `needs_review`; approval saves to vault, sends nothing.
Apply: `wrangler d1 migrations apply <db> --remote` then add d1_databases binding THOTH_DB and redeploy preserving secrets.

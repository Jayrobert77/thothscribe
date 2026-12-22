-- Thoth Middle Office tasks (D1-ready; current live store is R2 hybrid until THOTH_DB is bound)
CREATE TABLE IF NOT EXISTS agent_tasks (
  id TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  task TEXT NOT NULL CHECK (length(task) BETWEEN 1 AND 4000),
  status TEXT NOT NULL CHECK (status IN ('needs_review','changes_requested','approved','rejected','archived')),
  agent TEXT, kind TEXT, urgency TEXT,
  draft TEXT NOT NULL, draft_source TEXT, version INTEGER NOT NULL DEFAULT 1,
  workflow_instance_id TEXT, vault_file_json TEXT, review_note TEXT DEFAULT '',
  steps_json TEXT NOT NULL, history_json TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_owner_status ON agent_tasks(owner_hash,status,updated_at DESC);

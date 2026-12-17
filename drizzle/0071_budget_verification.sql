CREATE TABLE IF NOT EXISTS budget_verifications (
  token TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  budget_id INTEGER NOT NULL,
  professional_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  UNIQUE(owner_id, budget_id, professional_id, mode, content_hash)
);

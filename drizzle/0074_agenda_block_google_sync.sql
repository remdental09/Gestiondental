CREATE TABLE IF NOT EXISTS agenda_block_google_sync (
  owner_id TEXT NOT NULL,
  block_id INTEGER NOT NULL,
  google_sub TEXT,
  calendar_id TEXT,
  event_id TEXT,
  local_hash TEXT,
  google_etag TEXT,
  google_excluded_days TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pendiente',
  last_error TEXT,
  checked_at TEXT,
  lease_token TEXT,
  lease_until INTEGER,
  revision INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, block_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS agenda_block_google_sync_work ON agenda_block_google_sync (status, checked_at);

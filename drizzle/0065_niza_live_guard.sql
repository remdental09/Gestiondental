CREATE TABLE IF NOT EXISTS live_session_guard (
 owner_id TEXT PRIMARY KEY NOT NULL, token TEXT NOT NULL, session_id TEXT UNIQUE,
 lease_until INTEGER NOT NULL, hard_until INTEGER NOT NULL, provider_until INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'starting'
);
CREATE INDEX IF NOT EXISTS live_guard_deadline_idx ON live_session_guard(lease_until,hard_until);
CREATE TABLE IF NOT EXISTS live_session_efficiency (
 session_id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, created_ms INTEGER NOT NULL,
 observed_seconds INTEGER NOT NULL DEFAULT 0, speech_seconds INTEGER NOT NULL DEFAULT 0,
 work_seconds INTEGER NOT NULL DEFAULT 0, quiet_seconds INTEGER NOT NULL DEFAULT 0,
 fallback_seconds INTEGER NOT NULL DEFAULT 0, server_closed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS live_efficiency_owner_idx ON live_session_efficiency(owner_id,created_ms);

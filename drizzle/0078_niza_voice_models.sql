CREATE TABLE IF NOT EXISTS niza_voice_settings (id INTEGER PRIMARY KEY CHECK (id = 1), config TEXT NOT NULL, primary_blocked_until INTEGER NOT NULL DEFAULT 0, blocked_reason TEXT, updated_at TEXT NOT NULL, updated_by TEXT);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS niza_voice_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, status INTEGER, code TEXT, latency_ms INTEGER, detail TEXT);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS niza_voice_events_model_at_idx ON niza_voice_events(model, at_ms);

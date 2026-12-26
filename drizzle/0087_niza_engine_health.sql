CREATE TABLE IF NOT EXISTS niza_engine_health (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 at_ms INTEGER NOT NULL,
 build INTEGER NOT NULL,
 platform TEXT NOT NULL,
 engine TEXT NOT NULL,
 bytes INTEGER NOT NULL,
 ms INTEGER NOT NULL,
 tool_count INTEGER NOT NULL,
 split INTEGER NOT NULL,
 recovered INTEGER NOT NULL,
 result TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS niza_engine_health_at ON niza_engine_health(at_ms);

-- Solo el cron del Worker registra compilaciones. Ninguna identidad ni texto de entrada.
CREATE TABLE IF NOT EXISTS niza_release_metrics (
  build INTEGER PRIMARY KEY,
  sha TEXT NOT NULL,
  previous INTEGER,
  measured INTEGER NOT NULL DEFAULT 0,
  verdict TEXT NOT NULL DEFAULT 'insufficient',
  eligible INTEGER NOT NULL DEFAULT 0,
  evaluated INTEGER NOT NULL DEFAULT 0,
  adverse INTEGER NOT NULL DEFAULT 0,
  mean_ms INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS niza_operations_build_time ON niza_operations(build,at_ms);

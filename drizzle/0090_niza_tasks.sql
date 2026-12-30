CREATE TABLE niza_tasks (
  task_key TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  space TEXT NOT NULL,
  role TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  phase TEXT NOT NULL CHECK(phase IN ('running','verified','answered','rejected','uncertain')),
  delivery TEXT NOT NULL CHECK(delivery IN ('pending','client','sideband','uncertain')),
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX niza_tasks_date ON niza_tasks(created_at);
--> statement-breakpoint
CREATE TABLE niza_task_sessions (
  session_id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  space TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX niza_task_sessions_date ON niza_task_sessions(created_at);

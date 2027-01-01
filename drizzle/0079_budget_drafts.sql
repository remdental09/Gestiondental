-- Borradores de presupuesto persistentes (motor único de voz, chat y editor) y memoria operativa por profesional.
-- Solo agrega tablas nuevas: no toca budgets ni datos existentes.
CREATE TABLE IF NOT EXISTS budget_drafts (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  source_budget_id INTEGER,
  source_version TEXT,
  parent_budget_id INTEGER,
  title TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','editing','ready','saving','saved','error','uncertain','discarded')),
  revision INTEGER NOT NULL DEFAULT 1,
  operation_id TEXT,
  saved_budget_id INTEGER,
  last_error TEXT,
  channel TEXT NOT NULL DEFAULT 'voz',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  saved_at TEXT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS budget_drafts_owner_idx ON budget_drafts(space_id,user_id,status,updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS budget_drafts_patient_idx ON budget_drafts(space_id,patient_id,status);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS budget_drafts_operation_idx ON budget_drafts(space_id,operation_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS budget_operation_context (
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(space_id,user_id)
);

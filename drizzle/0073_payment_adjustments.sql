CREATE TABLE IF NOT EXISTS payment_adjustments (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  payment_id INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_adjustments_patient_idx ON payment_adjustments (owner_id, patient_id, payment_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  payment_id INTEGER NOT NULL,
  budget_id INTEGER NOT NULL,
  item_index INTEGER NOT NULL,
  item_label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_allocations_owner_payment ON payment_allocations (owner_id, payment_id);

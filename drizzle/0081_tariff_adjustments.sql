-- Reajustes del arancel personal por porcentaje, con los precios anteriores y nuevos para poder deshacerlos.
CREATE TABLE IF NOT EXISTS tariff_adjustments (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  percent INTEGER NOT NULL,
  rounding INTEGER NOT NULL,
  changed INTEGER NOT NULL,
  items TEXT NOT NULL,
  created_at TEXT NOT NULL,
  undone_at TEXT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tariff_adjustments_owner ON tariff_adjustments(owner_id);

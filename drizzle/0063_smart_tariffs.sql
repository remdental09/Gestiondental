-- Preferencias personales, sin modificar aranceles ni presupuestos existentes.
CREATE TABLE IF NOT EXISTS tariff_preferences (
  owner_id TEXT NOT NULL,
  tariff_key TEXT NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  unit TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, tariff_key)
);

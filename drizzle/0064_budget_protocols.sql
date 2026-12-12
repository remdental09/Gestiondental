-- Plantillas personales; no fichas ni datos clínicos de pacientes.
CREATE TABLE IF NOT EXISTS budget_protocols (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  rows_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, id)
);

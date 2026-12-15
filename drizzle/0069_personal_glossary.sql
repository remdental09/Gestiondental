-- Glosario personal del dictado (lib/dictation/personal-glossary.ts): pares cortos «se oyó → se escribe» por usuario.
-- Sin datos de pacientes: ni frases, ni cifras, ni nombres propios (filtrado en el equipo y en el servidor).
CREATE TABLE IF NOT EXISTS personal_glossary (
 id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, heard TEXT NOT NULL, heard_key TEXT NOT NULL,
 written TEXT NOT NULL, written_key TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS personal_glossary_pair_idx ON personal_glossary(owner_id, heard_key, written_key);
CREATE INDEX IF NOT EXISTS personal_glossary_shared_idx ON personal_glossary(heard_key, written_key);
-- Interruptor «Aprender de mis correcciones» (por defecto encendido: sin fila = encendido).
CREATE TABLE IF NOT EXISTS personal_glossary_settings (owner_id TEXT PRIMARY KEY NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL);

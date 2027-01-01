/**
 * Guardado del glosario personal en D1 (ver lib/dictation/personal-glossary.ts). Cada fila es de UN usuario
 * (su cuenta personal, no la clínica): lo que aprende un asistente no cambia el dictado de su dentista.
 */
import { ACTIVATE_AT, MAX_ACTIVE_APPLIED, MAX_TERMS_PER_USER, heardKey, learnableReason, type LearnedPair, type PersonalTerm } from "./personal-glossary.ts";

type Statement = { bind(...values: unknown[]): Statement; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> };
export type GlossaryDb = { prepare(sql: string): Statement; batch?(statements: Statement[]): Promise<unknown> };

const ENSURE = [
  "CREATE TABLE IF NOT EXISTS personal_glossary (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, heard TEXT NOT NULL, heard_key TEXT NOT NULL, written TEXT NOT NULL, written_key TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS personal_glossary_pair_idx ON personal_glossary(owner_id, heard_key, written_key)",
  "CREATE TABLE IF NOT EXISTS personal_glossary_settings (owner_id TEXT PRIMARY KEY NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL)",
];
const ensured = new WeakSet<object>();
export async function ensureGlossaryTables(db: GlossaryDb) {
  if (ensured.has(db)) return;
  for (const sql of ENSURE) await db.prepare(sql).run();
  ensured.add(db);
}

type Row = { id: number; heard: string; written: string; hits: number; updated_at: string };
const toTerm = (row: Row): PersonalTerm => ({ id: row.id, heard: row.heard, written: row.written, hits: row.hits, active: row.hits >= ACTIVATE_AT, updatedAt: row.updated_at });

export async function glossaryEnabled(db: GlossaryDb, owner: string): Promise<boolean> {
  const row = await db.prepare("SELECT enabled FROM personal_glossary_settings WHERE owner_id = ?").bind(owner).first<{ enabled: number }>();
  return row ? row.enabled === 1 : true;
}

export async function setGlossaryEnabled(db: GlossaryDb, owner: string, enabled: boolean) {
  await db.prepare("INSERT INTO personal_glossary_settings (owner_id, enabled, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at")
    .bind(owner, enabled ? 1 : 0, new Date().toISOString()).run();
}

export async function listTerms(db: GlossaryDb, owner: string): Promise<PersonalTerm[]> {
  const { results } = await db.prepare("SELECT id, heard, written, hits, updated_at FROM personal_glossary WHERE owner_id = ? ORDER BY hits >= ? DESC, updated_at DESC LIMIT ?")
    .bind(owner, ACTIVATE_AT, MAX_TERMS_PER_USER).all<Row>();
  return results.map(toTerm);
}

/** Pares activos que se aplican al dictado y se dan al transcriptor. Vacío si el usuario lo apagó. */
export async function activeTerms(db: GlossaryDb, owner: string): Promise<LearnedPair[]> {
  if (!(await glossaryEnabled(db, owner))) return [];
  const { results } = await db.prepare("SELECT heard, written FROM personal_glossary WHERE owner_id = ? AND hits >= ? ORDER BY updated_at DESC LIMIT ?")
    .bind(owner, ACTIVATE_AT, MAX_ACTIVE_APPLIED).all<{ heard: string; written: string }>();
  return results.filter((pair) => learnableReason(pair) === null);
}

/**
 * Suma una corrección por par (filtrado otra vez aquí). Si para lo mismo oído había otra forma escrita,
 * la corrección nueva la reemplaza: lo último que el usuario corrigió manda.
 */
export async function learnPairs(db: GlossaryDb, owner: string, pairs: readonly LearnedPair[]): Promise<{ learned: number; activated: LearnedPair[] }> {
  const now = new Date().toISOString();
  const activated: LearnedPair[] = [];
  let learned = 0;
  for (const pair of pairs.slice(0, 12)) {
    const heard = pair.heard.replace(/\s+/g, " ").trim(), written = pair.written.replace(/\s+/g, " ").trim();
    if (learnableReason({ heard, written }) !== null) continue;
    const hk = heardKey(heard), wk = heardKey(written);
    await db.prepare("DELETE FROM personal_glossary WHERE owner_id = ? AND heard_key = ? AND written_key <> ?").bind(owner, hk, wk).run();
    await db.prepare("INSERT INTO personal_glossary (owner_id, heard, heard_key, written, written_key, hits, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(owner_id, heard_key, written_key) DO UPDATE SET hits = hits + 1, written = excluded.written, updated_at = excluded.updated_at")
      .bind(owner, heard, hk, written, wk, now, now).run();
    learned++;
    const row = await db.prepare("SELECT hits FROM personal_glossary WHERE owner_id = ? AND heard_key = ? AND written_key = ?").bind(owner, hk, wk).first<{ hits: number }>();
    if (row?.hits === ACTIVATE_AT) activated.push({ heard, written });
  }
  // Tope por usuario: se descartan los menos usados y más antiguos.
  await db.prepare("DELETE FROM personal_glossary WHERE owner_id = ? AND id NOT IN (SELECT id FROM personal_glossary WHERE owner_id = ? ORDER BY hits DESC, updated_at DESC LIMIT ?)")
    .bind(owner, owner, MAX_TERMS_PER_USER).run();
  return { learned, activated };
}

export async function forgetTerm(db: GlossaryDb, owner: string, id: number) {
  await db.prepare("DELETE FROM personal_glossary WHERE owner_id = ? AND id = ?").bind(owner, id).run();
}

export async function forgetAll(db: GlossaryDb, owner: string) {
  await db.prepare("DELETE FROM personal_glossary WHERE owner_id = ?").bind(owner).run();
}

export type SharedCorrection = { heard: string; written: string; usuarios: number; veces: number };
/**
 * Aporte al sistema general: las correcciones activas que varias cuentas hicieron por su cuenta.
 * Solo cuántas cuentas y cuántas veces, nunca cuáles. Lo ve el administrador de la plataforma para decidir
 * qué pasa al diccionario común.
 */
export async function sharedCorrections(db: GlossaryDb, minUsers = 2): Promise<SharedCorrection[]> {
  const { results } = await db.prepare(
    "SELECT MIN(heard) AS heard, MIN(written) AS written, COUNT(DISTINCT owner_id) AS usuarios, SUM(hits) AS veces FROM personal_glossary WHERE hits >= ? GROUP BY heard_key, written_key HAVING COUNT(DISTINCT owner_id) >= ? ORDER BY usuarios DESC, veces DESC LIMIT 50",
  ).bind(ACTIVATE_AT, minUsers).all<SharedCorrection>();
  return results.filter((pair) => learnableReason(pair) === null);
}

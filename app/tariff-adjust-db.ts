import type { AdjustedPrice, TariffAdjustment } from "../lib/tariff-adjust.ts";

type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; first<T>(): Promise<T | null> };
export type AdjustDb = { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> };

/** Cada reajuste guarda sus precios anteriores y nuevos (`items`), para poder deshacerlo completo. */
const ready = (db: AdjustDb) => db.prepare(
  "CREATE TABLE IF NOT EXISTS tariff_adjustments (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, percent INTEGER NOT NULL, rounding INTEGER NOT NULL, changed INTEGER NOT NULL, items TEXT NOT NULL, created_at TEXT NOT NULL, undone_at TEXT)"
).run();
const changesOf = (result: unknown, index: number) => (result as Array<{ meta?: { changes?: number } }>)[index]?.meta?.changes ?? 0;

/** Último reajuste que todavía se puede deshacer. */
export async function lastAdjustment(db: AdjustDb, ownerId: string): Promise<TariffAdjustment | null> {
  await ready(db);
  return db.prepare("SELECT id, percent, rounding, changed, created_at AS createdAt FROM tariff_adjustments WHERE owner_id = ? AND undone_at IS NULL ORDER BY rowid DESC LIMIT 1").bind(ownerId).first<TariffAdjustment>();
}

/** Lleva los precios de `from` a `to`; el que se editó a mano entre medio se respeta. Todo el arancel va en dos consultas (D1 limita cuántas caben por solicitud). */
function movePrices(db: AdjustDb, ownerId: string, id: string, now: string, from: "price_before" | "price_after", to: "price_before" | "price_after") {
  const items = "SELECT json_extract(e.value, '$[0]') AS tariff_key, json_extract(e.value, '$[1]') AS price_before, json_extract(e.value, '$[2]') AS price_after FROM tariff_adjustments a, json_each(a.items) e WHERE a.id = ? AND a.owner_id = ? AND a.undone_at IS NULL";
  return [
    db.prepare(`UPDATE prestacion_prices SET price = j.${to}, updated_at = ? FROM (${items}) AS j WHERE prestacion_prices.owner_id = ? AND j.tariff_key LIKE 'catalog:%' AND prestacion_prices.code = substr(j.tariff_key, 9) AND prestacion_prices.price = j.${from}`).bind(now, id, ownerId, ownerId),
    db.prepare(`UPDATE custom_prestaciones SET price = j.${to} FROM (${items}) AS j WHERE custom_prestaciones.owner_id = ? AND j.tariff_key LIKE 'custom:%' AND custom_prestaciones.id = CAST(substr(j.tariff_key, 8) AS INTEGER) AND custom_prestaciones.price = j.${from}`).bind(id, ownerId, ownerId),
  ];
}

/**
 * Aplica el reajuste solo si el arancel sigue siendo el que se vio (misma cantidad y suma): un doble toque o un
 * reintento no reajusta dos veces. Devuelve false si cambió entre medio.
 */
export async function applyAdjustment(db: AdjustDb, ownerId: string, input: { percent: number; rounding: number; changes: AdjustedPrice[]; count: number; total: number }): Promise<boolean> {
  await ready(db);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const priced = "SELECT price FROM prestacion_prices WHERE owner_id = ? UNION ALL SELECT price FROM custom_prestaciones WHERE owner_id = ? AND price IS NOT NULL";
  const result = await db.batch([
    db.prepare(`INSERT INTO tariff_adjustments (id, owner_id, percent, rounding, changed, items, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) = ? AND SUM(price) = ? FROM (${priced}))`)
      .bind(id, ownerId, input.percent, input.rounding, input.changes.length, JSON.stringify(input.changes), now, input.count, input.total, ownerId, ownerId),
    ...movePrices(db, ownerId, id, now, "price_before", "price_after"),
  ]);
  return changesOf(result, 0) === 1;
}

/** Deshace el último reajuste. Devuelve cuántos precios volvieron, o null si ese reajuste ya no es el último. */
export async function undoAdjustment(db: AdjustDb, ownerId: string, id: string): Promise<number | null> {
  if ((await lastAdjustment(db, ownerId))?.id !== id) return null;
  const now = new Date().toISOString();
  const result = await db.batch([
    ...movePrices(db, ownerId, id, now, "price_after", "price_before"),
    db.prepare("UPDATE tariff_adjustments SET undone_at = ? WHERE id = ? AND owner_id = ? AND undone_at IS NULL").bind(now, id, ownerId),
  ]);
  return changesOf(result, 2) === 1 ? changesOf(result, 0) + changesOf(result, 1) : null;
}

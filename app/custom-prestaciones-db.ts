import { env } from "cloudflare:workers";
import type { CustomPrestacion, NewItem } from "@/lib/custom-prestaciones";

type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
type Db = { prepare(sql: string): Statement };
const database = () => (env as unknown as { DB?: Db }).DB;

async function ready(): Promise<Db> {
  const db = database();
  if (!db) throw new Error("La base de datos no está disponible.");
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS custom_prestaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, specialty TEXT NOT NULL, name TEXT NOT NULL, price INTEGER, created_at TEXT NOT NULL)"
  ).run();
  return db;
}

export async function listCustom(ownerId: string): Promise<CustomPrestacion[]> {
  const db = await ready();
  const { results } = await db.prepare("SELECT id, specialty, name, price FROM custom_prestaciones WHERE owner_id = ? ORDER BY specialty, name COLLATE NOCASE").bind(ownerId).all<CustomPrestacion>();
  return results;
}

/** Crea las que no existan ya (misma especialidad y nombre, sin distinguir mayúsculas). Devuelve cuántas se crearon y cuántas se omitieron. */
export async function createCustom(ownerId: string, specialty: string, items: NewItem[], max: number, requireAll = false) {
  return createCustomMany(ownerId, items.map(item => ({ ...item, specialty })), max, 0, requireAll);
}

// La detección de duplicados usa minúsculas Unicode en JS. La misma sentencia de escritura
// comprueba que nadie haya añadido o renombrado prestaciones desde esa lectura, incluso con tildes.
const unchangedNames = `NOT EXISTS (
  SELECT id, specialty, name FROM custom_prestaciones WHERE owner_id = ?
  EXCEPT SELECT json_extract(value,'$[0]'), json_extract(value,'$[1]'), json_extract(value,'$[2]') FROM json_each(?)
)`;
const namesOf = (items: CustomPrestacion[]) => JSON.stringify(items.map(item => [item.id, item.specialty, item.name]));

/** Las repetidas o las que no caben se cuentan como omitidas antes de insertar el lote en una sola sentencia. */
export async function createCustomMany(ownerId: string, items: Array<{ specialty: string; name: string; price: number | null }>, max: number, alreadyDiscarded = 0, requireAll = false) {
  const db = await ready();
  const existing = await listCustom(ownerId);
  const names = new Set(existing.map(item => `${item.specialty}|${item.name.toLowerCase()}`));
  let room = max - existing.length;
  const fresh: typeof items = [];
  let skipped = alreadyDiscarded;
  for (const item of items) {
    const key = `${item.specialty}|${item.name.toLowerCase()}`;
    if (names.has(key) || room <= 0) { skipped += 1; continue; }
    names.add(key); room -= 1; fresh.push(item);
  }
  if (!fresh.length || (requireAll && skipped)) return { created: 0, skipped: skipped + fresh.length };
  const { results } = await db.prepare(`INSERT INTO custom_prestaciones (owner_id, specialty, name, price, created_at)
    SELECT ?, json_extract(value,'$.specialty'), json_extract(value,'$.name'), json_extract(value,'$.price'), ?
    FROM json_each(?) WHERE ${unchangedNames} RETURNING id`)
    .bind(ownerId, new Date().toISOString(), JSON.stringify(fresh), ownerId, namesOf(existing)).all<{ id: number }>();
  if (results.length !== fresh.length) throw new Error("El arancel cambió mientras se preparaba el lote.");
  return { created: results.length, skipped, ...(requireAll ? { ids: results.map(row => row.id) } : {}) };
}

function targetGuard(expected?: CustomPrestacion) {
  return expected ? { sql: " AND name = ? AND specialty = ? AND price IS ?", values: [expected.name, expected.specialty, expected.price] } : { sql: "", values: [] };
}

export async function updateCustom(ownerId: string, id: number, patch: { name?: string; price?: number | null }, expected?: CustomPrestacion): Promise<boolean> {
  const db = await ready();
  const guard = targetGuard(expected);
  // Editar solo el precio no reemplaza ni depende de nombres ajenos.
  if (patch.name === undefined) {
    if (patch.price === undefined) return false;
    const saved = await db.prepare(`UPDATE custom_prestaciones SET price = ? WHERE id = ? AND owner_id = ?${guard.sql} RETURNING id`)
      .bind(patch.price, id, ownerId, ...guard.values).first<{ id: number }>();
    return saved?.id === id;
  }
  const existing = await listCustom(ownerId);
  const row = existing.find(x => x.id === id);
  if (!row) return false;
  const key = patch.name.toLowerCase();
  if (existing.some(x => x.id !== id && x.specialty === row.specialty && x.name.toLowerCase() === key)) {
    throw new Error("Ya tienes una prestación con ese nombre en esta especialidad.");
  }
  const saved = await db.prepare(`UPDATE custom_prestaciones SET name = ?, price = CASE WHEN ? THEN ? ELSE price END
    WHERE id = ? AND owner_id = ?${guard.sql} AND ${unchangedNames} RETURNING id`)
    .bind(patch.name, patch.price !== undefined ? 1 : 0, patch.price ?? null, id, ownerId, ...guard.values, ownerId, namesOf(existing)).first<{ id: number }>();
  return saved?.id === id;
}

export async function deleteCustom(ownerId: string, id: number, expected?: CustomPrestacion): Promise<boolean> {
  const db = await ready();
  const guard = targetGuard(expected);
  const row = await db.prepare(`DELETE FROM custom_prestaciones WHERE id = ? AND owner_id = ?${guard.sql} RETURNING id`)
    .bind(id, ownerId, ...guard.values).first<{ id: number }>();
  return row?.id === id;
}

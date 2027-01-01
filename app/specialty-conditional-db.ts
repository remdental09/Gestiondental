import { env } from "cloudflare:workers";

type Result = { meta?: { changes?: number } };
type Statement = { bind(...values: unknown[]): Statement; first<T>(): Promise<T | null>; run(): Promise<Result> };
type Database = { prepare(sql: string): Statement };

/** Compare the exact stored document inside the write, including first creation. */
export async function saveSpecialtyIfUnchanged(
  table: "endodontic_records" | "orthodontic_plans", ownerId: string, patientId: number,
  expected: unknown, data: unknown, finished: boolean, normalize: (value: unknown) => unknown,
): Promise<boolean> {
  const db = (env as unknown as { DB?: Database }).DB;
  if (!db) throw new Error("Base de datos no disponible.");
  const row = await db.prepare(`SELECT data, finished FROM ${table} WHERE owner_id = ? AND patient_id = ?`)
    .bind(ownerId, patientId).first<{ data: string; finished: number }>();
  let current: unknown;
  try { current = { data: normalize(row ? JSON.parse(row.data) : undefined), finished: row?.finished === 1 }; }
  catch { return false; }
  if (JSON.stringify(current) !== JSON.stringify(expected)) return false;
  const result = row
    ? await db.prepare(`UPDATE ${table} SET data = ?, finished = ?, updated_at = ? WHERE owner_id = ? AND patient_id = ? AND data = ? AND finished = ?`)
      .bind(JSON.stringify(data), finished ? 1 : 0, new Date().toISOString(), ownerId, patientId, row.data, row.finished).run()
    : await db.prepare(`INSERT INTO ${table} (owner_id, patient_id, data, finished, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner_id, patient_id) DO NOTHING`)
      .bind(ownerId, patientId, JSON.stringify(data), finished ? 1 : 0, new Date().toISOString()).run();
  return result.meta?.changes === 1;
}

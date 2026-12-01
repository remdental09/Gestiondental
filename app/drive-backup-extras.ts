import { env } from "cloudflare:workers";
import { EXTRA_SOURCES } from "@/lib/drive-backup-tables";

type Statement = { bind(...values: unknown[]): Statement; all<T = Record<string, unknown>>(): Promise<{ results: T[] }> };
type Db = { prepare(sql: string): Statement; batch<T = Record<string, unknown>>(statements: Statement[]): Promise<{ results: T[] }[]> };

export type ExtraRow = Record<string, unknown>;

/**
 * Las demás partes de la ficha (endodoncia, ortodoncia, pagos, historial…), en dos consultas: qué tablas
 * existen y un solo db.batch. Una tabla que aún no se ha creado no tiene nada que copiar; cualquier otro
 * fallo hace fallar el respaldo. De cada fila solo se quitan los vacíos: así una columna nueva sin datos no
 * obliga a copiar todo de nuevo.
 */
export async function loadRecordExtras(ownerId: string, patientId: number): Promise<{ key: string; label: string; json: string[]; rows: ExtraRow[] }[]> {
  const database = (env as unknown as { DB?: Db }).DB;
  if (!database) throw new Error("La base de datos no está disponible.");
  const { results: tables } = await database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
  const present = new Set(tables.map(table => table.name));
  const has = (table: string) => present.has(table);
  const sources = EXTRA_SOURCES.filter(source => [source.table, ...(source.needs ?? [])].every(has));
  if (!sources.length) return [];
  const answers = await database.batch(sources.map(source => {
    const sql = source.sql(has);
    // Todas las consultas usan ?1 (espacio) y ?2 (paciente).
    return database.prepare(sql).bind(ownerId, patientId);
  }));
  return sources.map((source, index) => {
    const omit = new Set(["owner_id", "patient_id", ...(source.omit ?? [])]);
    const rows = answers[index].results.map(row => Object.fromEntries(Object.entries(row).filter(([column, value]) => !omit.has(column) && value !== null && value !== "")))
      // Una fila que solo trae su número no agrega nada (p. ej. una cita sin box ni profesional).
      .filter(row => Object.keys(row).some(column => column !== "id"));
    return { key: source.key, label: source.label, json: source.json ?? [], rows };
  }).filter(part => part.rows.length);
}

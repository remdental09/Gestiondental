type SetupStatement = { run(): Promise<unknown> };
type SetupDatabase = { prepare(sql: string): SetupStatement };

/** D1 ejecuta el lote en orden. Los adaptadores sin batch conservan la ejecución secuencial. */
export async function runD1Setup(db: SetupDatabase, statements: readonly string[]) {
  if (!statements.length) return;
  const batch = (db as SetupDatabase & { batch?: (statements: SetupStatement[]) => Promise<unknown> }).batch;
  if (typeof batch === "function") {
    await batch.call(db, statements.map(sql => db.prepare(sql)));
    return;
  }
  for (const sql of statements) await db.prepare(sql).run();
}

/** La lectura normal no necesita DDL. Sólo reparar si un esquema antiguo lo requiere. */
export async function readWithSchemaRepair<T>(read: () => Promise<T>, repair: () => Promise<unknown>): Promise<T> {
  try { return await read(); }
  catch (error) {
    if (!(error instanceof Error) || !/no such (?:table|column):/i.test(error.message)) throw error;
    await repair();
    return read();
  }
}

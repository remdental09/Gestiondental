import { env } from "cloudflare:workers";
import { MAX_PERSONAL_PROTOCOLS, normalizeProtocol, type ProtocolDraft, type SavedProtocol } from "@/lib/budget-protocols";
type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; all<T>(): Promise<{results:T[]}> };
type Db = { prepare(sql:string): Statement };
function database(): Db {
  const db = (env as unknown as {DB?:Db}).DB;
  if (!db) throw new Error("Base de datos no disponible.");
  return db;
}
export async function listProtocols(ownerId:string): Promise<SavedProtocol[]> {
  const {results} = await database().prepare("SELECT id, name, rows_json FROM budget_protocols WHERE owner_id = ? ORDER BY name COLLATE NOCASE").bind(ownerId).all<{id:string;name:string;rows_json:string}>();
  return results.map(record => {
    const draft = normalizeProtocol({name:record.name, rows:JSON.parse(record.rows_json)});
    if (!draft) throw new Error("Protocolo almacenado inválido.");
    return {id:record.id, ...draft};
  });
}
export async function createProtocol(ownerId:string, draft:ProtocolDraft): Promise<SavedProtocol | null> {
  const id = crypto.randomUUID();
  const db = database();
  await db.prepare("INSERT INTO budget_protocols (owner_id,id,name,rows_json,updated_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM budget_protocols WHERE owner_id = ?) < ?").bind(ownerId,id,draft.name,JSON.stringify(draft.rows),new Date().toISOString(),ownerId,MAX_PERSONAL_PROTOCOLS).run();
  return (await listProtocols(ownerId)).find(item => item.id === id) ?? null;
}
export async function updateProtocol(ownerId:string,id:string,draft:ProtocolDraft): Promise<SavedProtocol | null> {
  await database().prepare("UPDATE budget_protocols SET name = ?, rows_json = ?, updated_at = ? WHERE owner_id = ? AND id = ?").bind(draft.name,JSON.stringify(draft.rows),new Date().toISOString(),ownerId,id).run();
  return (await listProtocols(ownerId)).find(item => item.id === id) ?? null;
}
export async function removeProtocol(ownerId:string,id:string) {
  await database().prepare("DELETE FROM budget_protocols WHERE owner_id = ? AND id = ?").bind(ownerId,id).run();
}

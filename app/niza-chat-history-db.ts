// Persistencia de conversaciones escritas. Solo guarda texto visible, sin herramientas. El audio hablado va en niza-chat-audio-db.ts.
type Value = string | number | null;
type Statement = {
  bind(...values: Value[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
export type ChatDb = { prepare(sql: string): Statement };
export type ChatOwner = { space: string; user: string };
export type ChatConversation = { id: string; title: string; created_at: string; updated_at: string };
export type ChatTurn = {
  seq: number; turn_id: string; user_text: string; assistant_text: string | null;
  status: "pending" | "complete" | "interrupted"; created_at: string; completed_at: string | null;
  /** Solo en las páginas del historial, si el mensaje se habló. */
  audio?: { src: string; ms: number };
};
type OwnedTurn = ChatTurn & { next_step: number; lease_token: string | null };
const first = <T>(db: ChatDb, sql: string, ...v: Value[]) => db.prepare(sql).bind(...v).first<T>();
const all = async <T>(db: ChatDb, sql: string, ...v: Value[]) => (await db.prepare(sql).bind(...v).all<T>()).results;
const run = (db: ChatDb, sql: string, ...v: Value[]) => db.prepare(sql).bind(...v).run();
const changed = (r: { meta?: { changes?: number } }) => (r.meta?.changes ?? 0) > 0;
const owned = "space_id=? AND user_id=?";
const turnOwned = "EXISTS(SELECT 1 FROM niza_chat_conversations c WHERE c.id=niza_chat_turns.conversation_id AND c.space_id=? AND c.user_id=?)";
const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
export const validChatId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export const validChatText = (text: unknown): text is string =>
  typeof text === "string" && text.trim().length > 0 && text.length <= 4000;

export async function conversation(db: ChatDb, o: ChatOwner, id: string) {
  return first<ChatConversation>(db, "SELECT id,title,created_at,updated_at FROM niza_chat_conversations WHERE id=? AND " + owned, id, o.space, o.user);
}
export async function createConversation(db: ChatDb, o: ChatOwner) {
  const id = uuid(), now = stamp();
  await run(db, "INSERT INTO niza_chat_conversations(id,space_id,user_id,title,created_at,updated_at) VALUES(?,?,?,'Nueva conversación',?,?)", id, o.space, o.user, now, now);
  return { id, title: "Nueva conversación", created_at: now, updated_at: now };
}
export async function listConversations(db: ChatDb, o: ChatOwner, offset: number) {
  const rows = await all<ChatConversation>(db, "SELECT id,title,created_at,updated_at FROM niza_chat_conversations WHERE " + owned + " ORDER BY updated_at DESC,id DESC LIMIT 31 OFFSET ?", o.space, o.user, offset);
  return { rows: rows.slice(0, 30), next: rows.length > 30 ? offset + 30 : null };
}
export async function pageTurns(db: ChatDb, o: ChatOwner, id: string, before: number | null, size = 40) {
  const rows = await all<ChatTurn>(db, "SELECT seq,turn_id,user_text,assistant_text,status,created_at,completed_at FROM niza_chat_turns WHERE conversation_id=? AND (? IS NULL OR seq<?) AND " + turnOwned + " ORDER BY seq DESC LIMIT ?", id, before, before, o.space, o.user, size + 1);
  return { rows: rows.slice(0, size).reverse(), next: rows.length > size ? rows[size - 1].seq : null };
}
/** No elimina mientras queden audios anotados: así uno que llegó a último momento no deja su archivo suelto. */
export async function deleteConversation(db: ChatDb, o: ChatOwner, id: string) {
  return changed(await run(db, "DELETE FROM niza_chat_conversations WHERE id=? AND NOT EXISTS(SELECT 1 FROM niza_chat_audio a WHERE a.conversation_id=niza_chat_conversations.id) AND " + owned, id, o.space, o.user));
}
export async function beginTurn(db: ChatDb, o: ChatOwner, id: string, turnId: string, text: string) {
  if (!validChatId(id) || !validChatId(turnId) || !validChatText(text)) return false;
  const now = stamp();
  await run(db, "INSERT OR IGNORE INTO niza_chat_turns(conversation_id,turn_id,user_text,created_at) SELECT id,?,?,? FROM niza_chat_conversations WHERE id=? AND " + owned, turnId, text, now, id, o.space, o.user);
  const turn = await first<OwnedTurn>(db, "SELECT * FROM niza_chat_turns WHERE conversation_id=? AND turn_id=? AND " + turnOwned, id, turnId, o.space, o.user);
  if (!turn || turn.user_text !== text) return false;
  await run(db, "UPDATE niza_chat_conversations SET title=CASE WHEN title='Nueva conversación' THEN ? ELSE title END,updated_at=? WHERE id=? AND " + owned, text.replace(/\s+/g, " ").trim().slice(0, 70), now, id, o.space, o.user);
  return true;
}
export async function claimChatStep(db: ChatDb, o: ChatOwner, id: string, turnId: string, step: number) {
  const token = uuid();
  const result = await run(db, "UPDATE niza_chat_turns SET lease_token=? WHERE conversation_id=? AND turn_id=? AND status='pending' AND next_step=? AND lease_token IS NULL AND " + turnOwned, token, id, turnId, step, o.space, o.user);
  if (!changed(result)) return null;
  const turn = await first<OwnedTurn>(db, "SELECT * FROM niza_chat_turns WHERE conversation_id=? AND turn_id=? AND lease_token=? AND " + turnOwned, id, turnId, token, o.space, o.user);
  return turn ? { token, turn } : null;
}
export async function finishChatStep(db: ChatDb, o: ChatOwner, id: string, turnId: string, token: string, answer: string | null, failed = false) {
  const status = failed ? "interrupted" : answer === null ? "pending" : "complete";
  const result = await run(db, "UPDATE niza_chat_turns SET status=?,assistant_text=?,next_step=next_step+1,lease_token=NULL,completed_at=? WHERE conversation_id=? AND turn_id=? AND lease_token=? AND status='pending' AND " + turnOwned,
    status, answer, status === "pending" ? null : stamp(), id, turnId, token, o.space, o.user);
  if (changed(result) && status !== "pending") {
    await run(db, "UPDATE niza_chat_conversations SET updated_at=? WHERE id=? AND " + owned, stamp(), id, o.space, o.user);
  }
  return changed(result);
}
export async function recentContextTurns(db: ChatDb, o: ChatOwner, id: string, before: number) {
  return all<ChatTurn>(db, "SELECT seq,turn_id,substr(user_text,1,4000) AS user_text,substr(assistant_text,1,4000) AS assistant_text,status,created_at,completed_at FROM niza_chat_turns WHERE conversation_id=? AND seq<? AND " + turnOwned + " ORDER BY seq DESC LIMIT 30", id, before, o.space, o.user);
}

export async function exportTurnPage(db: ChatDb, o: ChatOwner, id: string, after: number) {
  return all<ChatTurn>(db, "SELECT seq,turn_id,user_text,assistant_text,status,created_at,completed_at FROM niza_chat_turns WHERE conversation_id=? AND seq>? AND " + turnOwned + " ORDER BY seq ASC LIMIT 100", id, after, o.space, o.user);
}

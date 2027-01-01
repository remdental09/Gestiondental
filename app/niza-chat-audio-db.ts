// Audio de los mensajes hablados del chat de Niza (Luis, 30-dic-2026: «como en wasap»). El archivo vive en R2 y solo lo abre
// el dueño de la conversación. Se elimina junto con ella.
import { conversation, deleteConversation, validChatId, type ChatDb, type ChatOwner, type ChatTurn } from "./niza-chat-history-db.ts";

export const NIZA_CHAT_AUDIO_DDL = `CREATE TABLE IF NOT EXISTS niza_chat_audio (
  conversation_id TEXT NOT NULL REFERENCES niza_chat_conversations(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(conversation_id,turn_id)
);`;
export const MAX_CHAT_AUDIO_BYTES = 10 * 1024 * 1024;
const MIMES = ["audio/webm", "audio/mp4"];
export type ChatAudio = { object_key: string; mime: string; bytes: number; duration_ms: number };
export type AudioBucket = {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
};
const ownedTurn = "SELECT 1 AS ok FROM niza_chat_turns t JOIN niza_chat_conversations c ON c.id=t.conversation_id WHERE t.conversation_id=? AND t.turn_id=? AND c.space_id=? AND c.user_id=?";

export const audioMime = (type: string | null) => {
  const mime = type?.split(";")[0].trim().toLowerCase() ?? "";
  return MIMES.includes(mime) ? mime : null;
};
export async function chatAudio(db: ChatDb, o: ChatOwner, id: string, turnId: string) {
  return db.prepare("SELECT a.object_key,a.mime,a.bytes,a.duration_ms FROM niza_chat_audio a JOIN niza_chat_conversations c ON c.id=a.conversation_id WHERE a.conversation_id=? AND a.turn_id=? AND c.space_id=? AND c.user_id=?")
    .bind(id, turnId, o.space, o.user).first<ChatAudio>();
}
/** Guarda el audio de un mensaje propio que ya existe. Repetir el envío no lo duplica ni lo reemplaza. */
export async function saveChatAudio(db: ChatDb, bucket: AudioBucket, o: ChatOwner, id: string, turnId: string, note: { bytes: Uint8Array; mime: string; durationMs: number }): Promise<boolean> {
  if (!validChatId(id) || !validChatId(turnId)) return false;
  if (!await db.prepare(ownedTurn).bind(id, turnId, o.space, o.user).first()) return false;
  if (await chatAudio(db, o, id, turnId)) return true;
  // Clave propia por intento: un envío que pierde la carrera borra solo su archivo.
  const key = `niza-chat/${id}/${turnId}/${crypto.randomUUID()}`, now = new Date().toISOString();
  await bucket.put(key, note.bytes, { httpMetadata: { contentType: note.mime } });
  let saved = false;
  try {
    const result = await db.prepare("INSERT OR IGNORE INTO niza_chat_audio(conversation_id,turn_id,object_key,mime,bytes,duration_ms,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(" + ownedTurn + ")")
      .bind(id, turnId, key, note.mime, note.bytes.byteLength, note.durationMs, now, id, turnId, o.space, o.user).run();
    saved = (result.meta?.changes ?? 0) > 0;
  } finally { if (!saved) await bucket.delete(key); }
  // Otro equipo con la conversación abierta debe enterarse de que ahora hay audio.
  if (saved) await db.prepare("UPDATE niza_chat_conversations SET updated_at=? WHERE id=? AND space_id=? AND user_id=?").bind(now, id, o.space, o.user).run();
  return saved || !!await chatAudio(db, o, id, turnId);
}
/** Elimina la conversación y sus audios. Si un archivo no se puede borrar, la conversación se conserva y se puede reintentar. */
export async function deleteConversationWithAudio(db: ChatDb, bucket: AudioBucket | undefined, o: ChatOwner, id: string): Promise<boolean> {
  // Se repite si otro equipo alcanzó a adjuntar un audio entre la lectura y la eliminación.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { results } = await db.prepare("SELECT a.turn_id,a.object_key FROM niza_chat_audio a JOIN niza_chat_conversations c ON c.id=a.conversation_id WHERE a.conversation_id=? AND c.space_id=? AND c.user_id=?")
      .bind(id, o.space, o.user).all<{ turn_id: string; object_key: string }>();
    if (results.length && !bucket) throw new Error("Almacenamiento no disponible");
    for (const row of results) {
      await bucket!.delete(row.object_key);
      await db.prepare("DELETE FROM niza_chat_audio WHERE object_key=? AND conversation_id=? AND turn_id=?").bind(row.object_key, id, row.turn_id).run();
    }
    if (await deleteConversation(db, o, id)) return true;
    if (!await conversation(db, o, id)) return false;
  }
  throw new Error("La conversación sigue recibiendo audio");
}
/** Añade a los mensajes de una página dónde escuchar su audio. */
export async function withChatAudio<T extends ChatTurn>(db: ChatDb, o: ChatOwner, id: string, rows: T[]): Promise<(T & { audio?: { src: string; ms: number } })[]> {
  if (!rows.length) return rows;
  const { results } = await db.prepare("SELECT a.turn_id,a.duration_ms FROM niza_chat_audio a JOIN niza_chat_conversations c ON c.id=a.conversation_id WHERE a.conversation_id=? AND c.space_id=? AND c.user_id=? AND a.turn_id IN (" + rows.map(() => "?").join(",") + ")")
    .bind(id, o.space, o.user, ...rows.map(row => row.turn_id)).all<{ turn_id: string; duration_ms: number }>();
  const notes = new Map(results.map(row => [row.turn_id, row.duration_ms]));
  return rows.map(row => notes.has(row.turn_id) ? { ...row, audio: { src: `/api/niza/chat/audio?id=${id}&turn=${row.turn_id}`, ms: notes.get(row.turn_id)! } } : row);
}

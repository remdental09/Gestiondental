import type { ChatDb } from "./niza-chat-history-db";
import { NIZA_CHAT_AUDIO_DDL } from "./niza-chat-audio-db.ts";
export const NIZA_CHAT_DDL = [
  `CREATE TABLE IF NOT EXISTS niza_chat_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Nueva conversación',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`,
  `CREATE INDEX IF NOT EXISTS niza_chat_owner_updated_idx ON niza_chat_conversations(space_id,user_id,updated_at,id);`,
  `CREATE TABLE IF NOT EXISTS niza_chat_turns (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES niza_chat_conversations(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL,
  user_text TEXT NOT NULL,
  assistant_text TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','complete','interrupted')),
  next_step INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS niza_chat_turn_id_unique ON niza_chat_turns(conversation_id,turn_id);`,
  `CREATE INDEX IF NOT EXISTS niza_chat_turns_page_idx ON niza_chat_turns(conversation_id,seq);`,
] as const;
const initialized = new WeakMap<object, Promise<void>>();
export function ensureChatHistory(db: ChatDb) {
  let ready = initialized.get(db);
  if (!ready) {
    ready = (async () => { for (const statement of [...NIZA_CHAT_DDL, NIZA_CHAT_AUDIO_DDL]) await db.prepare(statement).run(); })();
    initialized.set(db, ready);
    void ready.catch(() => initialized.delete(db));
  }
  return ready;
}

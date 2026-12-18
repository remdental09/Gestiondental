CREATE TABLE IF NOT EXISTS niza_chat_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Nueva conversación',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS niza_chat_owner_updated_idx ON niza_chat_conversations(space_id,user_id,updated_at,id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS niza_chat_turns (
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS niza_chat_turn_id_unique ON niza_chat_turns(conversation_id,turn_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS niza_chat_turns_page_idx ON niza_chat_turns(conversation_id,seq);

CREATE TABLE IF NOT EXISTS niza_chat_audio (
  conversation_id TEXT NOT NULL REFERENCES niza_chat_conversations(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(conversation_id,turn_id)
);

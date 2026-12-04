CREATE TABLE IF NOT EXISTS audio_transcription_leases (
  owner_id TEXT PRIMARY KEY NOT NULL,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

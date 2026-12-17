CREATE TABLE gmail_inbox_connections (
 owner_id TEXT PRIMARY KEY NOT NULL, google_sub TEXT NOT NULL UNIQUE, google_email TEXT NOT NULL,
 refresh_token_ciphertext TEXT NOT NULL, generation TEXT NOT NULL,
 activated_at INTEGER NOT NULL, scan_from INTEGER NOT NULL, scan_until INTEGER NOT NULL DEFAULT 0,
 page_token TEXT NOT NULL DEFAULT '', last_run_at TEXT NOT NULL DEFAULT '', last_result TEXT NOT NULL DEFAULT '',
 lease_id TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE gmail_inbox_seen (
 owner_id TEXT NOT NULL, message_key TEXT NOT NULL, processed_at TEXT NOT NULL,
 PRIMARY KEY(owner_id,message_key)
);
--> statement-breakpoint
CREATE TABLE gmail_inbox_files (
 owner_id TEXT NOT NULL, digest TEXT NOT NULL, object_key TEXT NOT NULL, imported_at TEXT NOT NULL,
 PRIMARY KEY(owner_id,digest)
);
--> statement-breakpoint
CREATE INDEX gmail_inbox_scan_idx ON gmail_inbox_connections(last_run_at,lease_until);

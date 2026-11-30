-- Caja de la clínica: aperturas, movimientos de efectivo y cierres. Solo agrega tablas (sin datos clínicos).
CREATE TABLE IF NOT EXISTS cash_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, holder_id TEXT NOT NULL DEFAULT '', opened_at TEXT NOT NULL, opened_by_id TEXT NOT NULL, opened_by_name TEXT NOT NULL, previous_fund INTEGER, opening_amount INTEGER NOT NULL, opening_note TEXT NOT NULL DEFAULT '', closed_at TEXT, closed_by_id TEXT, closed_by_name TEXT, expected_cash INTEGER, counted_cash INTEGER, left_fund INTEGER, close_note TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open ON cash_sessions (owner_id, holder_id) WHERE closed_at IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cash_sessions_owner_opened_idx ON cash_sessions (owner_id, opened_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cash_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, session_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, request_id TEXT, voided_at TEXT, voided_by_name TEXT);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cash_movements_session_idx ON cash_movements (owner_id, session_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cash_movements_request_unique ON cash_movements (owner_id, request_id);

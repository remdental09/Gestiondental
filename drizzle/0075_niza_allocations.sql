CREATE TABLE IF NOT EXISTS niza_allocation_pool (
 id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
 funded_seconds INTEGER NOT NULL DEFAULT 0 CHECK(funded_seconds>=0),
 frozen INTEGER NOT NULL DEFAULT 0 CHECK(frozen IN(0,1)), revision INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT OR IGNORE INTO niza_allocation_pool(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS niza_allocations (
 owner_id TEXT PRIMARY KEY, granted_seconds INTEGER NOT NULL DEFAULT 0 CHECK(granted_seconds>=0),
 spent_seconds INTEGER NOT NULL DEFAULT 0 CHECK(spent_seconds>=0 AND spent_seconds<=granted_seconds),
 revision INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS niza_allocation_sessions (
 token TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES niza_allocations(owner_id),
 session_id TEXT UNIQUE, reserved_seconds INTEGER NOT NULL CHECK(reserved_seconds>0),
 started_ms INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'held' CHECK(state IN('held','settled','cancelled')),
 charged_seconds INTEGER NOT NULL DEFAULT 0 CHECK(charged_seconds>=0 AND charged_seconds<=reserved_seconds),
 overrun_seconds INTEGER NOT NULL DEFAULT 0 CHECK(overrun_seconds>=0), reason TEXT, closed_at TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS niza_allocation_one_session ON niza_allocation_sessions(owner_id) WHERE state='held';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_allocation_cap_insert BEFORE INSERT ON niza_allocations WHEN NEW.granted_seconds>0 BEGIN
 SELECT CASE WHEN NEW.granted_seconds+COALESCE((SELECT SUM(granted_seconds) FROM niza_allocations),0)+COALESCE((SELECT SUM(overrun_seconds) FROM niza_allocation_sessions),0)>(SELECT funded_seconds FROM niza_allocation_pool WHERE id=1) THEN RAISE(ABORT,'pool_exceeded') END;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_allocation_cap_update BEFORE UPDATE OF granted_seconds ON niza_allocations BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM niza_allocation_sessions WHERE owner_id=OLD.owner_id AND state='held') THEN RAISE(ABORT,'session_in_use') END;
 SELECT CASE WHEN NEW.granted_seconds>OLD.granted_seconds AND NEW.granted_seconds+COALESCE((SELECT SUM(granted_seconds) FROM niza_allocations WHERE owner_id<>OLD.owner_id),0)+COALESCE((SELECT SUM(overrun_seconds) FROM niza_allocation_sessions),0)>(SELECT funded_seconds FROM niza_allocation_pool WHERE id=1) THEN RAISE(ABORT,'pool_exceeded') END;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_pool_cap_update BEFORE UPDATE OF funded_seconds ON niza_allocation_pool BEGIN
 SELECT CASE WHEN NEW.funded_seconds<COALESCE((SELECT SUM(granted_seconds) FROM niza_allocations),0)+COALESCE((SELECT SUM(overrun_seconds) FROM niza_allocation_sessions),0) THEN RAISE(ABORT,'pool_exceeded') END;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_hold_insert BEFORE INSERT ON niza_allocation_sessions BEGIN
 SELECT CASE WHEN NEW.state!='held' OR NOT EXISTS(SELECT 1 FROM niza_allocations a JOIN niza_allocation_pool p ON p.id=1 WHERE a.owner_id=NEW.owner_id AND p.enabled=1 AND p.frozen=0 AND a.granted_seconds-a.spent_seconds=NEW.reserved_seconds) THEN RAISE(ABORT,'no_credit') END;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_hold_settled AFTER UPDATE OF state ON niza_allocation_sessions WHEN OLD.state='held' AND NEW.state='settled' BEGIN
 UPDATE niza_allocations SET spent_seconds=spent_seconds+NEW.charged_seconds,revision=revision+1 WHERE owner_id=NEW.owner_id;
 UPDATE niza_allocation_pool SET frozen=CASE WHEN NEW.overrun_seconds>0 THEN 1 ELSE frozen END,revision=revision+1 WHERE id=1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_allocation_revision_insert AFTER INSERT ON niza_allocations BEGIN
 UPDATE niza_allocation_pool SET revision=revision+1 WHERE id=1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_allocation_revision_update AFTER UPDATE OF granted_seconds ON niza_allocations BEGIN
 UPDATE niza_allocation_pool SET revision=revision+1 WHERE id=1;
END;


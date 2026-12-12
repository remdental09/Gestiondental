-- Keep every existing guard and every usage record. Only change the guard key:
-- one independent connection per token, not one connection per clinical owner.
CREATE TABLE live_session_guard_next (
 token TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, session_id TEXT UNIQUE,
 lease_until INTEGER NOT NULL, hard_until INTEGER NOT NULL, provider_until INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'starting'
);
INSERT INTO live_session_guard_next(token,owner_id,session_id,lease_until,hard_until,provider_until,state)
 SELECT token,owner_id,session_id,lease_until,hard_until,provider_until,state FROM live_session_guard;
DROP TABLE live_session_guard;
ALTER TABLE live_session_guard_next RENAME TO live_session_guard;
CREATE INDEX live_guard_deadline_idx ON live_session_guard(lease_until,hard_until);
CREATE INDEX live_guard_owner_idx ON live_session_guard(owner_id,state);

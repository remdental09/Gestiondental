/** Llaves de acceso y desafíos de un solo uso en D1. La clave pública no es secreta; el desafío vence a los 5 minutos y se gasta al leerlo. */
import { PASSKEY_CHALLENGE_MS, PASSKEY_MAX_PER_EMAIL, newChallenge } from "./passkey.ts";
import type { SessionDb } from "./session-store.ts";

export const PASSKEYS_DDL = "CREATE TABLE IF NOT EXISTS auth_passkeys (id TEXT PRIMARY KEY NOT NULL, email TEXT NOT NULL, public_key TEXT NOT NULL, counter INTEGER NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, last_used_at INTEGER)";
export const PASSKEY_CHALLENGES_DDL = "CREATE TABLE IF NOT EXISTS auth_passkey_challenges (challenge TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL, purpose TEXT NOT NULL, expires_at INTEGER NOT NULL)";

export type PasskeyPurpose = "registro" | "ingreso";
export type StoredPasskey = { id: string; email: string; publicKey: string; counter: number };

/** Desafío nuevo ligado a esta sesión; el anterior de la misma sesión y propósito deja de servir. */
export async function issueChallenge(db: SessionDb, sessionId: string, purpose: PasskeyPurpose, now = Date.now()): Promise<string> {
  const challenge = newChallenge();
  await db.prepare("DELETE FROM auth_passkey_challenges WHERE expires_at <= ? OR (session_id = ? AND purpose = ?)").bind(now, sessionId, purpose).run();
  await db.prepare("INSERT INTO auth_passkey_challenges (challenge, session_id, purpose, expires_at) VALUES (?, ?, ?, ?)").bind(challenge, sessionId, purpose, now + PASSKEY_CHALLENGE_MS).run();
  return challenge;
}

/** Gasta el desafío (sirve una sola vez). Devuelve si existía, era de esta sesión y propósito y no había vencido. */
export async function consumeChallenge(db: SessionDb, challenge: string, sessionId: string, purpose: PasskeyPurpose, now = Date.now()): Promise<boolean> {
  const row = await db.prepare("DELETE FROM auth_passkey_challenges WHERE challenge = ? AND session_id = ? AND purpose = ? RETURNING expires_at").bind(challenge, sessionId, purpose).first<{ expires_at: number }>();
  return Boolean(row) && Number(row?.expires_at) > now;
}

export async function getPasskey(db: SessionDb, id: string): Promise<StoredPasskey | null> {
  const row = await db.prepare("SELECT id, email, public_key, counter FROM auth_passkeys WHERE id = ?").bind(id).first<{ id: string; email: string; public_key: string; counter: number }>();
  return row ? { id: row.id, email: row.email, publicKey: row.public_key, counter: Number(row.counter) } : null;
}

export async function countPasskeys(db: SessionDb, email: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM auth_passkeys WHERE email = ?").bind(email.trim().toLowerCase()).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/** ¿La cuenta tiene una llave de este tipo de teléfono? */
export async function hasPasskey(db: SessionDb, email: string, label: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS n FROM auth_passkeys WHERE email = ? AND label = ? LIMIT 1").bind(email.trim().toLowerCase(), label).first<{ n: number }>();
  return Boolean(row);
}

/** Guarda una llave nueva. Falso si ya hay el máximo para ese correo o si el identificador ya existe. */
export async function savePasskey(db: SessionDb, key: { id: string; email: string; publicKey: string; counter: number; label: string }, now = Date.now()): Promise<boolean> {
  const email = key.email.trim().toLowerCase();
  if ((await countPasskeys(db, email)) >= PASSKEY_MAX_PER_EMAIL) return false;
  if (await getPasskey(db, key.id)) return false;
  await db.prepare("INSERT INTO auth_passkeys (id, email, public_key, counter, label, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(key.id, email, key.publicKey, key.counter, key.label.slice(0, 60), now).run();
  return true;
}

export async function touchPasskey(db: SessionDb, id: string, counter: number, now = Date.now()): Promise<void> {
  await db.prepare("UPDATE auth_passkeys SET counter = ?, last_used_at = ? WHERE id = ?").bind(counter, now, id).run();
}

/** «Cerrar sesión en todos los equipos» también retira las llaves: un teléfono perdido no puede volver a entrar sin el código. */
export async function deletePasskeys(db: SessionDb, email: string): Promise<void> {
  await db.prepare("DELETE FROM auth_passkeys WHERE email = ?").bind(email.trim().toLowerCase()).run();
}

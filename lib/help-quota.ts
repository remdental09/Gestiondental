/**
 * Tope de la «Ayuda»: 10 preguntas con IA por persona y por día (hora de Chile).
 * Se guarda en ai_usage con una clave propia («ayuda:<persona>»), aparte del cupo de dictado de la cuenta.
 */
import { AI_USAGE_DDL, chileDay, type UsageDb } from "./ai-usage.ts";

export const HELP_DAILY_LIMIT = 10;
const key = (personId: string) => `ayuda:${personId}`;

/**
 * Reserva una consulta en una sola operación (dos preguntas a la vez no pasan el tope).
 * Devuelve cuántas quedan, o null si ya no quedan. Si la base falla lanza: sin contador no se llama a la IA.
 */
export async function takeHelpQuery(db: UsageDb, personId: string, now = new Date()): Promise<number | null> {
  await db.prepare(AI_USAGE_DDL).bind().run();
  const row = await db.prepare("INSERT INTO ai_usage (owner_id, day, calls, input_tokens, output_tokens, audio_seconds, updated_at) VALUES (?, ?, 1, 0, 0, 0, ?) ON CONFLICT(owner_id, day) DO UPDATE SET calls = ai_usage.calls + 1, updated_at = excluded.updated_at WHERE ai_usage.calls < ? RETURNING calls")
    .bind(key(personId), chileDay(now), now.toISOString(), HELP_DAILY_LIMIT).first<{ calls: number }>();
  return row ? Math.max(0, HELP_DAILY_LIMIT - Number(row.calls)) : null;
}

/** Devuelve la consulta cuando la IA no respondió. Nunca lanza. */
export async function refundHelpQuery(db: UsageDb, personId: string, now = new Date()): Promise<void> {
  try {
    await db.prepare("UPDATE ai_usage SET calls = calls - 1 WHERE owner_id = ? AND day = ? AND calls > 0").bind(key(personId), chileDay(now)).run();
  } catch { /* a lo sumo se pierde una consulta del día */ }
}

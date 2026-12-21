// Memoria corta para no repetir viajes a Google en cada pregunta de Niza (21-dic-2026: «se demora ene con la agenda de
// Google, retrasa las respuestas»). Vive en el aislado del Worker: si otro aislado atiende la llamada, solo se pierde el atajo.

/** Un token de acceso de Google dura ~1 h; se reutiliza hasta 5 min antes de vencer en vez de pedir uno nuevo por llamada. */
const TOKEN_MARGIN_MS = 5 * 60_000;
const TOKEN_DEFAULT_MS = 50 * 60_000;
const MAX_TOKENS = 200;
type TokenEntry = { token: string; expiresAt: number } | { pending: Promise<string> };
const tokens = new Map<string, TokenEntry>();

export async function cachedAccessToken(key: string, refresh: () => Promise<{ token: string; expiresInSec?: number }>, now = Date.now): Promise<string> {
  const hit = tokens.get(key);
  if (hit && "pending" in hit) return hit.pending;
  if (hit && hit.expiresAt > now()) return hit.token;
  const pending = refresh().then(({ token, expiresInSec }) => {
    const life = typeof expiresInSec === "number" && Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec * 1000 - TOKEN_MARGIN_MS : TOKEN_DEFAULT_MS;
    if (life > 0) tokens.set(key, { token, expiresAt: now() + life }); else tokens.delete(key);
    if (tokens.size > MAX_TOKENS) tokens.delete(tokens.keys().next().value as string);
    return token;
  }, error => { tokens.delete(key); throw error; });
  tokens.set(key, { pending });
  return pending;
}
export function forgetAccessTokens() { tokens.clear(); }

/** Eventos leídos en vivo de un calendario y rango: sirven unos segundos para la página siguiente o la pregunta de al lado. */
export const LIVE_EVENTS_TTL_MS = 20_000;
const MAX_EVENT_ENTRIES = 100;
type EventsEntry<T> = { at: number; value: Promise<T> };
const events = new Map<string, EventsEntry<unknown>>();

export function cachedLiveEvents<T>(key: string, load: () => Promise<T>, now = Date.now): Promise<T> {
  const hit = events.get(key) as EventsEntry<T> | undefined;
  if (hit && now() - hit.at < LIVE_EVENTS_TTL_MS) return hit.value;
  const value = load();
  events.set(key, { at: now(), value });
  // Un fallo no se recuerda: la próxima pregunta vuelve a intentar.
  value.catch(() => { if (events.get(key)?.value === value) events.delete(key); });
  if (events.size > MAX_EVENT_ENTRIES) events.delete(events.keys().next().value as string);
  return value;
}
/** Tras cualquier escritura en Google Calendar, lo leído en vivo deja de valer. */
export function forgetLiveEvents() { events.clear(); }

/** Ejecuta en paralelo, de a `limit` a la vez, conservando el orden de los resultados. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next++; out[index] = await fn(items[index], index); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** Resuelve con `fallback` si la promesa tarda más de `ms`: la voz no espera a Google más que eso. */
export function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([promise, new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), ms); })]).finally(() => clearTimeout(timer));
}

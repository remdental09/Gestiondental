import { recordAiUsage, type UsageDb } from "../ai-usage.ts";

export const LIVE_PREVIEW_MS = 240_000;
const PREFIX = "dictation-preview:";
type Statement = { bind(...values: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<unknown> };
export type PreviewDb = { prepare(sql: string): Statement };
type Lease = { owner_id: string; token: string; expires_at: number };
const ownerKey = (owner: string, person: string) => PREFIX + encodeURIComponent(owner) + ":" + encodeURIComponent(person);
const usageOwner = (key: string) => decodeURIComponent(key.slice(PREFIX.length).split(":")[0]);
const validId = (id: string) => /^[a-zA-Z0-9_-]{8,200}$/.test(id);

export function previewCallId(location: string | null): string | null {
  if (!location) return null;
  try {
    const path = new URL(location, "https://api.openai.com").pathname;
    const match = /^\/v1\/realtime\/calls\/([a-zA-Z0-9_-]{8,200})$/.exec(path);
    return match?.[1] ?? null;
  } catch { return null; }
}

function parts(token: string) {
  const [id, callId] = token.split("|");
  return { id, callId: callId && validId(callId) ? callId : null };
}

async function hangup(callId: string, key: string, fetcher: typeof fetch): Promise<boolean> {
  try {
    const response = await fetcher("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(callId) + "/hangup", {
      method: "POST", headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(8_000),
    });
    return response.ok || response.status === 404 || response.status === 410;
  } catch { return false; }
}

/** La reserva se elimina una sola vez, incluso si el cierre y el cron coinciden. */
async function settle(db: PreviewDb, lease: Lease, key: string, now: number, fetcher: typeof fetch) {
  const { callId } = parts(lease.token);
  if (callId && !(await hangup(callId, key, fetcher))) return false;
  const deleted = await db.prepare("DELETE FROM audio_transcription_leases WHERE owner_id = ? AND token = ? RETURNING token")
    .bind(lease.owner_id, lease.token).first<{ token: string }>();
  if (deleted && callId) {
    const started = lease.expires_at - LIVE_PREVIEW_MS;
    const seconds = Math.max(1, Math.ceil((Math.min(now, lease.expires_at) - started) / 1000));
    await recordAiUsage(db as unknown as UsageDb, usageOwner(lease.owner_id), { calls: 0, audioSeconds: seconds });
  }
  return !!deleted;
}

export async function closeLivePreview(db: PreviewDb, owner: string, person: string, id: string, key: string, now = Date.now(), fetcher: typeof fetch = fetch) {
  if (!validId(id)) return false;
  const lease = await db.prepare("SELECT owner_id, token, expires_at FROM audio_transcription_leases WHERE owner_id = ?")
    .bind(ownerKey(owner, person)).first<Lease>();
  if (!lease || parts(lease.token).id !== id) return false;
  return settle(db, lease, key, now, fetcher);
}

export async function sweepLivePreviews(db: PreviewDb, key: string, now = Date.now(), fetcher: typeof fetch = fetch) {
  const rows = await db.prepare("SELECT owner_id, token, expires_at FROM audio_transcription_leases WHERE owner_id LIKE ? AND expires_at <= ? LIMIT 20")
    .bind(PREFIX + "%", now).all<Lease>();
  let closed = 0;
  for (const row of rows.results) if (await settle(db, row, key, now, fetcher)) closed++;
  return { closed };
}

export async function openLivePreview(db: PreviewDb, owner: string, person: string, sdp: string, key: string, fetcher: typeof fetch = fetch, now = Date.now()) {
  const id = crypto.randomUUID();
  const ownerId = ownerKey(owner, person);
  // Cerrar una reserva vencida antes de intentar abrir otra.
  const old = await db.prepare("SELECT owner_id, token, expires_at FROM audio_transcription_leases WHERE owner_id = ?")
    .bind(ownerId).first<Lease>();
  if (old && old.expires_at <= now) await settle(db, old, key, now, fetcher);
  const reserved = await db.prepare("INSERT OR IGNORE INTO audio_transcription_leases (owner_id, token, expires_at) VALUES (?, ?, ?) RETURNING token")
    .bind(ownerId, id, now + LIVE_PREVIEW_MS).first<{ token: string }>();
  if (!reserved) return null;
  let callId: string | null = null;
  try {
    const form = new FormData();
    form.set("sdp", sdp);
    form.set("session", JSON.stringify({
      type: "transcription",
      audio: { input: { transcription: { model: "gpt-live-transcribe", languages: ["es"], delay: "low" }, turn_detection: null } },
    }));
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner));
    const safetyId = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
    const response = await fetcher("https://api.openai.com/v1/realtime/calls", {
      method: "POST", headers: { Authorization: "Bearer " + key, "OpenAI-Safety-Identifier": safetyId },
      body: form, signal: AbortSignal.timeout(8_000),
    });
    callId = previewCallId(response.headers.get("Location"));
    const answer = response.ok ? await response.text() : "";
    if (!response.ok || !callId || !answer.startsWith("v=") || answer.length > 64_000) throw new Error("Preview unavailable");
    const attached = await db.prepare("UPDATE audio_transcription_leases SET token = ? WHERE owner_id = ? AND token = ? AND expires_at > ? RETURNING token")
      .bind(id + "|" + callId, ownerId, id, Date.now()).first<{ token: string }>();
    if (!attached) throw new Error("Preview expired");
    return { sessionId: id, sdp: answer };
  } catch {
    if (callId) await hangup(callId, key, fetcher);
    await db.prepare("DELETE FROM audio_transcription_leases WHERE owner_id = ? AND token = ?").bind(ownerId, id).run();
    throw new Error("No se pudo iniciar la vista en vivo.");
  }
}

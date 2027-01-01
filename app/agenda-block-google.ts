import { database } from "@/app/professionals-db";
import { agendaBlockGoogleAccess } from "@/app/drive-oauth";
import { addDays, blockOccursOn, type AgendaBlock } from "@/lib/agenda-box";
import { blockFingerprint, blockFromGoogle, blockGoogleBody, blockGoogleId, blockGooglePatch,
  googleBlockDay, isBlockGoogleEvent, ownsBlockGoogleEvent, planBlockSync, type BlockGoogleEvent } from "@/lib/agenda-block-google";
import { cronBudget } from "@/lib/cron-budget";

export const BLOCK_SYNC_DDL = "CREATE TABLE IF NOT EXISTS agenda_block_google_sync (owner_id TEXT NOT NULL, block_id INTEGER NOT NULL, google_sub TEXT, calendar_id TEXT, event_id TEXT, local_hash TEXT, google_etag TEXT, google_excluded_days TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pendiente', last_error TEXT, checked_at TEXT, lease_token TEXT, lease_until INTEGER, revision INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, block_id))";
const INDEX_DDL = "CREATE INDEX IF NOT EXISTS agenda_block_google_sync_work ON agenda_block_google_sync (status, checked_at)";
const QUEUE_INSERT = "INSERT INTO agenda_block_google_sync (owner_id,block_id,status) VALUES (NEW.owner_id,NEW.id,'pendiente') ON CONFLICT(owner_id,block_id) DO UPDATE SET status='pendiente',last_error=NULL,revision=revision+1";
const INSERT_TRIGGER = "CREATE TRIGGER IF NOT EXISTS agenda_block_google_insert AFTER INSERT ON agenda_blocks BEGIN " + QUEUE_INSERT + "; END";
const UPDATE_TRIGGER = "CREATE TRIGGER IF NOT EXISTS agenda_block_google_update AFTER UPDATE OF day,start_time,end_time,repeat,until,reason,excluded_days,box_id,professional_id,removed_at ON agenda_blocks WHEN " +
  ["day","start_time","end_time","repeat","until","reason","excluded_days","box_id","professional_id","removed_at"].map(k => "OLD." + k + " IS NOT NEW." + k).join(" OR ") + " BEGIN " + QUEUE_INSERT + "; END";
let schemaReady = false;
type Db = Awaited<ReturnType<typeof database>>;
type SyncRow = { owner_id: string; block_id: number; google_sub: string | null; calendar_id: string | null; event_id: string | null;
  local_hash: string | null; google_etag: string | null; google_excluded_days: string; status: string; last_error: string | null; lease_token: string | null; revision: number };
type BlockRow = { id: number; box_id: number | null; professional_id: number | null; day: string; start_time: string; end_time: string;
  repeat: string; until: string | null; reason: string; note: string; excluded_days: string | null; removed_at: string | null;
  box_name: string | null; professional_name: string | null };
type Status = "sincronizado" | "pendiente" | "sin_conexion" | "solo_lectura" | "conflicto" | "error";
const EXCEPTION_ERROR = "Una repetición cambió en Google y requiere revisión en SpeakDent.";
const now = () => new Date().toISOString();
const today = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day;
};
const excluded = (s: string | null) => (s ?? "").split(",").filter(Boolean).sort();
const jsonDays = (s: string): string[] => { try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter(x => typeof x === "string") : []; } catch { return []; } };
const asBlock = (r: BlockRow): AgendaBlock => ({ id: r.id, boxId: r.box_id,
  ...(r.professional_id === null ? {} : { professionalId: r.professional_id }),
  day: r.day, start: r.start_time, end: r.end_time, repeat: r.repeat === "daily" || r.repeat === "weekly" ? r.repeat : "none",
  until: r.until, reason: r.reason, note: r.note, ...(r.excluded_days ? { excludedDays: excluded(r.excluded_days) } : {}) });
const scopeLabel = (r: BlockRow) => r.professional_id !== null ? "Profesional: " + (r.professional_name ?? r.professional_id)
  : r.box_id !== null ? "Box: " + (r.box_name ?? r.box_id) : "Toda la agenda";

async function ensure(db: Db) {
  if (schemaReady) return;
  for (const sql of [BLOCK_SYNC_DDL, INDEX_DDL, INSERT_TRIGGER, UPDATE_TRIGGER]) await db.prepare(sql).run();
  schemaReady = true;
}
async function readBlock(db: Db, owner: string, id: number) {
  return db.prepare("SELECT b.id,b.box_id,b.professional_id,b.day,b.start_time,b.end_time,b.repeat,b.until,b.reason,b.note,b.excluded_days,b.removed_at,x.name AS box_name,p.name AS professional_name FROM agenda_blocks b LEFT JOIN treatment_boxes x ON x.owner_id=b.owner_id AND x.id=b.box_id LEFT JOIN professionals p ON p.owner_id=b.owner_id AND p.id=b.professional_id WHERE b.owner_id=? AND b.id=?")
    .bind(owner, id).first<BlockRow>();
}
async function acquire(db: Db, owner: string, id: number) {
  const token = crypto.randomUUID(), ms = Date.now();
  const row = await db.prepare("UPDATE agenda_block_google_sync SET lease_token=?,lease_until=? WHERE owner_id=? AND block_id=? AND (lease_until IS NULL OR lease_until<?) RETURNING *")
    .bind(token, ms + 90000, owner, id, ms).first<SyncRow>();
  return row ? { row, token } : null;
}
async function state(db: Db, row: SyncRow, token: string, status: Status, error: string | null, hash = row.local_hash, etag = row.google_etag, days = row.google_excluded_days) {
  await db.prepare("UPDATE agenda_block_google_sync SET status=CASE WHEN revision=? THEN ? ELSE 'pendiente' END,last_error=CASE WHEN revision=? THEN ? ELSE NULL END,local_hash=?,google_etag=?,google_excluded_days=?,checked_at=?,lease_token=NULL,lease_until=NULL WHERE owner_id=? AND block_id=? AND lease_token=?")
    .bind(row.revision, status, row.revision, error, hash, etag, days, now(), row.owner_id, row.block_id, token).run();
}
const casWhere = "owner_id=? AND id=? AND removed_at IS NULL AND day=? AND start_time=? AND end_time=? AND repeat=? AND until IS ? AND reason=? AND excluded_days IS ? AND box_id IS ? AND professional_id IS ?";
const casArgs = (owner: string, r: BlockRow) => [owner, r.id, r.day, r.start_time, r.end_time, r.repeat, r.until, r.reason, r.excluded_days, r.box_id, r.professional_id];
async function setLocal(db: Db, owner: string, row: BlockRow, block: AgendaBlock | null) {
  const q = block
    ? db.prepare("UPDATE agenda_blocks SET day=?,start_time=?,end_time=?,repeat=?,until=?,reason=?,excluded_days=? WHERE " + casWhere + " RETURNING id")
      .bind(block.day, block.start, block.end, block.repeat, block.until, block.reason, [...(block.excludedDays ?? [])].sort().join(","), ...casArgs(owner, row))
    : db.prepare("UPDATE agenda_blocks SET removed_at=? WHERE " + casWhere + " RETURNING id").bind(now(), ...casArgs(owner, row));
  return !!await q.first<{ id: number }>();
}
type Access = { status: "ok"; accessToken: string; googleSub: string; calendarId: string } | { status: "sin_conexion" | "solo_lectura" | "error" };
async function googleRequest(access: Extract<Access, { status: "ok" }>, id: string | null, method: string, body?: unknown, etag?: string | null) {
  const base = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(access.calendarId) + "/events";
  const url = base + (id ? "/" + encodeURIComponent(id) : "") + (method === "GET" ? "?fields=id,etag,status,summary,start,end,recurrence,extendedProperties,recurringEventId,originalStartTime" : "?fields=id,etag,status,summary,start,end,recurrence,extendedProperties");
  const headers = new Headers({ Authorization: "Bearer " + access.accessToken });
  if (body) headers.set("Content-Type", "application/json");
  if (etag) headers.set("If-Match", etag);
  const response = await fetch(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(7000) });
  if (response.status === 404 || response.status === 410 || response.status === 409 || response.status === 412) return { status: response.status, event: null };
  if (!response.ok) throw new Error("Google Calendar respondió HTTP " + response.status);
  return { status: response.status, event: response.status === 204 ? null : await response.json() as BlockGoogleEvent };
}

/** Reconciliación de un bloqueo. Solo se escribe o borra un evento cuya marca privada coincide. */
async function processOne(db: Db, owner: string, id: number): Promise<Status> {
  const lock = await acquire(db, owner, id);
  if (!lock) return "pendiente";
  let { row } = lock;
  const { token } = lock;
  try {
    const local = await readBlock(db, owner, id);
    const removed = !local || !!local.removed_at;
    const block = local ? asBlock(local) : null;
    const hash = removed || !block ? "removed" : await blockFingerprint(block);
    if (removed && !row.event_id) { await state(db, row, token, "sincronizado", null, "removed", null); return "sincronizado"; }
    const access: Access = await agendaBlockGoogleAccess(owner, row.google_sub && row.calendar_id ? { googleSub: row.google_sub, calendarId: row.calendar_id } : undefined);
    if (access.status !== "ok") {
      await state(db, row, token, access.status, access.status === "sin_conexion" ? "Conecta Google Calendar." : access.status === "solo_lectura" ? "Google requiere permiso para editar el calendario." : "No se pudo acceder a Google Calendar.");
      return access.status;
    }
    if (!row.event_id) {
      const eventId = await blockGoogleId(owner, id);
      // Guardar el destino antes de llamar a Google permite recuperar un POST con respuesta perdida.
      await db.prepare("UPDATE agenda_block_google_sync SET google_sub=?,calendar_id=?,event_id=? WHERE owner_id=? AND block_id=? AND lease_token=?")
        .bind(access.googleSub, access.calendarId, eventId, owner, id, token).run();
      row = { ...row, google_sub: access.googleSub, calendar_id: access.calendarId, event_id: eventId };
    }
    const idGoogle = row.event_id!;
    let response = await googleRequest(access, idGoogle, "GET");
    let event: BlockGoogleEvent | null = response.status === 410 ? { id: idGoogle, status: "cancelled" } : response.event;
    const plan = planBlockSync({ removed, localHash: hash, savedHash: row.local_hash, savedEtag: row.google_etag,
      event, eventId: idGoogle, missing: response.status === 404, conflict: row.status === "conflicto" });
    if (plan === "conflict") {
      await state(db, row, token, "conflicto", row.last_error === EXCEPTION_ERROR ? EXCEPTION_ERROR : "El evento de Google cambió o no se pudo identificar. Revisa el bloqueo.");
      return "conflicto";
    }
    if (plan === "pull_delete" && local) {
      if (!await setLocal(db, owner, local, null)) { await state(db, row, token, "pendiente", null); return "pendiente"; }
      await state(db, row, token, "sincronizado", null, "removed", event?.etag ?? null, "[]"); return "sincronizado";
    }
    if (plan === "pull" && local && block && event) {
      const parsed = blockFromGoogle(event, block);
      if (!parsed) { await state(db, row, token, "conflicto", "El horario o la repetición de Google no se puede representar en SpeakDent."); return "conflicto"; }
      const extra = jsonDays(row.google_excluded_days).filter(day => blockOccursOn({ ...parsed, excludedDays: [] }, day));
      parsed.excludedDays = [...new Set([...(parsed.excludedDays ?? []), ...extra])].sort();
      if (!await setLocal(db, owner, local, parsed)) { await state(db, row, token, "pendiente", null); return "pendiente"; }
      await state(db, row, token, "sincronizado", null, await blockFingerprint(parsed), event.etag ?? null); return "sincronizado";
    }
    if (plan === "insert" || plan === "update") {
      if (!local || !block) throw new Error("Bloqueo no encontrado.");
      const body = blockGoogleBody(block, idGoogle, scopeLabel(local));
      response = plan === "insert" ? await googleRequest(access, null, "POST", { ...body, id: idGoogle })
        : await googleRequest(access, idGoogle, "PATCH", blockGooglePatch(body), event?.etag);
      if (response.status === 409 || response.status === 412 || response.status === 404 || response.status === 410) {
        await state(db, row, token, "pendiente", "Google cambió durante la sincronización. Se reintentará."); return "pendiente";
      }
      event = response.event;
      if (!event || !ownsBlockGoogleEvent(event, idGoogle) || !event.etag) throw new Error("Google no confirmó el bloqueo.");
    } else if (plan === "delete") {
      response = await googleRequest(access, idGoogle, "DELETE", undefined, event?.etag);
      if (response.status === 412 || response.status === 409) { await state(db, row, token, "pendiente", "Google cambió durante la sincronización."); return "pendiente"; }
      event = null;
    }
    await state(db, row, token, "sincronizado", null, hash, event?.etag ?? null, removed ? "[]" : row.google_excluded_days);
    return "sincronizado";
  } catch {
    await state(db, row, token, "error", "No se pudo sincronizar con Google Calendar. Se reintentará.");
    return "error";
  }
}

/** La escritura local ya está confirmada. La cola persiste incluso si Google no responde. */
export async function syncAgendaBlock(owner: string, id: number): Promise<Status> {
  const db = await database();
  await ensure(db);
  await db.prepare("INSERT INTO agenda_block_google_sync (owner_id,block_id,status) VALUES (?,?,'pendiente') ON CONFLICT(owner_id,block_id) DO UPDATE SET status='pendiente',last_error=NULL")
    .bind(owner, id).run();
  return processOne(db, owner, id);
}

/** Incluye bloqueos anteriores a esta función y reintenta destinos desconectados, errores y cambios. */
export async function processAgendaBlockGoogleSync(owner?: string) {
  const db = await database();
  await ensure(db);
  const day = today();
  const seed = "INSERT OR IGNORE INTO agenda_block_google_sync (owner_id,block_id,status) SELECT owner_id,id,'pendiente' FROM agenda_blocks WHERE removed_at IS NULL AND (day>=? OR until>=?)";
  await (owner ? db.prepare(seed + " AND owner_id=?").bind(day, day, owner) : db.prepare(seed).bind(day, day)).run();
  const retryBefore = new Date(Date.now() - 60 * 60000).toISOString();
  const query = "SELECT s.owner_id,s.block_id FROM agenda_block_google_sync s JOIN agenda_blocks b ON b.owner_id=s.owner_id AND b.id=s.block_id WHERE (s.status='pendiente' OR (s.status<>'sincronizado' AND (s.checked_at IS NULL OR s.checked_at<=?)))";
  const rows = await (owner ? db.prepare(query + " AND s.owner_id=? ORDER BY COALESCE(s.checked_at,'') LIMIT 30").bind(retryBefore, owner)
    : db.prepare(query + " ORDER BY COALESCE(s.checked_at,'') LIMIT 30").bind(retryBefore)).all<{ owner_id: string; block_id: number }>();
  const budget = cronBudget({ maxItems: 30, maxMs: 20000 });
  const counts: Record<string, number> = {};
  for (const row of rows.results) {
    if (!budget.take()) break;
    const status = await processOne(db, row.owner_id, row.block_id);
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

export async function blockGoogleStatuses(owner: string, ids: number[]) {
  if (!ids.length) return {} as Record<number, string>;
  const db = await database(); await ensure(db);
  const result: Record<number, string> = {};
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const rows = await db.prepare("SELECT block_id,status FROM agenda_block_google_sync WHERE owner_id=? AND block_id IN (" + part.map(() => "?").join(",") + ")")
      .bind(owner, ...part).all<{ block_id: number; status: string }>();
    for (const row of rows.results) result[row.block_id] = row.status;
  }
  return result;
}

/** Eventos cancelados y excepciones llegan también en la lectura incremental de Google. */
export async function applyBlockGoogleExceptions(owner: string, sub: string, items: Array<{ calendarKey: string; event: BlockGoogleEvent }>) {
  if (!items.length) return;
  const db = await database(); await ensure(db);
  for (const { calendarKey, event } of items) {
    if (!isBlockGoogleEvent(event) || !event.id) continue;
    const master = event.recurringEventId ?? event.id;
    const link = await db.prepare("SELECT * FROM agenda_block_google_sync WHERE owner_id=? AND google_sub=? AND event_id=? AND ?=('g:' || google_sub || ':' || calendar_id)")
      .bind(owner, sub, master, calendarKey).first<SyncRow>();
    if (!link) continue;
    const lock = await acquire(db, owner, link.block_id);
    if (!lock) throw new Error("Bloqueo en sincronización; se reintentará.");
    const { row, token } = lock;
    try {
      const local = await readBlock(db, owner, row.block_id);
      if (!local || local.removed_at) { await state(db, row, token, "sincronizado", null, "removed"); continue; }
      const block = asBlock(local), hash = await blockFingerprint(block);
      if (hash !== row.local_hash) { await state(db, row, token, "pendiente", null); continue; }
      if (!event.recurringEventId) {
        if (event.status === "cancelled") {
          if (!await setLocal(db, owner, local, null)) throw new Error("El bloqueo cambió.");
          await state(db, row, token, "sincronizado", null, "removed", event.etag ?? null, "[]");
        } else if (event.etag && event.etag !== row.google_etag) await state(db, row, token, "pendiente", row.last_error);
        else await state(db, row, token, row.status as Status, row.last_error);
        continue;
      }
      const day = googleBlockDay(event.originalStartTime);
      if (!day || block.repeat === "none" || !blockOccursOn({ ...block, excludedDays: [] }, day)) {
        await state(db, row, token, "conflicto", EXCEPTION_ERROR); continue;
      }
      const known = new Set(jsonDays(row.google_excluded_days)), days = new Set(block.excludedDays ?? []);
      if (event.status === "cancelled") {
        if (!days.has(day)) { days.add(day); known.add(day); }
      } else {
        const single = blockFromGoogle({ ...event, recurrence: [] }, block);
        if (!single || single.day !== day || single.start !== block.start || single.end !== block.end || single.reason !== block.reason) {
          await state(db, row, token, "conflicto", EXCEPTION_ERROR); continue;
        }
        if (known.delete(day)) days.delete(day);
      }
      const next = { ...block, excludedDays: [...days].sort() };
      const nextHash = await blockFingerprint(next);
      if (nextHash !== hash && !await setLocal(db, owner, local, next)) throw new Error("El bloqueo cambió.");
      await state(db, row, token, "sincronizado", null, nextHash, row.google_etag, JSON.stringify([...known].sort()));
    } catch (cause) {
      await state(db, row, token, "pendiente", "Se reintentará la lectura de Google.");
      throw cause;
    }
  }
}

/** Una reconexión permite reintentar sin esperar el intervalo de recuperación. */
export async function retryAgendaBlockGoogleSync(owner: string) {
  const db = await database(); await ensure(db);
  await db.prepare("UPDATE agenda_block_google_sync SET status='pendiente',last_error=NULL,checked_at=NULL WHERE owner_id=? AND status IN ('sin_conexion','solo_lectura','error')")
    .bind(owner).run();
}

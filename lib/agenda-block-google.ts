import { addDays, blockOccursOn, checkBlock, type AgendaBlock } from "./agenda-box.ts";
import { chileLocalToIso } from "./appointment-events.ts";

export const BLOCK_EVENT_TYPE = "agendaBlockV1";
export type BlockGoogleEvent = {
  id?: string; etag?: string; status?: string; summary?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  recurrence?: string[]; recurringEventId?: string;
  originalStartTime?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};
export type BlockGoogleBody = {
  summary: string; description: string; transparency: "opaque"; visibility: "private";
  start: NonNullable<BlockGoogleEvent["start"]>; end: NonNullable<BlockGoogleEvent["end"]>;
  recurrence: string[]; extendedProperties: { private: Record<string, string> };
};

export async function blockDigest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
// Google acepta IDs de base32hex. El ID estable permite recuperar una inserción cuya respuesta se perdió.
export async function blockGoogleId(owner: string, id: number): Promise<string> {
  return "sd" + await blockDigest(["speakdent-agenda-block-v1", owner, id]);
}
export function isBlockGoogleEvent(event: BlockGoogleEvent): boolean {
  const id = /^sd[0-9a-f]{64}(?:_|$)/;
  return !!(event.id && id.test(event.id) || event.recurringEventId && id.test(event.recurringEventId) ||
    event.extendedProperties?.private?.speakdentType === BLOCK_EVENT_TYPE);
}
export function ownsBlockGoogleEvent(event: BlockGoogleEvent, id: string): boolean {
  return event.id === id && event.extendedProperties?.private?.speakdentType === BLOCK_EVENT_TYPE &&
    event.extendedProperties?.private?.speakdentKey === id;
}
export function blockFingerprint(block: AgendaBlock): Promise<string> {
  return blockDigest([block.id, block.boxId, block.professionalId ?? null, block.day, block.start, block.end,
    block.repeat, block.until, block.reason, [...(block.excludedDays ?? [])].sort()]);
}

const parts = (iso: string) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: p.year + "-" + p.month + "-" + p.day, time: p.hour + ":" + p.minute, second: p.second };
};
export function googleBlockDay(value?: { date?: string; dateTime?: string }): string | null {
  if (value?.date && /^\d{4}-\d{2}-\d{2}$/.test(value.date)) return value.date;
  return value?.dateTime ? parts(value.dateTime)?.day ?? null : null;
}
const compactDay = (day: string) => day.replace(/-/g, "");
const compactIso = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const localStamp = (day: string, time: string) => compactDay(day) + "T" + time.replace(":", "") + "00";
function localIso(day: string, time: string): string {
  const iso = chileLocalToIso(day, time);
  const back = iso && parts(iso);
  if (!iso || !back || back.day !== day || back.time !== time) throw new Error("Hora local no representable en Google.");
  return iso;
}
/** Primer instante del día civil, incluso cuando Chile adelanta el reloj a medianoche. */
function dayStartIso(day: string): string {
  try { return localIso(day, "00:00"); } catch {
    const center = Date.parse(day + "T12:00:00Z");
    let lo = Math.floor((center - 18 * 3600000) / 60000), hi = Math.floor((center + 18 * 3600000) / 60000);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((parts(new Date(mid * 60000).toISOString())?.day ?? "") < day) lo = mid + 1; else hi = mid;
    }
    const iso = new Date(lo * 60000).toISOString();
    if (parts(iso)?.day !== day) throw new Error("Fecha local no representable en Google.");
    return iso;
  }
}
export function blockGoogleBody(block: AgendaBlock, id: string, scopeLabel: string): BlockGoogleBody {
  const allDay = block.start === "00:00" && block.end === "24:00";
  const endDay = block.end === "24:00" ? addDays(block.day, 1) : block.day;
  const start = allDay ? { date: block.day } : { dateTime: localIso(block.day, block.start), timeZone: "America/Santiago" };
  const end = allDay ? { date: endDay } : { dateTime: block.end === "24:00" ? dayStartIso(endDay) : localIso(endDay, block.end), timeZone: "America/Santiago" };
  const recurrence: string[] = [];
  if (block.repeat !== "none" && block.until) {
    const until = allDay ? compactDay(block.until) : compactIso(new Date(Date.parse(localIso(block.until, "23:59")) + 59000).toISOString());
    recurrence.push("RRULE:FREQ=" + (block.repeat === "daily" ? "DAILY" : "WEEKLY") + ";UNTIL=" + until);
    const excluded = [...new Set(block.excludedDays ?? [])].sort().filter(day => blockOccursOn({ ...block, excludedDays: [] }, day));
    if (excluded.length) recurrence.push(allDay
      ? "EXDATE;VALUE=DATE:" + excluded.map(compactDay).join(",")
      : "EXDATE;TZID=America/Santiago:" + excluded.map(day => localStamp(day, block.start)).join(","));
  }
  return {
    summary: ("Bloqueo · " + block.reason).slice(0, 300),
    description: "Bloqueo de agenda de SpeakDent" + (scopeLabel ? "\n" + scopeLabel : ""),
    transparency: "opaque", visibility: "private", start, end, recurrence,
    extendedProperties: { private: { speakdentType: BLOCK_EVENT_TYPE, speakdentKey: id } },
  };
}
/** Al cambiar entre día completo y horario se limpian los campos incompatibles en PATCH. */
export function blockGooglePatch(body: BlockGoogleBody) {
  const boundary = (b: BlockGoogleBody["start"]) => b.date
    ? { date: b.date, dateTime: null, timeZone: null }
    : { date: null, dateTime: b.dateTime, timeZone: b.timeZone };
  return { ...body, start: boundary(body.start), end: boundary(body.end) };
}

const unpackDate = (s: string) => s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8);
/** Solo admite formas de repetición que la agenda puede representar sin perder información. */
export function blockFromGoogle(event: BlockGoogleEvent, original: AgendaBlock): AgendaBlock | null {
  const start = event.start, end = event.end;
  const validDay = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + "T12:00:00Z")) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;
  if (!start || !end || (start.date && !validDay(start.date)) || (end.date && !validDay(end.date))) return null;
  let day: string, from: string, untilTime: string;
  const allDay = !!start.date && !!end.date && !start.dateTime && !end.dateTime;
  if (allDay) {
    day = start.date!;
    if (end.date !== addDays(day, 1)) return null;
    from = "00:00"; untilTime = "24:00";
  } else {
    if (!start.dateTime || !end.dateTime) return null;
    const a = parts(start.dateTime), b = parts(end.dateTime);
    if (!a || !b || a.second !== "00" || b.second !== "00") return null;
    day = a.day; from = a.time;
    if (b.day === day) untilTime = b.time;
    else if (b.day === addDays(day, 1) && Date.parse(end.dateTime) === Date.parse(dayStartIso(b.day))) untilTime = "24:00";
    else return null;
  }
  let repeat: AgendaBlock["repeat"] = "none", until: string | null = null;
  const excludedDays: string[] = [];
  const rules = event.recurrence ?? [];
  const rr = rules.filter(r => r.startsWith("RRULE:"));
  if (rules.length && rr.length !== 1) return null;
  if (rr.length) {
    const fields = Object.fromEntries(rr[0].slice(6).split(";").map(s => s.split("=")));
    if (Object.keys(fields).some(k => !["FREQ", "UNTIL", "INTERVAL", "BYDAY", "WKST"].includes(k)) ||
      fields.INTERVAL && fields.INTERVAL !== "1" || !["DAILY", "WEEKLY"].includes(fields.FREQ ?? "") ||
      !/^\d{8}(?:T\d{6}Z)?$/.test(fields.UNTIL ?? "")) return null;
    repeat = fields.FREQ === "DAILY" ? "daily" : "weekly";
    const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    if (fields.BYDAY && (repeat !== "weekly" || fields.BYDAY !== weekdays[new Date(day + "T12:00:00Z").getUTCDay()])) return null;
    const u = fields.UNTIL!;
    until = u.length === 8 ? unpackDate(u) : googleBlockDay({ dateTime:
      u.slice(0, 4) + "-" + u.slice(4, 6) + "-" + u.slice(6, 8) + "T" + u.slice(9, 11) + ":" + u.slice(11, 13) + ":" + u.slice(13, 15) + "Z" });
    if (!until) return null;
  }
  for (const rule of rules.filter(r => !r.startsWith("RRULE:"))) {
    const match = /^(EXDATE(?:;VALUE=DATE|;TZID=America\/Santiago)?):(.+)$/.exec(rule);
    if (!match || repeat === "none") return null;
    for (const value of match[2].split(",")) {
      if (/^\d{8}$/.test(value)) excludedDays.push(unpackDate(value));
      else if (/^\d{8}T\d{6}$/.test(value) && value.slice(9) === from.replace(":", "") + "00") excludedDays.push(unpackDate(value));
      else return null;
    }
  }
  const checked = checkBlock({ day, start: from, end: untilTime, repeat, until });
  if (!checked.ok || excludedDays.some(d => !blockOccursOn({ ...original, ...checked, excludedDays: [] }, d))) return null;
  const title = (event.summary ?? "").replace(/^Bloqueo · /, "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!title) return null;
  return { ...original, day: checked.day, start: checked.start, end: checked.end, repeat: checked.repeat,
    until: checked.until, reason: title, excludedDays: [...new Set(excludedDays)].sort() };
}

export type BlockSyncPlan = "insert" | "update" | "delete" | "pull" | "pull_delete" | "synced" | "conflict";
export function planBlockSync(input: {
  removed: boolean; localHash: string; savedHash: string | null; savedEtag: string | null;
  event: BlockGoogleEvent | null; eventId: string; missing: boolean; conflict: boolean;
}): BlockSyncPlan {
  const { removed, localHash, savedHash, savedEtag, event, eventId, missing, conflict } = input;
  const localChanged = savedHash !== null && localHash !== savedHash;
  if (event && event.status !== "cancelled" && !ownsBlockGoogleEvent(event, eventId)) return "conflict";
  if (removed) return missing || event?.status === "cancelled" ? "synced" : event ? "delete" : "conflict";
  if (event?.status === "cancelled") return savedHash !== null && !localChanged ? "pull_delete" : "conflict";
  if (missing) return savedHash === null ? "insert" : "conflict";
  if (!event) return "conflict";
  if (conflict && !localChanged) return "conflict";
  if (savedHash === null || localChanged) return "update";
  return event.etag && event.etag !== savedEtag ? "pull" : "synced";
}

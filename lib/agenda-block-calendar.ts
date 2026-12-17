import { addDays, blockOccursOn, type AgendaBlock } from "./agenda-box.ts";

/** Solo se proyectan bloqueos a calendarios explícitamente habilitados para esta función.
 * Los boxes no son personas: no deben marcar indisponible a un dentista en Google. */
export type BlockCalendarTarget = { accountId: string; calendarId: string; professionalId: number | null; enabled: boolean; writable: boolean };
export function blockCalendarTargets(block: AgendaBlock, configured: BlockCalendarTarget[]): BlockCalendarTarget[] {
  if (block.boxId !== null) return [];
  const eligible = configured.filter(t => t.enabled && t.writable && (block.professionalId == null || t.professionalId === block.professionalId));
  const keys = new Set<string>();
  return eligible.filter(t => {
    const key = JSON.stringify([t.accountId,t.calendarId]);
    if (keys.has(key)) return false;
    keys.add(key); return true;
  });
}

/** Una fecha por evento, con clave estable. No se exportan motivos, notas ni datos de pacientes.
 * El reconciliador podrá borrar solamente los eventos registrados como propios. */
export async function projectAgendaBlock(ownerId: string, block: AgendaBlock, from: string, to: string) {
  const end = block.repeat === "none" ? block.day : block.until ?? to;
  const first = from > block.day ? from : block.day;
  const last = to < end ? to : end;
  const result: { day: string; eventId: string; event: { id: string; summary: string; start: { date: string } | { dateTime: string; timeZone: string }; end: { date: string } | { dateTime: string; timeZone: string }; transparency: 'opaque'; visibility: 'private'; extendedProperties: { private: { speakdentAgendaBlock: string; speakdentBlockOwner: string; speakdentBlockDay: string } } } }[] = [];
  if (first > last) return result;
  if (last > addDays(first,366)) throw new Error("Rango de sincronización demasiado largo.");
  const owner = await blockCalendarOwnerTag(ownerId);
  for(let day=first; day<=last;day=addDays(day,1)) {
    if (!blockOccursOn(block,day)) continue;
    const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([ownerId,block.id,day])));
    const eventId = "sdblock"+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
    const allDay = block.start==="00:00"&&block.end==="24:00";
    const start = allDay ? {date:day} : {dateTime:day+"T"+block.start+":00",timeZone:"America/Santiago"};
    const finish = allDay ? {date:addDays(day,1)} : {dateTime:block.end==="24:00"?addDays(day,1)+"T00:00:00":day+"T"+block.end+":00",timeZone:"America/Santiago"};
    result.push({day,eventId,event:{id:eventId,summary:"No disponible · SpeakDent",start,end:finish,transparency:"opaque" as const,visibility:"private" as const,extendedProperties:{private:{speakdentAgendaBlock:"1",speakdentBlockOwner:owner,speakdentBlockDay:day}}}});
  }
  return result;
}

/** Marker scoped to the clinic without disclosing its internal owner identifier. */
export async function blockCalendarOwnerTag(ownerId: string) {
  const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(["speakdent-agenda-block",ownerId])));
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,"0")).join("");
}
export type GoogleBlockMarker = { id?: string; extendedProperties?: { private?: Record<string,string> } };
export function isSpeakDentBlockEvent(event: GoogleBlockMarker) {
  return /^sdblock[0-9a-f]{64}$/.test(event.id ?? "") && event.extendedProperties?.private?.speakdentAgendaBlock === "1";
}
export function isOwnedBlockEvent(event: GoogleBlockMarker, ownerTag: string) {
  return isSpeakDentBlockEvent(event) && event.extendedProperties?.private?.speakdentBlockOwner === ownerTag;
}

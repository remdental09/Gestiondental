import { db as boxDb } from "@/app/box-db";
import { listBlocks } from "@/app/agenda-box-db";
import { getProfessional } from "@/app/professionals-db";
import { agendaBlockCalendarAccess } from "@/app/drive-oauth";
import { addDays, isIsoDay } from "@/lib/agenda-box";
import { blockCalendarOwnerTag, blockCalendarTargets, isOwnedBlockEvent, projectAgendaBlock, type GoogleBlockMarker } from "@/lib/agenda-block-calendar";
import { chileLocalToIso } from "@/lib/appointment-events";

type TargetRow = { account_id: string; calendar_id: string; professional_id: number | null };
type EventTime = { date?: string; dateTime?: string };
type RemoteEvent = GoogleBlockMarker & { etag?: string; status?: string; summary?: string; start?: EventTime; end?: EventTime; visibility?: string; transparency?: string };
const today = () => new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

async function database() {
  const db = boxDb();
  if (!db) throw new Error("La agenda no está disponible.");
  await db.prepare("CREATE TABLE IF NOT EXISTS agenda_block_calendar_targets (owner_id TEXT NOT NULL, account_id TEXT NOT NULL, calendar_id TEXT NOT NULL, professional_id INTEGER, PRIMARY KEY(owner_id, calendar_id))").run();
  return db;
}
export async function listBlockCalendarTargets(ownerId: string) {
  const db=await database();
  const rows=await db.prepare("SELECT account_id, calendar_id, professional_id FROM agenda_block_calendar_targets WHERE owner_id = ? ORDER BY calendar_id").bind(ownerId).all<TargetRow>();
  return rows.results.map(r=>({accountId:r.account_id,calendarId:r.calendar_id,professionalId:r.professional_id}));
}
async function getTarget(ownerId:string, accountId:string, calendarId:string) {
  return (await database()).prepare("SELECT account_id, calendar_id, professional_id FROM agenda_block_calendar_targets WHERE owner_id=? AND account_id=? AND calendar_id=?").bind(ownerId,accountId,calendarId).first<TargetRow>();
}
/** Nunca cambia silenciosamente el profesional de un destino que podría tener eventos ya publicados. */
export async function configureBlockCalendar(ownerId:string, accountId:string, calendarId:string, professionalId:number|null) {
  if (professionalId !== null && (!Number.isSafeInteger(professionalId) || professionalId<1 || !(await getProfessional(ownerId,professionalId))?.active)) throw new Error("Elige un profesional activo de la clínica.");
  await agendaBlockCalendarAccess(ownerId,accountId,calendarId);
  const db=await database();
  await db.prepare("INSERT OR IGNORE INTO agenda_block_calendar_targets (owner_id,account_id,calendar_id,professional_id) VALUES (?,?,?,?)").bind(ownerId,accountId,calendarId,professionalId).run();
  const target=await getTarget(ownerId,accountId,calendarId);
  if (!target || target.professional_id!==professionalId) throw new Error("Ese calendario ya tiene otro destino de bloqueos. Retira primero la configuración anterior.");
  return {configured:true};
}

const validDay=(d:string)=>isIsoDay(d)&&new Date(d+"T12:00:00Z").toISOString().slice(0,10)===d;
function sameTime(actual: EventTime|undefined, expected: EventTime) {
  if (expected.date) return actual?.date===expected.date;
  if (!actual?.dateTime || !expected.dateTime) return false;
  const expectedIso=chileLocalToIso(expected.dateTime.slice(0,10),expected.dateTime.slice(11,16));
  return !!expectedIso && Date.parse(actual.dateTime)===Date.parse(expectedIso);
}
async function remoteEvents(url:string,token:string,ownerTag:string):Promise<RemoteEvent[]> {
  const out:RemoteEvent[]=[];
  let cursor:string|undefined;
  for(let page=0;page<5;page++){
    const params=new URLSearchParams({privateExtendedProperty:"speakdentBlockOwner="+ownerTag,showDeleted:"false",maxResults:"250",fields:"nextPageToken,items(id,status,etag,summary,start,end,transparency,visibility,extendedProperties/private)"});
    if(cursor)params.set("pageToken",cursor);
    const response=await fetch(url+"?"+params,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw new Error("No se pudieron leer los bloqueos de Google (HTTP "+response.status+").");
    const data=await response.json() as {items?:RemoteEvent[];nextPageToken?:string};
    out.push(...(data.items??[]).filter(e=>e.status!=="cancelled"&&isOwnedBlockEvent(e,ownerTag)));
    cursor=data.nextPageToken;
    if(!cursor)return out;
  }
  throw new Error("Google devolvió una lectura incompleta. No se modificó ningún evento.");
}
type Projected = Awaited<ReturnType<typeof projectAgendaBlock>>[number];
type Operation={kind:"create";event:Projected}|{kind:"update";event:Projected;remote:RemoteEvent}|{kind:"delete";remote:RemoteEvent};
export function planBlockCalendarChanges(desired:Projected[],remote:RemoteEvent[],ownerTag:string,from:string,to:string):Operation[]{
  const owned=remote.filter(e=>isOwnedBlockEvent(e,ownerTag));
  const known=new Map(owned.map(e=>[e.id,e]));
  const ids=new Set(desired.map(e=>e.eventId));
  const operations:Operation[]=[];
  for(const e of owned){
    const day=e.extendedProperties?.private?.speakdentBlockDay;
    if(day&&validDay(day)&&day>=from&&day<=to&&!ids.has(e.id??""))operations.push({kind:"delete",remote:e});
  }
  for(const d of desired){
    const old=known.get(d.eventId);
    if(!old)operations.push({kind:"create",event:d});
    else if(!sameTime(old.start,d.event.start)||!sameTime(old.end,d.event.end)||old.summary!==d.event.summary||old.visibility!=="private"||old.transparency!=="opaque"||old.extendedProperties?.private?.speakdentBlockDay!==d.day)operations.push({kind:"update",event:d,remote:old});
  }
  return operations;
}
async function execute(url:string,token:string,op:Operation){
  const headers:Record<string,string>={Authorization:"Bearer "+token};
  const old=op.kind==="create"?null:op.remote;
  if(old){
    if(!old.id||!old.etag)throw new Error("Google no entregó una revisión verificable; no se modificó el evento.");
    headers["If-Match"]=old.etag;
  }
  if(op.kind!=="delete")headers["Content-Type"]="application/json";
  const endpoint=url+(old?"/"+encodeURIComponent(old.id!):"")+"?sendUpdates=none";
  const response=await fetch(endpoint,{method:op.kind==="create"?"POST":op.kind==="update"?"PATCH":"DELETE",headers,signal:AbortSignal.timeout(5000),...(op.kind==="delete"?{}:{body:JSON.stringify(op.kind==="update"?{...op.event.event,id:undefined}:op.event.event)})});
  if(!response.ok&&!(op.kind==="delete"&&(response.status===404||response.status===410)))throw new Error("Google no confirmó el cambio (HTTP "+response.status+"). Actualiza y vuelve a comprobar.");
}
/** Sincronización acotada y explícita: la agenda local es la fuente, no se leen ni modifican citas de pacientes.
 * En caso de error o límite de operaciones, se conserva el estado real y se puede repetir sin duplicar. */
export async function syncBlockCalendar(ownerId:string,accountId:string,calendarId:string,from:string,to:string){
  if(!validDay(from)||!validDay(to)||from<today()||to<from||to>addDays(from,30))throw new Error("Selecciona un intervalo futuro de hasta 31 días.");
  const target=await getTarget(ownerId,accountId,calendarId);
  if(!target)throw new Error("Configura primero el destino de los bloqueos.");
  const access=await agendaBlockCalendarAccess(ownerId,accountId,calendarId);
  const blocks=await listBlocks(ownerId,from,to);
  if(blocks.length>=500)throw new Error("Hay demasiados bloqueos para certificar ese tramo.");
  const desired=(await Promise.all(blocks.filter(b=>blockCalendarTargets(b,[{accountId,calendarId,professionalId:target.professional_id,enabled:true,writable:true}]).length>0).map(b=>projectAgendaBlock(ownerId,b,from,to)))).flat();
  if(desired.length>500)throw new Error("Selecciona un tramo menor para sincronizar.");
  const ownerTag=await blockCalendarOwnerTag(ownerId);
  const remote=await remoteEvents(access.eventsUrl,access.token,ownerTag);
  const plan=planBlockCalendarChanges(desired,remote,ownerTag,from,to);
  const counts={created:0,updated:0,deleted:0};
  let failed="";
  for(const op of plan.slice(0,12)){
    try{await execute(access.eventsUrl,access.token,op);if(op.kind==="create")counts.created++;else if(op.kind==="update")counts.updated++;else counts.deleted++;}
    catch(cause){failed=cause instanceof Error?cause.message:"No se confirmó la sincronización.";break;}
  }
  const remaining=plan.length-counts.created-counts.updated-counts.deleted;
  return {...counts,remaining,complete:remaining===0, ...(failed?{error:failed}:{})};
}

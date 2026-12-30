import {getActiveBlock} from "@/app/agenda-box-db";
import {database} from "@/app/professionals-db";
import {recordEvent} from "@/app/account-events";
import {afterVerification} from "@/app/mcp-agenda-blocks";
import type {ChatGPTUser} from "@/app/chatgpt-auth";
import {cleanReason,NO_REASON} from "@/lib/niza-block-reason";

const RECENT_MS=900000;
type Row={id:number;day:string;start_time:string;end_time:string;reason:string;created_at:string;removed_at:string|null;excluded_days:string|null};
const fail=(error:string)=>({saved:false as const,error});
const recent=(at:string|null)=>!!at&&Date.now()-Date.parse(at)<RECENT_MS;

/**
 * Completa el motivo del bloqueo que se acaba de crear o quitar. Nunca reemplaza un motivo existente ni cambia fecha, horas o
 * alcance. Al quitar, el motivo original del bloqueo se conserva y el del desbloqueo queda en la actividad del equipo, igual
 * que desde la pantalla.
 */
export async function saveBlockReason(user:ChatGPTUser,input:Record<string,unknown>,retain?:(task:Promise<unknown>)=>void){
  const owner=user.userId,id=input.blockId,reason=cleanReason(input.reason);
  if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return fail("Falta el bloqueo.");
  if(!reason||reason===NO_REASON)return fail("Falta el motivo.");
  const db=await database();
  const row=await db.prepare("SELECT id, day, start_time, end_time, reason, created_at, removed_at, excluded_days FROM agenda_blocks WHERE owner_id = ? AND id = ?").bind(owner,id).first<Row>();
  if(!row)return fail("No se encontró ese bloqueo.");
  if(input.operation==="created"){
    if(row.removed_at)return fail("Ese bloqueo ya se quitó.");
    const same=(b:{day:string;start:string;end:string}|null)=>!!b&&b.day===input.day&&b.start===input.start&&b.end===input.end;
    if(!same({day:row.day,start:row.start_time,end:row.end_time}))
      return {...fail("Ese bloqueo cambió después de crearlo. Consulta la agenda y pregunta si el motivo sigue valiendo."),blockChanged:true};
    if(row.reason!==reason){
      if(row.reason!==NO_REASON)return fail("Ese bloqueo ya tiene un motivo. Para cambiarlo, edítalo.");
      await db.prepare("UPDATE agenda_blocks SET reason = ? WHERE owner_id = ? AND id = ? AND removed_at IS NULL AND reason = ? AND day = ? AND start_time = ? AND end_time = ?").bind(reason,owner,id,NO_REASON,row.day,row.start_time,row.end_time).run();
    }
    const actual=await getActiveBlock(owner,id),verified=same(actual)&&actual?.reason===reason;
    if(verified)await recordEvent(user,"niza.agenda.block_reason",id,{source:"niza"});
    const googleSync=afterVerification(owner,id,verified,retain);
    return {saved:verified,verified,operation:"created" as const,blockId:id,reason,googleSync,...(verified?{}:{verificationFailed:true})};
  }
  if(input.operation!=="removed")return fail("Falta indicar el cambio de agenda.");
  const day=input.occurrenceDay;
  if(day===undefined?!recent(row.removed_at):typeof day!=="string"||!(row.excluded_days??"").split(",").includes(day))
    return fail("Ese desbloqueo no es reciente o no corresponde.");
  const detail={source:"niza",unlockReason:reason,...(day===undefined?{}:{occurrenceDay:day})};
  const written=async()=>!!await db.prepare("SELECT id FROM account_events WHERE owner_id = ? AND kind = 'agenda.desbloquear.motivo' AND ref = ? AND detail = ?")
    .bind(owner,String(id),JSON.stringify(detail)).first<{id:number}>().catch(()=>null);
  if(!await written())await recordEvent(user,"agenda.desbloquear.motivo",id,detail);
  const verified=await written();
  return {saved:verified,verified,operation:"removed" as const,blockId:id,reason,...(verified?{}:{verificationFailed:true})};
}

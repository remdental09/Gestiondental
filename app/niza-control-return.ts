import {digest,liveTaskId,draftPath,mailPath,type Delivery} from "../lib/niza-task.ts";
import {reasonHint} from "../lib/niza-dia-agenda.ts";
import type {Actor} from "./niza-task-server.ts";
import type {ReturnWire} from "./niza-task-return.ts";

type Data=Record<string,unknown>;
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const fields:Record<string,string[]>={
  create_agenda_block:["day","start","end","boxId","editBlockId","editRevision","previewToken","reason"],
  remove_agenda_block:["blockId","day","occurrenceDay","revision","removeScope"],
  save_budget_draft:["patientId","draftId","revision","allowUndefinedValues"],
  make_budget:["patientId","target","draftId","budgetId","revision","items","save"],
  send_budget_email:["patientId","budgetId","reviewId"]
};
export const canReturn=(name:string)=>Object.hasOwn(fields,name);
function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,item])=>[k,canonical(item)]));
  return v;
}
// Solo una huella efímera. La llamada vista por Live y la escritura comprobada
// en HTTP tienen que corresponder a la misma tarea y al mismo destino.
async function ticket(id:string,name:string,args:Data){
  if(!canReturn(name)||!args||typeof args!=="object")return;
  if(name==="make_budget"&&args.save!==true||name==="remove_agenda_block"&&!args.removeScope&&!args.blockId)return;
  if(name==="save_budget_draft"&&!args.draftId&&!args.patientId)return;
  if(name==="send_budget_email"&&(!args.reviewId||!args.budgetId||!args.patientId))return;
  return digest(JSON.stringify(["control-v1",id,name,fields[name].map(k=>canonical(args[k]))]));
}
const askReason=(name:string,args:Data)=>name==="remove_agenda_block"||!args.reason;
export async function offerReturn(db:D1Database,id:string,path:string,data:Data,now:number,result:Data){
  const name=path===draftPath?(data.op==="save"?"save_budget_draft":data.op==="compose"?"make_budget":""):
    path===mailPath?"send_budget_email":path==="/api/live/action"?String(data.name):"";
  const args=path==="/api/live/action"?data.args as Data:data;
  const token=await ticket(id,name,args);
  if(!token)return false;
  if(name.endsWith("_agenda_block")&&(!result.saved||!result[name==="remove_agenda_block"?"removed":"created"]||
    Boolean(result.optionalReasonQuestion)!==askReason(name,args)))return false;
  const tokens=new Set([token]);
  // Live puede identificar el borrador solo por su id. El coordinador le
  // añade el paciente y la versión de la lectura. Si Live sí indicó alguno,
  // debe coincidir, sin sustituir la versión ni el permiso de valores pendientes.
  if(name==="save_budget_draft"&&typeof args.draftId==="string"&&args.draftId&&
    args.patientId===result.patientId&&args.draftId===result.draftId&&args.revision){
    for(const drop of [["patientId"],["revision"],["patientId","revision"]]){
      const original={...args};
      for(const key of drop)delete original[key];
      const t=await ticket(id,name,original);
      if(t)tokens.add(t);
    }
  }
  const values=Array.from(tokens,()=>"(?,?)").join(",");
  await db.prepare("INSERT OR IGNORE INTO niza_sideband_returns(token,expires_at) VALUES"+values)
    .bind(...Array.from(tokens).flatMap(t=>[t,now+20000])).run();
  return true;
}
export async function waitForOwner(db:D1Database,id:string):Promise<Delivery>{
  // El primer emisor gana. Una pérdida después de tomar el turno es incierta.
  for(const ms of [100,170,240,330]){
    await delay(ms);
    const row=await db.prepare("SELECT delivery FROM niza_tasks WHERE task_key=?").bind(id).first<{delivery:Delivery}>();
    if(row&&row.delivery!=="pending")return row.delivery;
  }
  const r=await db.prepare("UPDATE niza_tasks SET delivery='client' WHERE task_key=? AND delivery='pending' AND phase='verified'").bind(id).run();
  if(r.meta.changes===1)return "client";
  return (await db.prepare("SELECT delivery FROM niza_tasks WHERE task_key=?").bind(id).first<{delivery:Delivery}>())?.delivery??"uncertain";
}
export async function relayReceipt(up:ReturnWire,db:D1Database,s:Actor,session:string,call:string,name:string,args:Data,
  current:()=>boolean,authorized:()=>Promise<boolean>,now=Date.now){
  const id=await liveTaskId(session,call),token=await ticket(id,name,args);
  if(!token)return false;
  const expires=now()+17500;
  for(let i=0;i<48&&current()&&now()<expires;i++){
    const row=await db.prepare("SELECT phase,delivery FROM niza_tasks WHERE task_key=? AND actor=? AND space=? AND role=?")
      .bind(id,s.actor,s.space,s.role).first<{phase:string;delivery:string}>();
    if(row&&row.phase!=="running"){
      if(row.phase!=="verified"||row.delivery!=="pending"||!current()||!await authorized()||!current())return false;
      // Se reserva como incierta antes de escribir el primer byte. Una excepción
      // tras el primer send nunca devuelve el turno al navegador.
      const claimed=await db.prepare("UPDATE niza_tasks SET delivery='uncertain' WHERE task_key=? AND actor=? AND space=? AND role=? AND phase='verified' AND delivery='pending' AND EXISTS(SELECT 1 FROM niza_sideband_returns WHERE token=? AND expires_at>?)")
        .bind(id,s.actor,s.space,s.role,token,now()).run();
      if(claimed.meta.changes!==1||!current())return false;
      const mail=name==="send_budget_email",block=name.endsWith("_agenda_block");
      const output=JSON.stringify(mail?{sent:true,receiptVerified:true,message:"Correo aceptado por el proveedor. No vuelvas a enviarlo."}:
        {saved:true,verified:true,...(block?{[name==="remove_agenda_block"?"removed":"created"]:true,
          ...(askReason(name,args)?{optionalReasonQuestion:"¿Quiere agregar un motivo?"}:{})}:{}),
          message:block?"Cambio de agenda verificado. No repitas la acción."+(askReason(name,args)?reasonHint:""):"Presupuesto guardado y verificado. No repitas el guardado ni anuncies un envío."});
      up.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:call,output}}));
      up.send(JSON.stringify({type:"response.create",event_id:"speakdent_task_"+crypto.randomUUID()}));
      await db.prepare("UPDATE niza_tasks SET delivery='sideband' WHERE task_key=? AND delivery='uncertain'").bind(id).run();
      return true;
    }
    await delay(i<4?160:395);
  }
  return false;
}

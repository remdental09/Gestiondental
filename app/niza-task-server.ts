import {offerReturn,waitForOwner} from "./niza-control-return.ts";
import {digest,draftPath,liveTaskId,resultPhase,validTaskId,statusURL,type TaskStatus,type Delivery} from "../lib/niza-task.ts";
import {safeId} from "../lib/niza-sideband.ts";
import {attachReturn,type CallReturn} from "./niza-task-return.ts";

export type Actor={actor:string;space:string;role:string};
type Deps={db:D1Database;scope:Actor;run:(request:Request)=>Promise<Response>;apiKey?:string;
  preview?:Pick<CallReturn,"send"|"ready">;attach?:typeof attachReturn;now?:()=>number};
const reply=(data:unknown,status:number)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(error:string,status=409)=>reply({error,blocked:true},status);
const fields=(s:Actor)=>[s.actor,s.space,s.role];
type Stored=TaskStatus&{created_at:number;fingerprint:string};
async function receipt(db:D1Database,s:Actor,id:string,now:number){
  const r=await db.prepare("SELECT phase,delivery,created_at,fingerprint FROM niza_tasks WHERE task_key=? AND actor=? AND space=? AND role=?")
    .bind(id,...fields(s)).first<Stored>();
  if(r&&r.phase==="running"&&now-r.created_at>90000)r.phase="uncertain";
  return r;
}
export async function active(db:D1Database,s:Actor,session:string,now:number){
  return !!await db.prepare(`SELECT 1 FROM niza_task_sessions t JOIN live_session_guard g ON g.owner_id=t.actor AND g.session_id=t.session_id
    WHERE t.session_id=? AND t.actor=? AND t.space=? AND t.role=? AND g.state='active' AND g.lease_until>? AND g.hard_until>?`)
    .bind(session,...fields(s),now,now).first();
}
const pause=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
export async function runTask(request:Request,deps:Deps):Promise<Response>{
  const {db,scope:s}=deps,now=deps.now??Date.now;
  const url=new URL(request.url),headers=request.headers,id=headers.get("x-niza-task")??"";
  if(!validTaskId(id)||headers.get("origin")!==url.origin||!s.actor||!s.space||!s.role)return fail("Orden inválida.",403);
  if(url.pathname===statusURL&&request.method==="POST"){
    const r=await receipt(db,s,id,now());
    return r?reply({phase:r.phase,delivery:r.delivery},200):fail("Sin comprobante.",404);
  }
  if(!["POST","PATCH","PUT","DELETE"].includes(request.method)||!headers.get("content-type")?.startsWith("application/json"))
    return fail("Solicitud no admitida.",400);
  const session=headers.get("x-niza-session"),call=headers.get("x-niza-call");
  const raw=await request.text();
  let data;
  try{data=JSON.parse(raw);}catch{return fail("Formato de orden no válido.",400);}
  if(!data||typeof data!=="object"||Array.isArray(data))return fail("Falta la orden.",400);
  const live=url.pathname==="/api/live/action";
  const preview=live&&!!session&&data.name==="preview_agenda_block"&&data.approved===false;
  if(live&&(!["titular","admin","dentista"].includes(s.role)||!preview&&data.approved!==true))return fail("Sin autorización.",403);
  if(session||call){
    if(!safeId(session)||!safeId(call)||await liveTaskId(session,call)!==id||!await active(db,s,session,now()))
      return fail("Cambió la sesión o el espacio. Revisa el estado antes de continuar.");
  }else if(id.length===64)return fail("Falta la sesión.",403);
  // Idempotencia por orden, no por paciente. La huella incluye el destino,
  // revisión, permiso y argumentos exactos. No guarda JSON, nombres ni audio.
  const fingerprintFor=(body:string)=>digest(JSON.stringify([id,request.method,url.pathname,url.search,body]));
  const fingerprint=await fingerprintFor(raw);
  let retried=false;
  const reservation=await db.prepare(`INSERT INTO niza_tasks(task_key,actor,space,role,fingerprint,phase,delivery,created_at)
    VALUES (?,?,?,?,?,'running','pending',?) ON CONFLICT(task_key) DO NOTHING`)
    .bind(id,...fields(s),fingerprint,now()).run();
  if(reservation.meta.changes!==1){
    const r=await receipt(db,s,id,now());
    if(r?.fingerprint===fingerprint){
      const duplicate=reply({duplicate:true,phase:r.phase,delivery:r.delivery,uncertain:r.phase!=="verified",
        message:"Orden ya recibida. Consulta el resultado. No repitas la escritura."},409);
      duplicate.headers.set("x-niza-delivery","duplicate");
      duplicate.headers.set("x-niza-phase",r.phase);
      return duplicate;
    }
    // Solo una llamada rechazada, sin escritura, puede tener reservada la
    // huella exacta de su siguiente revisión. El cambio de estado es atómico.
    if(r?.phase==="rejected"&&r.fingerprint==="revision:"+fingerprint){
      const retry=await db.prepare(`UPDATE niza_tasks SET phase='running',delivery='pending',fingerprint=?
        WHERE task_key=? AND actor=? AND space=? AND role=? AND phase='rejected' AND fingerprint=? AND created_at>?`)
        .bind(fingerprint,id,...fields(s),r.fingerprint,now()-60000).run();
      retried=retry.meta.changes===1;
    }
    if(!retried)return fail("La orden ya pertenece a otro destino o contexto.");
  }
  let wire:CallReturn|undefined,closed=false;
  const socket=live&&session&&call&&deps.apiKey&&headers.get("x-niza-return")==="sideband"&&data.approved===true&&
    typeof data.name==="string"&&data.args&&typeof data.args==="object"?
    (deps.attach??attachReturn)(deps.apiKey,session,call,data.name,data.args)
      .then(channel=>{if(closed)channel?.close();else wire=channel;}).catch(()=>undefined):undefined;
  try{
    // Una nueva Request sin signal del teléfono. El handler privado conserva
    // el usuario real y aplica el mismo rol, validación, auditoría y relectura.
    const result=await deps.run(new Request(request.url,{headers,method:request.method,body:raw}));
    const value=await result.clone().json().catch(()=>null) as Record<string,unknown>|null;
    const phase=resultPhase(result.status,value,url.pathname,data);
    if(socket&&phase==="verified")await Promise.race([socket,pause(350)]);
    const owner=preview?deps.preview:wire;
    const deliver=(preview||phase==="verified")&&!!owner?.ready()&&session&&await active(db,s,session,now());
    const shared=!!session&&!!call&&phase==="verified"&&headers.get("x-niza-return")==="control"&&
      await active(db,s,session,now())&&!!value&&await offerReturn(db,id,url.pathname,data,now(),value).catch(()=>false);
    let delivery:Delivery=shared?"pending":deliver?"sideband":"client";
    // composeWithRevision compara las filas antes de volver a pedir la operación.
    // No se renueva una aceptación de precio ni se cambia ningún otro campo.
    const safeRetry=!retried&&session&&call&&phase==="rejected"&&url.pathname===draftPath&&
      data.op==="compose"&&data.target==="en_curso"&&!data.priceReview&&data.draftId&&
      value?.ok===false&&value.reason==="stale_revision"&&value.conflict===true&&value.changed===false&&
      !value.saved&&!value.uncertain&&!value.verified&&value.patientId===data.patientId&&value.draftId===data.draftId&&
      typeof value.revision==="string"&&/^\d+$/.test(value.revision)&&Number(value.revision)>Number(data.revision);
    const next=safeRetry?"revision:"+await fingerprintFor(JSON.stringify({...data,revision:value!.revision})):fingerprint;
    const claimed=await db.prepare("UPDATE niza_tasks SET phase=?,delivery=?,fingerprint=? WHERE task_key=? AND phase='running' AND delivery='pending'")
      .bind(phase,delivery,next,id).run();
    if(claimed.meta.changes!==1)throw new Error("Reserva no disponible");
    if(shared)delivery=await waitForOwner(db,id).catch(()=>"uncertain" as const);
    if(deliver&&owner&&value){
      try{
        if(!owner.send(value))delivery=preview?"uncertain":"client";
      }catch{delivery="uncertain";}
      if(delivery!=="sideband")await db.prepare("UPDATE niza_tasks SET delivery=? WHERE task_key=?").bind(delivery,id).run();
    }
    const out=new Response(result.body,result);
    out.headers.set("Cache-Control","no-store");
    out.headers.set("x-niza-delivery",delivery);
    out.headers.set("x-niza-phase",phase);
    return out;
  }catch{
    await db.prepare("UPDATE niza_tasks SET phase='uncertain',delivery='uncertain' WHERE task_key=? AND phase='running'").bind(id).run().catch(()=>undefined);
    return reply({uncertain:true,error:"No pude verificar el resultado. Consulta el estado antes de repetir."},503);
  }finally{closed=true;wire?.close();}
}

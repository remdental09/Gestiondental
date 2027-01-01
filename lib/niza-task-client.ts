import {draftPath,liveTaskId,validTaskId,statusURL,taskPath,type TaskStatus} from "./niza-task.ts";

// Solo referencias opacas en la pestaña. Nunca guardar aquí el cuerpo de una orden.
const key="speakdent.tasks.v1";
const inFlight=new Set<string>();
const pending=():string[]=>{
  try{
    const ids=JSON.parse(sessionStorage.getItem(key)??"[]");
    return Array.isArray(ids)?ids.filter(x=>typeof x==="string"&&validTaskId(x)).slice(-32):[];
  }catch{return [];}
};
function remember(id:string,keep:boolean){
  try{
    const ids=pending().filter(v=>v!==id);
    if(keep)ids.push(id);
    if(ids.length)sessionStorage.setItem(key,JSON.stringify(ids.slice(-32)));
    else sessionStorage.removeItem(key);
  }catch{/* Almacenamiento opcional. La reserva sigue vigente en D1. */}
}
export async function taskStatus(id:string):Promise<TaskStatus|undefined>{
  const r=await fetch(statusURL,{method:"POST",credentials:"same-origin",cache:"no-store",
    headers:{"x-niza-task":id}}).catch(()=>undefined);
  if(!r?.ok)return;
  const value=await r.json().catch(()=>undefined) as TaskStatus|undefined;
  if(value&&["running","verified","answered","rejected","uncertain"].includes(value.phase)&&
    ["client","sideband","pending","uncertain"].includes(value.delivery))return value;
}
export function watchTasks(notice:(s:string)=>void){
  let closed=false,busy=false,attempt=0,timer:ReturnType<typeof setTimeout>|undefined;
  async function reconcile(){
    if(busy||closed||document.hidden)return;
    busy=true;
    try{
      let refresh=false,unresolved=false;
      for(const id of pending()){
        if(inFlight.has(id))continue;
        const r=await taskStatus(id);
        if(closed)return;
        if(!r||r.phase==="running"){
          unresolved=true;
          continue;
        }
        remember(id,false);
        if(r.phase==="verified"||r.phase==="answered")refresh=true;
        if(r.phase!=="verified")notice(r.phase==="rejected"?"No se completó una operación anterior.":"Revisa el resultado de la operación anterior antes de repetirla.");
      }
      if(refresh){
        window.dispatchEvent(new Event("gd-clinical-updated"));
        window.dispatchEvent(new Event("gd-agenda-changed"));
      }
      if(unresolved&&++attempt<=6){clearTimeout(timer);timer=setTimeout(reconcile,Math.min(15000,1000*2**attempt));}
      else if(unresolved)notice("Hay una operación sin comprobar. Revisa su estado antes de repetirla.");
      else attempt=0;
    }finally{busy=false;}
  }
  const events=["online","pageshow","focus","gd-niza-task-lost"];
  events.forEach(e=>window.addEventListener(e,reconcile));
  document.addEventListener("visibilitychange",reconcile);
  void reconcile();
  return ()=>{
    closed=true;clearTimeout(timer);
    events.forEach(e=>window.removeEventListener(e,reconcile));
    document.removeEventListener("visibilitychange",reconcile);
  };
}

export type LiveCall={session:string;call:string;sideband:boolean};
export async function taskFetch(url:RequestInfo|URL,init?:RequestInit,live?:LiveCall){
  if(typeof url!=="string"||!taskPath(url.split("?")[0])||!init||typeof init.body!=="string"||
    !["POST","PUT","PATCH","DELETE"].includes(init.method??""))return fetch(url,init);
  const headers=new Headers(init.headers);
  if(!headers.get("content-type")?.startsWith("application/json"))return fetch(url,init);
  const data=JSON.parse(init.body);
  if(url==="/api/live/action"&&data?.approved!==true&&!(live&&data?.name==="preview_agenda_block"))return fetch(url,init);
  if(url===draftPath&&["list","get","status","validate","remember"].includes(data?.op))return fetch(url,init);
  const id=live?await liveTaskId(live.session,live.call):crypto.randomUUID();
  headers.set("x-niza-task",id);
  if(live){
    headers.set("x-niza-session",live.session);
    headers.set("x-niza-call",live.call);
    if(live.sideband)headers.set("x-niza-return","control");
  }
  remember(id,true);inFlight.add(id);
  try{
    const r=await fetch(url,{...init,headers});
    if(r.status>=500){
      // Un error puede informar qué parte se guardó. Preservar exactamente
      // esa respuesta y consultar por separado si quedó un efecto pendiente.
      const info=await r.clone().json().catch(()=>null);
      if(info&&typeof info==="object"){
        if(live?.sideband&&!r.headers.has("x-niza-delivery")){
          const safe=new Response(r.body,r);
          safe.headers.set("x-niza-delivery","uncertain");
          return safe;
        }
        return r;
      }
      throw new Error("No se pudo comprobar la respuesta.");
    }
    // Consumir el cuerpo antes de soltar la referencia: pueden llegar las
    // cabeceras y cortarse la red mientras se recibe el comprobante.
    if(r.headers?.has?.("x-niza-phase"))await r.clone().arrayBuffer();
    remember(id,false);
    return r;
  }catch{
    const state=await taskStatus(id).catch(()=>undefined);
    if(state?.phase==="verified"&&url===draftPath&&typeof data.draftId==="string"&&data.op==="save"){
      // El estado técnico no contiene el folio. Releer sin repetir un POST de guardado.
      const read=await fetch(draftPath,{method:"POST",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},body:JSON.stringify({op:"get",draftId:data.draftId,patientId:data.patientId})}).catch(()=>null);
      const draft=await read?.json().catch(()=>null) as Record<string,unknown>|null|undefined;
      if(read?.ok&&draft?.ok&&draft.saved===true&&draft.draftId===data.draftId&&draft.patientId===data.patientId&&Number.isSafeInteger(draft.savedBudgetId))
        return Response.json({ok:true,saved:true,verified:true,recovered:true,draftId:draft.draftId,budgetId:draft.savedBudgetId,patientId:draft.patientId},
          {headers:{"x-niza-delivery":state.delivery,"x-niza-phase":state.phase}});
    }
    if(state?.phase==="verified")return Response.json({verified:true,recovered:true,targetStateVerified:true,
      ...(url==="/api/live/action"?{saved:true,...(data.name==="remove_agenda_block"?{removed:true,blockId:data.args.blockId,
        ...(data.args.removeScope==="occurrence"?{seriesPreserved:true,occurrenceDay:data.args.occurrenceDay}:{})}:{})}:{}),
      message:"SpeakDent verificó la orden antes del corte. Actualiza la vista sin repetirla."},
      {headers:{"x-niza-delivery":state.delivery,"x-niza-phase":state.phase}});
    // Si la entrega a Live quedó incierta, no disputar el turno por WebRTC.
    return Response.json({uncertain:true,verificationUnavailable:true,
      ...(url===draftPath&&!state?{offline:true,reason:"offline"}:{}),error:"Resultado pendiente. Consulta el registro antes de repetir."},
      {status:503,headers:{"x-niza-delivery":live?.sideband?(state?.delivery??"uncertain"):"client"}});
  }finally{
    inFlight.delete(id);
    if(pending().includes(id))window.dispatchEvent(new Event("gd-niza-task-lost"));
  }
}
export const commandFetch:typeof fetch=(url,init)=>taskFetch(url,init);

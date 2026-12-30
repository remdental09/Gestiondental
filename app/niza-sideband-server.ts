import {withdrawsReviewSave} from "../lib/niza-review-acceptance.ts";
import {isBudgetSaveDenied} from "../lib/niza-budget-presentation.ts";
import {recordOperations} from "./niza-operations-db.ts";
import {device} from "../lib/niza-operations.ts";
declare const __BUILD_TIME__:string;
import {safeId,validProof,type Proof} from "../lib/niza-sideband.ts";
import {isDeveloperEmail} from "../lib/developer-dashboard.ts";

type Wire={
  accept():void;send(data:string):void;close():void;
  addEventListener(name:string,cb:(event:{data?:unknown})=>void):void;
};
type Scope={owner:string;space:string;role:string;email:string;developers?:string};
const serverStages={partial:"side_server_voice",final:"side_server_final",call:"side_server_call",sent:"side_server_return"} as const;
type Dependencies={
  control?:(wire:Wire,session:string,sent:()=>void)=>{listen:(raw:unknown)=>Promise<void>;close:()=>void};
  diagnostic?:boolean;
  observe?:(stage:typeof serverStages[keyof typeof serverStages],hands:boolean)=>void;
  attach:(id:string)=>Promise<Wire|undefined>;
  active:(id:string)=>Promise<boolean>;
  claim:(id:string,p:Proof)=>Promise<boolean>;
};
export function allowedSideband(req:Request,s:Scope){
  return req.method==="GET"&&req.headers.get("upgrade")?.toLowerCase()==="websocket"&&
    req.headers.get("origin")===new URL(req.url).origin&&isDeveloperEmail(s.email,s.developers)&&
    s.role==="titular"&&!!s.owner&&s.owner===s.space;
}
export async function activeSession(db:D1Database,owner:string,id:string,now=Date.now()){
  return !!await db.prepare("SELECT 1 FROM live_session_guard WHERE owner_id=? AND session_id=? AND state='active' AND lease_until>? AND hard_until>?")
    .bind(owner,id,now,now).first();
}
// El ejecutor ya releyó el contenido exacto. Verificar además el vínculo en D1 y
// reservar el retorno en una única sentencia, incluso entre conexiones simultáneas.
export async function reserveReturn(db:D1Database,owner:string,id:string,p:Proof,now=Date.now()){
  if(!validProof(p)||!safeId(id))return false;
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([owner,id,p.call])));
  const token=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
  const note=p.kind==="save_clinical_review";
  const check=note?
    "SELECT 1 FROM evolutions WHERE owner_id=? AND patient_id=? AND id=? AND status='vigente'":
    `SELECT 1 FROM budgets b JOIN budget_drafts d ON d.saved_budget_id=b.id AND d.space_id=b.owner_id AND d.patient_id=b.patient_id
      WHERE b.owner_id=? AND b.patient_id=? AND b.id=? AND d.user_id=? AND d.id=? AND d.status='saved'`;
  const row=await db.prepare(`INSERT OR IGNORE INTO niza_sideband_returns(token,expires_at)
    SELECT ?,? WHERE EXISTS(SELECT 1 FROM live_session_guard WHERE owner_id=? AND session_id=? AND state='active' AND lease_until>? AND hard_until>?)
    AND EXISTS(${check})`).bind(token,now+86400000,owner,id,now,now,owner,p.patient,p.record,...(note?[]:[owner,p.source])).run();
  return row.meta.changes===1;
}

type Candidate={tail:string;kind:string;call:string;source:unknown;patient:unknown;at:number;response:string;done:boolean;phase:"seen"|"checking"|"checked"};
export function supervise(browser:Wire,deps:Dependencies){
  let hands=false,id="",recover=false,up:Wire|undefined,closed=false,checking=false;
  let control:ReturnType<NonNullable<Dependencies["control"]>>|undefined;
  let operating=false;
  let candidate:Candidate|undefined,awaiting="",waiting=false;
  const seen=new Set<string>();
  const timer=setTimeout(stop,9000);
  const lease=setInterval(async()=>{
    if(closed||!id)return;
    if(checking)return stop();
    checking=true;
    try{if(!await deps.active(id))stop();}catch{stop();}finally{checking=false;}
  },15000);
  function stop(){
    if(closed)return;
    closed=true;control?.close();candidate=undefined;clearTimeout(timer);clearInterval(lease);
    try{up?.close();}catch{/* cerrado */}
    try{browser.close();}catch{/* cerrado */}
  }
  const logged=new Set<string>();
  function tell(type:string,call?:string){
    if(operating&&type!=="ready"&&type!=="ended")return;
    if(!closed&&Object.hasOwn(serverStages,type)&&!logged.has(type)){
      if(type!=="sent")logged.add(type);
      try{deps.observe?.(serverStages[type as keyof typeof serverStages],hands);}catch{/* Solo diagnóstico. */}
    }
    if(!closed)try{browser.send(JSON.stringify({type,call}));}catch{stop();}
  }
  let partial=false;
  let stream:{response:string;delegation:unknown}|undefined;
  function observe({data}:{data?:unknown}){
    if(closed||typeof data!=="string"||data.length>262144)return;
    try{
      const event=JSON.parse(data);
      if(event.session_id&&event.session_id!==id)return;
      if(event.type==="session.closed"){tell("ended");stop();return;}
      if(event.type==="session.input_audio.append"||event.type==="session.output_audio.delta")return;
      if(safeId(event.event_id)){
        if(seen.has(event.event_id))return;
        if(seen.size>=512)seen.delete(seen.values().next().value!);
        seen.add(event.event_id);
      }
      const e=event.type==="response.event"?event.event:event;
      if(e.type==="input_audio_buffer.speech_started"){
        // Una señal acústica no retira el comprobante. Solo evaluar palabras posteriores.
        if(candidate)candidate.tail="";
      }else if(["session.input_transcript.delta","session.input_transcript.done","session.input_transcript.completed"].includes(e.type)){
        const fragment=e.type==="session.input_transcript.delta";
        if(candidate){
          const text=fragment?e.delta:e.transcript??e.text;
          // Sufijo efímero para negativas partidas. Nunca se emite ni se persiste.
          if(typeof text==="string"){
            const heard=fragment?(candidate.tail+text).slice(-512):text;
            candidate.tail=fragment?heard:"";
            if(withdrawsReviewSave(heard)||candidate.kind==="save_budget_draft"&&isBudgetSaveDenied(heard))candidate=undefined;
          }
        }
        if(fragment){if(!partial)tell("partial");partial=true;}
        else{partial=false;tell("final");}
      }else if(e.type==="error"||e.type==="response.failed"){
        candidate=undefined;tell("error");
        if(awaiting){tell("uncertain",awaiting);awaiting="";}
      }else if(e.type==="response.created"){
        candidate=undefined;
        stream=safeId(e.response?.id)?{response:e.response.id,delegation:event.delegation_id}:undefined;
        if(awaiting){tell("response",awaiting);awaiting="";}
      }else if(e.type==="response.output_item.done"&&e.item?.type==="function_call"){
        const {call_id:call,name:kind}=e.item;
        candidate=undefined;
        if(!safeId(call))return;
        tell("call",call);
        const response=e.response_id??event.response_id??(stream&&stream.delegation===event.delegation_id?stream.response:undefined);
        if(!recover||!safeId(response)||!["save_clinical_review","save_budget_draft"].includes(kind))return;
        const args=JSON.parse(e.item.arguments);
        candidate={tail:"",kind,call,at:Date.now(),source:kind==="save_budget_draft"?args.draftId:args.reviewId,
          patient:args.patientId,response,done:false,phase:"seen"};
      }else if(["response.done","response.completed","response.incomplete","response.cancelled","response.canceled"].includes(e.type)&&candidate&&candidate.response===e.response?.id){
        if(e.type==="response.completed"&&(!e.response.status||e.response.status==="completed")||e.type==="response.done"&&e.response.status==="completed")candidate.done=true;
        else candidate=undefined;
      }
    }catch{/* Evento desconocido. No guardar el mensaje. */}
  }
  async function receive({data}:{data?:unknown}){
    if(closed)return;
    if(typeof data!=="string"||data.length>1024)return stop();
    try{
      const msg=JSON.parse(data);
      if(!id){
        operating=msg.mode==="operate"&&!!deps.control;
        if(!safeId(msg.id)||!operating&&(!["observe","recover"].includes(msg.mode)||deps.diagnostic===false))return stop();
        hands=msg.hands===true;id=msg.id;recover=msg.mode==="recover";
        if(!await deps.active(id)||closed)return stop();
        const socket=await deps.attach(id);
        if(!socket)return stop();
        if(closed){socket.close();return;}
        up=socket;
        socket.addEventListener("close",stop);socket.addEventListener("error",stop);
        control=deps.control?.(socket,id,()=>tell("sent"));
        socket.addEventListener("message",e=>{
          if(control)void control.listen(e.data).catch(stop);
          observe(e);
        });socket.accept();
        clearTimeout(timer);tell("ready");
        return;
      }
      if(!up||!recover)return stop();
      const call=msg.proof?.call??msg.commit;
      if(!safeId(call)||waiting)return stop();
      // Los dos transportes pueden entregar la misma llamada en distinto orden.
      // Esperar solo en el servidor de respaldo. Nunca detener la cola clínica.
      if(msg.proof&&(!candidate||candidate.call!==call||!candidate.done)){
        waiting=true;
        for(let n=0;n<20&&!closed;n++){
          await new Promise(resolve=>setTimeout(resolve,50));
          if(candidate?.call===call&&candidate.done)break;
        }
        waiting=false;
      }
      const c=candidate;
      if(closed||!c||c.call!==call||!c.done||Date.now()-c.at>30000||awaiting)return tell("uncertain",call);
      if(msg.proof&&c.phase==="seen"){
        const p=msg.proof;
        // En presupuestos el editor puede haber resuelto ficha y borrador. La reserva
        // exige en D1 el vínculo completo de ambos con el profesional y el folio.
        const budget=c.kind==="save_budget_draft";
        if(!validProof(p)||c.kind!==p.kind||
          ((!budget||c.source!==undefined)&&c.source!==p.source)||
          ((!budget||c.patient!==undefined)&&c.patient!==p.patient))return tell("uncertain",call);
        c.phase="checking";
        if(!await deps.claim(id,p)||candidate!==c||closed)return tell("uncertain",call);
        c.phase="checked";tell("checked",call);
      }else if(msg.commit===call&&c.phase==="checked"){
        candidate=undefined;
        const message=c.kind==="save_clinical_review"?"Evolución guardada y verificada.":"Presupuesto guardado y verificado.";
        const output=JSON.stringify({saved:true,verified:true,message:message+" Informa solo este resultado. No repitas la acción."});
        up.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:call,output}}));
        awaiting=call;
        up.send(JSON.stringify({type:"response.create",event_id:"speakdent_side_"+crypto.randomUUID()}));
        tell("sent",call);
        setTimeout(()=>{if(awaiting===call){awaiting="";tell("uncertain",call);}},5000);
      }else tell("uncertain",call);
    }catch{stop();}
  }
  browser.addEventListener("message",receive);
  browser.addEventListener("close",stop);browser.addEventListener("error",stop);
  browser.accept();
  return stop;
}

export function openPilot(req:Request,scope:Scope,db:D1Database|undefined,key:string,
  tasks?:Pick<Dependencies,"control"|"active">){
  const diagnostic=allowedSideband(req,scope);
  if(!db||!key||(!diagnostic&&!tasks?.control)||req.method!=="GET"||req.headers.get("upgrade")?.toLowerCase()!=="websocket"||
    req.headers.get("origin")!==new URL(req.url).origin)return new Response(null,{status:403});
  const pair=new WebSocketPair();
  const flow=crypto.randomUUID();
  const platform=device(req.headers.get("user-agent")??"",0);
  const build=typeof __BUILD_TIME__==="string"?Date.parse(__BUILD_TIME__):0;
  supervise(pair[1] as unknown as Wire,{
    observe(stage,hands){
      // Registro técnico independiente de la devolución al navegador.
      void recordOperations(db,[{id:crypto.randomUUID(),flow,at:Date.now(),build,...platform,
        mode:hands?"hands":"screen",tool:"audio_route_check",result:"read",signal:"none",
        requested:0,confirmed:0,checked:null,ms:0,points:[{stage,code:"ok",ms:0}]}]).catch(()=>undefined);
    },
    control:tasks?.control,diagnostic,active:tasks?.active??(id=>activeSession(db,scope.owner,id)),
    claim:(id,p)=>reserveReturn(db,scope.owner,id,p),
    async attach(id){
      const response=await fetch("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(id)+"/attach",
        {headers:{Authorization:"Bearer "+key,Upgrade:"websocket"}});
      if(response.status===101)return (response as unknown as {webSocket:Wire}).webSocket;
    }
  });
  return new Response(null,{status:101,webSocket:pair[0]} as ResponseInit);
}

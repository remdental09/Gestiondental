import {observePreview} from "../app/niza-preview-control.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {runTask} from "../app/niza-task-server.ts";
import {runCommand} from "../app/niza-command.ts";
import {observeCall} from "../app/niza-task-return.ts";
import {liveTaskId,resultPhase,statusURL} from "../lib/niza-task.ts";
import {causalReplay,validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {directDayOrder} from "../lib/niza-dia-agenda.ts";

// Centro de Diagnóstico, iPhone manos libres, 29-dic (Santiago).
// Solo etapas y tiempos relativos. Las frases de control no son transcripciones.
const journeys=[{"time":"23:31:54","tool":"select_engine","signal":"engine_timeout","ms":12044,"events":[["output_start",-12660],["backup_overlap",-12270],["output_start",-12212],["partial",-7621],["provider_response",-4684],["output_start",-4259],["backup_overlap",-3907],["output_start",-3871],["call_received",0],["call_partial",3],["queue_enter",23],["result",12044]],"dropped":0,"model":"gpt-live-1.2"},{"time":"23:34:21","tool":"remove_agenda_block","signal":"unlock_corrected","ms":10,"events":[["partial",-7307],["backup_requested",-3510],["provider_response",-3031],["output_start",-2558],["backup_lost",-1163],["provider_response",-907],["call_received",0],["call_partial",0],["queue_enter",0],["gate_partial",4],["gate_pass",4],["result",10]],"dropped":0,"model":"gpt-live-1.2"},{"time":"23:34:42","tool":"remove_agenda_block","signal":"unlock_corrected","ms":5,"events":[["partial",-6000],["provider_response",-4296],["output_start",-4123],["provider_response",-1699],["call_received",0],["call_partial",0],["queue_enter",0],["gate_partial",2],["gate_pass",2],["result",5]],"dropped":0,"model":"gpt-live-1.2"},{"time":"23:40:18","tool":"preview_agenda_block","signal":"closed","ms":0,"events":[["output_start",-13809],["backup_overlap_discarded",-13475],["output_start",-13082],["partial",-4536],["output_start",-3942],["partial",-3746],["provider_response",-2416],["output_start",-2082],["call_received",0],["call_partial",0],["interrupted",0]],"dropped":0,"model":"gpt-live-1.2"}];
test("recorridos reales sin dispatch: la telemetría no autoriza escrituras ni reconstruye palabras",()=>{
  for(const {time,tool,signal,ms,...timeline} of journeys){
    assert.equal(validCausalTimeline(timeline),true,time);
    const replay=causalReplay(timeline);
    assert.equal(replay.mayRepeatClinicalAction,false);
    assert.equal(replay.finalAfterCallMs,null);
    assert.equal(timeline.events.some(([event])=>event==="dispatch"),false);
    if(tool==="remove_agenda_block")assert.equal(replay.gateAfterCallMs,ms===10?4:2);
    if(signal==="closed")assert.equal(replay.status,"insufficient");
    if(signal==="engine_timeout")assert.equal(ms,12044);
  }
});
const origin="https://example.test",session="test_session",call="test_call";
const scope={actor:"actor",space:"space",role:"dentista"};
const day="2099-07-07",name="remove_agenda_block",args={removeScope:"single",day};
const order={words:"Desbloquea el 7 de julio de 2099",today:"2099-07-01"};
const command={name,args,approved:true,dayOrder:order.words};
const block={id:5,day,start:"10:00",end:"11:00",reason:"Texto de control",repeat:"none",boxName:"Box A",revision:"rev"};
const receipt={saved:true,verified:true,removed:true,blockId:5};
const fixture=()=>{
  const sql=new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../drizzle/0090_niza_tasks.sql",import.meta.url),"utf8"));
  sql.exec("CREATE TABLE live_session_guard(owner_id,session_id,state,lease_until,hard_until)");
  sql.prepare("INSERT INTO live_session_guard VALUES(?,?,'active',50000,50000)").run(scope.actor,session);
  sql.prepare("INSERT INTO niza_task_sessions VALUES(?,?,?,?,1)").run(session,scope.actor,scope.space,scope.role);
  const db={prepare(query){return {bind(...params){
    const stmt=sql.prepare(query);
    return {run:async()=>({meta:stmt.run(...params)}),first:async()=>stmt.get(...params)};
  }}}};
  return {db,sql,scope,now:()=>100};
};
const id=await liveTaskId(session,call);
const request=(body=command,extra={})=>new Request(origin+"/api/live/action",{method:"POST",headers:{
  origin,"content-type":"application/json","x-niza-task":id,"x-niza-session":session,"x-niza-call":call,"x-niza-return":"sideband",...extra},body:JSON.stringify(body)});
const status=(key=id)=>new Request(origin+statusURL,{method:"POST",headers:{origin,"x-niza-task":key}});
test("reserva atómica en SQL, el teléfono se corta y el mismo evento no vuelve a escribir",async()=>{
  let count=0,resume,entered;
  const started=new Promise(r=>entered=r);
  const deps={...fixture(),run:async req=>{
    count++;assert.notEqual(req.signal.aborted,true);
    entered();await new Promise(r=>resume=r);assert.equal(req.signal.aborted,false);
    return Response.json(receipt);
  }};
  const ctrl=new AbortController(),first=runTask(new Request(request(),{signal:ctrl.signal}),deps);
  await started;ctrl.abort();
  assert.equal((await (await runTask(status(),deps)).json()).phase,"running");
  const dup=await runTask(request(),deps);
  assert.equal(dup.status,409);assert.equal((await dup.json()).duplicate,true);
  resume();assert.equal((await first).status,200);
  assert.deepEqual(await (await runTask(status(),deps)).json(),{phase:"verified",delivery:"client"});
  assert.equal((await runTask(request({...command,args:{...args,blockId:8}}),deps)).status,409);
  assert.equal(count,1);
  assert.doesNotMatch(JSON.stringify(deps.sql.prepare("SELECT * FROM niza_tasks").all()),/Desbloquea|2099-07|blockId|reason|test_session/);
});
test("otra clínica, rol, sesión, origen, clave y orden sin permiso no atraviesan el servidor",async()=>{
  let count=0;
  const deps={...fixture(),run:async()=>{count++;return Response.json(receipt)}};
  for(const changed of [{actor:"other"},{space:"other"},{role:"admin"}]){
    assert.ok((await runTask(request(),{...deps,scope:{...scope,...changed}})).status>=400);
  }
  for(const change of [{origin:"https://another.test"},{"x-niza-session":"other"},{"x-niza-task":crypto.randomUUID()},{"x-niza-call":"again"}])
    assert.ok((await runTask(request(command,change),deps)).status>=400);
  assert.equal((await runTask(request({...command,approved:false}),deps)).status,403);
  await runTask(request(),deps);
  assert.equal((await runTask(status(),{...deps,scope:{...scope,space:"another"}})).status,404);
  assert.equal(count,1);
});
test("el servidor lista, escoge por revisión y comprueba sin que el cliente siga conectado",async()=>{
  const dispatch=[];
  const run=async (action,input)=>{
    dispatch.push(action);
    if(action==="list_agenda_blocks")return {status:200,body:{blocks:[block],total:1}};
    assert.equal(input.blockId,5);assert.equal(input.revision,"rev");
    return {status:200,body:receipt};
  };
  const r=await runCommand(name,args,run,order);
  assert.equal(r.body.verified,true);
  assert.equal(r.body.optionalReasonQuestion,"¿Quiere agregar un motivo?");
  assert.deepEqual(dispatch,["list_agenda_blocks",name]);
  for(const words of [order.words+", pero alto",order.words+", cancélalo por favor","Desbloquea el 8 de julio de 2099","Desbloquea ese día"]){
    assert.equal(directDayOrder(args,words,order.today),false,words);
    assert.equal((await runCommand(name,args,run,{...order,words})).body.blocked,true);
  }
  const many=await runCommand(name,args,async action=>{
    assert.equal(action,"list_agenda_blocks");
    return {status:200,body:{blocks:[block,{...block,id:6}],total:2}};
  },order);
  assert.equal(many.body.needsChoice,true);
  assert.equal(dispatch.length,2);
  const mismatch=await runCommand(name,{...args,blockId:8,revision:"rev",repeat:"none"},async()=>({status:200,body:receipt}));
  assert.equal(mismatch.body.verificationFailed,true);
});
test("un fallo con resultado desconocido y un comprobante contradictorio nunca cuentan como éxito",async()=>{
  const deps={...fixture(),run:async()=>{throw new Error("fallo después de reservar")}};
  assert.equal((await runTask(request(),deps)).status,503);
  assert.equal((await (await runTask(status(),deps)).json()).phase,"uncertain");
  assert.equal((await runTask(request(),deps)).status,409);
  assert.equal(resultPhase(200,{verified:true,verificationFailed:true}),"uncertain");
  assert.equal(resultPhase(200,{saved:true}),"answered");
  assert.notEqual(resultPhase(403,{verified:true}),"verified");
});
function side({wrong=false,interrupt=false,throwAfter=false}={}){
  const cb={},sent=[];
  const socket={addEventListener:(type,fn)=>cb[type]=fn,accept(){},close(){},
    send(text){sent.push(JSON.parse(text));if(throwAfter&&sent.length===2)throw new Error("corte")}};
  const channel=observeCall(socket,session,call,name,args);
  const emit=event=>cb.message({data:JSON.stringify({session_id:session,type:"response.event",event})});
  const fn={type:"response.output_item.done",event_id:"one",response_id:"r",item:{name,call_id:call,type:"function_call",arguments:JSON.stringify(wrong?{day:"2099-07-08"}:args)}};
  emit(fn);emit(fn);
  emit({type:"response.done",event_id:"two",response:{id:"r",status:"completed"}});
  if(interrupt)emit({type:"response.created",response:{id:"another"}});
  return {channel,sent};
}
test("una única devolución por Sideband, nunca al cambiar la orden y sin duplicar después de un envío incierto",async()=>{
  for(const mode of [{},{interrupt:true},{wrong:true},{throwAfter:true},{expired:true},{unverified:true}]){
    const {channel,sent}=side(mode);
    const f=fixture(),deps={...f,apiKey:"test",attach:async()=>channel,run:async()=>{
      if(mode.expired)f.sql.exec("UPDATE live_session_guard SET state='closed'");
      return Response.json({...receipt,verified:!mode.unverified});
    }};
    const r=await runTask(request(),deps);
    const deliver=!(mode.interrupt||mode.wrong||mode.expired||mode.unverified);
    assert.equal(r.headers.get("x-niza-delivery"),deliver?(mode.throwAfter?"uncertain":"sideband"):"client");
    assert.deepEqual(sent.map(e=>e.type),deliver?["response.item.create","response.create"]:[]);
    assert.doesNotMatch(JSON.stringify(sent),/Texto de control|2099|patientId/);
    await runTask(request(),deps);
    assert.equal(sent.length,deliver?2:0);
  }
});
test("23:40:18 · sin entrar la cola móvil, el canal de servidor solo puede consultar un bloqueo",async()=>{
  for(const mode of ["alone","http","write","revoked","new","failed"]){
    const f=fixture(),sent=[];
    let reads=0;
    const run=async r=>{
      const b=await r.json();assert.equal(b.name,"preview_agenda_block");assert.equal(b.approved,false);
      reads++;
      return Response.json({ready:true,affectedCount:2,affected:[{name:"PRIVATE"}],previewToken:"token",normalized:{day}});
    };
    const watch=observePreview({send:text=>sent.push(JSON.parse(text))},session,{...f,run,origin,authorize:async()=>mode!=="revoked"});
    const preview={name:"preview_agenda_block",args:{day},approved:false};
    const http=()=>runTask(request(preview),{...f,run});
    if(mode==="http")assert.equal((await http()).status,200);
    const emit=event=>watch.listen(JSON.stringify({session_id:session,type:"response.event",event}));
    const start={type:"response.created",response:{id:"p"},event_id:"begin"};
    const item={type:"response.output_item.done",response_id:"p",event_id:"item",
      item:{type:"function_call",call_id:call,name:mode==="write"?name:preview.name,arguments:JSON.stringify(preview.args)}};
    const end={type:"response.done",response:{id:"p",status:mode==="failed"?"failed":"completed"},event_id:"done"};
    await emit(start);await emit(item);
    if(mode==="new")await emit({type:"response.created",response:{id:"new"}});
    await emit(end);await emit(start);await emit(item);await emit(end);
    if(mode==="alone"){
      assert.deepEqual(sent.map(e=>e.type),["response.item.create","response.create"]);
      assert.doesNotMatch(JSON.stringify(sent),/PRIVATE/);
      assert.equal((await (await http()).json()).duplicate,true);
      assert.equal((await (await runTask(status(),f)).json()).delivery,"sideband");
    }else assert.equal(sent.length,0,mode);
    assert.equal(reads,["alone","http"].includes(mode)?1:0,mode);
  }
});
test("cliente tras pérdida HTTP: pide solo el estado propio y un 503 con advertencia sigue intacto",async t=>{
  const {taskFetch}=await import("../lib/niza-task-client.ts");
  const {apiDenied}=await import("../lib/role-policy.ts");
  for(const role of ["recepcion","asistente"]){
    assert.equal(apiDenied(role,"POST",statusURL),null);
    assert.ok(apiDenied(role,"POST","/api/live/action"));
  }
  const memory=new Map();
  globalThis.sessionStorage={getItem:key=>memory.get(key),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.sessionStorage;delete globalThis.window});
  const urls=[];
  const partial={saved:true,verificationFailed:true,error:"Guardado parcial. Verifica el registro."};
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    urls.push(url);
    if(url===statusURL){
      assert.equal(init.headers["x-niza-task"],id);
      assert.equal(init.body,undefined);
      return Response.json({phase:"verified",delivery:"client"});
    }
    if(url==="/api/clinical")return Response.json(partial,{status:503});
    throw new Error("corte");
  });
  const init={method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command)};
  const recovered=await taskFetch("/api/live/action",init,{session,call,sideband:true});
  const body=await recovered.json();
  assert.equal(body.saved&&body.verified&&body.recovered,true);
  const result=await taskFetch("/api/clinical",init);
  assert.equal(result.status,503);assert.deepEqual(await result.json(),partial);
  assert.deepEqual(urls,["/api/live/action",statusURL,"/api/clinical"]);
  assert.doesNotMatch(JSON.stringify([...memory]),/2099|test_session|desbloquea/i);
});

// 30-dic 02:01. En iOS estaban activas las señales de observación y todos
// los resultados quedaron a cargo del cliente. Se reproduce la carrera en SQLite.
test("un canal activo devuelve el comprobante solo al cerrar la llamada correcta",async()=>{
  for(const variant of ["save","draftOnly","mail","compose","denied","interrupt","other","lost","wrong","wrongPatient","pending"]){
    const f=fixture(),sent=[],mail=variant==="mail",compose=variant==="compose";
    f.sql.exec(readFileSync(new URL("../drizzle/0088_niza_sideband_returns.sql",import.meta.url),"utf8"));
    const name=mail?"send_budget_email":compose?"make_budget":"save_budget_draft";
    const args=mail?{budgetId:17,reviewId:"offer",patientId:4}:compose?
      {patientId:4,target:"nuevo",items:[{treatment:"control-local",price:"123 mil"}],save:true}:
      {draftId:"draft7",patientId:4,revision:"1"};
    const proof={digest:"d".repeat(64),issuedAt:new Date().toISOString(),to:"recipient@example.test",from:"sender@example.test"};
    const body=mail?{...args,confirmation:proof}:{...args,op:compose?"compose":"save"};
    const url=origin+(mail?"/api/presupuesto/enviar":"/api/presupuesto/borradores");
    const result=mail?{ok:true,...proof,receiptId:crypto.randomUUID()}:
      {ok:true,verified:true,saved:true,patientId:4,draftId:"draft7",budgetId:17,pending:variant==="pending"};
    let writes=0;
    const deps={...f,run:async()=>{writes++;return Response.json(result)},origin,authorize:async()=>variant!=="denied"};
    const watch=observePreview({send:text=>{sent.push(JSON.parse(text));if(variant==="lost")throw Error("network")}},session,deps);
    const emit=e=>watch.listen(JSON.stringify({type:"response.event",session_id:session,event:e}));
    await emit({type:"response.created",response:{id:"r"}});
    await emit({type:"response.output_item.done",response_id:"r",item:{type:"function_call",name,call_id:call,
      arguments:JSON.stringify(variant==="wrong"?{...args,revision:"9"}:variant==="wrongPatient"?{draftId:args.draftId,patientId:8}:
        variant==="draftOnly"?{draftId:args.draftId}:args)}});
    const end=emit({type:"response.completed",response:{id:"r",status:"completed"}}).catch(e=>{assert.equal(variant,"lost");});
    if(variant==="interrupt")await emit({type:"input_audio_buffer.speech_started"});
    if(variant==="other")await emit({type:"response.created",response:{id:"another"}});
    const req=()=>new Request(url,{method:"POST",headers:{...Object.fromEntries(request().headers),"x-niza-return":"control"},body:JSON.stringify(body)});
    const response=await runTask(req(),deps);
    await end;
    const good=["save","draftOnly","mail","compose"].includes(variant);
    assert.equal(response.headers.get("x-niza-delivery"),good?"sideband":variant==="lost"?"uncertain":"client",variant);
    assert.equal(sent.length,good?2:variant==="lost"?1:0,variant);
    if(good){
      const receipt=JSON.parse(sent[0].item.output);
      assert.equal(mail?receipt.receiptVerified:receipt.verified,true);
      assert.equal(sent[0].item.call_id,call);
      assert.doesNotMatch(JSON.stringify(sent),/123 mil|draft7|patientId|@example/);
    }
    assert.equal((await runTask(req(),deps)).status,409);
    assert.equal(writes,1);
    assert.doesNotMatch(JSON.stringify(f.sql.prepare("SELECT * FROM niza_sideband_returns").all()),/draft7|control-local|@example/);
    watch.close();
  }
});

test("el reintento por revisión conserva la llamada y solo admite el cambio exacto sin escritura",async t=>{
  const {composeWithRevision,rememberBudget}=await import("../lib/niza-budget-revision.ts");
  const {taskFetch}=await import("../lib/niza-task-client.ts");
  const url="/api/presupuesto/borradores",calls=[],live={session,call,sideband:false};
  const draft={ok:true,patientId:7,draftId:"d",revision:"2",status:"draft",items:[{label:"Control",amount:0}]};
  const input={op:"compose",patientId:7,draftId:"d",target:"en_curso",items:[{index:0,price:"85 mil"}],save:true};
  const stale={...draft,ok:false,changed:false,conflict:true,reason:"stale_revision",revision:"3"};
  const deps={...fixture(),run:async req=>{
    const args=await req.json();calls.push(args);
    return Response.json(calls.length===1?stale:{ok:true,verified:true,saved:true,patientId:7,draftId:"d",budgetId:12});
  }};
  t.mock.method(globalThis,"fetch",async(path,init)=>{
    const h=new Headers(init.headers);h.set("origin",origin);
    return runTask(new Request(origin+path,{...init,headers:h}),deps);
  });
  const send=body=>taskFetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)},live);
  const result=await composeWithRevision(rememberBudget([],draft,1),input,1,()=>true,async body=>{
    if(body.revision==="3"){
      for(const patch of [{draftId:"e"},{patientId:8},{revision:"4"},{items:[{index:0,price:"95 mil"}]},{save:false}]){
        assert.equal((await send({...body,...patch})).status,409);
      }
    }
    return (await send(body)).json();
  });
  assert.equal(result.verified,true,JSON.stringify(result));
  assert.deepEqual(calls.map(c=>c.revision),["2","3"]);
  for(const body of calls)assert.equal((await send(body)).status,409);
  assert.equal(calls.length,2);
  assert.equal((await (await runTask(status(),deps)).json()).phase,"verified");
});

test("agenda individual por servidor admite formas directas y conserva negativas",async()=>{
 for(const words of ["Por favor libera el 7 de julio de 2099","Vuelve a desbloquear el 7 de julio de 2099","Quita el bloqueo del 7 de julio de 2099"]){
   let writes=0;
   const res=await runCommand(name,args,async(tool,a)=>{
     if(tool==="list_agenda_blocks")return {status:200,body:{blocks:[block],total:1}};
     writes++;assert.equal(a.blockId,5);return {status:200,body:receipt};
   },{...order,words});
   assert.equal(res.body.verified,true,words);assert.equal(writes,1);
 }
 for(const words of ["No liberes el 7 de julio","Libera el 7 de julio, detente","Libera el 8 de julio","Libera la mañana del 7 de julio"])
   assert.equal(directDayOrder(args,words,order.today),false);
});

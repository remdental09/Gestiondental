import {LiveStopLedger} from "../lib/live-stop-ledger.ts";
import {toolKind} from "../lib/live-adaptive-reasoning.ts";
import {incident} from "../lib/niza-incident.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {classify,tools,areas,modes,validOperation} from "../lib/niza-operations.ts";
import {PATIENT_ACCESS,SECTION_ACCESS} from "../lib/niza-access-map.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";
import {initial,stats} from "../lib/niza-operation-report.ts";
import {recordOperations,operationReport,flowHistory} from "../app/niza-operations-db.ts";

// Mismo catálogo que reciben sesión y chat. Solo se sustituye el transporte MCP.
// liveNames cubre incluso las herramientas que el servidor omite por rol.
async function catalog(){
  const require=createRequire(import.meta.url);
  const {build}=createRequire(require.resolve("wrangler"))("esbuild");
  const bundle=await build({stdin:{contents:`
    import {clinicalFunctions,liveNames} from "./lib/live-clinical.ts";
    import {selectEngineFunction} from "./lib/niza-engines.ts";
    export async function names(){
      const catalog=await clinicalFunctions("fixture",{vademecum:true});
      return [...new Set([...liveNames,...catalog.map(t=>t.name),selectEngineFunction.name])];
    }`,resolveDir:process.cwd()},bundle:true,platform:"node",format:"esm",write:false,
    plugins:[{name:"fixture",setup(b){
      b.onResolve({filter:/app[/]mcp[/]route$/},()=>({path:"fixture",namespace:"mock"}));
      b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:"export async function POST(){return Response.json({result:{tools:[]}})}"}));
    }}]});
  const mod=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  return mod.names();
}
test("La pausa separa la cola, las respuestas tardías y la llamada nueva en todo el catálogo",async t=>{
  const names=await catalog();
  t.diagnostic(names.length+" herramientas de la sesión y del chat");
  for(const name of names){
    if(name==="stop_ui_actions")continue;
    const ledger=new LiveStopLedger(),kind=toolKind(name);
    const read=kind==="read"||["get_screen_state","look_at_screen","list_buttons"].includes(name);
    const old=ledger.responseOrigin(Symbol()),input=Symbol();
    ledger.queued("old",name,old);
    ledger.stop("stop_button");
    ledger.queued("new",name,ledger.responseOrigin(input));
    assert.equal(ledger.blocks("new",kind,name),!read,name);
    ledger.newOrder(150,input);
    ledger.queued("late",name,old);
    for(const id of ["late","old","new"]){
      ledger.release(id);
      assert.equal(ledger.blocks(id,kind,name),!read&&id!=="new",name+" "+id);
    }
  }
});
function database(){
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("drizzle/0083_niza_operations.sql","utf8"));
  return {prepare(sql){const stmt=sqlite.prepare(sql);
    return {bind(...values){return {all:()=>({results:stmt.all(...values)})}}}},
    batch:items=>items.map(item=>item.all()),close:()=>sqlite.close()};
}
test("catálogo completo y 22 operaciones de presupuesto → monitor → receptor → Centro",async t=>{
  const names=await catalog();
  assert.ok(names.length>=141);
  assert.deepEqual(names.filter(n=>!Object.hasOwn(tools,n)),[]);
  // Una ruta manual anunciada debe tener un ejecutor registrado en el catálogo que comparten voz y chat.
  for(const [screen,access] of [...Object.entries(SECTION_ACCESS),...Object.entries(PATIENT_ACCESS)]){
    for(const name of access.tools)assert.ok(names.includes(name),screen+" carece de "+name);
  }
  for(const screen of [SECTION_ACCESS.Pagos,PATIENT_ACCESS.pagos]){
    assert.ok(screen.tools.includes("manage_patient_finance"));
    assert.match(screen.note,/void_payment/);
  }
  const budgets=SECTION_ACCESS.Presupuestos.tools;
  assert.ok(new Set(budgets).size>=22);
  for(const name of budgets){
    assert.ok(names.includes(name),name);
    assert.equal(tools[name][0],"budgets",name);
  }
  const events=[],monitor=new ClinicalMonitor(e=>events.push(e));
  for(const name of names){
    assert.ok(Object.hasOwn(areas,tools[name][0]));
    for(const mode of Object.keys(modes)){
      const start=()=>monitor.begin(name,mode,performance.now(),()=>[],undefined,{patientName:"PRIVADO"});
      start().finish({ok:true,done:true,patientName:"PRIVADO"});
      const blocked=start();
      blocked.finish({blocked:true,ok:false,error:"PRIVADO",httpStatus:403});
      blocked.finish({done:true});
      assert.equal(events.at(-1).result,"blocked",name);
      assert.equal(events.at(-1).signal,"permission");
      assert.equal(incident(events.at(-1)).area,"Permisos",name);
      start().interrupt("connection");
      assert.equal(events.at(-1).result,"interrupted");
      assert.equal(incident(events.at(-1)).area,"Conexión de voz",name);
      assert.ok(events.slice(-3).every(e=>e.tool===name&&e.mode===mode&&validOperation(e)),name);
    }
  }
  const total=names.length*Object.keys(modes).length*3;
  assert.equal(events.length,total);
  assert.equal(new Set(events.map(e=>e.id)).size,total);
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO|patientName/);
  const db=database();
  try{
    for(let i=0;i<events.length;i+=6){
      const batch=await parseBatch(new Request("https://example.test/api/live/operations",{method:"POST",
        headers:{origin:"https://example.test","content-type":"application/json"},body:JSON.stringify(events.slice(i,i+6))}));
      assert.ok(batch);
      await recordOperations(db,batch);
    }
    await recordOperations(db,events.slice(0,6));
    const report=await operationReport(db,initial);
    assert.equal(stats(report.totals).n,total);
    for(const name of names){
      const rows=report.totals.filter(r=>r.tool===name);
      assert.equal(stats(rows).n,12,name);
      assert.equal(stats(rows).interrupted,4,name);
      assert.equal(rows.find(r=>r.result==="blocked")?.n,4,name);
    }
    const blocked=await operationReport(db,{...initial,area:"budgets",status:"blocked"});
    assert.ok(budgets.every(name=>blocked.totals.some(t=>t.tool===name&&t.n===4)));
    t.diagnostic(names.length+" herramientas, "+total+" registros únicos, "+budgets.length+" acciones de Presupuestos");
  }finally{db.close()}
});

test("herramientas desconocidas, traba visual, espera, redirección, reintento y cierre tardío",async()=>{
  const rows=[],monitor=new ClinicalMonitor(e=>rows.push(e));
  const start=name=>monitor.begin(name,"text",performance.now(),()=>[]);
  start("PRIVADO").finish({ok:false,reason:"PRIVADO"});
  assert.equal(rows[0].tool,"unknown_tool");
  assert.equal(rows[0].result,"failed");
  start("find_ui_element").finish({done:true,total:0,message:"No veo PRIVADO"});
  assert.equal(rows.at(-1).signal,"ui_missing");
  start("create_appointment").finish({ok:false,needsBoxSelection:true});
  assert.equal(rows.at(-1).result,"waiting");
  start("edit_budget_draft").finish({ok:false,reason:"stale_revision"});
  assert.equal(rows.at(-1).signal,"conflict");
  start("validate_budget_draft").finish({valid:false,message:"Prestación 1: falta el nombre de la prestación."});
  assert.equal(rows.at(-1).points.at(-1).budgetDiagnostic.kind,"missing_name");
  start("select_engine").finish({loaded:true});
  assert.equal(rows.at(-1).result,"executed");
  start("click").redirect();
  start("save_budget_draft").retry();
  assert.deepEqual(rows.slice(-2).map(e=>e.result),["redirected","retrying"]);
  start("open_budget_draft").finish("PRIVADO");
  assert.equal(rows.at(-1).signal,"invalid_response");
  assert.ok(rows.every(e=>validOperation(e)));
  assert.doesNotMatch(JSON.stringify(rows),/PRIVADO/);
  const db=database();
  try{
    const at=Date.now()-181000;
    const event={...rows[1],at,result:"running"};
    await recordOperations(db,[event]);
    assert.equal((await flowHistory(db,event.flow)).events[0].result,"stalled");
    await recordOperations(db,[{...event,result:"blocked"}]);
    assert.deepEqual((await flowHistory(db,event.flow)).events.map(e=>e.result),["blocked"]);
  }finally{db.close()}
});

test("pasos internos, error de tiempo y propagación del resultado sin repetir la acción",async()=>{
  const rows=[],monitor=new ClinicalMonitor(e=>rows.push(e));
  const parent=monitor.begin("complete_task","quiet",performance.now(),()=>[],3);
  let calls=0;
  const result=await monitor.nested("click","quiet",3,()=>{calls++;return {pressed:true}});
  assert.equal(result.pressed,true);
  await assert.rejects(monitor.nested("look_at_screen","quiet",3,async()=>{
    calls++;throw new DOMException("PRIVADO","TimeoutError");
  }),/PRIVADO/);
  parent.finish({done:false,uncertain:true});
  assert.equal(calls,2);
  assert.deepEqual(rows.map(r=>r.result),["executed","failed","unverified"]);
  assert.equal(rows[1].signal,"timeout");
  assert.equal(new Set(rows.map(r=>r.flow)).size,1);
  assert.doesNotMatch(JSON.stringify(rows),/PRIVADO/);
});

test("Las lecturas estructuradas requieren evidencia y no acreditan escrituras",()=>{
  for(const [tool,value,result] of [
    ["agenda_confirmations",{totals:{citas:1},confirmadas:[],signalsCheck:"complete"},"read"],
    ["agenda_confirmations",{totals:{citas:1},confirmadas:[],signalsCheck:"partial"},"partial"],
    ["find_evolutions_by_date",{evolutions:[]},"empty"],
    ["find_evolutions_by_date",{evolutions:[{evolutionId:1}]},"read"],
    ["consult_speakdent_manual",{topics:[{}],examples:[]},"read"],
    ["consult_speakdent_manual",{topics:[],examples:[]},"empty"],
    ["manage_clinic_operations",{sections:[],patientTabs:[]},"read"],
    ["manage_clinic_operations",{area:"agenda",data:{rows:[]}},"read"],
  ]){
    assert.equal(classify(tool,value,[]),result);
    assert.equal(classify(tool,{httpStatus:200},[]),"unknown");
    assert.equal(classify(tool,{...value,error:"fallo"},[]),"failed");
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {classify, validOperation, cause, device, dayMs} from "../lib/niza-operations.ts";
import {ClinicalMonitor, ReportQueue} from "../lib/niza-operation-client.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";
import {initial, stats, readFilters, chileDay} from "../lib/niza-operation-report.ts";
import {recordOperations, operationReport, flowHistory} from "../app/niza-operations-db.ts";
import {NizaTrace} from "../lib/live-diagnostic-trace.ts";

const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const event=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"android",mode:"hands",browser:"chrome",
  tool:"mark_teeth",result:"verified",signal:"none",ms:1190,requested:2,confirmed:2,checked:2,points:[{stage:"post_read",code:"ok",ms:600}],...overrides});
function database(){
  const sqlite=new DatabaseSync(":memory:");
  const sql=read("drizzle/0083_niza_operations.sql");
  sqlite.exec(sql);sqlite.exec(sql);
  return {prepare(query){
    const stmt=sqlite.prepare(query);
    return {bind(...values){return {all:()=>({results:stmt.all(...values)})};}};
  },batch:statements=>statements.map(s=>s.all()),close:()=>sqlite.close()};
}

test("plataformas, navegadores de iOS, iPad en modo escritorio y WebView",()=>{
  for(const [ua,touches,platform,browser] of [
    ["Windows Chrome/132 Edg/130",0,"pc","edge"],["Android Chrome/131",1,"android","chrome"],
    ["Android; wv) Chrome/125",1,"android","webview"],["Android SamsungBrowser/20 Chrome/132",1,"android","samsung"],
    ["iPhone CriOS/137 Safari/604",5,"ios","chrome"],["Macintosh Safari/607",5,"ios","safari"],
    ["Macintosh Safari/607",0,"pc","safari"],["iPad FxiOS/81",1,"ios","firefox"]
  ])assert.deepEqual(device(ua,touches),{platform,browser});
});

test("una búsqueda vacía, los homónimos y una selección real son resultados distintos",()=>{
  for (const [data,expected] of [[{foundInApp:false,matchCount:0},"empty"],[{foundInApp:true,matchCount:2,needsClarification:true},"ambiguous"],
    [{foundInApp:true,matchCount:1,needsClarification:true},"waiting"],[{foundInApp:true,matchCount:1},"identified"]])
    assert.equal(classify("find_patient",data,[]),expected);
  assert.equal(classify("open_patient_record",{shown:false,internalAccess:true},[]),"selected");
  assert.equal(classify("open_patient_record",{internalAccess:false},[]),"failed");
  assert.equal(classify("find_patient",{},[{stage:"http",code:"ok",ms:40}]),"unknown");
});

test("una aclaración de pieza no es un error ni un guardado en ningún dispositivo",()=>{
  assert.equal(classify("mark_teeth",{questions:["?"],ready:[],saved:false},[]),"waiting");
  assert.equal(classify("mark_teeth",{saved:false,needsVoiceConfirmation:true},[]),"waiting");
  assert.equal(classify("save_clinical_review",{saved:true,partial:true,verified:false},[]),"partial");
  assert.equal(classify("save_clinical_review",{saved:true,verified:false},[]),"unverified");
  assert.equal(classify("save_clinical_review",{saved:true,verificationFailed:true},[]),"mismatch");
  assert.equal(classify("save_clinical_review",{saved:true,verified:true},[]),"verified");
  assert.equal(classify("mark_teeth",{saved:false,applied:2},[]),"partial");
  assert.equal(classify("save_clinical_review",{saved:false,verificationFailed:true,stage:"uncertain"},[]),"unverified");
  assert.equal(classify("structure_clinical_evolution",{prepared:true,saved:false},[]),"ready");
  assert.equal(classify("revise_existing_evolution",{updated:true},[{stage:"post_read",code:"ok"}]),"verified");
});

test("señales técnicas sin atribuir excepciones ambiguas a la red o al modelo",()=>{
  for(const [code,signal] of [["http_5xx","server"],["http_4xx","server"],["timeout","timeout"],["network_or_exception","exception"]])
    assert.equal(cause("failed",[{stage:"http",code}]),signal);
  assert.equal(cause("failed",[{stage:"http",code:"network_or_exception"}],false),"offline");
  assert.equal(cause("failed",[]),"unknown");
  assert.equal(cause("failed",[{stage:"context",code:"blocked"}]),"context");
});

test("cliente omite argumentos, nombres, cuerpos, fichas en todos los módulos",()=>{
  const received=[];
  const monitor=new ClinicalMonitor(e=>received.push(e));
  const trace=new NizaTrace("find_patient",4);
  trace.add("http","ok",12);
  const finance=monitor.begin("manage_patient_finance","hands",0,()=>[]);
  finance.finish({ok:true,patientId:7654321});
  const payment=received.pop();
  assert.equal(payment.tool,"manage_patient_finance");
  assert.doesNotMatch(JSON.stringify(payment),/7654321/);
  const begin=(name,scope)=>monitor.begin(name,"hands",performance.now(),()=>trace.snapshot(),scope);
  begin("find_patient").finish({matchCount:1,foundInApp:true,matches:[{id:7654321,name:"PRUEBA PRIVADA"}]});
  begin("open_patient_record",7654321).finish({internalAccess:true});
  begin("structure_clinical_evolution",7654321).finish({prepared:true,transcript:"PRUEBA PRIVADA"});
  const marks=begin("mark_teeth",7654321);
  marks.marks(3,3,2);
  marks.finish({saved:true,verified:true,patientId:7654321,body:"PRUEBA PRIVADA"});
  begin("find_patient").finish({matchCount:0});
  assert.equal(received.length,5);
  assert.equal(received[3].result,"mismatch");
  assert.equal(received[0].flow,received[3].flow);
  assert.notEqual(received[3].flow,received[4].flow);
  assert.doesNotMatch(JSON.stringify(received),/7654321|PRUEBA PRIVADA|transcript|patientId|matches/);
  assert.ok(received.every(x=>validOperation(x)));
});

test("cierre, entrega al revisor y respuesta tardía no duplican resultados",()=>{
  const out=[],m=new ClinicalMonitor(e=>out.push(e));
  const review=m.begin("structure_clinical_evolution","screen",0,()=>[]);
  review.handoff();
  m.stop("closed");review.abandon();review.finish({prepared:true});
  const call=m.begin("save_clinical_review","hands",0,()=>[]);
  m.stop("audio");call.finish({verified:true,saved:true});call.abandon();
  assert.deepEqual(out.map(v=>[v.result,v.signal]),[["ready","none"],["interrupted","audio"]]);
});

test("entrada cerrada con límites de tamaño, tiempo y lote y sin campos libres",async()=>{
  const url="https://app.test";
  const send=(raw,origin=url)=>parseBatch(new Request(url+"/api/live/operations",{method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify(raw)}));
  const v=event();
  assert.deepEqual(await send([v]),[v]);
  assert.equal(await send([v],"https://otro.test"),null);
  for(const invalid of [{name:"no"},{id:"123"},{browser:"toString"},{tool:"__proto__"},{tool:"agenda"},{result:"texto"},{flow:1234},{ms:-1},
    {checked:3},{at:Date.now()-2*dayMs},{points:[{stage:"write",code:"ok",ms:1,body:"no"}]},{points:new Array(33).fill(v.points[0])}])
    assert.equal(await send([{...v,...invalid}]),null);
  assert.equal(await send(Array(7).fill(v)),null);
  assert.equal(await send(["x".repeat(25000)]),null);
});

test("cola sin conexión, recarga, acuse tardío y recuperación sin repetir órdenes",async()=>{
  let storage="[]";
  const local={getItem:()=>storage,setItem:(_k,v)=>storage=v};
  const q=new ReportQueue(async()=>false,local);
  const op=event();
  q.push(op);
  await new Promise(r=>setImmediate(r));q.stop();
  assert.equal(JSON.parse(storage).length,1);
  let unblock;
  const seen=[];
  const restored=new ReportQueue(async batch=>{seen.push(batch);if(seen.length===1)await new Promise(r=>{unblock=r;});return true;},local);
  const flushing=restored.flush();
  restored.push({...op,result:"partial"});
  unblock();
  await flushing;
  assert.deepEqual(seen.map(b=>b[0].result),["verified","partial"]);
  assert.equal(storage,"[]");
});

test("migración y consultas reales en SQLite, resultado final idempotente y aislamiento de recorridos",async()=>{
  const db=database(),a=event(),b=event({platform:"ios",at:a.at-5,flow:a.flow,result:"partial",checked:1,ms:14871});
  await recordOperations(db,[{...a,result:"running"},b]);
  await recordOperations(db,[a,a,{...a,result:"running"},event({platform:"pc",mode:"screen",result:"failed",signal:"server"})]);
  const report=await operationReport(db,initial);
  assert.equal(report.recent.length,3);
  const total=stats(report.totals);
  assert.deepEqual([total.n,total.errors,total.slow,total.verified,total.writes],[3,2,1,1,3]);
  assert.equal((await flowHistory(db,a.flow)).events.length,2);
  assert.equal((await operationReport(db,{...initial,platform:"ios",area:"chart",status:"issues"})).recent[0].checked,1);
  assert.equal((await operationReport(db,{...initial,area:"search"})).recent.length,0);
  assert.equal((await operationReport(db,{...initial,browser:"safari"})).recent.length,0);
  assert.equal((await operationReport(db,{...initial,day:chileDay(a.at)})).recent.length,3);
  assert.equal(chileDay(Date.parse("2026-12-19T00:31:10Z")),"2026-12-18");
  assert.equal(readFilters(new URLSearchParams("platform=constructor")),null);
  await recordOperations(db,[event({at:a.at-31*dayMs})]);
  assert.equal((await operationReport(db,{...initial,period:"30d"})).recent.length,3);
  db.close();
});

test("los totales no se truncan al paginar el detalle",async()=>{
  const db=database();
  for(let i=0;i<11;i++)await recordOperations(db,Array.from({length:6},()=>event()));
  const report=await operationReport(db,initial);
  assert.equal(report.hasMore,true);
  assert.equal(report.recent.length,60);
  assert.equal(stats(report.totals).n,66);
  db.close();
});

test("cobertura de ambas búsquedas, entrega, verificación e interrupciones en el panel real",()=>{
  const p=read("components/gpt-live-panel.tsx");
  for(const s of ["monitor.begin(item.name",'monitor.begin("find_patient"',"clinicalMeasure?.handoff()","clinicalMeasure?.finish(resultText)",'stop("audio")','stop("expired")','stop("connection")','stop("exit")','clinicalMeasure?.marks(actions.length','clinicalMeasure?.marks(plan.actions.length','onMarks:(count,checked)'])assert.ok(p.includes(s),s);
  const route=read("app/api/live/operations/route.ts");
  assert.match(route,/managesSpace\(user\).*isDeveloperEmail/);
  assert.match(route,/spaceRoleOf\(user\)/);
  assert.match(route,/private, no-store/);
  assert.match(read("components/niza-developer-panel.tsx"),/canEditCredit&&<>\s*<NizaOperationCenter/);
});

test("cambio de ficha después de tres segundos en cola conserva el resultado final en D1",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const db=database(),events=[],m=new ClinicalMonitor(e=>events.push(e));
  m.begin("open_patient_record","hands",performance.now(),()=>[],1).finish({internalAccess:true});
  const pending=m.begin("save_clinical_review","hands",performance.now(),()=>[]);
  t.mock.timers.tick(3100);
  m.scopeFor(pending,2);
  pending.finish({saved:true,verified:true});
  assert.deepEqual(events.map(e=>e.result),["selected","running","verified"]);
  assert.notEqual(events[0].flow,events[1].flow);
  assert.equal(events[1].flow,events[2].flow);
  await recordOperations(db,events);
  const report=await operationReport(db,initial);
  assert.equal(report.recent.length,2);
  assert.equal(report.recent.find(e=>e.id===events[1].id).result,"verified");
  db.close();
});

test("las operaciones largas sin cierre son visibles al filtrar problemas y admiten desenlace tardío",async()=>{
  const db=database(),at=Date.now()-190000;
  const v=event({at,result:"running"});
  await recordOperations(db,[v]);
  const stalled=await operationReport(db,{...initial,status:"issues"});
  assert.equal(stalled.recent[0].result,"stalled");
  assert.equal(stats(stalled.totals).ms,null);
  await recordOperations(db,[{...v,result:"verified",ms:200000}]);
  assert.equal((await operationReport(db,{...initial,status:"issues"})).recent.length,0);
  assert.equal((await operationReport(db,initial)).recent[0].result,"verified");
  db.close();
});


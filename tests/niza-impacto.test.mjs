import test from "node:test";
import assert from "node:assert/strict";
import { ClinicalMonitor } from "../lib/niza-operation-client.ts";
import { validOperation } from "../lib/niza-operations.ts";

function turn(mode, run, words="Desbloquea la agenda de mañana"){
  const events=[];
  const m=new ClinicalMonitor(e=>events.push(e));
  if(mode!=="text")m.intent.voiceSession(mode);
  m.intent.heard(1,mode,words);
  const begin=(name="remove_agenda_block",scope=1)=>m.begin(name,mode,performance.now(),()=>[],scope);
  run(begin,m);
  m.intent.reply("Terminé",true);
  m.stop("closed");
  assert.ok(events.every(e=>validOperation(e)));
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO|patientId|mañana/);
  return events.filter(e=>e.tool==="intent_review"&&e.result!=="voice_connected");
}
const ok={verified:true,saved:true,patientId:1,message:"PRIVADO"};
const has=(e,stage,code="ok")=>e.points.some(p=>p.stage===stage&&p.code===code);
for(const mode of ["hands","text"])test(mode+" · una orden finalmente lograda no oculta su primer intento fallido",()=>{
  const [clean]=turn(mode,start=>{
    start("list_agenda_blocks").finish({blocks:[],total:0});
    start().finish(ok);
  });
  const [retried]=turn(mode,start=>{
    start().finish({blocked:true});
    start().finish(ok);
  });
  assert.equal(clean.result,"intent_met");
  assert.equal(retried.result,"intent_met");
  assert.ok(has(clean,"order_once"));
  assert.ok(has(retried,"order_followup"));
  assert.ok(!has(retried,"order_once"));
});

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { recordOperations } from "../app/niza-operations-db.ts";
import { readImpact } from "../app/niza-impact-db.ts";
import { initial, chileDay } from "../lib/niza-operation-report.ts";
import { timeSavings, usdPerSuccess } from "../lib/niza-impact.ts";

const now=Date.now();
const point=(stage,code="ok",ms=0)=>({stage,code,ms});
const order=(props={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:now-10000,mode:"hands",
  platform:"ios",browser:"safari",build:0,tool:"intent_review",result:"intent_met",signal:"none",
  ms:45000,requested:0,confirmed:0,checked:null,points:[point("want_unlock_day"),point("order_once"),
    point("link_remove_agenda_block"),point("order_elapsed","ok",4000)],...props});
function database(t){
  const sqlite=new DatabaseSync(":memory:");
  t.after(()=>sqlite.close());
  sqlite.exec(readFileSync(new URL("../drizzle/0083_niza_operations.sql",import.meta.url),"utf8"));
  sqlite.exec("CREATE TABLE live_session_usage(day TEXT, created_at TEXT,status TEXT,estimated_cost_micros INTEGER)");
  const session=sqlite.prepare("INSERT INTO live_session_usage VALUES(?,?,?,?)");
  for(const [at,status,cost] of [[now-10000,"final",100000],[now-1000,"open",20000],[now-90000000,"final",5000000]])
    session.run(chileDay(at),new Date(at).toISOString(),status,cost);
  return {prepare(q){
    const stmt=sqlite.prepare(q);
    return {bind(...args){return {all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args)}}};
  },batch:items=>items.map(item=>item.all())};
}

test("interrupción del mismo turno, recuperación explícita, identidad y detención voluntaria",()=>{
  const [interrupted]=turn("hands",start=>start().interrupt("connection"));
  assert.ok(has(interrupted,"order_disruption","failed"));
  const [recovered]=turn("text",start=>start().finish({...ok,recovered:true}));
  assert.ok(has(recovered,"order_disruption"));
  assert.ok(has(recovered,"order_followup"));
  const [changed]=turn("hands",start=>{
    start().interrupt("connection");
    start("remove_agenda_block",2).finish(ok);
  });
  assert.ok(!has(changed,"order_disruption"));
  assert.ok(!has(changed,"order_followup"));
  const [stopped]=turn("hands",start=>start().interrupt("human_stop"));
  assert.ok(!stopped.points.some(p=>p.stage.startsWith("order_")));
  const [restored]=turn("hands",start=>{
    start().interrupt("connection");
    start().finish(ok);
  });
  assert.ok(has(restored,"order_disruption"));
  const [duplicate]=turn("hands",start=>{start().finish(ok);start().finish(ok);});
  assert.ok(has(duplicate,"order_followup","failed"));
  const [previous]=turn("text",start=>start().finish({...ok,replayed:true}));
  assert.ok(has(previous,"order_followup","failed"));
});

test("confirmar tras esperar no da crédito de primer intento ni cronometra media tarea",()=>{
  const [asked,done]=turn("hands",(start,m)=>{
    start().finish({needsConfirmation:true});
    m.intent.reply("¿Confirma?",true);
    m.intent.heard(2,"hands","Sí");
    start().finish(ok);
  });
  assert.equal(asked.result,"waiting");
  assert.ok(has(done,"order_followup"));
  assert.ok(!has(done,"order_elapsed"));
});

test("D1 cuenta órdenes completas fuera de las últimas 60 y separa medición, repetición y gasto",async t=>{
  const db=database(t);
  const rows=Array.from({length:65},()=>order());
  const retry=order({points:[point("want_unlock_day"),point("order_followup"),point("order_disruption"),point("link_remove_agenda_block")]});
  rows.push(retry,retry,order({mode:"text",platform:"android",browser:"chrome"}),
    order({result:"interrupted",points:[point("want_unlock_day","uncertain"),point("order_followup","failed"),point("order_disruption","failed")]}),
    order({result:"omitted",points:[point("want_unlock_day","failed"),point("order_once","failed")]}),
    order({result:"waiting",points:[point("want_unlock_day","uncertain")]}),
    order({result:"voice_connected",points:[]}),order({result:"intent_unclear",points:[]}),
    order({points:[point("want_unlock_day")]}),order({at:now-90000000}));
  for(const row of rows)assert.ok(validOperation(row,now,30*86400000));
  for(let i=0;i<rows.length;i+=6)await recordOperations(db,rows.slice(i,i+6),now);
  const r=await readImpact(db,initial,now);
  assert.deepEqual([r.evaluated,r.first,r.succeeded,r.interruptions,r.resumed,r.excluded,r.voiceSuccess],[69,66,67,2,1,3,66]);
  assert.equal(r.comparisons.length,2);
  assert.deepEqual([r.comparisons[0].timed,r.comparisons[0].elapsed],[65,260000]);
  assert.deepEqual({...r.spend},{sessions:2,pending:1,micros:120000});
  assert.equal((await readImpact(db,{...initial,period:"7d"},now)).evaluated,70);
  const subset=await readImpact(db,{...initial,mode:"text",area:"appointments",status:"issues",platform:"android"},now);
  assert.equal(subset.evaluated,1);
  assert.equal(subset.spend,null);
  assert.equal((await readImpact(db,{...initial,action:"create_agenda_block"},now)).evaluated,0);
  assert.equal((await readImpact(db,{...initial,action:"remove_agenda_block"},now)).evaluated,69);
  assert.equal((await readImpact(db,{...initial,mode:"voice"},now)).first,65);
  assert.doesNotMatch(JSON.stringify(r),/flow|session_id|patientId|[a-f0-9]{8}-[a-f0-9]{4}/);
});

test("relecturas, discrepancias, intentos bloqueados, identidad, confirmación incompleta y estados neutros",async t=>{
  const db=database(t);
  const write=(changes)=>order({tool:"save_budget_draft",result:"verified",points:[point("effect")],...changes});
  await recordOperations(db,[write({}),write({result:"mismatch"}),write({result:"blocked",signal:"same_turn_retry"}),
    write({result:"blocked",points:[point("patient_mismatch","blocked")]}),write({result:"waiting"})],now);
  await recordOperations(db,[write({tool:"mark_teeth",requested:2,confirmed:2,checked:1}),write({points:[]}),
    write({result:"verified",tool:"remove_agenda_block",points:[point("post_read")]}),write({result:"cancelled"})],now);
  await recordOperations(db,[write({result:"running",at:now-181000}),write({result:"running"})],now);
  const r=await readImpact(db,initial,now);
  assert.deepEqual([r.attempts,r.verified,r.conflicts,r.duplicates,r.identity,r.evaluated],[8,2,1,1,1,0]);
  assert.equal((await readImpact(db,{...initial,area:"budgets"},now)).attempts,6);
});

test("sin referencia o costo no se inventa cero, se conserva el tiempo adicional y se incluye el costo de fallos",()=>{
  const sample=[{key:"ios",timed:2,elapsed:30000},{key:"pc",timed:10,elapsed:50000}];
  assert.equal(timeSavings(sample,{}).minutes,null);
  assert.deepEqual(timeSavings(sample,{ios:5,pc:NaN}),{minutes:-1/3,perOrder:-10,count:2});
  assert.equal(usdPerSuccess(0,10,5),null);
  assert.equal(usdPerSuccess(5,10,null),null);
  assert.equal(usdPerSuccess(5,0,0),0);
  assert.equal(usdPerSuccess(5,10,5),3);
});

test("voz y chat reconocen una recuperación posterior en el mismo turno, herramienta y recorrido hasta D1",async t=>{
  const db=database(t);
  for(const mode of ["text","hands"]){
    const [restored]=turn(mode,start=>{
      start().interrupt("connection");
      start().finish(ok);
    });
    assert.equal(restored.result,"intent_met",mode);
    assert.ok(has(restored,"order_disruption"));
    assert.ok(has(restored,"order_followup"));
    await recordOperations(db,[restored]);
    const r=await readImpact(db,{...initial,mode});
    assert.deepEqual([r.evaluated,r.succeeded,r.first,r.interruptions,r.resumed],[1,1,0,1,1]);
  }
  for(const run of [
    start=>{start().interrupt("connection");start("remove_agenda_block",2).finish(ok);},
    start=>{start().interrupt("connection");start().finish({saved:true,verified:false});},
    start=>{start().finish(ok);start().interrupt("connection");},
    start=>{start().interrupt("human_stop");start().finish(ok);},
    start=>{start().interrupt("connection");start("create_agenda_block").finish(ok);},
    start=>{const open=start();const second=start();open.interrupt("connection");second.finish(ok);}
  ]){
    const [row]=turn("text",run);
    assert.notEqual(row.result,"intent_met");
    assert.ok(!has(row,"order_disruption"));
  }
});

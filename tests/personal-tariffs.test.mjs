import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import { matchTariff, applyOneStep } from "../lib/budget-one-step.ts";
import { parseQuickBudget } from "../lib/quick-budget.ts";
import { tariffPage } from "../lib/niza-tariff-page.ts";
import { voiceOutcome } from "../lib/niza-operation-voice.ts";

test("El alcance pertenece al profesional y excluye incluso claves directas y ocultas", async t => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE tariff_preferences(owner_id TEXT, tariff_key TEXT, favorite INTEGER DEFAULT 0, unit TEXT, updated_at TEXT, PRIMARY KEY(owner_id,tariff_key));
    INSERT INTO tariff_preferences VALUES('a','custom:1',1,NULL,'');
    CREATE TABLE custom_prestaciones(id INTEGER PRIMARY KEY, owner_id TEXT, specialty TEXT, name TEXT, price INTEGER, created_at TEXT);
    INSERT INTO custom_prestaciones VALUES(1,'a','general','Exodoncia',70000,''),(2,'b','general','Exodoncia',55000,'');`);
  const queries=[];
  const env = { DB:{prepare(sql){
    queries.push(sql);
    const st=db.prepare(sql);
    const bind=(...args)=>({run:async()=>st.run(...args), all:async()=>({results:st.all(...args)})});
    return {...bind(),bind};
  }}};
  const hooks=registerHooks({resolve(id,ctx,next){
    if(id==="cloudflare:workers")return {url:"data:text/javascript,export const env={}",shortCircuit:true};
    if(id.startsWith("@/"))return next(new URL("../"+id.slice(2)+".ts",import.meta.url).href,ctx);
    return next(id,ctx);
  }});
  t.after(()=>{hooks.deregister();db.close()});
  Object.assign((await import("cloudflare:workers")).env,env);
  const {setPersonalTariffsOnly}=await import("../app/aranceles-db.ts");
  const {loadVoiceTariffs}=await import("../app/voice-tariffs.ts");
  const initial=await loadVoiceTariffs("a");
  assert.ok(initial.tariffs.some(r=>r.key.startsWith("catalog:")));
  await setPersonalTariffsOnly("a",true);
  await setPersonalTariffsOnly("a",true);
  queries.length=0;
  const {tariffs,preferences}=await loadVoiceTariffs("a",true);
  assert.equal(queries.some(q=>/prestacion_prices|prestacion_names|hidden_prestaciones/.test(q)),false);
  assert.deepEqual(tariffs.map(r=>r.key),["custom:1"]);
  assert.equal(tariffPage(tariffs,preferences,"",0,"catalog:5003001").count,0);
  assert.equal(tariffPage(tariffs,preferences,"exodoncia",0,undefined,true).results[0].price,70000);
  assert.equal(matchTariff("exodoncia",36,0,tariffs)?.price,70000);
  const plan=applyOneStep([], [{treatment:"Exodoncia",where:"FDI 3.6"}],{tariffs});
  assert.equal(plan.items[0]?.amount,70000);
  assert.equal(plan.items[0]?.customTariffId,1);
  assert.equal((await loadVoiceTariffs("b")).personalOnly,false);
  await setPersonalTariffsOnly("c",true);
  assert.deepEqual((await loadVoiceTariffs("c")).tariffs,[]);
  await setPersonalTariffsOnly("a",false);
  assert.deepEqual(await loadVoiceTariffs("a"),initial);
});
test("El presupuesto rápido conserva la pieza sin sugerir códigos",()=>{
  const r=parseQuickBudget("3.6 exodoncia","fdi",true).rows[0];
  assert.deepEqual(r.teeth,[36]); assert.deepEqual(r.options,[]); assert.equal(r.code,null);
  assert.ok(parseQuickBudget("3.6 exodoncia","fdi").rows[0].code);
});
test("Diagnóstico de esperas sin transmitir contenido",()=>{
  const points=[];
  voiceOutcome("make_budget",{question:"texto de prueba",rows:[{amount:null}],notAdded:[{}]},[],(...args)=>points.push(args));
  assert.deepEqual(points,[["budget_price","waiting"],["budget_item","waiting"]]);
});

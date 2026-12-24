import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { compareExpression, expressionProfile, expressionGuidance, reviewDigest, validSignal } from "../lib/dictation/expression.ts";
import { recordExpression, readExpressionProfile, forgetExpression, expressionMetrics, validReceipt } from "../lib/dictation/expression-store.ts";
import { buildModelUserPrompt, proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { diagnosticMcp } from "../app/niza-learning-db.ts";
import { expressionSummary } from "../scripts/niza-triage.mjs";

const read = p => readFileSync(new URL("../"+p,import.meta.url),"utf8");
const source="uno dos tres cuatro cinco";
const edit=(overrides={})=>compareExpression({source,initial:"uno dos tres",latest:source,proposed:"uno dos tres",reviewed:source,guided:false,...overrides});
const plain=edit({proposed:source});
const owner="developer-123",author="private-author",now=Date.now();
const date=new Date(now).toISOString().slice(0,10);
const title="TITLE_MARKER",body="BODY_MARKER";

function fixture(t) {
  const sqlite=new DatabaseSync(":memory:");
  t.after(()=>sqlite.close());
  sqlite.exec("CREATE TABLE evolutions(id INTEGER PRIMARY KEY,owner_id,patient_id,clinical_date,request_id,title,body,status,recorded_at);"+
    "CREATE TABLE evolution_authors(owner_id,evolution_id,author_id);"+
    "CREATE TABLE personal_glossary_settings(owner_id PRIMARY KEY,enabled,updated_at);");
  for(const name of ["0083_niza_operations","0084_niza_release_metrics","0085_niza_expression"]) {
    const sql=read("drizzle/"+name+".sql");
    sqlite.exec(sql);sqlite.exec(sql);
  }
  const queries=[];
  const db={prepare(sql){
    queries.push(sql);
    const stmt=sqlite.prepare(sql);
    return {bind(...args){return {run:()=>stmt.run(...args),all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args)??null};}};
  }};
  async function receipt(id,signal=edit(),space=owner,person=author){
    const requestId=crypto.randomUUID();
    sqlite.prepare("INSERT INTO evolutions VALUES(?,?,?,?,?,?,?,?,?)").run(id,space,7,date,requestId,title,body,"vigente",new Date(now).toISOString());
    sqlite.prepare("INSERT INTO evolution_authors VALUES(?,?,?)").run(space,id,person);
    return {requestId,patientId:7,evolutionId:id,date,digest:await reviewDigest(title,body),signal};
  }
  return {sqlite,db,receipt,queries};
}

test("preserva la forma, distingue la reestructuración automática y no admite vocabulario en la señal",()=>{
  assert.equal(edit().hint,"wording");
  assert.equal(edit({proposed:"dos uno tres cuatro cinco"}).hint,"order");
  assert.equal(edit({proposed:source,reviewed:"uno dos\ntres cuatro cinco"}).hint,"paragraphs");
  assert.equal(edit({proposed:"uno dos\ntres cuatro cinco"}).hint,"continuous");
  assert.deepEqual(plain,{revised:false,edited:false,sensitive:false,guided:false,hint:"none"});
  assert.equal(edit({latest:source+" seis",proposed:source,reviewed:source}).hint,"wording");
  assert.equal(edit({latest:"otro texto",proposed:"otro texto",reviewed:"otro texto"}).hint,"none");
  assert.equal(edit({latest:""}),null);
  assert.equal(validSignal({...edit(),hint:"__proto__"}),false);
  assert.equal(validSignal({...edit(),transcript:source}),false);
  assert.equal(validSignal({...edit(),sensitive:true}),false);
  assert.equal(expressionGuidance(["PRIVATE_MARKER"]), "");
  assert.doesNotMatch(JSON.stringify(edit()),/uno|tres/);
});

test("cambios de certeza, atribución, negación, cifras y avisos del control de fidelidad nunca enseñan sustituciones",()=>{
  for(const term of ["refiere","observa","probable","pendiente","niega","sin","no","3.6","15 mm"]){
    const signal=edit({proposed:term+" "+source});
    assert.equal(signal.sensitive,true); assert.equal(signal.hint,"none");
  }
  const signal=compareExpression({source,initial:source,latest:source,proposed:"uno dos",reviewed:source,guided:false},true);
  assert.equal(signal.sensitive,true);
  const profile=expressionProfile([signal,signal,signal]);
  assert.deepEqual(profile.hints,[]);assert.equal(profile.reinforceFidelity,true);
  assert.match(expressionGuidance(["fidelity"]),/atribución/);
  assert.equal(edit({initial:"no "+source,latest:source+" seis",proposed:source}).sensitive,true);
});

test("tres coincidencias recientes, sin reforzar la aceptación pasiva ni imponer formatos contradictorios",()=>{
  const split=edit({proposed:source,reviewed:"uno dos\ntres cuatro cinco"});
  const join=edit({proposed:"uno dos\ntres cuatro cinco"});
  assert.deepEqual(expressionProfile([split,split,plain]).hints,[]);
  assert.deepEqual(expressionProfile([split,split,plain,split]).hints,["paragraphs"]);
  assert.deepEqual(expressionProfile([join,split,split,split]).hints,[]);
  assert.deepEqual(expressionProfile([join,join,join,split]).hints,["continuous"]);
  assert.deepEqual(expressionProfile([...Array(40).fill(plain),split,split,split]).hints,[]);
});

test("la relectura exige ámbito, autor, ficha, versión, fecha, contenido y vigencia exactos",async t=>{
  const {db,receipt,sqlite}=fixture(t), r=await receipt(1);
  assert.equal(validReceipt({...r,words:source}),false);
  for(const override of [{patientId:9},{evolutionId:2},{date:"2000-01-01"},{requestId:crypto.randomUUID()},{digest:await reviewDigest(title,body+"!")}])
    assert.equal(await recordExpression(db,owner,author,{...r,...override},now),false);
  assert.equal(await recordExpression(db,"other",author,r,now),false);
  assert.equal(await recordExpression(db,owner,"other",r,now),false);
  assert.equal(await recordExpression(db,owner,author,r,now+16*60000),false);
  assert.equal(await recordExpression(db,owner,author,r,now),true);
  assert.equal(await recordExpression(db,owner,author,r,now),false);
  assert.equal((await readExpressionProfile(db,owner,author,now)).samples,1);
  sqlite.exec("UPDATE evolutions SET status='anulada' WHERE id=1");
  assert.equal(await recordExpression(db,owner,author,r,now),false);
  assert.equal((await readExpressionProfile(db,owner,author,now)).samples,0);
});

test("la preferencia verificada llega al siguiente prompt solo para el autor en su espacio y se puede pausar u olvidar",async t=>{
  const {db,sqlite,receipt}=fixture(t);
  for(let id=1;id<=3;id++)assert.equal(await recordExpression(db,owner,author,await receipt(id),now),true);
  const profile=await readExpressionProfile(db,owner,author,now);
  assert.deepEqual(profile.hints,["wording"]);
  assert.equal((await readExpressionProfile(db,"other",author,now)).samples,0);
  assert.equal((await readExpressionProfile(db,owner,"other",now)).samples,0);
  assert.equal((await readExpressionProfile(db,owner,author,now+31*86400000)).samples,0);
  const input={transcript:"seis siete ocho nueve",chart:[]};
  let prompt="";
  const model={id:"test",model:"test",complete:async request=>{
    prompt=buildModelUserPrompt(request);
    return {nota:{},texto_corregido:input.transcript};
  }};
  await proposeFromTranscript({...input,expressionHints:profile.hints},model,()=>{},{sensitivity:"basic"});
  assert.match(prompt,/Conserva las expresiones propias/);
  assert.doesNotMatch(prompt,/BODY_MARKER|TITLE_MARKER|uno dos|private-author/);
  assert.doesNotMatch(buildModelUserPrompt(input),/Conserva las expresiones propias/);
  sqlite.prepare("INSERT INTO personal_glossary_settings VALUES(?,0,'')").run(author);
  assert.equal((await readExpressionProfile(db,owner,author,now)).samples,0);
  assert.equal(await recordExpression(db,owner,author,await receipt(4),now),false);
  sqlite.exec("UPDATE personal_glossary_settings SET enabled=1");
  sqlite.exec("UPDATE evolutions SET body='changed' WHERE id=1");
  assert.equal((await readExpressionProfile(db,owner,author,now)).samples,2);
  await forgetExpression(db,owner,author);
  assert.equal((await readExpressionProfile(db,owner,author,now)).samples,0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM evolutions").get().n,4);
});

test("MCP solo lee recuentos del espacio, suprime muestras pequeñas y separa cohortes sin atribuir causalidad",async t=>{
  const {db,receipt,queries}=fixture(t);
  for(let id=1;id<=10;id++){
    const signal={...(id%2 ? edit() : plain),guided:id>5};
    await recordExpression(db,owner,author,await receipt(id,signal),now);
    if(id===4)assert.deepEqual(await expressionMetrics(db,owner,now),{status:"insufficient"});
    if(id===6)assert.equal((await expressionMetrics(db,owner,now)).guided,undefined);
  }
  await recordExpression(db,"outside",author,await receipt(11,plain,"outside"),now);
  queries.length=0;
  const req=new Request("https://example.test/mcp",{method:"POST",body:JSON.stringify({id:1,jsonrpc:"2.0",method:"tools/call",params:{name:"read_niza_diagnostics",arguments:{}}})});
  const response=await diagnosticMcp(req,{DB:db,DEVELOPER_EMAILS:"dev@example.test",CLINIC_OWNERS:JSON.stringify({"dev@example.test":owner})},owner);
  const result=(await response.json()).result;
  assert.ok(queries.every(q=>/^SELECT /.test(q)&&!/evolutions|evolution_authors|personal_glossary/i.test(q)));
  assert.doesNotMatch(JSON.stringify(result),/MARKER|private-author|developer-123|wording|requestId|patientId/);
  const report=result.structuredContent.expression;
  assert.deepEqual(report,{status:"available",days:30,samples:10,corrected:5,sensitive:0,guided:5,guidedCorrected:2});
  const summary=expressionSummary({...report,extra:"PRIVATE_MARKER"});
  assert.equal(summary.unguidedCorrected,3);assert.equal(summary.autoPublish,false);
  assert.doesNotMatch(JSON.stringify(summary),/PRIVATE_MARKER/);
  assert.equal(expressionSummary({...report,corrected:20}).status,"unavailable");
});

test("el revisor excluye ejemplos, anexos y guardado literal, y el canal solo admite señales verificadas",()=>{
  const ui=read("components/clinical-dictation.tsx"),route=read("app/api/dictation/expression/route.ts");
  assert.match(ui,/amend \|\| literalFallback \|\| demoReading.current/);
  assert.match(ui,/check.ok && savedNote && savedNote.body === finalBody/);
  assert.match(ui,/learnReview\(exactReviewNote\(/);
  assert.match(ui,/JSON.stringify\(\{evolutionId,patientId,date,requestId:request,digest,signal\}\)/);
  assert.match(route,/sameOrigin\(request\)/); assert.match(route,/writesClinical\(spaceRoleOf\(user\)\)/);
  assert.match(route,/recordExpression\(db,user.userId,personalIdOf\(user\),receipt\)/);
});

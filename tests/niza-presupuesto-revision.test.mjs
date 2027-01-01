import test from "node:test";
import assert from "node:assert/strict";
import {rememberBudget,bindBudgetRevision,composeWithRevision,localBudgetRows} from "../lib/niza-budget-revision.ts";
import {dictatedAmount} from "../lib/niza-budget-discretion.ts";
import {spokenPesos,editVoiceBudget} from "../lib/live-budget.ts";
import {budgetDiagnostic} from "../lib/niza-budget-diagnostic.ts";

const draft={ok:true,patientId:7,draftId:"d",revision:"2",status:"draft",items:[{label:"Control",amount:0},{label:"Otra",amount:0}]};
const history=rememberBudget([],draft,1);
const order=()=>({patientId:7,draftId:"d",target:"en_curso",items:[{index:0,price:"ochenta y cinco mil"}],save:true});
const conflict={...draft,ok:false,changed:false,conflict:true,reason:"stale_revision",revision:"3"};

test("lectura, edición y respuesta breve conservan la versión de la misma fila",()=>{
 const next=rememberBudget(history,{...draft,items:undefined,[localBudgetRows]:draft.items,revision:"3"},1);
 for(const revision of [undefined,"2","3"]){
  const input={...order(),revision};
  assert.equal(bindBudgetRevision(next,input,1),true);
  assert.equal(input.revision,"3");
 }
 const edit={patientId:7,draftId:"d",operation:"update",index:0,row:{priceInput:"ochenta y cinco mil"}};
 assert.ok(bindBudgetRevision(next,edit,1,true));
 assert.equal(edit.revision,"3");
 for(const patch of [{draftId:"x"},{patientId:2},{revision:"1"},{allowUndefinedValues:true},{target:"nuevo"}])
  assert.equal(bindBudgetRevision(next,{...order(),...patch},1),false);
 assert.equal(bindBudgetRevision(next,order(),2),false);
 assert.deepEqual(rememberBudget(next,{saved:true},1),[]);
});

test("un conflicto sin escritura permite un único reintento con el importe intacto",async()=>{
 const calls=[];
 const result=await composeWithRevision(history,order(),1,()=>true,async input=>{
  calls.push(input);
  return calls.length===1?conflict:{ok:true,saved:true,verified:true};
 });
 assert.equal(result.verified,true);
 assert.deepEqual(calls,[{...order(),revision:"2"},{...order(),revision:"3"}]);
 let count=0;
 await composeWithRevision(history,order(),1,()=>true,async()=>{count++;return conflict});
 assert.equal(count,2);
});

test("sin reintento ante negativa, cambio de destino, importe, fila, guardado incierto o modificación ajena",async()=>{
 for(const patch of [null,{changed:true},{uncertain:true},{patientId:8},{draftId:"e"},{status:"saved"},{items:[...draft.items].reverse()},{items:[draft.items[0],{label:"Otra",amount:45000}]},{items:[{label:"Control",amount:1}]}]){
  let count=0;
  await composeWithRevision(history,order(),1,()=>patch!==null,async()=>{count++;return {...conflict,...patch}});
  assert.equal(count,1);
 }
});

test("precios dichos en palabras, cifras y correcciones",()=>{
 for(const [text,n] of [["ochenta y cinco mil",85000],["trescientos cincuenta mil",350000],["veintidós mil",22000],["cien mil",100000],["treinta y un mil",31000],["un millón doscientos mil",1200000]]){
  assert.equal(spokenPesos(text),n);
  assert.equal(dictatedAmount(n,"corona por "+text+" y guárdalo"),true);
 }
 assert.equal(dictatedAmount(85000,"resina a 85.000"),true);
 assert.equal(dictatedAmount(85000,"no, espera, ochenta y cinco mil"),false);
 assert.equal(dictatedAmount(85000,"prestación 85000"),false);
 assert.equal(dictatedAmount(5000,"ochenta y cinco mil"),false);
 assert.equal(dictatedAmount(45000,"resina 1.4"),false);
 for (const [n,text] of [[85000,"cambia el folio a 85000"],[85000,"para la ficha en 85000"],[45000,"cambia de 45 mil a 85 mil"],[500000,"dos millones quinientos mil"],[200000,"un millón y doscientos mil"],[150000,"ciento cincuenta mil quinientos pesos"]])
   assert.equal(dictatedAmount(n,text),false,text);
 const edit=editVoiceBudget("Plan",[],{operation:"add",row:{label:"Control",priceInput:"ochenta y cinco mil"}});
 assert.equal(edit.items?.[0]?.amount,85000,JSON.stringify(edit));
 for(const n of [85000,40000])assert.ok(dictatedAmount(n,"resina 85 mil y 2 exodoncias a 40 mil"));
 for(const n of [350000,85000])assert.ok(dictatedAmount(n,"trescientos cincuenta mil y ochenta y cinco mil"));
 assert.ok(dictatedAmount(2500000,"dos millones quinientos mil"));
 assert.ok(dictatedAmount(1200000,"un millón y doscientos mil"));
 const changed=rememberBudget(history,{...draft,revision:"3",items:[...draft.items].reverse()},1);
 assert.equal(bindBudgetRevision(changed,order(),1),false);
 assert.equal(bindBudgetRevision(history,{...order(),items:[{index:0,treatment:"Otra",price:"85 mil"}]},1),false);
});
test("el diagnóstico distingue las dos clases de conflicto sin el texto",()=>{
 for(const revisionIssue of ["missing","different"])
  assert.deepEqual(budgetDiagnostic({...conflict,revisionIssue}),{kind:"compose_"+revisionIssue+"_revision"});
});

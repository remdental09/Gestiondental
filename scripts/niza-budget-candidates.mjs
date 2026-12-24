// Plantillas de código locales sujetas a revisión. Nunca interpolar argumentos del informe.
const header=`import test from "node:test";
import assert from "node:assert/strict";
`;
const statusCode=`import {isActiveBudgetSaveRequest} from "./niza-budget-presentation.ts";
import {singleListedBudget} from "./niza-budget-save.ts";
`;
const statusMemory=`  let previous:Pick<StatusContext,"turn"|"patient"|"visible">|undefined;
`;
const statusBefore=`    const {turn,patient,visible}=context;
    const saving=!context.attempted&&isActiveBudgetSaveRequest(context.order);
    if(saving&&previous&&previous.turn===turn&&previous.patient===patient&&previous.visible===visible)
      return {ok:false,readOnly:true,needsChoice:true,reason:"repeated_status",guidance:"Detén las consultas. Pregunta qué borrador guardar. No anuncies éxito."};
    previous=undefined;
`;
const statusAfter=`    if(saving){
      previous={turn,patient,visible};
      const drafts=result.openDrafts;
      const target=Array.isArray(drafts)&&typeof visible==="number"&&(patient==null||patient===visible)
        ?singleListedBudget({ok:true,count:drafts.length,drafts},visible):null;
      if(target)return {...result,readOnly:true,nextAction:"save_budget_draft",target,
        guidance:"Usa save_budget_draft con el ID y revisión indicados si la orden sigue vigente. Exige recibo verificado."};
      return {...result,readOnly:true,needsChoice:true,guidance:"Identifica con el profesional la ficha y el borrador antes de guardar. No repitas estado."};
    }
`;
const saveAfter=`  const result=await (trace?trace.run("write",write,stageResult):write());
  if(result.ok===false&&result.saved!==true&&!result.uncertain&&!result.pending&&current()){
    const detail=budgetDiagnostic(result);
    if(detail.kind==="missing_name")return {...result,saved:false,
      recovery:{field:"label",item:detail.item,retry:false,
        question:"¿Cómo se llama la prestación "+detail.item+"?"},
      guidance:"Pregunta el nombre de esa prestación. Conserva el borrador y el rechazo. Espera la respuesta y una orden de guardado. No repitas el intento."};
  }
  return result;`;

export const candidates={
  "budget-status-loop":{
    target:"lib/niza-budget-status.ts",
    edits:[
      ["// El canal controla",statusCode+"// El canal controla"],
      ["  return async function status",statusMemory+"  return async function status"],
      ["    const result=await read();",statusBefore+"    const result=await read();"],
      ["    if(result.ok!==true)return result;","    if(result.ok!==true)return result;\n"+statusAfter.trimEnd()]
    ],
    test:header+`import {createBudgetStatusReader} from "../lib/niza-budget-status.ts";
import {runBudgetSave} from "../lib/niza-budget-save.ts";
const ctx={turn:1,order:"Guarda el presupuesto",patient:2,visible:2,attempted:false};
const draft={draftId:"d2",revision:"r1",patientId:2,status:"ready",total:85000};
test("regresion-budget-status-loop",async()=>{
  let reads=0,writes=0;
  const read=async()=>{reads++;return {ok:true,openDrafts:[draft]}};
  const status=createBudgetStatusReader();
  const first=await status(ctx,read);
  const second=await status(ctx,read);
  const third=await status(ctx,read);
  assert.equal(reads,1,"tres consultas sin avance");
  assert.equal(second.reason,"repeated_status");
  assert.equal(third.needsChoice,true);
  assert.equal(first.nextAction,"save_budget_draft");
  assert.equal(first.target.revision,"r1");
  assert.equal(writes,0);
  const result=await runBudgetSave({text:()=>ctx.order,supplied:first.target,activePatient:2,current:()=>true,
    contextualRecovery:true,confirmed:false,offerConfirmation:()=>assert.fail(),handler:(name,args,approved)=>{
      assert.equal(args.draftId,"d2");
      if(name==="get_budget_draft")return {...draft,ok:true};
      assert.equal(name,first.nextAction);assert.equal(approved,true);writes++;return {ok:true,saved:true,verified:true};
    }});
  assert.equal(writes,1);assert.equal(result.verified,true);
  await status({...ctx,turn:2},read);assert.equal(reads,2);
  for(const visible of [undefined,3]){
    const res=await createBudgetStatusReader()({...ctx,visible},read);
    assert.equal(res.nextAction,undefined);assert.equal(res.needsChoice,true);
  }
  const many=await createBudgetStatusReader()(ctx,async()=>({ok:true,openDrafts:[draft,draft]}));
  assert.equal(many.needsChoice,true);assert.equal(many.nextAction,undefined);
});
test("consulta normal, negación y guardado previo no autorizan ni bloquean consultas",async()=>{
  for(const change of [{order:"¿Está guardado?"},{order:"No lo guardes"},{order:""},{attempted:true}]){
    const status=createBudgetStatusReader();let n=0;
    for(let i=0;i<3;i++)assert.equal((await status({...ctx,...change},async()=>{n++;return {ok:true,openDrafts:[draft]}})).nextAction,undefined);
    assert.equal(n,3);
  }
});
`},
  "budget-missing-name":{
    target:"lib/niza-budget-save.ts",
    edits:[["import { isBudgetSaveDenied",'import {budgetDiagnostic} from "./niza-budget-diagnostic.ts";\nimport { isBudgetSaveDenied'],
      ['  return trace?trace.run("write",write,stageResult):write();',saveAfter]],
    test:header+`import {runBudgetSave} from "../lib/niza-budget-save.ts";
import {classify} from "../lib/niza-operations.ts";
async function save(reply){
  const calls=[];
  const result=await runBudgetSave({text:()=>"Guarda el presupuesto",supplied:{draftId:"d1",patientId:1},activePatient:1,
    current:()=>true,confirmed:false,offerConfirmation:()=>assert.fail(),handler:name=>{
      calls.push(name);return name==="get_budget_draft"?{ok:true,draftId:"d1",revision:"r1",patientId:1}:reply;
    }});
  assert.deepEqual(calls,["get_budget_draft","save_budget_draft"]);return result;
}
test("regresion-budget-missing-name",async()=>{
  for(const item of [1,3]){
    const message="Prestación "+item+": falta el nombre de la prestación.";
    const res=await save({ok:false,saved:false,message});
    assert.equal(res.recovery?.field,"label","falta la pregunta por la prestación");
    assert.equal(res.recovery.item,item);assert.equal(res.recovery.retry,false);
    assert.ok(res.recovery.question.includes(String(item)));assert.equal(res.message,message);
    assert.equal(res.saved,false);assert.equal(classify("save_budget_draft",res,[]),"failed");
  }
});
test("éxito, falta de precio, rechazo distinto y resultado incierto quedan intactos",async()=>{
  for(const r of [{ok:true,saved:true,verified:true},{ok:false,message:"Prestación 1: falta el valor en pesos."},
    {ok:false,reason:"permission"},{ok:false,uncertain:true,message:"Prestación 1: falta el nombre de la prestación."}])
    assert.deepEqual(await save(r),r);
});
`}
};

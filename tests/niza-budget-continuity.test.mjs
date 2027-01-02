import test from "node:test";
import assert from "node:assert/strict";
import {contradictsNamedPrice,pendingDictation,continuedDictation,budgetStatusOnly,batchPrices} from "../lib/niza-budget-continuity.ts";
import {voiceContext,voiceOutcome} from "../lib/niza-operation-voice.ts";
import {voiceQuestion} from "../lib/niza-voice-completeness.ts";
import {applyBudgetEdits} from "../lib/budget-edit-batch.ts";
import {namedPriceEdit,rememberBudget} from "../lib/niza-budget-revision.ts";

const row={treatment:"Control",where:"2.1"},order={patientId:1,target:"nuevo",items:[row]};
const response={changed:false,saved:false,notAdded:[{treatment:"Control"}]};
const first={scope:3,turn:7,screen:1,now:100},next={...first,turn:8,now:5500};
const price={...order,items:[{...row,price:"90 mil"}]};
const text="A control ponle un valor de noventa mil";
test("una sola orden partida conserva el valor literal en el reintento exacto, sin dar permiso de guardar",()=>{
  const prior=pendingDictation(order,response,text,first);
  assert.equal(continuedDictation(prior,price,"Por favor.",next),text);
  assert.equal(continuedDictation(prior,price,"Inténtalo de nuevo",next),text);
  for(const change of [{save:true},{discountPercent:10},{title:"Otro"},{draftId:"otro"},{revision:"3"},{target:"en_curso"},
      {patientId:2},{items:[...price.items,row]},...[{where:"2.2"},{treatment:"Otro"},{price:"91 mil"},{index:0},{quantity:2}]
        .map(c=>({items:[{...price.items[0],...c}]}))])
    assert.equal(continuedDictation(prior,{...price,...change},"por favor",next),undefined);
  for(const override of [{scope:1},{turn:9},{screen:2},{now:30100}])
    assert.equal(continuedDictation(prior,price,"por favor",{...next,...override}),undefined);
  for(const words of ["No", "Mejor cien mil","¿Quedó listo?", "Por favor, espera","sí","guarda","envía", "otro control"])
    assert.equal(continuedDictation(prior,price,words,next),undefined);
  for(const words of ["No cobres noventa mil", "noventa mil o cien mil", "cambia el precio","noventa mil, perdón"])
    assert.equal(continuedDictation(pendingDictation(order,response,words,first),price,"por favor",next),undefined);
  for(const bad of [{uncertain:true},{saved:true},{added:1},{updated:1},{notAdded:[]},{patientId:2},{changed:true}])
    assert.equal(pendingDictation(order,{...response,...bad},text,first),undefined);
});
test("la continuidad exige la misma versión si ya existe un borrador",()=>{
  const input={...price,target:"en_curso",draftId:"d",revision:"8"};
  const prior=pendingDictation(input,{...response,draftId:"d",revision:"8"},text,first);
  assert.equal(continuedDictation(prior,input,"Por favor",next),text);
  for(const change of [{draftId:"e"},{revision:"9"},{revision:undefined},{title:"otro"}])
    assert.equal(continuedDictation(prior,{...input,...change},"Por favor",next),undefined);
});
test("estado con preguntas encadenadas y afirmación no constituye una nueva edición",()=>{
  for(const words of ["Sí, ¿ya quedó el presupuesto?","¿Ya lo cambiaste?","Sí, ¿cómo va el presupuesto?","¿Quedó listo el cambio?","Sí, ¿ya está listo?","Niza, ¿estamos listos o no? ¿Hay algún problema?","¿Terminaste? ¿Estás ahí?"])
    assert.ok(budgetStatusOnly(words),words);
  for(const words of ["sí","¿Puedes editar el precio?","¡Cambia a 90 mil! ¿Está listo?","guarda","No, espera","terminaste, mándalo"])
    assert.equal(budgetStatusOnly(words),false);
});
test("edición nombrada por índice sin repetir ni confundir etiquetas",()=>{
  const target={patientId:1,draftId:"d",revision:"2"},entry={label:"Control",amount:70000,teeth:[12]};
  const history=items=>rememberBudget([],{...target,items,status:"ready",ok:true},2);
  for(const verb of ["Edita","Ponle","Asígnale"]){
    const args={...target,target:"en_curso",items:[{treatment:"Control",price:90000}]};
    const words=verb+" el valor de control a noventa mil";
    assert.equal(namedPriceEdit(history([entry,entry]),args,2,words),"edit_target_unclear");
    assert.equal(namedPriceEdit(history([entry]),args,2,words),true);
    assert.deepEqual(args.items,[{index:0,price:90000}]);
  }
});
test("el lote aplica el arancel exacto, mantiene la identidad y rechaza campos ajenos, dudas y dobles destinos",()=>{
  const tariff={key:"custom:17",label:"Control",price:40000,unit:"pieza",favorite:true};
  const item={itemId:crypto.randomUUID(),label:"Consulta",amount:50000,phase:"A",teeth:[12]};
  const plan={title:"Plan",items:[item],notes:""};
  const patch={index:0,row:{label:"Control",priceInput:"90 mil",phase:"B"}};
  const run=(...changes)=>applyBudgetEdits(plan,{changes},[tariff]);
  const res=run(patch);
  assert.equal(res.ok,true,JSON.stringify(res));assert.equal(res.items[0].customTariffId,17);
  assert.equal(res.items[0].amount,90000);assert.equal(res.items[0].itemId,item.itemId);
  assert.equal(item.amount,50000);assert.equal(tariff.price,40000);
  assert.equal(run(patch,patch).changed,false);
  for(const row of [{label:"Desconocida"},{tariffKey:"custom:18"},{useTariffPrice:true},{itemId:"otra"},{status:"ok"},{priceInput:"90 mil",unitPrice:1},{teeth:[12],zone:"perm:arc-sup"},{}])
    assert.equal(run({index:0,row}).changed,false);
  assert.deepEqual(batchPrices({operation:"batch",changes:[patch,{index:1,row:{unitPrice:50000}}]}),["90 mil",50000]);
  assert.equal(voiceQuestion("edit_budget_draft",{operation:"batch",changes:[{index:0,row:{label:"Implante"}}]},"implante",[],true)?.blocked,true);
});
test("diagnóstico de cambios de precio solo con señales técnicas",()=>{
  const points=[],step=(stage,code)=>points.push({stage,code});
  voiceContext("edit_budget_draft",{priceProvided:true},step);
  voiceOutcome("edit_budget_draft",{reason:"price_conflict",needsClarification:true},points,step);
  voiceOutcome("edit_budget_draft",{priceVerified:true},points,step);
  assert.deepEqual(points.map(p=>p.stage),["budget_value_input","budget_price","budget_value_checked"]);
});
test("el arancel ya agregó una fila y la vista cambió automáticamente a la misma ficha",()=>{
  const start={...first,screen:undefined},handoff={...next,scope:first.scope+1};
  const presented={ok:true,patientId:1,draftId:"d",revision:"2",targetsByInput:[[3]],added:1};
  const prior=pendingDictation(order,presented,text,start);
  const target={patientId:1,draftId:"d",revision:"2"};
  const args={...price,...target,target:"en_curso"};
  assert.equal(continuedDictation(prior,args,"Por favor",handoff),text);
  assert.deepEqual(args.items,[{index:3,price:"90 mil"}]);
  assert.ok(args.priceReview);
  const edit={...target,operation:"update",index:3,row:{unitPrice:90000}};
  for(const patch of [{index:2},{revision:"5"},{draftId:"e"},{row:{unitPrice:90000,phase:"otra"}},{row:{unitPrice:91000}}])
    assert.equal(continuedDictation(prior,{...edit,...patch},"por favor",handoff),undefined);
  for(const patch of [{screen:2},{scope:5},{turn:9}])
    assert.equal(continuedDictation(prior,{...edit},"por favor",{...handoff,...patch}),undefined);
  assert.equal(continuedDictation(prior,edit,"Por favor",handoff),text);
  assert.equal(pendingDictation(order,{...presented,targetsByInput:[[2,3]]},text,start),undefined);
});
test("el precio expresamente vinculado a una fila no se permuta ni se extiende a otra",()=>{
  const names=["Control","Consulta"];
  const mismatch=(a,b,text)=>contradictsNamedPrice({operation:"batch",changes:[
    {index:0,row:{unitPrice:a}},{index:1,row:{priceInput:b}}]},names,text);
  const phrase="Corrige control a noventa mil y consulta a treinta y cinco mil";
  assert.equal(mismatch(90000,"35 mil",phrase),false);
  assert.equal(mismatch(35000,"90 mil",phrase),true);
  assert.equal(mismatch(90000,"90 mil","Cambia solo el control a noventa mil y la consulta a la etapa dos"),true);
});

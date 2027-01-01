import test from "node:test";
import assert from "node:assert/strict";
import { applyOneStep, matchTariff, similarTariffs } from "../lib/budget-one-step.ts";
import { PRESTACIONES, prestacionLabel } from "../lib/prestaciones-catalog.ts";
import { effectiveTariffUnit } from "../lib/arancel-smart.ts";
import { budgetPriceAnswerForDraft, budgetPriceReplyRequiresSave, explicitBudgetPriceAnswer, runBudgetSave } from "../lib/niza-budget-save.ts";
import { crownVariantMismatch } from "../lib/niza-budget-fidelity.ts";

const tariffs=PRESTACIONES.map(p=>({key:"catalog:"+p.code,label:prestacionLabel(p.name),original:p.name,group:p.group,price:p.code==="5007024"?123456:null,unit:effectiveTariffUnit(p.name),favorite:p.code==="5007024"}));
const personal={key:"custom:91",label:"Corona fija unitaria sobre diente natural",original:"Corona fija unitaria sobre diente natural",group:"Rehabilitación",price:340000,unit:"pieza",favorite:false};
const apply=(treatment,arancel=tariffs,price)=>applyOneStep([],[{treatment,where:"1.1",...(price?{price}:{})}],{tariffs:arancel,numbering:"fdi"});

test("PFU natural o genérica nunca se convierte en sustitución, implante, retiro o provisoria",()=>{
  for(const order of ["Prótesis fija unitaria","Prótesis fija unitaria sobre diente natural","Corona fija unitaria sobre diente natural"]){
    const result=apply(order);
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].label,order);
    assert.equal(result.items[0].code,undefined);
    assert.equal(result.items[0].amount,0);
    assert.ok(similarTariffs(order,tariffs).every(t=>!/sustituci[oó]n|implante|retiro|provisori|maryland/i.test(t.label)));
  }
  assert.equal(matchTariff("Prótesis fija unitaria de sustitución",11,0,tariffs)?.key,"catalog:5007024","si la solicita explícitamente, sigue disponible");
});

test("sinónimos fieles usan la prestación personal exacta, sin inventar material ni valor",()=>{
  const order="Prótesis fija unitaria sobre diente natural";
  const items=apply(order,[...tariffs,personal]).items;
  assert.equal(items[0].customTariffId,91);assert.equal(items[0].amount,340000);
  assert.equal(matchTariff(order,11,0,[personal,{...personal,key:"custom:92",price:500000}]),null,"no elegir por favorito o precio entre dos nombres equivalentes");
  const explicitPrice=apply(order,tariffs,"350 mil").items[0];
  assert.equal(explicitPrice.label,order);assert.equal(explicitPrice.amount,350000);assert.equal(explicitPrice.code,undefined);
  assert.equal(apply("Corona de zirconio",tariffs,"350 mil").items[0].label,"Corona de zirconio");
});

test("una variante inventada por el modelo no llega al compositor, incluso si solo llegó parte del dictado",()=>{
  const item={treatment:"Prótesis fija unitaria de sustitución",where:"1.1"};
  assert.equal(crownVariantMismatch("Una corona fija unitaria sobre diente natural",[item]),true);
  assert.equal(crownVariantMismatch("Prótesis fija unitaria",[item]),true);
  assert.equal(crownVariantMismatch("Prótesis fija unitaria de sustitución",[item]),false);
  assert.equal(crownVariantMismatch("Sí, esa",[item]),false);
  assert.equal(crownVariantMismatch("La corona cuesta 300 mil",[{...item,index:0,price:"300 mil"}]),false);
  assert.equal(crownVariantMismatch("Una corona sobre diente natural, no de sustitución",[item]),true);
  assert.equal(crownVariantMismatch("Corona no de sustitución sobre diente natural",[{treatment:"Corona unitaria"}]),true);
  assert.equal(crownVariantMismatch("Una corona de zirconio sobre diente natural",[{treatment:"Corona metal cerámica sobre diente natural"}]),true);
  assert.equal(crownVariantMismatch("Una corona sobre implante",[{treatment:"Corona sobre diente natural"}]),true);
  assert.equal(crownVariantMismatch("Una corona sobre diente natural",[{treatment:"Corona"}]),true);
  assert.equal(crownVariantMismatch("Solo una corona sobre diente natural",[{treatment:"Corona sobre diente natural"},{treatment:"Exodoncia"}]),true);
  assert.equal(crownVariantMismatch("Una corona de zirconio sobre diente natural en 1.1 y una corona sobre implante en 2.1",[{treatment:"Corona sobre implante",where:"1.1"}]),true);
  assert.equal(crownVariantMismatch("Una corona de zirconio sobre diente natural en 1.1 y una corona sobre implante en 2.1",[{treatment:"Corona de circonio sobre diente natural",where:"1.1"},{treatment:"Corona sobre implante",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch("Una corona de zirconio en 1.1 y un implante en 2.1",[{treatment:"Corona de zirconio",where:"1.1"},{treatment:"Implante",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch("Una corona de zirconio y un control",[{treatment:"Corona de zirconio"},{treatment:"Control"}]),false);
  assert.equal(crownVariantMismatch("Hazle un presupuesto a la ficha de prueba 1: corona de zirconio en la 3.6 y exodoncia de la 4.8, y guárdalo",[{treatment:"Corona de zirconio",where:"3.6"},{treatment:"Exodoncia simple",where:"4.8"}]),false);
  assert.equal(crownVariantMismatch("Corona natural y un implante en otra pieza",[{treatment:"Corona sobre implante"}]),true);
});

test("una espera de precio ofrece una decisión ligada al borrador y revisión; el sí confirmado guarda una sola vez",async()=>{
  const read={ok:true,patientId:1,draftId:"ficticio",revision:"7"};
  const writes=[];const offers=[];
  const handler=async(name,args)=>{
    if(name==="get_budget_draft")return read;
    writes.push(args);
    return args.allowUndefinedValues===true?{ok:true,saved:true,verified:true,budgetId:200}:{ok:false,saved:false,needsPriceDecision:true,draftId:read.draftId,revision:read.revision};
  };
  const base={supplied:{},activePatient:1,handler,current:()=>true,confirmed:false,text:()=>"Guárdalo",offerConfirmation:args=>{offers.push(args);return {needsVoiceConfirmation:true,confirmationId:"ficticio",arguments:args};}};
  const waiting=await runBudgetSave(base);
  assert.equal(waiting.saved,false);assert.equal(waiting.needsVoiceConfirmation,true);
  assert.equal(writes.length,1);assert.equal(writes[0].allowUndefinedValues,undefined);
  assert.deepEqual(offers,[{patientId:1,draftId:"ficticio",revision:"7",allowUndefinedValues:true}]);
  const result=await runBudgetSave({...base,text:()=>"Sí",confirmed:true,supplied:waiting.arguments});
  assert.equal(result.verified,true);assert.equal(writes.length,2);assert.equal(writes[1].allowUndefinedValues,true);
  const denied=await runBudgetSave({...base,text:()=>"No",confirmed:true,supplied:waiting.arguments});
  assert.equal(denied.saved,false);assert.equal(writes.length,2);
});

test("un turno nuevo, ruido o una observación no autoriza valores sin definir; la respuesta literal sí",()=>{
  const pending={draftId:"ficticio",revision:"7",turn:3};
  for(const text of ["", "Es una corona", "Tiene prestaciones sin precio", "No las dejes sin precio", "¿Sin precio?", "Sí"]){
    assert.equal(budgetPriceAnswerForDraft(text,pending,"ficticio","7",4),false,text);
  }
  for(const text of ["Déjalos por definir", "Sin precio por ahora", "Sí, déjalas sin valor"]){
    assert.equal(explicitBudgetPriceAnswer(text),true,text);
    assert.equal(budgetPriceAnswerForDraft(text,pending,"ficticio","7",4),true,text);
    assert.equal(budgetPriceAnswerForDraft(text,pending,"otro","7",4),false);
    assert.equal(budgetPriceAnswerForDraft(text,pending,"ficticio","8",4),false);
    assert.equal(budgetPriceAnswerForDraft(text,pending,"ficticio","7",3),false);
    assert.equal(budgetPriceReplyRequiresSave(text,pending,4),true);
    assert.equal(budgetPriceReplyRequiresSave(text,pending,3),false);
  }
  assert.equal(budgetPriceReplyRequiresSave("Sí",pending,4),true,"solo guardado exacto, nunca una composición nueva");
  assert.equal(budgetPriceReplyRequiresSave("Sí",pending,5),false,"un sí tras otra orden no reabre el ticket");
  assert.equal(budgetPriceReplyRequiresSave("Guárdalo sin precio",pending,5),false,"una autorización referencial posterior no recupera un borrador anterior");
  assert.equal(budgetPriceReplyRequiresSave("Déjalo por definir y guárdalo",pending,4),true,"la detección no depende de un ID que el modelo puede omitir o inventar");
  assert.equal(budgetPriceReplyRequiresSave("Agrega otra corona",pending,4),false);
  assert.equal(explicitBudgetPriceAnswer("Déjalo por definir y guárdalo"),true);
  assert.equal(explicitBudgetPriceAnswer("No lo dejes por definir y guárdalo"),false);
});

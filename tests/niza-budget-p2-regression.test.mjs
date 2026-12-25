import test from "node:test";
import assert from "node:assert/strict";
import { crownVariantMismatch } from "../lib/niza-budget-fidelity.ts";
import { budgetPriceReplyRequiresSave, budgetPriceAnswerTurn, budgetPriceConfirmation, budgetPriceFinalAuthorized, budgetPriceFinalAfterOffer, budgetPriceDecisionUncorrelated, budgetPriceAfterUncorrelated, isExactPendingPriceConfirmation, takeBudgetPriceConfirmation, runBudgetSave } from "../lib/niza-budget-save.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { isNewFinalTranscript, onDone, onNoise, onSpeechStarted } from "../lib/live-transcript-turn.ts";

test("prestaciones separadas no transfieren calificadores a la corona",()=>{
  const text="Una corona de zirconio en 1.1 y retiro de perno en 2.1";
  const items=[{treatment:"Corona de zirconio",where:"1.1"},{treatment:"Retiro de perno",where:"2.1"}];
  assert.equal(crownVariantMismatch(text,items),false);
  assert.equal(crownVariantMismatch(text,[items[0],{...items[1],where:"4.8"}]),true);
  assert.equal(crownVariantMismatch(text,[...items,{...items[1],where:"4.8"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where:"2.1 y 4.8"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where:"2.1 a 2.3"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where:"2.1 y 48"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where:"2.1 y cuarenta y ocho"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where:"2.1",quantity:3}]),true);
  for(const where of ["2.1 y boca completa","2.1 y arcada inferior"])
    assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno",where}]),true);
  for(const where of ["4.8","2.1 y boca completa"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno",[items[0],{treatment:"Retiro de perno",where}]),true);
  assert.equal(crownVariantMismatch(text,[{...items[0],treatment:"Retiro de corona de zirconio"},items[1]]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Retiro de perno de fibra",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1"},{treatment:"Remoción de perno",where:"4.8"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1 y 4.8"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1 y 48"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1 y cuarenta y ocho"}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1",quantity:3}]),true);
  assert.equal(crownVariantMismatch(text,[items[0],{treatment:"Remoción de perno",where:"2.1 y boca completa"}]),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en pieza 1.1 y retiro de perno en pieza 2.1",[items[0],{treatment:"Remoción de perno",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1, retiro de perno en 2.1",[items[0],{treatment:"Remoción de perno",where:"2.1"}]),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y provisoria en 2.1",[items[0],{treatment:"Limpieza",where:"2.1"}]),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y provisoria para la 2.1",[items[0],{treatment:"Limpieza para adulto",where:"2.1"}]),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y provisoria dental en 2.1",[items[0],{treatment:"Limpieza dental",where:"2.1"}]),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y provisoria acrílica en 2.1",[items[0],{treatment:"Férula acrílica",where:"2.1"}]),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de poste en 2.1",[items[0],{treatment:"Remoción de perno",where:"2.1"}]),true);
  for(const treatment of ["Provisoria","Sustitución","Provisoria acrílica"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y "+treatment+" en 2.1",[items[0],{treatment,where:"2.1"}]),true);
  for(const treatment of ["Libre de metal","Sobre implante"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y "+treatment+" en 2.1",[items[0],{treatment,where:"2.1"}]),true);
  for(const treatment of ["Provisoria fija","Sustitución total","Sobre implante temporal","Libre de metal total"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y "+treatment+" en 2.1",[items[0],{treatment,where:"2.1"}]),true);
  for(const treatment of ["Retiro de sutura","Retiro de tornillo","Reparación de prótesis","Recementación de puente"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y "+treatment+" en 2.1",[items[0],{treatment,where:"2.1"}]),false);
});

test("respeta numeración configurada y listas completas de piezas",()=>{
  const crown={treatment:"Corona de zirconio",where:"1.1"};
  const cleaning={treatment:"Limpieza profunda",where:"pieza 12"};
  for(const numbering of ["fdi","chile"]){
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y limpieza profunda en pieza 12",[crown,cleaning],numbering),false,numbering);
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y limpieza profunda en pieza 12",[crown,{...cleaning,where:"pieza 13"}],numbering),true,numbering);
  }
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y limpieza profunda en 2.1 y 2.2",[crown,{...cleaning,where:"2.1 y 2.2"}],"fdi"),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y limpieza profunda en 2.1 y 2.2",[crown,{...cleaning,where:"2.1 y 2.2 y 2.3"}],"fdi"),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en pieza 48",[crown,{treatment:"Remoción de perno",where:"pieza 48"}],"chile"),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 1.1",[crown,{treatment:"Remoción de perno",where:"1.1"}],"fdi"),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en dos punto uno",[crown,{treatment:"Retiro de perno",where:"2.1"}],"fdi"),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 2.1 y cuatro punto ocho",[crown,{treatment:"Retiro de perno",where:"2.1 y 4.8"}],"fdi"),false);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 2.1 con 48 minutos",[crown,{treatment:"Retiro de perno",where:"2.1 y 4.8"}],"fdi"),true);
  for(const unit of ["dólares","semanas","ncm"])
    assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 2.1 por 48 "+unit,[crown,{treatment:"Retiro de perno",where:"2.1 y 4.8"}],"fdi"),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 2.1 y $48",[crown,{treatment:"Retiro de perno",where:"2.1 y 4.8"}],"fdi"),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en 2.1, no tres retiros",[crown,{treatment:"Retiro de perno",where:"2.1",quantity:3}],"fdi"),true);
  assert.equal(crownVariantMismatch("Corona de zirconio en 1.1 y retiro de perno en pieza 12",[crown,{treatment:"Retiro de perno",where:"1.2"}],null),true);
});

test("el token de precios espera la transcripción final y solo se consume una vez",()=>{
  const pending={patientId:7,draftId:"ficticio",revision:"7",turn:3};
  const args={patientId:7,draftId:"ficticio",revision:"7",allowUndefinedValues:true};
  const ticket={id:"ticket-ficticio"};
  assert.equal(isExactPendingPriceConfirmation({...args,confirmationId:ticket.id},ticket,pending),true);
  for(const change of [{confirmationId:"falso"},{patientId:8},{draftId:"otro"},{revision:"8"},{allowUndefinedValues:false}])
    assert.equal(isExactPendingPriceConfirmation({...args,confirmationId:ticket.id,...change},ticket,pending),false);
  assert.equal(isExactPendingPriceConfirmation({...args,confirmationId:"falso"},null,null),false);
  const question=askVoiceConfirmation("save_budget_draft",args,"¿Confirmas guardar con valores por definir?");
  const call={...args,confirmationId:question.confirmationId};
  const consume=(text,final)=>takeBudgetPriceConfirmation(text,final,pending,args,4,true,()=>takeVoiceConfirmation("save_budget_draft",call));
  assert.equal(consume("",false),false);
  assert.equal(consume("No, no guardes",true),false);
  assert.equal(consume("Sí, guárdalo",true),true);
  assert.equal(consume("Sí, guárdalo",true),false);
});

test("ruido y finales repetidos no convierten un sí anterior en respuesta nueva",()=>{
  let state=onDone({turn:2,final:false,text:"",fresh:false},"Sí");
  assert.equal(isNewFinalTranscript(state,"Sí"),false);
  state=onNoise(onSpeechStarted(state));
  assert.equal(state.text,"Sí");
  assert.equal(isNewFinalTranscript(state,""),false);
  assert.equal(isNewFinalTranscript(state,"Sí"),false);
  assert.equal(isNewFinalTranscript(onSpeechStarted(state),"Sí"),true);
  assert.equal(budgetPriceFinalAuthorized("Sí",false,false,null,null),false);
  assert.equal(budgetPriceFinalAuthorized("Sí",true,false,null,null),false);
  assert.equal(budgetPriceFinalAuthorized("Sí",true,false,"previo","previo"),false);
  assert.equal(budgetPriceFinalAuthorized("Sí",true,false,"previo","nuevo"),true);
  assert.equal(budgetPriceFinalAuthorized("Guárdalo sin precio",true,false,null,null),false);
  assert.equal(budgetPriceFinalAuthorized("Déjalos por definir",true,false,"previo","previo"),false);
  assert.equal(budgetPriceFinalAuthorized("Sí",true,true,null,null),true);
  const ticket={turn:2,speech:2,finalSeq:1};
  assert.equal(budgetPriceFinalAfterOffer(ticket,2,3,2,false),false);
  // Un ruido posterior no cambia la generación del audio que comenzó antes.
  assert.equal(budgetPriceFinalAfterOffer(ticket,2,4,2,false),false);
  assert.equal(budgetPriceFinalAfterOffer(ticket,2,4,null,false),false);
  assert.equal(budgetPriceFinalAfterOffer(ticket,2,3,3,false),true);
  assert.equal(budgetPriceFinalAfterOffer(ticket,2,3,2,true),true);
  for(const text of ["Sí","Guárdalo sin precio","Déjalos por definir"])
    assert.equal(budgetPriceDecisionUncorrelated(text,{draftId:"ficticio"},false),true);
  assert.equal(budgetPriceDecisionUncorrelated("Guárdalo sin precio",null,false),false);
  assert.equal(budgetPriceDecisionUncorrelated("Guárdalo sin precio",{draftId:"ficticio"},true),false);
});

test("la confirmación conserva paciente, borrador, revisión y token aprobado",async()=>{
  const pending={patientId:7,draftId:"ficticio",revision:"7",turn:3};
  const args={patientId:7,draftId:"ficticio",revision:"7",allowUndefinedValues:true};
  assert.equal(budgetPriceConfirmation("Sí, guárdalo",pending,args,4,true),true);
  for(const changed of [{patientId:8},{draftId:"otro"},{revision:"8"}])
    assert.equal(budgetPriceConfirmation("Sí, guárdalo",pending,{...args,...changed},4,true),false);
  assert.equal(budgetPriceConfirmation("Sí, guárdalo",pending,args,4,false),false);
  assert.equal(budgetPriceConfirmation("No, no guardes",pending,args,4,true),false);
  assert.equal(budgetPriceConfirmation("Sí, guárdalo",pending,args,5,true),false);
  const redirected={...pending,redirectTurn:4};
  assert.equal(budgetPriceConfirmation("Sí, guárdalo",redirected,args,4,true),true);
  assert.equal(budgetPriceConfirmation("Sí",redirected,args,5,true),true);
  assert.equal(budgetPriceConfirmation("Sí",redirected,args,6,true),false);
  const afterBlocked=budgetPriceAfterUncorrelated(pending,4);
  assert.equal(budgetPriceAfterUncorrelated(pending,4,false),pending);
  assert.equal(budgetPriceConfirmation("Sí",afterBlocked,args,5,true),true);
  assert.equal(budgetPriceConfirmation("Sí",afterBlocked,{...args,patientId:8},5,true),false);
  assert.equal(budgetPriceAnswerTurn(pending,3,true),4);
  assert.equal(budgetPriceAnswerTurn(pending,3,false),3);
  assert.equal(budgetPriceConfirmation("Sí, guárdalo",pending,args,budgetPriceAnswerTurn(pending,3,true),true),true);
  let writes=0;
  const handler=async(name,input)=>name==="get_budget_draft"
    ?{ok:true,patientId:7,draftId:"ficticio",revision:"7"}
    :(writes++,{ok:true,saved:true,verified:true,budgetId:123});
  const result=await runBudgetSave({text:()=>"Sí, guárdalo",supplied:args,activePatient:7,handler,current:()=>true,
    confirmed:budgetPriceConfirmation("Sí, guárdalo",pending,args,4,true),offerConfirmation:()=>{throw Error("confirmación duplicada");}});
  assert.equal(result.verified,true);assert.equal(writes,1);
  const stale=await runBudgetSave({text:()=>"Sí, guárdalo",supplied:{...args,revision:"8"},activePatient:7,handler,current:()=>true,confirmed:true,offerConfirmation:()=>({})});
  assert.equal(stale.saved,false);assert.equal(stale.reason,"stale_revision");assert.equal(writes,1);
});

test("una orden de guardar confirma la pregunta de precio solo en el turno siguiente",()=>{
  const pending={draftId:"ficticio",revision:"7",turn:3};
  for(const text of ["Sí, guárdalo","Sí, guarda el presupuesto"]) {
    assert.equal(budgetPriceReplyRequiresSave(text,pending,4),true,text);
    assert.equal(budgetPriceReplyRequiresSave(text,pending,5),false,text);
  }
  for(const text of ["No, guárdalo después","¿Guardo el presupuesto?","si guarda el presupuesto, avísame"])
    assert.equal(budgetPriceReplyRequiresSave(text,pending,4),false,text);
});

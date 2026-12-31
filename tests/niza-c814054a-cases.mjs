import {applyOneStep} from "../lib/budget-one-step.ts";
import {pendingRow,reviewedPrices,rememberBudget,composeWithRevision} from "../lib/niza-budget-revision.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";

// Secuencia técnica anonimizada. El importe es de prueba, no una transcripción.
export async function checkPrice(){
  const items=[{label:"Plan",amount:0,unitPrice:0,quantity:1,phase:"Fase 1"}];
  const reference={patientId:7,draftId:"fixture",revision:"3",target:"en_curso"};
  const history=rememberBudget([],{...reference,items,ok:true,status:"draft"},1);
  const order={...reference,items:[{price:"25000"}]};
  if(pendingRow(history,{...order,patientId:8},1)||pendingRow(history,{...order,revision:"2"},1)||!pendingRow(history,order,1))throw Error("Vinculación incorrecta");
  const offer={treatment:"Plan",price:"25000"};
  const proposed=new Set([offer]);
  const named={...reference,items:[offer]};
  const located=rememberBudget([],{...reference,items:[{...items[0],teeth:[11]}],ok:true,status:"draft"},1);
  if(!pendingRow(located,named,1)||named.items[0].index!==0||named.items[0].treatment)throw Error("Duplicó una fila ubicada");
  const multiple=rememberBudget([],{...reference,items:[...items,...items],ok:true,status:"draft"},1);
  if(pendingRow(multiple,{...reference,items:[offer]},1)!=="ambiguous")throw Error("Fila ambigua");
  if(reviewedPrices([offer],proposed,{targetsByInput:[[]]}))throw Error("Oferta sin fila");
  const rows=reviewedPrices([offer],proposed,{targetsByInput:[[0]]});
  if(JSON.stringify(rows)!==JSON.stringify(order.items))throw Error("Repitió la prestación");
  const reply=new ReviewReply();
  reply.offered("v",1,"¿Aplico el valor que interpreté al borrador?","make_budget");
  reply.hear(2,"Sí, dale");
  if(!reply.scopedAgreement("v"))throw Error("Se perdió la afirmación");
  reply.hear(2,"Sí, aplica ese valor");
  if(!reply.scopedAgreement("v")||reply.scopedAgreement("otra"))throw Error("Respuesta desvinculada");
  reply.hear(2,"No, mejor otro valor");
  if(reply.scopedAgreement("v"))throw Error("Corrección ignorada");
  const ctx={tariffs:[]};
  const result=applyOneStep(items,rows,ctx);
  const again=applyOneStep(result.items,rows,ctx);
  if(result.items[0].amount!==25000||again.added||again.updated||again.items.length!==1)throw Error("Precio o repetición");
  let calls=0;
  await composeWithRevision(history,order,1,()=>true,async()=>{
    calls++;
    return {ok:false,uncertain:true,changed:false,conflict:true,reason:"stale_revision",...reference,revision:"4",items,status:"draft"};
  });
  if(calls!==1)throw Error("Repitió una escritura incierta");
}

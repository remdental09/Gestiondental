import { budgetItemTotal, decodeBudgetData, validIsoDate } from "./budget-plans.ts";
import { countsForPatientFinance, financeSummary } from "./budget-finance.ts";
import { chileDay } from "./chile-day.ts";

export type FinanceInput = {
  budgets: {id:number; patient_id:number; items:string; status:string; author_id:string|null; author_name:string|null}[];
  patients: {id:number; name:string}[];
  payments: {id:number; patient_id:number; budget_id:number|null; amount:number; method:string; paid_on:string}[];
  movements: {id:number; kind:string; amount:number; reason:string; created_at:string; voided_at:string|null}[];
  closures: {id:number; closed_at:string; expected_cash:number|null; counted_cash:number|null}[];
  events: {id:number; actor_id:string; actor_email:string; actor_role:string; kind:string; ref:string; at:string}[];
  paymentAudit?: {id:number;payment_id:number;patient_id:number;budget_id:number|null;action:string;before_amount:number|null;after_amount:number|null;before_method:string|null;after_method:string|null;before_day:string|null;after_day:string|null;at:string}[];
  adjustments: {id:string; payment_id:number; actor_id:string; action:string; reason:string; before_json:string; after_json:string; created_at:string}[];
};
export const financeRange = (from:string, to:string) => validIsoDate(from) && validIsoDate(to) && from<=to && Date.parse(to)-Date.parse(from)<=366*86400000;
const total=(values:number[])=>{const value=values.reduce((s,n)=>s+n,0);if(!Number.isSafeInteger(value))throw Error("Monto fuera de rango");return value;};
const money=(n:number)=>{if(!Number.isSafeInteger(n)||n<0)throw Error("Monto inválido");return n;};
type FinancePoint={day:string;produced:number;collected:number};
type PatientMetrics={patientId:number;name:string;owed:number;advance:number;produced:number;collected:number;timeline:FinancePoint[]};
export function makeFinanceReport(input:FinanceInput, from:string, to:string, personalId?:string) {
  if(!financeRange(from,to))throw Error("Período inválido");
  const inside=(day:string)=>day>=from&&day<=to;
  const budgets=input.budgets.filter(b=>!personalId||b.author_id===personalId);
  const byId=new Map(budgets.map(b=>[b.id,b]));
  const payments=input.payments.filter(p=>!personalId||p.budget_id!==null&&byId.get(p.budget_id)?.patient_id===p.patient_id);
  const period=payments.filter(p=>inside(p.paid_on));
  const people=new Map(input.patients.map(p=>[p.id,p.name]));
  const byPatient=new Map<number,{patientId:number;name:string;owed:number;advance:number}>();
  const patientMetrics=new Map<number,PatientMetrics>();
  const patientPoints=new Map<number,Map<string,FinancePoint>>();
  const span=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  const granularity=span>90?"month":span>14?"week":"day";
  const bin=(day:string)=>granularity==="month"?day.slice(0,7)+"-01":granularity==="week"?new Date(Date.parse(from)+Math.floor((Date.parse(day)-Date.parse(from))/(7*86400000))*7*86400000).toISOString().slice(0,10):day;
  const timeline=new Map<string,FinancePoint>();
  for(let ms=Date.parse(from);ms<=Date.parse(to);ms+=86400000){
    const day=bin(new Date(ms).toISOString().slice(0,10));if(!timeline.has(day))timeline.set(day,{day,produced:0,collected:0});
  }
  const metric=(id:number)=>{
    if(!patientMetrics.has(id))patientMetrics.set(id,{patientId:id,name:people.get(id)||"Ficha no encontrada",owed:0,advance:0,produced:0,collected:0,timeline:[]});
    return patientMetrics.get(id)!;
  };
  const addPoint=(id:number,date:string,key:"produced"|"collected",amount:number)=>{
    const day=bin(date),m=metric(id);m[key]=total([m[key],amount]);
    if(!patientPoints.has(id))patientPoints.set(id,new Map());
    const points=patientPoints.get(id)!;
    if(!points.has(day))points.set(day,{day,produced:0,collected:0});
    const point=points.get(day)!,group=timeline.get(day)!;
    point[key]=total([point[key],amount]);group[key]=total([group[key],amount]);
  };
  const authors=new Map<string,{id:string;name:string;produced:number;collected:number}>();
  const author=(id:string|null,name:string|null)=>{const key=id||"";if(!authors.has(key))authors.set(key,{id:key,name:name||"Sin autor identificado",produced:0,collected:0});return authors.get(key)!;};
  const alerts:{kind:string;ref:string;detail:string;amount?:number}[]=[];
  const paidBy=new Map<number,number>();
  for(const p of payments){
    money(p.amount);
    if(p.budget_id!==null&&byId.get(p.budget_id)?.patient_id===p.patient_id)paidBy.set(p.budget_id,total([paidBy.get(p.budget_id)||0,p.amount]));
  }
  let undefinedValues=0; const serviceTotals=new Map<string,number>();
  for(const b of budgets){
    const data=decodeBudgetData(b.items);
    if(!countsForPatientFinance({...data,status:b.status}))continue;
    const balance=financeSummary(data.items,paidBy.get(b.id)||0);
    if(balance.hasUndefinedValue){undefinedValues++;alerts.push({kind:"valor_pendiente",ref:String(b.id),detail:"Plan con prestaciones sin precio definido"});}
    const patient=byPatient.get(b.patient_id)||{patientId:b.patient_id,name:people.get(b.patient_id)||"Ficha no encontrada",owed:0,advance:0};
    patient.owed=total([patient.owed,balance.toCollect]);patient.advance=total([patient.advance,balance.advance]);byPatient.set(b.patient_id,patient);
    const m=metric(b.patient_id);m.owed=patient.owed;m.advance=patient.advance;
    for(const item of data.items.filter(item=>item.doneOn&&inside(item.doneOn))){
      const value=money(budgetItemTotal(item)), group=author(b.author_id,b.author_name);
      addPoint(b.patient_id,item.doneOn!,"produced",value);group.produced=total([group.produced,value]);serviceTotals.set(item.label,total([serviceTotals.get(item.label)||0,value]));
    }
  }
  const methodTotals=new Map<string,number>(); const candidates=new Map<string,number>();
  for(const p of period){
    addPoint(p.patient_id,p.paid_on,"collected",p.amount);
    methodTotals.set(p.method,total([methodTotals.get(p.method)||0,p.amount]));
    const budget=p.budget_id===null?undefined:byId.get(p.budget_id);
    const linked=budget?.patient_id===p.patient_id?budget:undefined;
    const group=author(linked?.author_id||null,linked?.author_name||null);group.collected=total([group.collected,p.amount]);
    if(!linked)alerts.push({kind:"pago_sin_plan",ref:String(p.id),detail:"Pago sin plan asociado verificable",amount:p.amount});
    const key=JSON.stringify([p.patient_id,p.paid_on,p.amount,p.method]);
    if(candidates.has(key))alerts.push({kind:"posible_duplicado",ref:String(p.id),detail:"Coincide paciente, día, monto y medio con pago "+candidates.get(key),amount:p.amount});
    else candidates.set(key,p.id);
  }
  const moves=personalId?[]:input.movements.filter(m=>inside(chileDay(m.created_at)));
  const closed=personalId?[]:input.closures.filter(s=>inside(chileDay(s.closed_at)));
  const active=moves.filter(m=>!m.voided_at);
  for(const s of closed)if(s.counted_cash!==null&&s.expected_cash!==null&&s.counted_cash!==s.expected_cash)
    alerts.push({kind:"diferencia_caja",ref:String(s.id),detail:"Efectivo contado menos efectivo esperado",amount:s.counted_cash-s.expected_cash});
  const groups=[...authors.values()].sort((a,b)=>b.collected-a.collected);
  const debtorRows=[...byPatient.values()].filter(p=>p.owed>0).sort((a,b)=>b.owed-a.owed);
  const collected=total(period.map(p=>p.amount)), expenses=personalId?null:total(active.filter(m=>m.kind==="gasto").map(m=>money(m.amount)));
  const cashIn=personalId?null:total(active.filter(m=>m.kind==="ingreso").map(m=>money(m.amount)));
  const events=input.events.filter(e=>inside(chileDay(e.at))&&(!personalId||e.actor_id===personalId)).map(({actor_id,...e})=>e);
  const paymentIds=new Set(payments.map(p=>p.id));
  // El pago anulado ya no existe: quien lo anuló igual ve su propia anulación.
  const adjustments=input.adjustments.filter(a=>inside(chileDay(a.created_at))&&(!personalId||a.actor_id===personalId&&(a.action==="void"||paymentIds.has(a.payment_id)))).map(a=>{
    const before=JSON.parse(a.before_json).payment,after=JSON.parse(a.after_json).payment;
    const fields=(p:{amount?:number;method?:string;paidOn?:string}|null|undefined)=>p?{amount:p.amount,method:p.method,paidOn:p.paidOn}:null;
    return {id:a.id,paymentId:a.payment_id,actorId:a.actor_id,action:a.action,reason:a.reason,before:fields(before),after:fields(after),at:a.created_at};
  });
  const paymentAudit=personalId?[]:(input.paymentAudit??[]).filter(a=>inside(chileDay(a.at)));
  for(const m of patientMetrics.values())m.timeline=[...(patientPoints.get(m.patientId)?.values()??[])].sort((a,b)=>a.day.localeCompare(b.day));
  return {granularity,timeline:[...timeline.values()],patients:[...patientMetrics.values()].sort((a,b)=>b.owed-a.owed||b.collected-a.collected||a.patientId-b.patientId),currency:"CLP",from,to,scope:personalId?"own":"clinic",snapshotAt:new Date().toISOString(),summary:{
    produced:total(groups.map(g=>g.produced)),collected,expenses,cashIn,netRecorded:expenses===null?null:collected-expenses,
    totalOwed:total(debtorRows.map(p=>p.owed)),debtorCount:debtorRows.length,advance:total([...byPatient.values()].map(p=>p.advance)),undefinedValues,
    paymentsCount:period.length,alertsCount:alerts.length,eventsCount:events.length,adjustmentsCount:adjustments.length},
    debtors:debtorRows,authors:groups,services:[...serviceTotals].map(([name,amount])=>({name,amount})).sort((a,b)=>b.amount-a.amount),methods:[...methodTotals].map(([name,amount])=>({name,amount})),
    payments:period.map(p=>({id:p.id,patientId:p.patient_id,name:people.get(p.patient_id)||"Ficha no encontrada",amount:p.amount,method:p.method,day:p.paid_on})),
    movements:moves,closures:closed,events,adjustments,paymentAudit,alerts};
}
export type FinanceReport=ReturnType<typeof makeFinanceReport>;

/** Propuestas conservadoras, nunca contabiliza ni marca un abono. Una coincidencia monto/día única en ambos sentidos es candidata, no confirmación bancaria. */
export function reconcileTransfers(payments:FinanceReport["payments"],rows:{day:string;amount:number;reference:string}[]){
  const eligible=payments.filter(p=>p.method==="transferencia");
  const key=(day:string,amount:number)=>day+"|"+amount;
  const bank=new Map<string,number>(),registered=new Map<string,typeof eligible>();
  for(const r of rows){if(!validIsoDate(r.day)||money(r.amount)<=0)throw Error("Fecha o monto inválido");const k=key(r.day,r.amount);bank.set(k,(bank.get(k)||0)+1);}
  for(const p of eligible){const k=key(p.day,p.amount);registered.set(k,[...(registered.get(k)||[]),p]);}
  const matches=rows.map(r=>{const k=key(r.day,r.amount),found=registered.get(k)||[];return {...r,status:found.length===1&&bank.get(k)===1?"candidate":found.length?"ambiguous":"unmatched",paymentId:found.length===1&&bank.get(k)===1?found[0].id:null};});
  const matched=new Set(matches.map(m=>m.paymentId).filter(id=>id!==null));
  return {matches,unmatchedPayments:eligible.filter(p=>!matched.has(p.id)),candidateCount:matched.size};
}

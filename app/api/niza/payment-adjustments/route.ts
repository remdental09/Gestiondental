import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { canAdjustPayments } from "@/lib/role-policy";
import { getDb } from "@/db";
import { budgets, patients, payments, paymentScheduleAllocations, paymentScheduleInstallments, paymentSchedules } from "@/db/schema";
import { decodeBudgetData, budgetTotals } from "@/lib/budget-plans";
import { sanitizeAllocations } from "@/lib/payment-allocation";
import { distributePaymentAcrossPlan } from "@/lib/payment-schedule";
import { PAYMENT_ADJUSTMENT_GUARD, ITEM_ALLOCATION_GUARD, SCHEDULE_ALLOCATION_GUARD } from "@/lib/payment-adjustment-guards";

export const runtime="edge";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const methods=new Set(["efectivo","debito","credito","transferencia","mercadopago","transbank","otro"]);
const validDay=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const digest=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,"0")).join("");
type Stmt={bind(...v:unknown[]):Stmt;run():Promise<unknown>;first<T>():Promise<T|null>};
type Db={prepare(sql:string):Stmt;batch(s:Stmt[]):Promise<unknown[]>};



export async function GET(request:Request){
  const user=await getChatGPTUser();
  if(!user||!canAdjustPayments(spaceRoleOf(user)))return json({error:"Acceso no permitido."},403);
  const patientId=Number(new URL(request.url).searchParams.get("patientId"));
  if(!Number.isSafeInteger(patientId)||patientId<1)return json({error:"Identifica la ficha."},400);
  try{
    const db=getDb(),owner=user.userId;
    const [patient]=await db.select({id:patients.id,name:patients.name,email:patients.email}).from(patients).where(and(eq(patients.id,patientId),eq(patients.ownerId,owner))).limit(1);
    if(!patient)return json({error:"Ficha no encontrada."},404);
    const [plans,paid,schedules]=await Promise.all([
      db.select().from(budgets).where(and(eq(budgets.ownerId,owner),eq(budgets.patientId,patientId))),
      db.select().from(payments).where(and(eq(payments.ownerId,owner),eq(payments.patientId,patientId))),
      db.select().from(paymentSchedules).where(and(eq(paymentSchedules.ownerId,owner),eq(paymentSchedules.patientId,patientId),eq(paymentSchedules.status,"active")))
    ]);
    const installments=await db.select().from(paymentScheduleInstallments).where(and(eq(paymentScheduleInstallments.ownerId,owner),eq(paymentScheduleInstallments.patientId,patientId)));
    return json({patient,payments:paid.map(p=>({id:p.id,budgetId:p.budgetId,amount:p.amount,method:p.method,concept:p.concept,paidOn:p.paidOn})),
      budgets:plans.map(b=>{const data=decodeBudgetData(b.items),total=budgetTotals(data.items).total,received=paid.filter(p=>p.budgetId===b.id).reduce((n,p)=>n+p.amount,0);return {id:b.id,title:b.title,status:b.status,isAlternative:data.isAlternative,total,received,balance:Math.max(0,total-received),schedule:schedules.find(s=>s.budgetId===b.id)??null,installments:installments.filter(i=>i.budgetId===b.id&&schedules.some(s=>s.id===i.scheduleId))}})});
  }catch{return json({error:"No se pudo leer la cartola."},503)}
}

export async function POST(request:Request){
  const user=await getChatGPTUser();
  if(!user||!canAdjustPayments(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
  const b=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const patientId=Number(b?.patientId), paymentId=Number(b?.paymentId), action=b?.action;
  if(!b||!Number.isSafeInteger(patientId)||patientId<1||!Number.isSafeInteger(paymentId)||paymentId<1||(action!=="edit"&&action!=="void"))return json({error:"Identifica el pago y la ficha."},400);
  try{
    const db=getDb(),owner=user.userId;
    const [patient]=await db.select({id:patients.id}).from(patients).where(and(eq(patients.id,patientId),eq(patients.ownerId,owner))).limit(1);
    const [p]=await db.select().from(payments).where(and(eq(payments.id,paymentId),eq(payments.patientId,patientId),eq(payments.ownerId,owner))).limit(1);
    if(!patient||!p)return json({error:"Pago no encontrado en esta ficha."},404);
    const raw=(env as unknown as {DB?:Db}).DB;
    if(!raw)return json({error:"Base de datos no disponible."},503);
    const allocRows=await (raw.prepare("SELECT id,item_index,item_label,amount FROM payment_allocations WHERE owner_id=? AND payment_id=? ORDER BY id") as unknown as {bind(...v:unknown[]):{all():Promise<{results:Array<{id:number;item_index:number;item_label:string;amount:number}>}>}}).bind(owner,paymentId).all();
    const [scheduleAllocations,allPayments,budgetRows,schedules]=await Promise.all([
      db.select().from(paymentScheduleAllocations).where(and(eq(paymentScheduleAllocations.ownerId,owner),eq(paymentScheduleAllocations.paymentId,paymentId))),
      db.select().from(payments).where(and(eq(payments.ownerId,owner),eq(payments.patientId,patientId),p.budgetId===null?isNull(payments.budgetId):eq(payments.budgetId,p.budgetId))),
      p.budgetId===null?Promise.resolve([]):db.select().from(budgets).where(and(eq(budgets.ownerId,owner),eq(budgets.patientId,patientId),eq(budgets.id,p.budgetId))),
      p.budgetId===null?Promise.resolve([]):db.select().from(paymentSchedules).where(and(eq(paymentSchedules.ownerId,owner),eq(paymentSchedules.patientId,patientId),eq(paymentSchedules.budgetId,p.budgetId),eq(paymentSchedules.status,"active")))
    ]);
    const budget=budgetRows[0], schedule=schedules[0];
    if(p.budgetId!==null&&!budget||schedules.length>1)return json({error:"Revisa el presupuesto y sus cuotas."},409);
    const scheduleOthers=schedule?await db.select().from(paymentScheduleAllocations).where(and(eq(paymentScheduleAllocations.ownerId,owner),eq(paymentScheduleAllocations.scheduleId,schedule.id))):[];
    const installments=schedule?await db.select().from(paymentScheduleInstallments).where(and(eq(paymentScheduleInstallments.ownerId,owner),eq(paymentScheduleInstallments.scheduleId,schedule.id))):[];
    const snapshot={payment:p,allocations:allocRows.results,scheduleAllocations,budgetItems:budget?.items??null,schedules,scheduleOthers,installments,otherPayments:allPayments.filter(x=>x.id!==p.id)};

    const reason=typeof b.reason==="string"?b.reason.trim().slice(0,500):"";
    const patch=b.changes&&typeof b.changes==="object"?b.changes as Record<string,unknown>:{};
    if(!reason)return json({error:"Indica el motivo de la corrección."},400);
    if(action==="void"&&b.changes!==undefined)return json({error:"Separa la anulación de cualquier corrección."},400);
    const revision=await digest({snapshot,actor:personalIdOf(user),action,reason,patch});
    const next=action==="void"?null:{
      amount:patch.amount===undefined?p.amount:Number(patch.amount),
      method:patch.method===undefined?p.method:String(patch.method),
      concept:patch.concept===undefined?p.concept:String(patch.concept).trim().slice(0,240),
      paidOn:patch.paidOn===undefined?p.paidOn:patch.paidOn,
    };
    if(next&&(!Number.isSafeInteger(next.amount)||next.amount<1||next.amount>1_000_000_000||!methods.has(next.method)||!validDay(next.paidOn)||next.paidOn>today()))return json({error:"Revisa monto, medio y fecha del pago."},400);
    const paid=allPayments.reduce((s,x)=>s+x.amount,0);
    if(next&&budget&&next.amount>budgetTotals(decodeBudgetData(budget.items).items).total-(paid-p.amount))return json({error:"El monto supera el saldo del presupuesto."},409);
    const items=budget?decodeBudgetData(budget.items).items:[];
    if(next&&allocRows.results.length&&next.amount!==p.amount&&patch.allocations===undefined)return json({error:"Indica la nueva distribución por prestación al cambiar el monto."},400);
    const allocations=next&&patch.allocations!==undefined?sanitizeAllocations(patch.allocations,items,next.amount):next?allocRows.results.map(x=>({index:x.item_index,label:x.item_label,amount:x.amount})):[];
    if(!allocations||!budget&&allocations.length)return json({error:"Distribución de prestaciones inválida."},400);
    const amountChanged=!next||next.amount!==p.amount;
    const allocatedToActive=!!schedule&&scheduleAllocations.some(x=>x.scheduleId===schedule.id);
    if(schedule&&amountChanged&&!allocatedToActive)return json({error:"Este pago es anterior al plan de cuotas activo. Reorganiza el plan antes de cambiar su monto o anularlo."},409);
    const planned=next&&schedule&&amountChanged&&allocatedToActive?distributePaymentAcrossPlan(next.amount,installments,scheduleOthers.filter(x=>x.paymentId!==p.id).map(x=>({id:x.id,scheduleId:x.scheduleId,installmentId:x.installmentId,paymentId:x.paymentId,amount:x.amount}))):[];
    if(next&&schedule&&amountChanged&&allocatedToActive&&planned.reduce((s,x)=>s+x.amount,0)!==next.amount)return json({error:"Las cuotas no cubren el monto. Reorganiza el plan primero."},409);
    if(b.commit!==true)return json({revision,summary:{action,paymentId,before:{budgetId:p.budgetId,amount:p.amount,method:p.method,paidOn:p.paidOn,concept:p.concept},after:next,reason}});
    if(action==="void"&&b.confirmed!==true)return json({error:"Confirma la anulación del pago revisado."},400);
    if(b.revision!==revision)return json({error:"El pago o sus cuotas cambiaron. Prepara una nueva revisión."},409);
    const id=crypto.randomUUID(),at=new Date().toISOString();
    const statements=[
      raw.prepare(PAYMENT_ADJUSTMENT_GUARD).bind(owner,patientId,p.id,p.amount,p.method,p.concept,p.paidOn,p.budgetId,owner,patientId,p.budgetId,allPayments.length,owner,patientId,p.budgetId,paid,budget?.id??null,owner,patientId,budget?.id??null,budget?.items??"",owner,patientId,p.budgetId,schedule?.id??""),
      raw.prepare(ITEM_ALLOCATION_GUARD).bind(owner,p.id,allocRows.results.length,JSON.stringify(allocRows.results),owner,p.id),
      raw.prepare(SCHEDULE_ALLOCATION_GUARD("payment")).bind(owner,p.id,scheduleAllocations.length,JSON.stringify(scheduleAllocations),owner,p.id),
      ...(schedule?[raw.prepare(SCHEDULE_ALLOCATION_GUARD("schedule")).bind(owner,schedule.id,scheduleOthers.length,JSON.stringify(scheduleOthers),owner,schedule.id)]:[]),
      raw.prepare("INSERT INTO payment_adjustments (id,owner_id,patient_id,payment_id,actor_id,action,reason,before_json,after_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,owner,patientId,p.id,personalIdOf(user),action,reason,JSON.stringify(snapshot),JSON.stringify({payment:next,allocations,scheduleAllocations:amountChanged?planned:scheduleAllocations}),at),
      raw.prepare("DELETE FROM payment_allocations WHERE owner_id=? AND payment_id=?").bind(owner,p.id),
      ...(amountChanged?[raw.prepare("DELETE FROM payment_schedule_allocations WHERE owner_id=? AND patient_id=? AND payment_id=?").bind(owner,patientId,p.id)]:[]),
      next?raw.prepare("UPDATE payments SET amount=?,method=?,concept=?,paid_on=? WHERE owner_id=? AND patient_id=? AND id=?").bind(next.amount,next.method,next.concept,next.paidOn,owner,patientId,p.id)
        :raw.prepare("DELETE FROM payments WHERE owner_id=? AND patient_id=? AND id=?").bind(owner,patientId,p.id),
      // El voucher se conserva como respaldo, pero deja de contar como usado: el pago correcto puede registrarse con él.
      ...(next?[]:[raw.prepare("UPDATE clinical_images SET kind='Comprobante de pago anulado' WHERE owner_id=? AND patient_id=? AND kind='Comprobante de pago' AND instr(note,?)=1").bind(owner,patientId,"payment:"+p.id+";hash:")]),
      ...allocations.map(a=>raw.prepare("INSERT INTO payment_allocations (owner_id,payment_id,budget_id,item_index,item_label,amount,created_at) VALUES (?,?,?,?,?,?,?)").bind(owner,p.id,p.budgetId,a.index,a.label,a.amount,at)),
      ...planned.map(a=>raw.prepare("INSERT INTO payment_schedule_allocations (id,owner_id,patient_id,budget_id,schedule_id,installment_id,payment_id,amount,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),owner,patientId,p.budgetId,schedule!.id,a.installmentId,p.id,a.amount,at)),
    ];
    try{await raw.batch(statements)}catch{return json({error:"No se pudo verificar la corrección. Revisa la cartola antes de repetir.",uncertain:true},409)}
    const [saved]=await db.select().from(payments).where(and(eq(payments.id,p.id),eq(payments.ownerId,owner))).limit(1);
    const audit=next?null:await raw.prepare("SELECT id FROM payment_adjustments WHERE id=? AND owner_id=? AND patient_id=? AND payment_id=? AND actor_id=? AND action='void'").bind(id,owner,patientId,p.id,personalIdOf(user)).first<{id:string}>();
    const verified=next?!!saved&&saved.amount===next.amount&&saved.method===next.method&&saved.concept===next.concept&&saved.paidOn===next.paidOn:!saved&&audit?.id===id;
    return json({saved:verified,verified,adjustmentId:id,action,paymentId:p.id,...(!verified?{uncertain:true}:{})},verified?200:503);
  }catch{return json({error:"No se pudo completar la revisión. Verifica la cartola antes de repetir.",uncertain:b?.commit===true},503)}
}

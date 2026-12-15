import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { sameOrigin, json } from "@/app/followup-http";
import { getDb } from "@/db";
import { patients, budgets, payments } from "@/db/schema";
import { and, eq, desc, count, sum } from "drizzle-orm";
import { decodeBudgetData, budgetTotals } from "@/lib/budget-plans";
import { listAgenda, todayInChile } from "@/app/mcp-agenda";
import { reconcileAdminPlans, validAdminDay, type AdminPlan } from "@/lib/niza-admin-summary";
export const runtime="edge";
export const dynamic="force-dynamic";
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId)return json({error:"Inicia sesión."},401);
 if(!["titular","admin","dentista"].includes(spaceRoleOf(user)))return json({error:"Sin acceso a esta ficha."},403);
 if(!sameOrigin(request))return json({error:"Origen no permitido."},403);
 const body=await request.json().catch(()=>null) as {patientId?:unknown; day?:unknown}|null;
 const id=body?.patientId, day=body?.day===undefined?todayInChile():body.day;
 if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1||!validAdminDay(day))return json({error:"Ficha o fecha inválida."},400);
 const db=getDb(), owner=user.userId;
 const [patient]=await db.select({id:patients.id,name:patients.name}).from(patients).where(and(eq(patients.id,id),eq(patients.ownerId,owner))).limit(1);
 if(!patient)return json({error:"Ficha no encontrada."},404);
 const [plansResult,paymentsResult,agendaResult]=await Promise.allSettled([
  db.select({id:budgets.id,title:budgets.title,status:budgets.status,items:budgets.items}).from(budgets).where(and(eq(budgets.ownerId,owner),eq(budgets.patientId,id))).orderBy(desc(budgets.id)).limit(51),
  db.select({budgetId:payments.budgetId,count:count(),amount:sum(payments.amount)}).from(payments).where(and(eq(payments.ownerId,owner),eq(payments.patientId,id))).groupBy(payments.budgetId),
  listAgenda(owner,{patientId:id,from:day,to:day})
 ]);
 let plans:AdminPlan[]=[];
 let unreadable=0;
 if(plansResult.status==="fulfilled")plans=plansResult.value.slice(0,50).map(row=>{
  try{const data=decodeBudgetData(row.items);return {id:row.id,title:row.title,status:row.status,alternative:data.isAlternative,total:budgetTotals(data.items).total};}
  catch{unreadable++;return {id:row.id,title:row.title,status:row.status,alternative:false,total:null};}
 });
 const groups=paymentsResult.status==="fulfilled"?paymentsResult.value.map(g=>({budgetId:g.budgetId,count:Number(g.count),amount:Number(g.amount??0)})):null;
 const agenda=agendaResult.status==="fulfilled"&&"appointments" in agendaResult.value?agendaResult.value:null;
 return json({patient,day,readOnly:true,
  finance:plansResult.status==="fulfilled"?reconcileAdminPlans(plans,groups,plansResult.value.length>50||unreadable>0):null,
  unreadablePlans:unreadable,
  agenda:agenda?{appointments:agenda.appointments?.map(a=>({day:a.day,time:a.time,minutes:a.minutes,status:a.status,confirmation:a.confirmation,appointmentId:a.appointmentId})),nextOffset:agenda.nextOffset,googleCheck:agenda.sources.googleCheck,signalsCheck:agenda.signalsCheck}:null,
  partial:plansResult.status!=="fulfilled"||paymentsResult.status!=="fulfilled"||!agenda||unreadable>0,
  note:"Cada folio se calcula por separado. Los abonos sin folio no se asignan automáticamente. La agenda puede estar paginada o incluir solo la copia importada de Google."
 });
}

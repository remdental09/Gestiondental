import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { ensureTeamTables } from "@/app/clinic-team-db";
import { ensureCash } from "@/lib/cash";
import { ACCOUNT_EVENTS_DDL } from "@/app/account-events";
import { chileDay } from "@/lib/chile-day";
import { financeRange, makeFinanceReport, type FinanceInput } from "@/lib/finance-report";

export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
type Stmt={bind(...values:unknown[]):Stmt;run():Promise<unknown>};
type Db={prepare(sql:string):Stmt;batch(statements:Stmt[]):Promise<{results:unknown[]}[]>};

export async function GET(request:Request){
  const user=await getChatGPTUser();
  if(!user)return json({error:"Inicia sesión."},401);
  const role=spaceRoleOf(user);
  if(!["titular","admin","dentista"].includes(role))return json({error:"Sin permiso financiero."},403);
  const db=(env as unknown as {DB?:Db}).DB;
  if(!db)return json({error:"Base de datos no disponible."},503);
  const today=chileDay(new Date().toISOString()),params=new URL(request.url).searchParams;
  const from=params.get("from")??today.slice(0,7)+"-01",to=params.get("to")??today;
  if(!financeRange(from,to))return json({error:"Selecciona un período válido de hasta 367 días."},400);
  const own=role==="dentista"?personalIdOf(user):undefined,owner=user.userId;
  try{
    const lower=new Date(Date.parse(from)-86400000).toISOString(),upper=new Date(Date.parse(to)+2*86400000).toISOString();
    await ensureTeamTables(db as unknown as Parameters<typeof ensureTeamTables>[0]);
    await ensureCash(db as unknown as Parameters<typeof ensureCash>[0]);
    await db.prepare(ACCOUNT_EVENTS_DDL).run();
    const queries=[
      "SELECT b.id,b.patient_id,b.items,b.status,a.author_id,a.author_name FROM budgets b LEFT JOIN budget_authors a ON a.owner_id=b.owner_id AND a.budget_id=b.id WHERE b.owner_id=?",
      "SELECT id,name FROM patients WHERE owner_id=?",
      "SELECT id,patient_id,budget_id,amount,method,paid_on FROM payments WHERE owner_id=? ORDER BY paid_on,id",
      "SELECT id,kind,amount,reason,created_at,voided_at FROM cash_movements WHERE owner_id=? AND created_at>=? AND created_at<?",
      "SELECT id,closed_at,expected_cash,counted_cash FROM cash_sessions WHERE owner_id=? AND closed_at>=? AND closed_at<?",
      "SELECT id,actor_id,actor_email,actor_role,kind,ref,at FROM account_events WHERE owner_id=? AND at>=? AND at<? ORDER BY id DESC",
      "SELECT id,payment_id,actor_id,action,reason,before_json,after_json,created_at FROM payment_adjustments WHERE owner_id=? AND created_at>=? AND created_at<? ORDER BY created_at DESC",
      "SELECT id,payment_id,patient_id,budget_id,action,before_amount,after_amount,before_method,after_method,before_day,after_day,at FROM finance_payment_audit WHERE owner_id=? AND at>=? AND at<? ORDER BY id DESC",
    ];
    // D1 batch: lecturas agrupadas en la misma transacción. No convertir fallos en listas vacías.
    const rows=await db.batch(queries.map((sql,i)=>db.prepare(sql).bind(owner,...(i>=3?[lower,upper]:[]))));
    if(rows.length!==queries.length||rows.some(r=>!Array.isArray(r.results)))throw Error("Lectura incompleta");
    const [budgets,patients,payments,movements,closures,events,adjustments,paymentAudit]=rows.map(r=>r.results);
    const report=makeFinanceReport({budgets,patients,payments,movements,closures,events,adjustments,paymentAudit} as FinanceInput,from,to,own);
    return json(report);
  }catch{return json({error:"No se pudo verificar el informe financiero completo. Reintenta antes de informar cifras."},503);}
}

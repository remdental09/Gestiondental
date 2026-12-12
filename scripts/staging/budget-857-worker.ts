import {runPdfMail} from "./budget-857-pdf-mail";
import {GET,POST} from "../../app/api/clinical/route";
import {budgetVersionData,budgetTotals} from "../../lib/budget-plans";
import {budgetPdfDigest} from "../../lib/budget-document-proof";
import {withStagingHeaders} from "./request-headers";

// Test-only Worker. No public route, no external integrations, no production credentials.
// The caller cannot set arbitrary identity, action or payload. All requests below are fixed synthetic fixtures.
const space="synthetic-857-alpha",other="synthetic-857-beta",stamp="2026-12-12T12:00:00.000Z";
const base="http://localhost",identity={space,actor:space,role:"titular"};
type Identity=typeof identity;
type Result={name:string;pass:boolean;status?:number;detail?:string};
const scope=(i:Identity)=>budgetPdfDigest(new TextEncoder().encode(JSON.stringify([i.space,i.actor])));
const headers=(i:Identity|null)=>{
 const h=new Headers();
 if(i){h.set("x-clinic-access-owner-id",i.space);h.set("x-clinic-personal-id",i.actor);h.set("x-clinic-space-role",i.role);h.set("x-clinic-access-email","fiction@example.invalid");}
 return h;
};
const post=(body:Record<string,unknown>,i:Identity|null=identity,origin=base)=>withStagingHeaders(headers(i),()=>POST(new Request(base+"/api/clinical",{method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify(body)})));
const get=(i:Identity|null=identity)=>withStagingHeaders(headers(i),()=>GET());
function requireTest(ok:unknown,name:string):asserts ok {if(!ok)throw new Error(name);}
async function run(db:D1Database){
 const marker=await db.prepare("SELECT label FROM budget_857_test_marker").first<{label:string}>();
 requireTest(marker?.label==="857-local-only","Wrong test database");
 const n=await db.prepare("SELECT count(*) n FROM patients").first<{n:number}>();
 requireTest(n?.n===0,"Fresh local test database required");
 const insert=(sql:string,...values:(number|string)[])=>db.prepare(sql).bind(...values);
 const old=[{label:"Corona ficticia",amount:100000,teeth:[36]},{label:"Control ficticio",amount:10000}];
 await db.batch([
  ...[[77,space,"Paciente Alfa Ficticio"],[78,space,"Paciente Beta Ficticio"],[79,other,"Paciente Gamma Ficticio"]].map(([id,o,name])=>insert("INSERT INTO patients(id,owner_id,name,created_at,updated_at) VALUES(?,?,?,?,?)",id,o,name,stamp,stamp)),
  insert("INSERT INTO budgets(id,owner_id,patient_id,title,items,status,created_at) VALUES(9,?,77,'Plan histórico Alfa',?,'Borrador',?)",space,JSON.stringify(old),stamp),
  insert("INSERT INTO budgets(id,owner_id,patient_id,title,items,status,created_at) VALUES(10,?,77,'Alternativa histórica',?,'Borrador',?)",space,JSON.stringify({version:1,items:[{label:"Alternativa ficticia",amount:120000}],isAlternative:true,parentBudgetId:9}),stamp),
  insert("INSERT INTO payments(id,owner_id,patient_id,budget_id,amount,method,concept,paid_on,created_at) VALUES(1,?,77,9,30000,'efectivo','Abono ficticio','2026-12-12',?)",space,stamp),
  insert("INSERT INTO payment_allocations(owner_id,payment_id,budget_id,item_index,item_label,amount,created_at) VALUES(?,1,9,0,'Corona ficticia',30000,?)",space,stamp)
 ]);
 const history=async()=>JSON.stringify(await db.batch([
  db.prepare("SELECT * FROM budgets WHERE id IN (9,10) ORDER BY id"),
  db.prepare("SELECT * FROM payments WHERE id=1"),
  db.prepare("SELECT * FROM payment_allocations WHERE payment_id=1")
 ]).then(x=>x.map(y=>y.results)));
 const prior=await history(),out:Result[]=[];
 const a=await scope(identity),b=await scope({...identity,space:other,actor:other});
 const add={action:"addBudget",patientId:77,expectedBudgetScope:a,title:"Plan sintético 857",items:[{label:"Control ficticio",amount:100000}],creationRequestId:crypto.randomUUID()};
 const check=async(name:string,response:Promise<Response>,status:number,verify?:(data:any)=>boolean)=>{
  const r=await response;const data=await r.json().catch(()=>null) as any;
  const pass=r.status===status&&(!verify||verify(data));
  out.push({name,pass,status:r.status,...(!pass?{detail:String(data?.error??"Unexpected response").slice(0,180)}:{})});
  return data;
 };
 await check("sin sesión",post(add,null),401);
 await check("origen externo",post(add,identity,"https://example.invalid"),403);
 await check("asistente no crea",post(add,{...identity,role:"asistente"}),403);
 await check("scope ausente",post({...add,expectedBudgetScope:undefined}),409);
 await check("scope otro espacio",post({...add,expectedBudgetScope:b}),409);
 await check("espacio cambió antes de POST",post(add,{space:other,actor:other,role:"titular"}),409);
 await check("paciente ajeno",post({...add,patientId:79}),404);
 const created=await check("creación",post(add),201,x=>x.budget?.patientId===77&&x.budget?.items?.length===1);
 const budget=created?.budget;requireTest(budget?.id>10,"Creation failed");
 await check("reintento idempotente",post(add),200,x=>x.replayed===true&&x.budget?.id===budget.id);
 await check("misma clave en otra ficha",post({...add,patientId:78}),409);
 await check("misma clave distinto contenido",post({...add,title:"Otro título"}),409);
 await check("recibo persistido",post({action:"resolveBudgetCreation",patientId:77,expectedBudgetScope:a,creationRequestId:add.creationRequestId}),200,x=>x.creationStatus==="committed"&&x.budget?.id===budget.id);
 await check("no se crea alternativa de folio con abono",post({...add,parentBudgetId:9,creationRequestId:crypto.randomUUID()}),409);
 const alternative=await check("alternativa sin abono",post({...add,title:"Alternativa de prueba",parentBudgetId:budget.id,creationRequestId:crypto.randomUUID()}),201,x=>x.budget?.isAlternative===true&&x.budget?.parentBudgetId===budget.id);
 const alt=alternative?.budget;requireTest(alt?.id,"Alternative failed");
 const edit={action:"updateBudget",patientId:77,budgetId:budget.id,expectedBudgetScope:a,expectedBudgetVersion:budgetVersionData(budget),title:"Plan actualizado",items:budget.items};
 await check("edición en ficha equivocada",post({...edit,patientId:78}),404);
 await check("edición por otro dentista",post({...edit,expectedBudgetScope:await scope({...identity,actor:"synthetic-colleague",role:"dentista"})},{...identity,actor:"synthetic-colleague",role:"dentista"}),403);
 const updated=await check("edición autorizada",post(edit),200,x=>x.budget?.title==="Plan actualizado");
 requireTest(updated?.budget,"Update failed");
 await check("edición con versión caducada",post(edit),409);
 const append={action:"addBudgetItems",patientId:77,budgetId:budget.id,expectedBudgetScope:a,expectedBudgetVersion:budgetVersionData(updated.budget),items:[{label:"Prestación ficticia adicional",amount:20000}]};
 const appended=await check("anexar con revisión",post(append),200,x=>x.budget?.items?.length===2);
 requireTest(appended?.budget,"Append failed");
 await check("anexo repetido con revisión caducada",post(append),409);
 const total=budgetTotals(appended.budget.items).total;
 const future=new Date(Date.now()+86400000*7).toISOString().slice(0,10);
 const schedule={action:"savePaymentSchedule",patientId:77,budgetId:budget.id,installmentCount:2,frequency:"monthly",firstDueOn:future,expectedBalance:total,expectedActiveScheduleId:null};
 const sched=await check("crear cuotas",post(schedule),201,x=>x.paymentSchedule?.totalAmount===total&&x.paymentSchedule?.installments?.length===2);
 requireTest(sched?.paymentSchedule?.id,"Schedule failed");
 await check("reemplazo con plan caducado",post(schedule),409);
 await check("abono no se permite en alternativa",post({action:"addPayment",patientId:77,budgetId:alt.id,amount:1,method:"efectivo"}),409);
 const pay={action:"addPayment",patientId:77,budgetId:budget.id,amount:total-10000,method:"efectivo",concept:"Prueba sintética",requestId:crypto.randomUUID()};
 const [p1,p2]=await Promise.all([post(pay),post({...pay,requestId:crypto.randomUUID()})]);
 const statuses=[p1.status,p2.status].sort();
 out.push({name:"dos abonos concurrentes incompatibles",pass:statuses[0]===201&&statuses[1]===409,detail:statuses.join(",")});
 const state=await db.prepare("SELECT COUNT(*) n,COALESCE(SUM(amount),0) total FROM payments WHERE owner_id=? AND budget_id=?").bind(space,budget.id).first<{n:number;total:number}>();
 out.push({name:"saldo e integridad de abono",pass:state?.n===1&&state.total===pay.amount});
 await check("cuotas con saldo obsoleto",post({...schedule,expectedActiveScheduleId:sched.paymentSchedule.id}),409);
 await check("cuotas con saldo actualizado",post({...schedule,expectedBalance:10000,expectedActiveScheduleId:sched.paymentSchedule.id}),201,x=>x.paymentSchedule?.totalAmount===10000);
 await check("lectura espacio Alfa",get(),200,x=>x.viewer?.budgetCreationScope===a&&x.patients?.length===2&&x.budgets?.every((row:any)=>row.patientId!==79));
 await check("lectura espacio Beta",get({space:other,actor:other,role:"titular"}),200,x=>x.viewer?.budgetCreationScope===b&&x.patients?.length===1&&x.budgets?.length===0);
 const wrong=await db.prepare("SELECT count(*) n FROM budgets WHERE patient_id IN (78,79)").first<{n:number}>();
 const receipts=await db.prepare("SELECT count(*) n FROM budget_creation_requests WHERE owner_id=? AND request_id=?").bind(space,add.creationRequestId).first<{n:number}>();
 const fk=await db.prepare("PRAGMA foreign_key_check").all();
 out.push({name:"cero folios en pacientes equivocados",pass:wrong?.n===0},{name:"un recibo duradero",pass:receipts?.n===1},{name:"historial y abonos previos idénticos",pass:prior===await history()},{name:"integridad referencial",pass:fk.results.length===0});
 out.push(...await runPdfMail(db,budget.id));
 return {allPassed:out.every(x=>x.pass),outcomes:out};
}
export default {async fetch(request:Request,env:{DB:D1Database;STAGING_SYNTHETIC_ONLY?:string}){
 const url=new URL(request.url);
 if(env.STAGING_SYNTHETIC_ONLY!=="857"||!["localhost","127.0.0.1"].includes(url.hostname)||request.method!=="POST"||url.pathname!=="/run")return new Response("Not found",{status:404});
 try{const result=await run(env.DB);return Response.json(result,{status:result.allPassed?200:500});}
 catch(error){return Response.json({allPassed:false,error:error instanceof Error?error.message:"Error sintético"},{status:500});}
}};

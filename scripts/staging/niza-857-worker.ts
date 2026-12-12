import {GET as anamnesisGet} from "../../app/api/anamnesis/route";
import {GET as clinicalGet,POST as clinicalPost} from "../../app/api/clinical/route";
import {POST as liveSession} from "../../app/api/live/session/route";
import {GET as usageGet,POST as usagePost} from "../../app/api/live/usage/route";
import {POST as liveAction} from "../../app/api/live/action/route";
import {POST as tariffs} from "../../app/api/live/budget-tariffs/route";
import {GET as pdfGet,POST as pdfPost} from "../../app/api/presupuesto/pdf/route";
import {withStagingHeaders} from "./request-headers";
const owner="synthetic-857-alpha",stamp="2026-12-12T12:00:00.000Z";
const identity=new Headers({"x-clinic-access-owner-id":owner,"x-clinic-personal-id":owner,"x-clinic-space-role":"titular","x-clinic-access-email":"dentista@example.invalid","x-clinic-access-name":"Dentista%20ficticio"});
type TestEnv={DB:D1Database;STAGING_SYNTHETIC_ONLY?:string;OPENAI_API_KEY?:string};
let opened=false;let seeded=false;
const reply=(error:string,status=403)=>Response.json({error},{status});
export default {async fetch(request:Request,env:TestEnv){
 const url=new URL(request.url);
 if(env.STAGING_SYNTHETIC_ONLY!=="857-niza"||!["localhost","127.0.0.1"].includes(url.hostname))return reply("Not found",404);
 const db=env.DB;
 const marker=await db.prepare("SELECT label FROM budget_857_test_marker").first<{label:string}>().catch(()=>null);
 if(marker?.label!=="857-niza-local-only")return reply("Wrong isolated database");
 if(url.pathname==="/health")return Response.json({isolated:true,keyPresent:!!env.OPENAI_API_KEY});
 if(url.pathname==="/seed"&&request.method==="POST"){
  if(seeded||(await db.prepare("SELECT count(*) n FROM patients").first<{n:number}>())?.n!==0)return reply("Fresh synthetic database required",409);
  await db.batch([
   db.prepare("INSERT INTO patients(id,owner_id,name,created_at,updated_at,email) VALUES(77,?,'Paciente Alfa Ficticio',?,?,'alfa@example.invalid')").bind(owner,stamp,stamp),
   db.prepare("INSERT INTO patients(id,owner_id,name,created_at,updated_at,email) VALUES(78,?,'Paciente Beta Ficticio',?,?,'beta@example.invalid')").bind(owner,stamp,stamp),
   db.prepare("INSERT INTO clinician_profiles(owner_id,email,first_name,last_name,rut,specialty,created_at,updated_at) VALUES(?,'dentista@example.invalid','Dentista','Ficticio','FICTICIO','Odontología',?,?)").bind(owner,stamp,stamp),
   db.prepare("INSERT INTO budgets(id,owner_id,patient_id,title,items,status,created_at) VALUES(9,?,77,'Folio histórico ficticio',?,'Borrador',?)").bind(owner,JSON.stringify([{label:"Control anterior",amount:10000}]),stamp)
  ]);seeded=true;return Response.json({seeded:true});
 }
 if(!seeded)return reply("Fixture not initialized");
 if(url.pathname==="/report"&&request.method==="GET"){
  const budgets=await db.prepare("SELECT id,patient_id,title,items FROM budgets WHERE owner_id=? ORDER BY id").bind(owner).all();
  const sessions=await db.prepare("SELECT session_id,status,billable_seconds FROM live_session_usage WHERE owner_id=?").bind(owner).all();
  return Response.json({budgets:budgets.results,sessions:sessions.results});
 }
 if(url.pathname==="/hangup"&&request.method==="POST"){
  const sessions=await db.prepare("SELECT session_id FROM live_session_usage WHERE owner_id=?").bind(owner).all<{session_id:string}>();
  const results=[];
  for(const s of sessions.results){
   if(!env.OPENAI_API_KEY)continue;
   const r=await fetch("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(s.session_id)+"/hangup",{method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY},signal:AbortSignal.timeout(8000)});
   results.push(r.status);
  }
  return Response.json({statuses:results});
 }
 return withStagingHeaders(identity,async()=>{
  if(url.pathname==="/api/clinical"){
   if(request.method==="GET")return clinicalGet();
   const b=await request.clone().json().catch(()=>null) as {action?:string;patientId?:number}|null;
   if(!b||![77,78].includes(Number(b.patientId))||!["addBudget","updateBudget","addBudgetItems","resolveBudgetCreation","listBudgetTrash"].includes(b.action??""))return reply("Acción ajena a la prueba");
   return clinicalPost(request);
  }
  if(url.pathname==="/api/anamnesis"&&request.method==="GET")return anamnesisGet(request);
  if(url.pathname==="/api/live/session"&&request.method==="POST"){
   if(opened)return reply("Una sola sesión de prueba",429);
   opened=true;return liveSession(request);
  }
  if(url.pathname==="/api/live/usage")return request.method==="GET"?usageGet(request):usagePost(request);
  if(url.pathname==="/api/live/action"&&request.method==="POST"){
   const b=await request.clone().json().catch(()=>null) as {name?:string}|null;
   if(!b||!["find_patient","get_patient_record","list_patient_payments"].includes(b.name??""))return reply("Herramienta fuera del ensayo");
   return liveAction(request);
  }
  if(url.pathname==="/api/live/budget-tariffs"&&request.method==="POST")return tariffs(request);
  if(url.pathname==="/api/presupuesto/pdf")return request.method==="GET"?pdfGet(request):pdfPost(request);
  return reply("Integración externa o acción ajena bloqueada");
 });
}};

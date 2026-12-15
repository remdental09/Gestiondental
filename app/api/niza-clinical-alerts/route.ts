import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { sameOrigin, json } from "@/app/followup-http";
import { listControls } from "@/app/followup-db";
import { readDentalChart } from "@/app/mcp-chart-read";
import { listBudgetTreatments } from "@/app/mcp-budget-treatments";
import { getDb } from "@/db";
import { patients, evolutions, clinicalImages, patientDocuments } from "@/db/schema";
import { and, eq, desc, ne } from "drizzle-orm";
import { clinicalAlerts } from "@/lib/niza-clinical-alerts";
export const runtime="edge";
export const dynamic="force-dynamic";
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId)return json({error:"Inicia sesión."},401);
 if(!["titular","admin","dentista"].includes(spaceRoleOf(user)))return json({error:"Sin acceso clínico."},403);
 if(!sameOrigin(request))return json({error:"Origen no permitido."},403);
 const body=await request.json().catch(()=>null) as {patientId?:unknown;proposed?:unknown}|null;
 const id=body?.patientId;
 if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return json({error:"Ficha inválida."},400);
 const db=getDb(),owner=user.userId;
 const [patient]=await db.select({id:patients.id}).from(patients).where(and(eq(patients.id,id),eq(patients.ownerId,owner))).limit(1);
 if(!patient)return json({error:"Ficha no encontrada."},404);
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 try{
  const [chart,plans,controls,notes,images,orders]=await Promise.all([
   readDentalChart(owner,id),listBudgetTreatments(owner,{patientId:id,clinicalDate:today}),listControls(owner,id),
   db.select({id:evolutions.id,clinicalDate:evolutions.clinicalDate,body:evolutions.body}).from(evolutions).where(and(eq(evolutions.ownerId,owner),eq(evolutions.patientId,id),ne(evolutions.status,"anulada"))).orderBy(desc(evolutions.clinicalDate)).limit(50),
   db.select({name:clinicalImages.name,kind:clinicalImages.kind,addedAt:clinicalImages.addedAt}).from(clinicalImages).where(and(eq(clinicalImages.ownerId,owner),eq(clinicalImages.patientId,id))).orderBy(desc(clinicalImages.addedAt)).limit(100),
   db.select({exam:patientDocuments.title,requestedAt:patientDocuments.issuedAt}).from(patientDocuments).where(and(eq(patientDocuments.ownerId,owner),eq(patientDocuments.patientId,id),eq(patientDocuments.kind,"orden"),eq(patientDocuments.status,"emitido"))).limit(100)
  ]);
  const proposed=body?.proposed&&typeof body.proposed==="object"&&!Array.isArray(body.proposed)?body.proposed as Record<string,unknown>:undefined;
  const alerts=clinicalAlerts({chart:chart.found?chart.odontogram:null,proposed,treatments:plans.found&&"open" in plans?plans.open:[],controls,notes,images,orders,today});
  return json({patientId:id,alerts,partial:!chart.found||!plans.found,advisory:true});
 }catch{return json({error:"No se pudieron comprobar las alertas.",advisory:true},500);}
}

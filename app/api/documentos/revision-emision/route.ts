import {and,eq} from "drizzle-orm";
import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {isStaffRole} from "@/lib/role-policy";
import {loadRegistration} from "@/app/prestador-db";
import {clinicalReviewer} from "@/lib/pharmacology-validation";
import {ensureDocumentIssuanceColumns} from "@/app/document-issuance-db";
import {getDb} from "@/db";
import {patientDocuments} from "@/db/schema";
import {isPrescriptionKind} from "@/lib/clinical-documents";
import {preparePrescriptionIssuance} from "@/app/pharmacology-issuance-review";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId||isStaffRole(spaceRoleOf(user)))return json({error:"Acceso no permitido."},403);
 const id=Number(new URL(request.url).searchParams.get("id"));
 if(!Number.isSafeInteger(id)||id<1)return json({error:"Folio inválido."},400);
 try{
  await ensureDocumentIssuanceColumns();
  const actor=personalIdOf(user);
  if(!clinicalReviewer(await loadRegistration(actor)))return json({error:"Se requiere inscripción aprobada como cirujano dentista."},403);
  const [doc]=await getDb().select().from(patientDocuments).where(and(eq(patientDocuments.ownerId,user.userId),eq(patientDocuments.id,id))).limit(1);
  if(!doc||!isPrescriptionKind(doc.kind)||doc.status!=="borrador"||doc.createdBy!==actor)return json({error:"Solo el profesional autor puede revisar este borrador de receta."},403);
  const {review,fingerprint}=await preparePrescriptionIssuance(doc,actor);
  return json({review,fingerprint,documentId:doc.id,patientId:doc.patientId,content:doc.content});
 }catch{return json({error:"No se pudo comprobar el borrador y sus antecedentes. No se autoriza la emisión."},503);}
}

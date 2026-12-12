import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {isStaffRole} from "@/lib/role-policy";
import {loadRegistration} from "@/app/prestador-db";
import {clinicalReviewer} from "@/lib/pharmacology-validation";
import {ensureDocumentIssuanceColumns} from "@/app/document-issuance-db";
import {loadRxSnapshot} from "@/app/pharmacology-issuance-db";
import {screenRx,rxFingerprint} from "@/lib/pharmacology-issuance";
import {isPrescriptionKind} from "@/lib/clinical-documents";
import {santiagoToday} from "@/lib/dictation/spoken";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
/** Vista previa del borrador persistido; no autoriza ni emite. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId||isStaffRole(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 const body=await request.json().catch(()=>null) as {id?:unknown;patientId?:unknown}|null;
 if(!Number.isSafeInteger(body?.id)||Number(body?.id)<1||!Number.isSafeInteger(body?.patientId)||Number(body?.patientId)<1)return json({error:"Folio o paciente inválido."},400);
 try{
  await ensureDocumentIssuanceColumns();
  const actor=personalIdOf(user);
  if(!clinicalReviewer(await loadRegistration(actor)))return json({error:"Se requiere inscripción aprobada como cirujano dentista."},403);
  const s=await loadRxSnapshot(user.userId,Number(body?.id),Number(body?.patientId));
  if(!s||s.created_by!==actor||s.status!=="borrador"||!isPrescriptionKind(s.kind))return json({error:"Borrador propio no disponible."},404);
  const date=santiagoToday(),result=screenRx(s,date);
  return json({...result,fingerprint:await rxFingerprint(s,date,actor),documentId:s.id,patientId:s.patient_id,content:s.content});
 }catch{return json({error:"No se pudo completar el cribado; comprueba los datos de la receta y antecedentes."},409);}
}

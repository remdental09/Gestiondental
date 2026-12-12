import {and,eq} from "drizzle-orm";
import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {isStaffRole} from "@/lib/role-policy";
import {loadRegistration} from "@/app/prestador-db";
import {clinicalReviewer} from "@/lib/pharmacology-validation";
import {getDb} from "@/db";
import {patients} from "@/db/schema";
import {loadAnamnesis} from "@/app/anamnesis-db";
import {ageYearsFromBirthDate} from "@/lib/drug-safety";
import {santiagoToday} from "@/lib/dictation/spoken";
import {assessPatientReference} from "@/lib/pharmacology-patient-assessment";
import {findReviewedRegimenRows} from "@/app/pharmacology-reference";
import {exactMedication,parseTransferRequest,transferFingerprint} from "@/lib/pharmacology-transfer";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(message:string,status=400)=>json({message,transferred:false},status);
/** Importación supervisada de una pauta registrada por un clínico. No guarda ni emite documentos. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId||isStaffRole(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return fail("Acceso no permitido.",403);
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return fail("Formato inválido.",415);
 const reader=request.body?.getReader();if(!reader)return fail("Solicitud inválida.");
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>18000){await reader.cancel();return fail("Solicitud demasiado grande.",413);}chunks.push(value);}}catch{return fail("Solicitud inválida.");}
 let raw:unknown;
 try{const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return fail("Solicitud inválida.");}
 const input=parseTransferRequest(raw);if(!input)return fail("Completa los criterios exactos y utiliza un formulario de receta vacío.");
 try{
  const actor=personalIdOf(user);
  if(!clinicalReviewer(await loadRegistration(actor)))return fail("Se requiere inscripción profesional aprobada.",403);
  const [p]=await getDb().select({birthDate:patients.birthDate,allergies:patients.allergies,history:patients.history,updatedAt:patients.updatedAt}).from(patients).where(and(eq(patients.ownerId,user.userId),eq(patients.id,input.patientId))).limit(1);
  if(!p)return fail("Paciente no encontrado.",404);
  const matches=await findReviewedRegimenRows(input.query);
  if(matches.length!==1)return fail("No existe una referencia revisada única para esos criterios.",409);
  const match=matches[0],anamnesis=await loadAnamnesis(user.userId,input.patientId,true);
  const date=santiagoToday();
  const safety={ageYears:ageYearsFromBirthDate(p.birthDate,date),legacyAllergies:p.allergies,legacyHistory:p.history,anamnesis};
  const assessment=assessPatientReference(match.reference.principle,safety);
  if(assessment.status!=="manual_review_required")return json({transferred:false,assessment,message:"El cribado detectó alertas, restricciones o datos faltantes. No se puede trasladar la pauta; revisa individualmente."},409);
  const medication=exactMedication(match.reference.principle,match.regimen);
  if(!medication)return fail("La pauta no tiene un formato fijo trasladable sin interpretación. Dicta o escribe tu pauta.",409);
  const fingerprint=await transferFingerprint({actor,space:user.userId,patientId:input.patientId,date,p,anamnesis,match,content:input.content,medication});
  if(input.mode==="confirm"){
   if(input.fingerprint!==fingerprint)return fail("La ficha, referencia o receta cambió. Repite la revisión.",409);
   return json({transferred:true,medication,reference:match.reference,message:"Pauta revisada preparada para el formulario; no se guardó ni emitió."});
  }
  return json({transferred:false,preview:{medication,reference:match.reference,exclusions:match.regimen.exclusions,maximum:match.regimen.maximum,assessment,fingerprint},message:"Revisa cada dato y confirma personalmente su aplicación. El cribado no certifica seguridad."});
 }catch{return fail("No se pudo verificar la pauta y la ficha.",503);}
}

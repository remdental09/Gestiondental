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
import {assessPatientReference,parsePatientAssessment} from "@/lib/pharmacology-patient-assessment";
import {findReviewedReferences} from "@/app/pharmacology-reference";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const failure=(message:string,status=200)=>json({found:false,proposalAllowed:false,message},status);
/** Solo lectura clínica autorizada, sin almacenamiento de resultado ni llamada a IA. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId||isStaffRole(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return failure("Acceso no permitido.",403);
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return failure("Formato inválido.",415);
 const reader=request.body?.getReader();if(!reader)return failure("Solicitud inválida.",400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>10000){await reader.cancel();return failure("Solicitud demasiado grande.",413);}chunks.push(value);}}catch{return failure("Solicitud inválida.",400);}
 let raw:unknown;
 try{const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return failure("Solicitud inválida.",400);}
 const input=parsePatientAssessment(raw);if(!input)return failure("Indica la ficha y los tres criterios exactos.",400);
 try{
  if(!clinicalReviewer(await loadRegistration(personalIdOf(user))))return failure("Se requiere inscripción profesional aprobada.",403);
  const [p]=await getDb().select({birthDate:patients.birthDate,allergies:patients.allergies,history:patients.history}).from(patients).where(and(eq(patients.ownerId,user.userId),eq(patients.id,input.patientId))).limit(1);
  if(!p)return failure("Paciente no encontrado.",404);
  const matches=await findReviewedReferences(input.query);
  if(matches.length!==1)return failure(matches.length?"Hay varias referencias exactas; no elijas una automáticamente.":"No hay una referencia revisada vigente para esa combinación.");
  const anamnesis=await loadAnamnesis(user.userId,input.patientId,true);
  const assessment=assessPatientReference(matches[0].principle,{ageYears:ageYearsFromBirthDate(p.birthDate,santiagoToday()),legacyAllergies:p.allergies,legacyHistory:p.history,anamnesis});
  return json({found:true,reference:matches[0],assessment,proposalAllowed:false,checkedAt:new Date().toISOString(),message:"Cribado parcial; comunica alertas, datos faltantes y límites. No autoriza proponer dosis ni completar o emitir una receta."});
 }catch{return failure("No se pudo verificar la referencia o los antecedentes. No se comprobó la adecuación.",503);}
}

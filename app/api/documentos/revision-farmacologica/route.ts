import {and,eq} from "drizzle-orm";
import {getChatGPTUser,spaceRoleOf} from "@/app/chatgpt-auth";
import {isStaffRole} from "@/lib/role-policy";
import {getDb} from "@/db";
import {patients} from "@/db/schema";
import {loadAnamnesis} from "@/app/anamnesis-db";
import {ageYearsFromBirthDate} from "@/lib/drug-safety";
import {santiagoToday} from "@/lib/dictation/spoken";
import {cleanClinicalDocumentContent} from "@/lib/clinical-documents";
import {reviewPrescription} from "@/lib/pharmacology-review";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
/** Cribado de una receta en edición; no guarda, emite ni consulta IA. */
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user?.userId||isStaffRole(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>64000){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:{patientId?:unknown;content?:unknown}|null=null;
 try{const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const patientId=Number(raw?.patientId);
 if(!Number.isSafeInteger(patientId)||patientId<1||!raw?.content||typeof raw.content!=="object"||Array.isArray(raw.content))return json({error:"Receta o paciente inválido."},400);
 try{
  const [p]=await getDb().select({birthDate:patients.birthDate,allergies:patients.allergies,history:patients.history}).from(patients).where(and(eq(patients.ownerId,user.userId),eq(patients.id,patientId))).limit(1);
  if(!p)return json({error:"Paciente no encontrado."},404);
  const anamnesis=await loadAnamnesis(user.userId,patientId,true);
  const review=reviewPrescription(cleanClinicalDocumentContent("receta",raw.content),{ageYears:ageYearsFromBirthDate(p.birthDate,santiagoToday()),legacyAllergies:p.allergies,legacyHistory:p.history,anamnesis});
  return json({review,checkedAt:new Date().toISOString()});
 }catch{return json({error:"No se pudo revisar la receta; no se ha comprobado su seguridad."},503);}
}

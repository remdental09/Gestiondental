import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {loadRegistration} from "@/app/prestador-db";
import {validationCandidates} from "@/app/pharmacology-validation-catalog";
import {validationHistory} from "@/app/pharmacology-validation-db";
import {currentRegimens,registerRegimen} from "@/app/pharmacology-regimen-db";
import {clinicalReviewer,currentReview} from "@/lib/pharmacology-validation";
import {parseRegimenRegistration,validRegimen} from "@/lib/pharmacology-regimens";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const authorized=(email:string|null|undefined)=>isDeveloperEmail(email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS);
export async function GET(){
 const user=await getChatGPTUser();if(!user||!authorized(user.email))return json({error:"Acceso no permitido."},403);
 try{
  const [candidates,events]=await Promise.all([validationCandidates(),validationHistory()]);
  const rows=await currentRegimens();
  return json({rows:rows.flatMap(row=>{const c=candidates.find(x=>x.id===row.candidate_id);const r=c?validRegimen(c,currentReview(c,events),row):null;return r?[{candidateId:row.candidate_id,reviewId:row.review_id,regimen:r,createdAt:row.created_at,reviewer:row.reviewer_email}]:[];}),proposalEnabled:false});
 }catch{return json({error:"No se pudieron cargar las pautas."},503);}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user||!authorized(user.email)||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>18000){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:unknown;try{const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const v=parseRegimenRegistration(raw);if(!v)return json({error:"Completa todos los campos y confirma el alcance."},400);
 try{
  if(!clinicalReviewer(await loadRegistration(personalIdOf(user))))return json({error:"Se requiere inscripción aprobada como cirujano dentista."},403);
  const candidate=(await validationCandidates()).find(c=>c.id===v.candidateId);
  if(!candidate||candidate.hash!==v.candidateHash)return json({error:"Ficha modificada; revisa su nueva versión."},409);
  if(!await registerRegimen(v,user.email??""))return json({error:"La revisión no está vigente, pertenece a otro revisor o ya tiene una pauta. Registra una nueva revisión si necesitas cambiarla."},409);
  return json({recorded:true,proposalEnabled:false});
 }catch{return json({error:"No se pudo registrar la pauta."},503);}
}

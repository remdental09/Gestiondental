import {env} from "cloudflare:workers";
import {getChatGPTUser,personalIdOf} from "@/app/chatgpt-auth";
import {isDeveloperEmail} from "@/lib/developer-dashboard";
import {loadRegistration} from "@/app/prestador-db";
import {validationCandidates} from "@/app/pharmacology-validation-catalog";
import {validationHistory,recordValidation} from "@/app/pharmacology-validation-db";
import {clinicalReviewer,currentReview,parseValidation} from "@/lib/pharmacology-validation";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const authorized=(email:string|null|undefined)=>isDeveloperEmail(email,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS);
export async function GET(){
 const user=await getChatGPTUser();
 if(!user||!authorized(user.email))return json({error:"Acceso no permitido."},403);
 try{
  const [candidates,events,reg]=await Promise.all([validationCandidates(),validationHistory(),loadRegistration(personalIdOf(user))]);
  return json({canReview:clinicalReviewer(reg),rows:candidates.map(candidate=>({candidate,review:currentReview(candidate,events)})),proposalEnabled:false});
 }catch{return json({error:"No se pudo consultar la validación farmacológica."},503);}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||!authorized(user.email)||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no permitido."},403);
 const reader=request.body?.getReader();if(!reader)return json({error:"Solicitud inválida."},400);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12000){await reader.cancel();return json({error:"Solicitud demasiado grande."},413);}chunks.push(value);}}catch{return json({error:"Solicitud inválida."},400);}
 let raw:unknown;
 try{const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}raw=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:"Solicitud inválida."},400);}
 const decision=parseValidation(raw);if(!decision)return json({error:"Completa la revisión y la confirmación."},400);
 try{
  if(decision.decision==="reviewed"&&!clinicalReviewer(await loadRegistration(personalIdOf(user))))return json({error:"La revisión clínica requiere un cirujano dentista con registro aprobado."},403);
  const candidate=(await validationCandidates()).find(c=>c.id===decision.id);
  if(!candidate||candidate.hash!==decision.hash)return json({error:"La ficha cambió. Actualiza y revisa su versión actual."},409);
  if(!await recordValidation(decision,user.email??""))return json({error:"Otro revisor modificó esta ficha. Actualiza antes de continuar."},409);
  return json({recorded:true,proposalEnabled:false});
 }catch{return json({error:"No se pudo registrar la revisión."},503);}
}

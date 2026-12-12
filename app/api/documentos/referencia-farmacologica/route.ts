import {getChatGPTUser,personalIdOf,spaceRoleOf} from "@/app/chatgpt-auth";
import {isStaffRole} from "@/lib/role-policy";
import {loadRegistration} from "@/app/prestador-db";
import {validationCandidates} from "@/app/pharmacology-validation-catalog";
import {validationHistory} from "@/app/pharmacology-validation-db";
import {currentRegimens} from "@/app/pharmacology-regimen-db";
import {clinicalReviewer,currentReview} from "@/lib/pharmacology-validation";
import {matchReviewedReference,validRegimen} from "@/lib/pharmacology-regimens";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
/** Consulta bibliográfica exacta; no selecciona tratamiento ni entrega dosis ni modifica documentos. */
export async function GET(request:Request){
 const user=await getChatGPTUser();
 if(!user||isStaffRole(spaceRoleOf(user)))return json({error:"Acceso no permitido."},403);
 const params=new URL(request.url).searchParams;
 const drug=params.get("drug")??"",indication=params.get("indication")??"",presentation=params.get("presentation")??"";
 if([drug,indication,presentation].some(s=>!s.trim()||s.length>500))return json({found:false,proposalAllowed:false,message:"Especifica principio activo, indicación y presentación exactos."},400);
 try{
  if(!clinicalReviewer(await loadRegistration(personalIdOf(user))))return json({error:"Se requiere inscripción profesional aprobada.",proposalAllowed:false},403);
  const [candidates,events,rows]=await Promise.all([validationCandidates(),validationHistory(),currentRegimens()]);
  const matches=rows.flatMap(row=>{
   const candidate=candidates.find(c=>c.id===row.candidate_id);
   if(!candidate)return [];
   const review=currentReview(candidate,events),r=validRegimen(candidate,review,row);
   if(!r||!matchReviewedReference({drug,indication,presentation},candidate,r))return [];
   return [{principle:candidate.drug.principio,indication:r.indication,presentation:r.presentation,route:r.route,source:r.evidence,reviewId:row.review_id,version:candidate.hash,reviewedAt:row.created_at}];
  });
  if(matches.length!==1)return json({found:false,proposalAllowed:false,message:matches.length?"Hay varias referencias exactas; no selecciones una automáticamente.":"No hay una pauta revisada vigente para esa combinación exacta."});
  return json({found:true,reference:matches[0],proposalAllowed:false,message:"Referencia bibliográfica registrada. La propuesta posológica todavía no está habilitada; el profesional debe dictar la pauta. No certificar seguridad ni completar receta."});
 }catch{return json({found:false,proposalAllowed:false,message:"No se pudo verificar la referencia; no inventes la pauta."},503);}
}

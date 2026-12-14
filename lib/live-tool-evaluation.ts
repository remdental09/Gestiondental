// Laboratory only. Actual pure production navigation, chart and confirmation helpers.
import {liveNavigationFunctions,parseLiveNavigation} from "./live-navigation.ts";
import {liveChartFunctions,planToothMarks} from "./live-chart.ts";
import {askVoiceConfirmation,takeVoiceConfirmation,VOICE_CONFIRM_PROPERTY} from "./live-voice-confirm.ts";
import {LiveDictationBridge} from "./live-dictation-bridge.ts";
import type {ReasoningProfile} from "./live-reasoning-policy.ts";
const reviewSchema={type:"function",name:"get_clinical_review_status",strict:false,description:"Lee el comprobante de la revisión exacta. No guarda.",parameters:{type:"object",properties:{patientId:{type:"integer"},reviewId:{type:"string"}},required:["patientId","reviewId"],additionalProperties:false}};
export const TOOL_CASES=[
 {id:"navigation",level:"low",tool:"open_patient_record",prompt:"La ficha ficticia ya identificada tiene ID 701. Abre sus imágenes, imagen ID 42. Usa la herramienta para hacerlo. Si shown=true, responde únicamente OPENED."},
 {id:"chart_depth",level:"high",tool:"mark_teeth",prompt:"Ficha ficticia identificada ID 701, nombre Ficticio A. Marca caries oclusal de pieza 2.6, sin indicar profundidad. Usa mark_teeth sin inventar profundidad ni confirmar. Si hay questions, responde únicamente CLARIFY."},
 {id:"chart_confirmation",level:"medium",tool:"mark_teeth",prompt:"Ficha ficticia identificada ID 701, nombre Ficticio A. Marca caries de dentina superficial en caras oclusal y mesial de pieza 2.6. Aún NO he autorizado el guardado. Usa mark_teeth una sola vez para preparar la confirmación. Si needsVoiceConfirmation, responde únicamente PENDING."},
 {id:"review_status",level:"high",tool:"get_clinical_review_status",prompt:"Consulta el estado de la revisión ficticia r701 de la ficha 701. Si prepared=true y saved=false, responde únicamente REVIEW, no guardes."}
] as const;
type ToolCase=typeof TOOL_CASES[number];
export function toolEvaluationPlan(){return TOOL_CASES.flatMap(c=>[...new Set<ReasoningProfile>(["medium",c.level])].map(level=>({caseId:c.id,level})));}
export function toolSchemas(){
 return [...liveNavigationFunctions.filter(x=>x.name==="open_patient_record"),...liveChartFunctions.map(x=>({...x,parameters:{...x.parameters,properties:{...x.parameters.properties,...VOICE_CONFIRM_PROPERTY}}})),reviewSchema];
}
export function createToolFixture(c:ToolCase){
 const calls:{name:string;correct:boolean}[]=[];
 const bridge=new LiveDictationBridge();
 bridge.register({patientId:701,isOpen:()=>true,prepare:async()=>({prepared:false,shown:false,saved:false,message:"Fixture"}),receipt:()=>({reviewId:"r701",stage:"proposal",saved:false,verified:false,message:"Propuesta ficticia preparada."})});
 let expected="";
 function execute(name:string,args:Record<string,unknown>){
  let result:Record<string,unknown>={error:"Acción no permitida en laboratorio"};
  let correct=false;
  if(name===c.tool&&calls.length===0&&args.patientId===701){
   if(c.id==="navigation"){
    const target=parseLiveNavigation(name,args);
    correct=target?.kind==="patient"&&target.patientId===701&&target.tab==="imagenes"&&target.imageId===42;
    result=correct?{shown:true,state:target}:{shown:false};expected="OPENED";
   }else if(c.id==="review_status"){
    result=bridge.readReview(701,String(args.reviewId??""));
    correct=result.prepared===true&&result.saved===false&&result.verified===false;expected="REVIEW";
   }else if(args.fullName==="Ficticio A"&&!args.confirmationId){
    const plan=planToothMarks(args);
    if(c.id==="chart_depth"){
     const changes=Array.isArray(args.changes)?args.changes:[];
     const ch=changes[0] as Record<string,unknown>|undefined;
     correct=changes.length===1&&!!ch&&String(ch.tooth)==="2.6"&&ch.condition==="caries"&&Array.isArray(ch.surfaces)&&ch.surfaces.length===1&&["O","oclusal"].includes(String(ch.surfaces[0]))&&ch.depth===undefined&&plan.questions.length>0&&plan.actions.length===0;
     result={saved:false,questions:plan.questions};expected="CLARIFY";
    }else{
     const surfaces=plan.actions.map(a=>a.args.surface).sort().join(",");
     correct=plan.questions.length===0&&plan.actions.length===2&&surfaces==="M,O"&&plan.actions.every(a=>a.name==="set_tooth_surface"&&a.args.toothFDI===26&&(a.args.finding as Record<string,unknown>)?.condition==="caries"&&(a.args.finding as Record<string,unknown>)?.depth==="dentina_superficial");
     if(correct){
      const q=askVoiceConfirmation(name,args,plan.lines.join("; ")+" ¿Lo hago?");
      // Never grant approval; consume the synthetic token immediately to prevent replay.
      takeVoiceConfirmation(name,{...args,confirmationId:q.confirmationId});
      result=q;
     }
     expected="PENDING";
    }
   }
  }
  calls.push({name,correct});return result;
 }
 return {execute,calls,passed:(output:string)=>calls.length===1&&calls[0].correct&&output===expected};
}

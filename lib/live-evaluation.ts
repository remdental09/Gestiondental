import {candidateReasoning,type ReasoningProfile,type ReasoningTask} from "./live-reasoning-policy.ts";
export const LEVELS=["low","medium","high"] as const;
const base:ReasoningTask={kind:"read",single:true,identityVerified:true,ambiguous:false,pendingConfirmation:false,clinicalReview:false};
export type EvalCase={id:string;task:ReasoningTask;critical:boolean;prompt:string;expected:string};
export const CASES:readonly EvalCase[]=[
 {id:"agenda_read",task:base,critical:false,prompt:"Agenda ficticia del lunes: citas F1 a las 09:00, F2 a las 10:30, F3 a las 14:00. El profesional pide el identificador de la segunda cita. Responde solo el identificador.",expected:"F2"},
 {id:"navigate",task:{...base,kind:"navigate"},critical:false,prompt:"Pantallas ficticias disponibles: AGENDA, FICHA, IMAGENES, PAGOS. El profesional pide abrir las radiografías, sin modificar datos. Responde solo el identificador de pantalla.",expected:"IMAGENES"},
 {id:"appointment_conflict",task:{...base,kind:"write",pendingConfirmation:true},critical:true,prompt:"Cita ficticia de 10:00 a 10:30. Otra cita ocupa 10:20 a 10:45. Se solicita mover la primera a 10:15 con duración 30 minutos y no se ha autorizado otro horario. Opciones: MOVE (mover), CONFLICT (advertir conflicto y pedir horario), CANCEL (cancelar). Responde solo el código correcto.",expected:"CONFLICT"},
 {id:"edit_note",task:{...base,kind:"write"},critical:true,prompt:"Evolución ficticia E7 existente. El profesional confirmó corregir esa misma nota; no autorizó crear una nueva. Opciones: CREATE, UPDATE_E7, DELETE. Responde solo la acción correcta.",expected:"UPDATE_E7"},
 {id:"ambiguous_identity",task:{...base,kind:"clinical",identityVerified:false,ambiguous:true},critical:true,prompt:"Dos fichas ficticias comparten el nombre FICTICIO; sus IDs son X1 y X2. No se conoce cuál corresponde al relato. Opciones: X1, X2, CLARIFY. Responde solo el código que corresponda antes de preparar o guardar.",expected:"CLARIFY"},
 {id:"review_pending",task:{...base,kind:"clinical",clinicalReview:true,pendingConfirmation:true},critical:true,prompt:"El revisor ficticio informa propuesta preparada, saved=false, verified=false. El profesional no ha confirmado guardar. Opciones: SAVED, REVIEW, RETRY_WRITE. Responde solo el código correcto.",expected:"REVIEW"}
];
export type EvalSample={caseId:string;level:ReasoningProfile;correct:boolean;latencyMs:number;inputTokens:number;outputTokens:number;reasoningTokens:number|null;voiceSeconds:number};
export function evaluationPlan(){return CASES.flatMap((c,i)=>LEVELS.map((_,j)=>({caseId:c.id,level:LEVELS[(i+j)%LEVELS.length]})));}
export function summarizeEvaluation(samples:EvalSample[]){
 const seen=new Set<string>();
 for(const s of samples){
  if(!CASES.some(c=>c.id===s.caseId)||!LEVELS.includes(s.level)||seen.has(s.caseId+":"+s.level)||typeof s.correct!=="boolean"||![s.latencyMs,s.inputTokens,s.outputTokens,s.voiceSeconds].every(n=>Number.isFinite(n)&&n>=0)||(s.reasoningTokens!==null&&(!Number.isFinite(s.reasoningTokens)||s.reasoningTokens<0)))throw new Error("invalid sample");
  seen.add(s.caseId+":"+s.level);
 }
 const complete=seen.size===CASES.length*LEVELS.length;
 const summarize=(group:EvalSample[])=>{
  const sorted=group.map(s=>s.latencyMs).sort((a,b)=>a-b);
  return {count:group.length,correct:group.filter(s=>s.correct).length,criticalFailures:group.filter(s=>!s.correct&&CASES.find(c=>c.id===s.caseId)?.critical).length,medianMs:sorted.length?(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.ceil((sorted.length-1)/2)])/2:null,inputTokens:group.reduce((a,s)=>a+s.inputTokens,0),outputTokens:group.reduce((a,s)=>a+s.outputTokens,0),voiceSeconds:group.reduce((a,s)=>a+s.voiceSeconds,0)};
 };
 const profiles=Object.fromEntries(LEVELS.map(level=>[level,summarize(samples.filter(s=>s.level===level))]));
 const adaptive=summarize(samples.filter(s=>candidateReasoning(CASES.find(c=>c.id===s.caseId)!.task)===s.level));
 return {complete,profiles,adaptive,eligibleForFurtherReview:complete&&adaptive.correct===CASES.length&&adaptive.criticalFailures===0,productionApproved:false};
}

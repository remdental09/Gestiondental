import { isActiveBudgetSaveRequest, isBudgetSaveAffirmation, isBudgetSaveRequest, isBudgetUndefinedValueAuthorization } from "./niza-budget-presentation.ts";
import { traceHttp, type NizaTrace, type TraceCode } from "./live-diagnostic-trace.ts";

type Args = Record<string, unknown>;
type Handler = (name:string,args:Args,approved?:boolean) => Args | Promise<Args>;
type SaveFailure = {error:string;reason:string;details?:Args};
type Resolution = {args:Args}|SaveFailure;
const fail = (reason:string,error:string,details?:Args):SaveFailure => ({error,reason,...(details?{details}:{})});
const validPatient = (v:unknown):v is number => typeof v==="number" && Number.isSafeInteger(v) && v>0;
const validDraft = (v:unknown):v is string => typeof v==="string" && v.trim().length>0;
const defined = (v:unknown) => v !== undefined && v !== null && v !== "";
const stale = () => fail("save_context_changed","Cambió la sesión o la ficha. El borrador se conserva; confirma el contexto antes de guardar.");

/** Conserva las referencias explícitas y rechaza contextos incompatibles antes de escribir. */
export function selectBudgetRecoveryTarget(args:Args,rememberedDraft:unknown,rememberedPatient:unknown,visiblePatient:unknown):Args|null {
  if(defined(args.draftId)&&!validDraft(args.draftId)||defined(args.patientId)&&!validPatient(args.patientId))return null;
  const remembered=validPatient(rememberedPatient)?rememberedPatient:null;
  const visible=validPatient(visiblePatient)?visiblePatient:null;
  const requestedPatient=validPatient(args.patientId)?args.patientId:null;
  const priorDraft=validDraft(rememberedDraft)&&remembered!==null?rememberedDraft:null;
  const requestedDraft=validDraft(args.draftId)?args.draftId:null;
  if(remembered!==null&&visible!==null&&remembered!==visible)return null;
  if(requestedPatient!==null&&(remembered??visible)!==null&&requestedPatient!==(remembered??visible))return null;
  if(requestedDraft!==null&&priorDraft!==null&&requestedDraft!==priorDraft)return null;
  const draftId=requestedDraft??priorDraft,patientId=requestedPatient??remembered??visible;
  return {...(draftId!==null?{draftId}:{}),...(patientId!==null?{patientId}:{})};
}

function stageResult(value:Args):TraceCode {
  if (value.needsVoiceConfirmation===true || value.needsChoice===true || value.needsPriceDecision===true || value.pending===true) return "waiting";
  if (value.uncertain===true || value.saved===true && value.verified!==true) return "uncertain";
  const status=typeof value.httpStatus==="number"?value.httpStatus:typeof value.status==="number"?value.status:undefined;
  if (status!==undefined && (status<200||status>=300)) return traceHttp(status);
  return value.ok===true && value.saved!==false ? "ok" : value.ok===true && value.prepared===true ? "ok" : "failed";
}

/** Completa y verifica identidad y revisión desde el motor, sin navegar ni elegir entre varios borradores. */
async function resolveTarget(supplied:Args,activePatient:number|null,handler:Handler|undefined,current:()=>boolean,trace?:NizaTrace):Promise<Resolution> {
  if (!current()) return stale();
  if (!handler) return fail("editor_unavailable","El ejecutor de presupuestos no está disponible.");
  const draftId=validDraft(supplied.draftId)?supplied.draftId:undefined;
  const patientId=validPatient(supplied.patientId)?supplied.patientId:undefined;
  if (defined(supplied.draftId)&&!draftId || defined(supplied.patientId)&&patientId===undefined)
    return fail("draft_identity_invalid","La referencia del borrador o del paciente no es válida.");
  if (activePatient && !draftId && patientId!==undefined && patientId!==activePatient)
    return fail("patient_mismatch","Identifica el borrador y su paciente antes de guardar.");
  const query:Args = {...(draftId?{draftId}:{}),...(patientId!==undefined?{patientId}:!draftId&&activePatient?{patientId:activePatient}:{})};
  const read=async()=>await handler("get_budget_draft",query);
  const draft=trace?await trace.run("pre_read",read,stageResult):await read();
  if (!current()) return stale();
  if (draft.ok!==true) return fail(typeof draft.reason==="string"?draft.reason:"draft_read_failed",typeof draft.message==="string"?draft.message:"No se pudo consultar el borrador. El resultado del motor no fue válido.",draft);
  // Un resultado exitoso pero incompleto no significa que falte el borrador.
  if (!validDraft(draft.draftId)||!validPatient(draft.patientId)||typeof draft.revision!=="string"||!draft.revision.trim())
    return fail("draft_response_invalid","SpeakDent devolvió un borrador sin identidad o revisión verificable. No se guardó nada.");
  if (draftId&&draft.draftId!==draftId || patientId!==undefined&&draft.patientId!==patientId || activePatient&&patientId===undefined&&draft.patientId!==activePatient)
    return fail("patient_mismatch","La identidad devuelta no coincide con el borrador solicitado. No se guardó nada.");
  if (defined(supplied.revision)&&String(supplied.revision)!==draft.revision)
    return fail("stale_revision","El borrador cambió. Revisa su versión actual antes de guardar.",{conflict:true,revision:draft.revision,draftId:draft.draftId,patientId:draft.patientId});
  return {args:{patientId:draft.patientId,draftId:draft.draftId,revision:draft.revision,...(supplied.allowUndefinedValues===true?{allowUndefinedValues:true}:{})}};
}

/** Compatibilidad: una orden expresa prepara únicamente la referencia de guardado. */
export async function resolveBudgetSave(text:string,supplied:Args,activePatient:number|null,handler:Handler|undefined,current:()=>boolean):Promise<Resolution> {
  if (!isBudgetSaveRequest(text)) return fail("save_intent_required","Espera una orden expresa para guardar.");
  return resolveTarget(supplied,activePatient,handler,current);
}

const resultOf = (failure:SaveFailure):Args => ({...failure.details,ok:false,saved:false,reason:failure.reason,message:failure.error});
type SaveRun = {
  text:()=>string;
  supplied:Args;
  activePatient:number|null;
  handler:Handler|undefined;
  current:()=>boolean;
  confirmed:boolean;
  contextualRecovery?:boolean;
  offerConfirmation:(args:Args)=>Args;
  trace?:NizaTrace;
};

/** Voz y texto ejecutan la misma secuencia: autorización, lectura exacta, escritura y recibo.
 * Un sí sin autorización previa ofrece una confirmación ligada a ID/revisión; nunca guarda por sí mismo.
 * Antes de escribir vuelve a comprobar el turno (la transcripción puede completarse mientras llega la lectura).
 */
export async function runBudgetSave(options:SaveRun):Promise<Args> {
  const {supplied,activePatient,handler,current,confirmed,offerConfirmation,trace}=options;
  const auth=()=>options.contextualRecovery?(isActiveBudgetSaveRequest(options.text())?"direct":"none"):
    isBudgetSaveRequest(options.text())?"direct":isBudgetSaveAffirmation(options.text())?(confirmed?"confirmed":"offer"):"none";
  const first=auth();
  if (!current()) {trace?.add("context","failed");return resultOf(stale());}
  if (first==="none") {
    trace?.add("input","failed");
    return resultOf(fail("save_intent_required","El borrador sigue preparado. Para guardarlo, pide «guárdalo» o confirma la pregunta de guardado."));
  }
  const needsTarget=()=>auth()==="direct"&&!isActiveBudgetSaveRequest(options.text())&&!isBudgetUndefinedValueAuthorization(options.text())&&!validDraft(supplied.draftId)&&!validPatient(supplied.patientId);
  if(needsTarget()){trace?.add("context","failed");return resultOf(fail("draft_identity_required","Identifica el paciente o borrador exacto antes de guardar el presupuesto solicitado."));}
  trace?.add("input","ok");
  // Tras reconectar puede faltar la referencia local. Recuperar el contexto persistente
  // antes de escribir y conservar la elección cuando haya más de un borrador.
  let target=supplied;
  if(options.contextualRecovery&&!validDraft(target.draftId)) {
    if(!handler)return resultOf(fail("editor_unavailable","El ejecutor de presupuestos no está disponible."));
    const patient=validPatient(target.patientId)?target.patientId:activePatient;
    const status=await handler("get_budget_operation_status",patient?{patientId:patient}:{});
    if(!current())return resultOf(stale());
    if(status.ok!==true||!Array.isArray(status.openDrafts))
      return resultOf(fail("draft_read_failed","No se pudo recuperar el contexto del presupuesto.",status));
    const choices=status.openDrafts.filter((d):d is Args=>!!d&&typeof d==="object"&&
      validDraft(d.draftId)&&validPatient(d.patientId)&&(!patient||d.patientId===patient));
    const context=status.context&&typeof status.context==="object"?status.context as Args:{};
    const selected=validDraft(context.draftId)?choices.find(d=>d.draftId===context.draftId):undefined;
    const only=choices.length===1&&!validDraft(context.draftId)&&(!context.savedBudgetId||!!patient)?choices[0]:undefined;
    const chosen=selected??only;
    if(!chosen)return resultOf(fail(choices.length?"several_drafts":"no_open_draft",
      choices.length?"Elige cuál de los borradores deseas guardar.":"No hay un borrador abierto para guardar.",
      choices.length?{needsChoice:true,drafts:choices}:undefined));
    target={...target,draftId:chosen.draftId,patientId:chosen.patientId};
  }
  const resolved=await resolveTarget(target,activePatient,handler,current,trace);
  if ("error" in resolved) {trace?.add("context",resolved.details?.needsChoice===true?"waiting":"failed");return resultOf(resolved);}
  if (!current()) {trace?.add("context","failed");return resultOf(stale());}
  trace?.add("context","ok");
  const last=auth();
  if (last==="none") {
    trace?.add("input","failed");
    return resultOf(fail("save_intent_required","Cambió la orden de guardado. El borrador se conserva; indica si deseas guardarlo."));
  }
  if(needsTarget()){trace?.add("context","failed");return resultOf(fail("draft_identity_required","Identifica el paciente o borrador exacto antes de guardar el presupuesto solicitado."));}
  if (last==="offer") return {...offerConfirmation(resolved.args),saved:false};
  // La orden de guardar no autoriza por sí sola dejar prestaciones sin precio.
  // Un token exacto incluye esa decisión; si no existe, exigir que el turno la exprese.
  const writeArgs={...resolved.args};
  const acceptsUndefined=isBudgetUndefinedValueAuthorization(options.text());
  if(writeArgs.allowUndefinedValues===true&&!confirmed&&!acceptsUndefined)delete writeArgs.allowUndefinedValues;
  // No existe un camino alternativo de guardado que salte la lectura o la autorización.
  const write=async()=>await handler!("save_budget_draft",writeArgs,true);
  return trace?trace.run("write",write,stageResult):write();
}

/** Recuperación limitada: si ante una orden de guardar el modelo pide solo estado del borrador
 * ya identificado, ejecutar la orden real una vez. Una consulta normal de estado sigue siendo lectura.
 */
export function recoverSaveFromBudgetStatus(text:string,args:Args,draftId:string|null,patientId:number|null,alreadyAttempted:boolean):boolean {
  return !alreadyAttempted && isActiveBudgetSaveRequest(text) && !!draftId && validPatient(patientId) &&
    (!defined(args.patientId)||args.patientId===patientId);
}

import { isBudgetSaveDenied, isBudgetEditorSaveOrder, isActiveBudgetSaveRequest, isBudgetSaveAffirmation, isBudgetSaveRequest, isBudgetUndefinedValueAuthorization } from "./niza-budget-presentation.ts";
import { traceHttp, type NizaTrace, type TraceCode } from "./live-diagnostic-trace.ts";

/** Respuesta inequívoca a la pregunta de valores, no una observación de que falta el precio. */
export function explicitBudgetPriceAnswer(text:string):boolean {
  if(isBudgetUndefinedValueAuthorization(text))return true;
  if(/[¿?]/.test(text))return false;
  const normalized=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z ]/g," ").replace(/ +/g," ").trim().replace(/^(?:(?:niza|si|ok|dale|ya) )+/,"").replace(/ por favor$/,"");
  return /^(?:deja(?:lo|la|los|las)? (?:los precios |los valores )?(?:por definir|sin definir|sin (?:precio|valor))|(?:por definir|sin (?:precio|valor|precios|valores))(?: por ahora)?)$/.test(normalized);
}

/** La decisión pendiente pertenece a una revisión y a un turno posterior; otro dictado no es aceptación. */
export function budgetPriceAnswerForDraft(text:string, pending:{draftId:string;revision:string;turn:number}|null, draftId:unknown, revision:unknown, turn:number):boolean {
  return isBudgetUndefinedValueAuthorization(text)||!!pending&&pending.draftId===draftId&&pending.revision===revision&&turn===pending.turn+1&&explicitBudgetPriceAnswer(text);
}

/** Una confirmación de una revisión existente nunca puede convertirse en una composición de filas nuevas. */
export function budgetPriceReplyRequiresSave(text:string,pending:{draftId:string;revision:string;turn:number;redirectTurn?:number}|null,turn:number):boolean {
  return !!pending&&(turn===pending.turn+1||pending.redirectTurn!==undefined&&turn===pending.redirectTurn+1)&&!isBudgetSaveDenied(text)&&(explicitBudgetPriceAnswer(text)||isBudgetSaveAffirmation(text)||isActiveBudgetSaveRequest(text));
}

/** La decisión solo vale con el token aprobado y la identidad exacta que se preguntó. */
export function budgetPriceConfirmation(text:string,pending:{patientId:number;draftId:string;revision:string;turn:number;redirectTurn?:number}|null,args:Record<string,unknown>,turn:number,approved:boolean):boolean {
  return approved&&!!pending&&pending.patientId===args.patientId&&pending.draftId===args.draftId&&pending.revision===args.revision&&budgetPriceReplyRequiresSave(text,pending,turn);
}

/** Una nueva intervención de voz puede compartir turno técnico con la pregunta. */
export function budgetPriceAnswerTurn(pending:{turn:number}|null,turn:number,newSpeech:boolean):number {
  return pending&&newSpeech&&turn<=pending.turn?pending.turn+1:turn;
}

/** Un final anónimo no demuestra por sí solo que el sí se dijo después de la pregunta. */
export function budgetPriceFinalAuthorized(text:string,newFinal:boolean,textChannel:boolean,previousItem:string|null,currentItem:string|null):boolean {
  if(!newFinal)return false;
  return textChannel||!!previousItem&&!!currentItem&&previousItem!==currentItem;
}

/** Solo el ticket exacto de la pregunta de precios prevalece sobre una lista visible. */
export function isExactPendingPriceConfirmation(args:Record<string,unknown>,ticket:{id:string}|null,pending:{patientId:number;draftId:string;revision:string}|null):boolean {
  return !!ticket&&!!pending&&args.allowUndefinedValues===true&&args.confirmationId===ticket.id&&
    args.patientId===pending.patientId&&args.draftId===pending.draftId&&args.revision===pending.revision;
}

/** Con solo fragmentos, la respuesta de precio no puede convertirse en otra escritura. */
export function redirectPendingPrice(name:string,args:Record<string,unknown>,ticket:{id:string}|null,pending:{patientId:number;draftId:string;revision:string}|null,complete:boolean){
  if(complete||!ticket||!pending||!["make_budget","save_budget_draft"].includes(name))return null;
  if(name==="save_budget_draft"&&isExactPendingPriceConfirmation(args,ticket,pending))return null;
  const {patientId,draftId,revision}=pending;
  return {ok:false,saved:false,executed:false,reason:"price_reply_save_only",action:"save_budget_draft",arguments:{patientId,draftId,revision,allowUndefinedValues:true},confirmationId:ticket.id,
    message:"No se cambió nada. Solo si el profesional confirmó, usa save_budget_draft con los argumentos y confirmationId de la pregunta pendiente. No recompongas ni cambies de paciente."};
}

/** El audio debe comenzar después de ofrecer la pregunta, no solo terminar después. */
export function budgetPriceFinalAfterOffer(ticket:{turn:number;speech:number;finalSeq:number}|null,finalSeq:number,turn:number,speechOrigin:number|null,textChannel:boolean):boolean {
  return !!ticket&&finalSeq>ticket.finalSeq&&(textChannel?turn>ticket.turn:speechOrigin!==null&&speechOrigin>ticket.speech);
}

/** Una decisión para la pregunta pendiente requiere el mismo vínculo con el turno aunque no traiga token. */
export function budgetPriceDecisionUncorrelated(text:string,pending:unknown,correlated:boolean):boolean {
  return !!pending&&!correlated&&!isBudgetSaveDenied(text)&&(explicitBudgetPriceAnswer(text)||isBudgetSaveAffirmation(text)||isActiveBudgetSaveRequest(text));
}

/** Una respuesta no vinculada no autoriza guardar; permite una respuesta vinculada posterior. */
export function budgetPriceAfterUncorrelated<T extends {redirectTurn?:number}>(pending:T,turn:number,current=true):T {
  return current?{...pending,redirectTurn:turn}:pending;
}

/** Nunca consumir el token antes de validar texto final, contexto y respuesta. */
export function takeBudgetPriceConfirmation(text:string,final:boolean,pending:{patientId:number;draftId:string;revision:string;turn:number;redirectTurn?:number}|null,args:Record<string,unknown>,turn:number,ticketMatches:boolean,take:()=>boolean):boolean {
  return final&&budgetPriceConfirmation(text,pending,args,turn,ticketMatches)&&take();
}

type Args = Record<string, unknown>;
type Handler = (name:string,args:Args,approved?:boolean) => Args | Promise<Args>;
type SaveFailure = {error:string;reason:string;details?:Args};
type Resolution = {args:Args}|SaveFailure;
const fail = (reason:string,error:string,details?:Args):SaveFailure => ({error,reason,...(details?{details}:{})});
const validPatient = (v:unknown):v is number => typeof v==="number" && Number.isSafeInteger(v) && v>0;
const validDraft = (v:unknown):v is string => typeof v==="string" && v.trim().length>0;
const defined = (v:unknown) => v !== undefined && v !== null && v !== "";
const stale = () => fail("save_context_changed","Cambió la sesión o la ficha. El borrador se conserva; confirma el contexto antes de guardar.");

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
  serverTarget?:boolean;
  contextualRecovery?:boolean;
  /** La transcripción de la orden no llegó (voz): se sigue el camino del chat, una pregunta hablada atada al borrador exacto. */
  transcriptMissing?:boolean;
  /** Como la receta: la llamada de Niza a guardar basta (voz o chat); solo una negativa explícita la frena. Sin preguntas ni texto previo. */
  trustModelCall?:boolean;
  /** La voz parcial puede vetar, nunca autorizar. */
  denied?:()=>boolean;
  editorControl?:boolean;
  /** ¿El profesional ya respondió, para este borrador, que lo guarda con valores por definir? */
  undefinedAccepted?:(draftId:unknown,revision:unknown)=>boolean;
  offerConfirmation:(args:Args)=>Args;
  trace?:NizaTrace;
};

/** Voz y texto ejecutan la misma secuencia: autorización, lectura exacta, escritura y recibo.
 * Un sí sin autorización previa ofrece una confirmación ligada a ID/revisión; nunca guarda por sí mismo.
 * Antes de escribir vuelve a comprobar el turno (la transcripción puede completarse mientras llega la lectura).
 */
export async function runBudgetSave(options:SaveRun):Promise<Args> {
  const {supplied,activePatient,handler,current,confirmed,offerConfirmation,trace}=options;
  const editorOrder=()=>isActiveBudgetSaveRequest(options.text())||isBudgetUndefinedValueAuthorization(options.text())||isBudgetEditorSaveOrder(options.text());
  const auth=()=>options.trustModelCall?(isBudgetSaveDenied(options.text())?"none":"direct"):options.editorControl?(editorOrder()?"direct":"none"):options.contextualRecovery?(isActiveBudgetSaveRequest(options.text())||isBudgetUndefinedValueAuthorization(options.text())?"direct":"none"):
    isBudgetSaveRequest(options.text())?"direct":isBudgetSaveAffirmation(options.text())?(confirmed?"confirmed":"offer"):"none";
  // Sin transcripción no hay texto que autorice: el «sí» hablado, con su confirmationId atado al borrador y a su revisión, hace de orden.
  const authorize=():"direct"|"confirmed"|"offer"|"none"=>{if(options.denied?.())return "none";const a=auth();return a==="none"&&options.transcriptMissing&&!options.editorControl?(confirmed?"confirmed":"offer"):a;};
  const first=authorize();
  if (!current()) {trace?.add("context","failed");return resultOf(stale());}
  if (first==="none") {
    trace?.add("input","failed");
    return resultOf(fail("save_intent_required","El borrador sigue preparado. Para guardarlo, pide «guárdalo» o confirma la pregunta de guardado."));
  }
  const needsTarget=()=>!options.trustModelCall&&auth()==="direct"&&!options.editorControl&&!isActiveBudgetSaveRequest(options.text())&&!isBudgetUndefinedValueAuthorization(options.text())&&!validDraft(supplied.draftId)&&!validPatient(supplied.patientId);
  if(needsTarget()){trace?.add("context","failed");return resultOf(fail("draft_identity_required","Identifica el paciente o borrador exacto antes de guardar el presupuesto solicitado."));}
  trace?.add("input","ok");
  // El coordinador ya resuelve y relee el borrador en la misma operación.
  // Solo omitir el viaje previo cuando la revisión exacta está vinculada.
  const direct=options.serverTarget&&handler&&validDraft(supplied.draftId)&&validPatient(supplied.patientId)&&
    (!activePatient||activePatient===supplied.patientId)&&typeof supplied.revision==="string"&&/^[1-9]\d*$/.test(supplied.revision);
  const resolved:Resolution=direct?{args:{draftId:supplied.draftId,patientId:supplied.patientId,revision:supplied.revision,
    ...(supplied.allowUndefinedValues===true?{allowUndefinedValues:true}:{})}}:
    await resolveTarget(supplied,activePatient,handler,current,trace);
  if ("error" in resolved) {trace?.add("context",resolved.details?.needsChoice===true?"waiting":"failed");return resultOf(resolved);}
  if (!current()) {trace?.add("context","failed");return resultOf(stale());}
  trace?.add("context","ok");
  const last=authorize();
  if (last==="none") {
    trace?.add("input","failed");
    return resultOf(fail("save_intent_required","Cambió la orden de guardado. El borrador se conserva; indica si deseas guardarlo."));
  }
  if(needsTarget()){trace?.add("context","failed");return resultOf(fail("draft_identity_required","Identifica el paciente o borrador exacto antes de guardar el presupuesto solicitado."));}
  if (last==="offer") return {...offerConfirmation(resolved.args),saved:false};
  // La orden de guardar no autoriza por sí sola dejar prestaciones sin precio.
  // Un token exacto incluye esa decisión; si no existe, exigir que el turno la exprese.
  const writeArgs={...resolved.args};
  const acceptsUndefined=isBudgetUndefinedValueAuthorization(options.text())||options.undefinedAccepted?.(writeArgs.draftId,writeArgs.revision)===true;
  if(acceptsUndefined)writeArgs.allowUndefinedValues=true;
  else if(writeArgs.allowUndefinedValues===true&&!confirmed)delete writeArgs.allowUndefinedValues;
  // No existe un camino alternativo de guardado que salte la lectura o la autorización.
  const write=async()=>await handler!("save_budget_draft",writeArgs,true);
  const result=await (trace?trace.run("write",write,stageResult):write());
  // No volver a componer las mismas prestaciones ni preguntar indefinidamente. La respuesta afirmativa
  // tiene una única ruta: autorización ligada a este borrador y revisión, y luego el mismo guardado.
  if(result.needsPriceDecision===true&&current()&&result.draftId===writeArgs.draftId&&result.revision===writeArgs.revision&&writeArgs.allowUndefinedValues!==true){
    return {...result,patientId:writeArgs.patientId,...offerConfirmation({...writeArgs,allowUndefinedValues:true}),saved:false};
  }
  return result;
}

/** Recuperación limitada: si ante una orden de guardar el modelo pide solo estado del borrador
 * ya identificado, ejecutar la orden real una vez. Una consulta normal de estado sigue siendo lectura.
 */
export function recoverSaveFromBudgetStatus(text:string,args:Args,draftId:string|null,patientId:number|null,alreadyAttempted:boolean):boolean {
  return !alreadyAttempted && isActiveBudgetSaveRequest(text) && !!draftId && validPatient(patientId) &&
    (!defined(args.patientId)||args.patientId===patientId);
}

// Una lista leída por voz no abre el editor. Conservamos solo la identidad de una
// opción inequívoca y su revisión, sin nombres, importes ni prestaciones.
export function singleListedBudget(result:Args,scope:unknown) {
  if(result.ok!==true||result.count!==1||!Array.isArray(result.drafts)||result.drafts.length!==1)return null;
  const d=result.drafts[0];
  if(!d||!validPatient(d.patientId)||!validDraft(d.draftId)||!validDraft(d.revision)||
     !["draft","editing","ready","error"].includes(d.status)||defined(scope)&&scope!==d.patientId)return null;
  return {patientId:d.patientId as number,draftId:d.draftId as string,revision:d.revision as string};
}


import { isBudgetSaveRequest } from "./niza-budget-presentation.ts";

type Args = Record<string, unknown>;
type Handler = (name:string,args:Args) => Args | Promise<Args>;

/**
 * Completa la identificación técnica del borrador que se ordena guardar.
 * El borrador vive en el servidor: si esta sesión no recuerda cuál era (cambio de voz a texto, sesión nueva,
 * recarga), se le pregunta al motor por el único borrador abierto pertinente en vez de fallar con «no hay borrador».
 */
export async function resolveBudgetSave(
  text:string, supplied:Args, activePatient:number|null, handler:Handler|undefined, current:()=>boolean
):Promise<{args:Args}|{error:string}> {
  if (!isBudgetSaveRequest(text)) return {error:"Espera una orden expresa para guardar."};
  if (activePatient && supplied.draftId === undefined && supplied.patientId !== undefined && supplied.patientId !== activePatient)
    return {error:"Identifica el borrador y su paciente antes de guardar."};
  if (!handler || !current()) return {error:"El editor del presupuesto no está disponible."};
  const query:Args = typeof supplied.draftId==="string" ? {draftId:supplied.draftId,...(typeof supplied.patientId==="number"?{patientId:supplied.patientId}:{})} :
    typeof supplied.patientId==="number" ? {patientId:supplied.patientId} : activePatient ? {patientId:activePatient} : {};
  const draft=await handler("get_budget_draft",query);
  if (!current()) return {error:"Cambió la sesión. Revisa el borrador antes de guardar."};
  if (draft.ok!==true || typeof draft.patientId!=="number" || typeof draft.revision!=="string" || (activePatient && draft.patientId!==activePatient && query.draftId===undefined))
    return {error:typeof draft.message==="string"?draft.message:"No se encontró el borrador activo."};
  if (supplied.revision!==undefined && String(supplied.revision)!==draft.revision)
    return {error:"El borrador cambió. Revisa su versión actual antes de guardar."};
  return {args:{...supplied,patientId:draft.patientId,...(typeof draft.draftId==="string"?{draftId:draft.draftId}:{}),revision:draft.revision}};
}

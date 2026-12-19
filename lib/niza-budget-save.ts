import { isBudgetSaveRequest } from "./niza-budget-presentation.ts";

type Args = Record<string, unknown>;
type Handler = (name:string,args:Args) => Args | Promise<Args>;

/** Completa únicamente la revisión técnica del borrador identificado en esta sesión. */
export async function resolveBudgetSave(
  text:string, supplied:Args, activePatient:number|null, handler:Handler|undefined, current:()=>boolean
):Promise<{args:Args}|{error:string}> {
  if (!isBudgetSaveRequest(text)) return {error:"Espera una orden expresa para guardar."};
  if (!activePatient || supplied.patientId !== undefined && supplied.patientId !== activePatient)
    return {error:"Identifica el borrador y su paciente antes de guardar."};
  if (!handler || !current()) return {error:"El editor del presupuesto no está disponible."};
  const draft=await handler("get_budget_draft",{patientId:activePatient});
  if (!current()) return {error:"Cambió la sesión. Revisa el borrador antes de guardar."};
  if (draft.ok!==true || draft.patientId!==activePatient || typeof draft.revision!=="string")
    return {error:typeof draft.message==="string"?draft.message:"No se encontró el borrador activo."};
  if (supplied.revision!==undefined && supplied.revision!==draft.revision)
    return {error:"El borrador cambió. Revisa su versión actual antes de guardar."};
  return {args:{...supplied,patientId:activePatient,revision:draft.revision}};
}

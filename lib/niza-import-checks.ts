import { decodeBudgetData, normalizeBudgetItems, sameBudgetContents } from "./budget-plans.ts";

/** Estado usado tanto al guardar como al verificar la importación. */
export function importedPlanStatus(value:unknown):string {
  return (typeof value==="string" ? value.trim().slice(0,60) : "") || "Importado";
}

/** Un presupuesto existente solo se concilia si coinciden el estado y las prestaciones. */
export function matchesImportedPlan(stored:{status:string;items:string},source:{status:unknown;items:unknown}|null|undefined):boolean {
  if(!source || stored.status!==importedPlanStatus(source.status))return false;
  try {
    const expected=normalizeBudgetItems(source.items);
    return !!expected && sameBudgetContents(decodeBudgetData(stored.items).items,expected);
  } catch { return false; }
}

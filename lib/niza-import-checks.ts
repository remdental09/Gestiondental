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

/** Usa las mismas reglas de escritura al comprobar pagos ya existentes. */
export function importedPaymentDetails(source:{method:unknown;concept:unknown}) {
  return {
    method:(typeof source.method==="string" ? source.method.trim().slice(0,40) : "") || "otro",
    concept:typeof source.concept==="string" ? source.concept.trim().slice(0,200) : "",
  };
}
export function matchesImportedPayment(
  stored:{requestId:string|null;amount:number;paidOn:string;method:string;concept:string},
  source:{requestId:string;amount:number;paidOn:string;method:unknown;concept:unknown}
):boolean {
  const details=importedPaymentDetails(source);
  return stored.requestId===source.requestId && stored.amount===source.amount &&
    stored.paidOn===source.paidOn && stored.method===details.method && stored.concept===details.concept;
}

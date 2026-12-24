// Solo motivos generados por la validación, sin texto del paciente ni de la prestación.
const fixed={
  empty_items:"Agrega al menos una prestación.",
  missing_title:"Falta el nombre del presupuesto.",
  invalid_revision:"Revisión inválida.",
  missing_draft:"Ese borrador no existe o no pertenece a tu cuenta en esta clínica.",
  patient_mismatch:"Ese borrador pertenece a otra ficha. No se cambió nada.",
  draft_discarded:"Ese borrador fue descartado. No se guardó nada.",
  permission:"Tu rol no permite acceder a Presupuestos en esta clínica.",
} as const;
type FixedKind=keyof typeof fixed;
export type BudgetDiagnostic = {kind:"missing_name";item:number} | {kind:FixedKind};

export function budgetDiagnostic(value:Record<string,unknown>):BudgetDiagnostic|undefined {
  if(value.ok!==false || typeof value.message!=="string")return;
  const text=value.message.trim();
  const known=(Object.keys(fixed) as FixedKind[]).find(kind=>fixed[kind]===text);
  if(known)return {kind:known};
  const match=/^Prestación ([1-9]\d{0,2}): falta el nombre de la prestación\.$/u.exec(text);
  if(match && Number(match[1])<=500)return {kind:"missing_name",item:Number(match[1])};
}

export function validBudgetDiagnostic(value:unknown):value is BudgetDiagnostic {
  if(!value || typeof value!=="object" || Array.isArray(value))return false;
  const data=value as Record<string,unknown>;
  if(typeof data.kind==="string" && Object.hasOwn(fixed,data.kind))return Object.keys(data).length===1;
  return data.kind==="missing_name" && Object.keys(data).length===2 &&
    typeof data.item==="number" && Number.isSafeInteger(data.item) && data.item>=1 && data.item<=500;
}

export function budgetDiagnosticText(value:BudgetDiagnostic):string {
  return value.kind==="missing_name"?`Prestación ${value.item}: falta el nombre de la prestación.`:fixed[value.kind];
}

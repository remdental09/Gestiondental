// Catálogo cerrado. No se copian texto, comandos, rutas ni ejemplos del informe.
export const repairs={
  "budget-status-loop":{
    proposal:"Cortar consultas repetidas del mismo turno de guardado. Con un único borrador de la ficha activa indicar el guardado por ID y revisión. Si falta identidad, pedir aclaración.",
    regression:"Tres consultas en la misma orden deben producir una lectura y una indicación concreta. Una consulta normal sigue siendo de lectura.",
  },
  "budget-missing-name":{
    proposal:"Conservar el rechazo y el borrador. Preguntar el nombre de la prestación indicada antes de editar o volver a guardar.",
    regression:"Ante una fila sin nombre devolver una pregunta para esa fila, sin reintentar, inventar datos ni declarar éxito.",
  }
} as const;
export type Repair=keyof typeof repairs;
export function matchRepair(p:{tool:string;result:string;signal:string;reason?:unknown;stages?:unknown}):Repair|null{
  if(!Array.isArray(p.stages)||p.stages.length>32||!p.stages.every(s=>typeof s==="string"))return null;
  const s=p.stages as string[];
  if(p.tool==="intent_review"&&p.result==="omitted"&&p.signal==="intent_missing"&&
    s.includes("want_save_budget.failed")&&s.filter(v=>v==="assist_get_budget_operation_status.ok").length>=3&&
    !s.some(v=>v.startsWith("link_")||v.startsWith("multiple_")||v.startsWith("voice_overflow")||v.startsWith("voice_missing")||v.startsWith("voice_partial")||
      v.startsWith("want_")&&v!=="want_save_budget.failed"))return "budget-status-loop";
  if(p.tool==="save_budget_draft"&&p.result==="failed"&&p.signal==="content"&&p.reason==="missing_name"&&
    s.includes("write.failed")&&s.includes("content.blocked")&&!s.includes("write.ok"))return "budget-missing-name";
  return null;
}

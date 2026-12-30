// Códigos cerrados. No se persiste voz, contenido del borrador ni argumentos.
export const unlockStops={
  unlock_read_failed:"No se pudo consultar el bloqueo vigente",
  unlock_missing:"Falta la lectura vigente del bloqueo",
  unlock_scope:"El alcance no corresponde a una fecha individual",
  unlock_order:"No se pudo distinguir una orden directa",
  unlock_unclear:"No quedó claro qué bloqueo quitar",
  unlock_corrected:"La orden se corrigió o cambió de alcance",
  unlock_date:"La fecha indicada no coincide con la solicitada",
  unlock_input:"Entrada de voz pendiente de resolver",
  unlock_context:"Cambió el contexto de la agenda",
  unlock_patient:"Cambió la ficha durante el desbloqueo",
  unlock_turn:"La consulta pertenece a otro turno",
  unlock_expired:"La lectura de la agenda venció",
  unlock_range:"La lectura no corresponde a la fecha solicitada",
  unlock_page:"El listado de bloqueos está incompleto",
  unlock_absent:"No existe bloqueo activo en la fecha",
  unlock_ambiguous:"La fecha no identifica un único bloqueo",
  unlock_identity:"El bloqueo seleccionado no coincide",
  unlock_revision:"La versión del bloqueo no coincide",
  unlock_details:"Los datos no coinciden con el horario listado",
  unlock_hours:"Se pidió solo una parte del horario",
  unlock_receipt:"No se verificó el desbloqueo solicitado",
} as const;
export type UnlockStop=keyof typeof unlockStops;

export const editStops={
  ...unlockStops,
  edit_agenda_changed:"Cambió el contexto de la agenda",
  edit_block_date:"La fecha del bloqueo no coincide con la orden",
  edit_incomplete:"Faltan datos de la orden de edición",
  edit_list_changed:"Cambió la lista de borradores",
  edit_list_target:"La lista no identifica un solo borrador",
  edit_review:"La propuesta requiere revisión antes de ejecutar",
  edit_step_closed:"Paso ya verificado u omitido",
  edit_step_pending:"Hay otro paso pendiente anterior",
  edit_step_uncertain:"Un intento anterior requiere relectura",
  edit_step_expired:"Venció el seguimiento de la orden",
  edit_step_patient:"La ficha no coincide con el seguimiento",
} as const;
export type EditStep=Extract<keyof typeof editStops,`edit_step_${string}`>;
export function isEditStop(value:unknown):value is keyof typeof editStops{
  return typeof value==="string"&&Object.hasOwn(editStops,value);
}

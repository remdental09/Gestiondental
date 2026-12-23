// Quién autoriza «mostrar» (regresión del 19-dic-2026, commit 64b27e1): la regla «solo una petición expresa abre una vista»
// es del TELÉFONO (MOBILE_DISPLAY_INSTRUCTION). En el computador Niza siempre pudo llevar la vista al lugar pedido
// (scroll, fichas, pestañas) sin que el profesional dijera «muéstrame». Además, la orden de este turno no se compara por texto:
// la transcripción se revisa después de la llamada («…muéstrame la ficha de Ana» llega parcial y luego completa) y eso
// bloqueaba la acción con «Cambió la ficha». El turno es el mismo mientras no empiece otra intervención.
import { explicitMobileDisplay } from "./live-show-phrase.ts";

export type DisplayGateInput = {
  /** Navegador de teléfono (iPhone/Android): solo ahí una petición expresa autoriza mostrar. */
  mobile: boolean;
  /** Transcripción más reciente del turno. */
  latest: string;
  /** Transcripción que había cuando entró la llamada (puede estar incompleta). */
  atCall: string;
  /** ¿Sigue siendo la misma intervención del profesional que originó la llamada? */
  sameTurn: boolean;
};

export function displayGate({ mobile, latest, atCall, sameTurn }: DisplayGateInput) {
  const explicit = sameTurn && (explicitMobileDisplay(latest) || (!latest.trim() && explicitMobileDisplay(atCall)));
  return { explicit, allowed: explicit || !mobile };
}

/** Verifica identidad sin prometer que se leyeron datos que todavía requieren su herramienta. */
export function internalRecordResult(requestedId: number, verifiedId: number | undefined, current: boolean) {
  if (!current || !Number.isSafeInteger(requestedId) || requestedId <= 0 || requestedId !== verifiedId)
    return { ok:false, internalAccess:false, message:"No pude verificar la ficha solicitada. Vuelve a identificar al paciente antes de consultar." };
  // shown se reserva para órdenes visuales. El orquestador considera shown=false un fallo.
  return { ok:true, found:true, internalAccess:true, patientId:requestedId, displayed:false,
    message:"Ficha identificada en manos libres. Continúa por voz sin cambiar la pantalla. Consulta con este patientId los datos pedidos mediante get_patient_record, list_patient_evolutions, get_evolution o read_patient_anamnesis. No anuncies fallos de apertura ni pidas mostrarla." };
}

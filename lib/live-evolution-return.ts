// Volver a manos libres después de revisar y guardar una evolución por voz (Luis, 16-dic-2026, Android:
// «la muestra, pero después no vuelve al dictado… deja a la vista la ficha»).
//
// En manos libres, si el profesional pidió ver la evolución («muéstrame»), la pantalla del micrófono se retira y queda la
// ficha a la vista con la franja delgada. Al guardar con su «sí», la ventana del dictado se cerraba sola (PR 937) pero nadie
// devolvía la pantalla del micrófono: quedaba la ficha hasta colgar o decir «vuelve al micrófono».
//
// Regla: guardada (verificada o parcial: la ventana se cierra sola) → vuelve sola a manos libres. Si quedó algo que mirar (no se
// pudo verificar y la ventana sigue abierta), no se vuelve sola y Niza pregunta si vuelve.

// Este archivo solo decide qué se ve y devuelve datos (backToMicrophone, reviewLeftOpen). Qué dice Niza con ellos está
// en la sección clínica de lib/niza-instructions.ts (una regla de Niza vive en un solo lugar, AGENTS.md).

export type EvolutionSavedView = {
  /** Retirar la ficha y devolver la pantalla del micrófono ahora. */
  returnToMic: boolean;
  /** Campos que se suman al resultado de save_clinical_review (vacío si no cambia nada). */
  fields: { backToMicrophone?: true; reviewLeftOpen?: true };
};

/**
 * Qué hacer con la pantalla tras save_clinical_review.
 * `handsFree` = Niza manos libres con pantalla del micrófono (botón flotante del teléfono, modo «manos»);
 * `micVisible` = la pantalla del micrófono ya está a la vista (no se había pedido «muéstrame»).
 * Un guardado parcial también cierra la ventana (voiceSavedClosesWindow) y vuelve: lo pendiente lo dice Niza desde el comprobante.
 */
export function evolutionSavedView(input: { saved: boolean; windowClosed: boolean; handsFree: boolean; micVisible: boolean; pendingDraft?: boolean }): EvolutionSavedView {
  const none: EvolutionSavedView = { returnToMic: false, fields: {} };
  if (!input.handsFree || !input.saved || input.pendingDraft) return none;
  if (!input.windowClosed) return { returnToMic: false, fields: { reviewLeftOpen: true } };
  return input.micVisible ? none : { returnToMic: true, fields: { backToMicrophone: true } };
}

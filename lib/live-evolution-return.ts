// Volver a manos libres después de revisar y guardar una evolución por voz (Luis, 16-dic-2026, Android:
// «la muestra, pero después no vuelve al dictado… deja a la vista la ficha»).
//
// En manos libres, si el profesional pidió ver la evolución («muéstrame»), la pantalla del micrófono se retira y queda la
// ficha a la vista con la franja delgada. Al guardar con su «sí», la ventana del dictado se cerraba sola (PR 937) pero nadie
// devolvía la pantalla del micrófono: quedaba la ficha hasta colgar o decir «vuelve al micrófono».
//
// Regla: guardada y verificada (la ventana se cierra sola) → vuelve sola a manos libres. Si quedó algo que mirar (no se
// pudo verificar y la ventana sigue abierta), no se vuelve sola: Niza pregunta «¿Vuelvo a manos libres?».

export type EvolutionSavedView = {
  /** Retirar la ficha y devolver la pantalla del micrófono ahora. */
  returnToMic: boolean;
  /** Texto para Niza (no se muestra al profesional); vacío si no hay nada que decir. */
  note: string;
};

export const EVOLUTION_BACK_TO_MIC_NOTE = "Volví sola a la pantalla del micrófono (manos libres): la evolución quedó guardada y la ventana se cerró. Di solo que quedó guardada; no llames show_app ni show_microphone y no vuelvas a abrir la ficha si no lo pide.";
export const EVOLUTION_ASK_BACK_NOTE = "La ventana de la evolución quedó a la vista para revisarla. Después de decir el resultado en una frase, pregunta «¿Vuelvo a manos libres?»; con su sí, llama show_microphone.";

/**
 * Qué hacer con la pantalla tras save_clinical_review.
 * `handsFree` = Niza manos libres con pantalla del micrófono (botón flotante del teléfono, modo «manos»);
 * `micVisible` = la pantalla del micrófono ya está a la vista (no se había pedido «muéstrame»).
 */
export function evolutionSavedView(input: { saved: boolean; windowClosed: boolean; handsFree: boolean; micVisible: boolean; pendingDraft?: boolean }): EvolutionSavedView {
  if (!input.handsFree || !input.saved || input.pendingDraft) return { returnToMic: false, note: "" };
  if (!input.windowClosed) return { returnToMic: false, note: EVOLUTION_ASK_BACK_NOTE };
  return input.micVisible ? { returnToMic: false, note: "" } : { returnToMic: true, note: EVOLUTION_BACK_TO_MIC_NOTE };
}

/** Micrófono de la evolución (botón «Dictar» de la ficha) y micrófono de Niza, coordinados (14-dic-2026).
 * Si el profesional graba una evolución con el botón de la ficha mientras Niza está conectada, Niza oía el dictado
 * como si fuera para ella y respondía o intentaba procesarlo por su cuenta. Mientras ese micrófono graba, el de
 * Niza se silencia (la pista sigue en la llamada, sin cortar la conversación) y se reabre apenas se detiene.
 */
export const EVOLUTION_MIC_EVENT = "gd-evolution-mic";

/** ¿Va abierto el micrófono de Niza? Cerrado si graba la evolución o si la media dúplex lo silenció. */
export function nizaMicOpen(evolutionRecording: boolean, halfDuplexMuted: boolean): boolean {
  return !evolutionRecording && !halfDuplexMuted;
}

/** Lo avisa la ventana de dictado de la ficha al empezar y al terminar de grabar. */
export function announceEvolutionMic(active: boolean, target: Pick<EventTarget, "dispatchEvent"> | undefined = typeof window === "undefined" ? undefined : window): void {
  target?.dispatchEvent(new CustomEvent(EVOLUTION_MIC_EVENT, { detail: { active } }));
}

export function evolutionMicActive(event: Event): boolean {
  return (event as CustomEvent<{ active?: unknown }>).detail?.active === true;
}

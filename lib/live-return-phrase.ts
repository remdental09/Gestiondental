// «Vuelve al micrófono» sin depender de que el modelo llame show_microphone (Luis, 16-dic-2026: al consultar una evolución
// la ficha quedaba a la vista y Niza no hacía caso a «vuelve al micrófono» / «vuelve a manos libres»).
//
// Igual que colgar (lib/live-hangup.ts), la app escucha la transcripción del profesional y, si la frase COMPLETA es la orden
// de volver a la pantalla del micrófono, la ejecuta ella misma (devuelve la pantalla; no toca datos). Solo cuenta la frase
// entera: «vuelve al micrófono de la radiografía» o un dictado que la contenga no la activa.
import { normalizeHangUp } from "./live-hangup.ts";

const NAME = "(?:niza|nisa|nissa|nizza)";
const ORDER = [
  "(?:vuelve|vuelva|volver|volvamos|regresa|regresar|regresemos|devuelveme|devuelve|pasa|pasar|pasemos|ve|ir|vamos) (?:otra vez |de nuevo |nuevamente )?(?:al|a la|a|en)? ?(?:(?:la )?pantalla (?:grande )?(?:del |de )?microfono|(?:el )?microfono|(?:el )?modo manos libres|manos libres|(?:el )?dictado)",
  "(?:pantalla del microfono|modo manos libres)",
];
const FILLER = [NAME, "ya", "ok", "oka", "okey", "okay", "bueno", "listo", "lista", "perfecto", "dale", "vale", "oye", "gracias", "muchas gracias", "entonces", "y", "por favor", "porfa", "ahora", "nomas", "no mas", "eso", "eso es todo", "ahi", "ahi esta", "ya vi", "ya lo vi", "ya esta", "ya vi eso", "no mas por ahora", "sigamos"];
const SEQUENCE = new RegExp("^(?:(?:" + FILLER.join("|") + ") )*(?:" + ORDER.join("|") + ")(?: (?:" + FILLER.join("|") + "))*$");

/** ¿La frase completa del profesional es la orden de volver a la pantalla del micrófono (manos libres)? */
export function isReturnToMicPhrase(text: string): boolean {
  const clean = normalizeHangUp(text);
  if (!clean || clean.length > 90) return false;
  return SEQUENCE.test(clean);
}

/** Igual que endsWithHangUp: la orden también puede venir al final de una intervención («Ya la vi. Vuelve al micrófono»). */
export function endsWithReturnToMic(text: string): boolean {
  if (isReturnToMicPhrase(text)) return true;
  const sentences = text.split(/[.!?¡¿;]+/).map(part => part.trim()).filter(Boolean);
  for (let i = sentences.length - 1; i > 0; i--) {
    if (isReturnToMicPhrase(sentences.slice(i).join(" "))) return true;
  }
  return false;
}

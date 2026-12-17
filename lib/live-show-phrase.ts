// «Muéstrame lo que estás viendo / la pantalla» sin depender de que el modelo encadene varias funciones (Luis, 16-dic-2026:
// «optimiza el tema de muéstrame la pantalla… se lo tuve que repetir dos veces»). Igual que «vuelve al micrófono»
// (lib/live-return-phrase.ts), la app escucha la transcripción y, si la frase COMPLETA pide ver la pantalla tal como está,
// retira la pantalla del micrófono y deja a la vista lo abierto. Pedidos que nombran otra cosa («muéstrame la radiografía»,
// «muéstrame eso») los sigue resolviendo Niza: primero abre lo pedido y luego muestra.
import { normalizeHangUp } from "./live-hangup.ts";

const NAME = "(?:niza|nisa|nissa|nizza)";
const VERB = "(?:muestrame|muestra|ensename|quiero ver|dejame ver|dame a ver|ponme|pon|ver)";
const WHAT = [
  "(?:(?:lo )?que (?:estas viendo|estas mirando|ves|tienes|tienes ahi|tienes en pantalla|tienes en la pantalla|hay en pantalla|hay en la pantalla))",
  "(?:la |tu )?pantalla(?: (?:del |de )?(?:software|speakdent|spikedent|la aplicacion|la app|el computador|el telefono|el celular))?",
  "(?:el |la )?(?:software|speakdent|aplicacion|app)",
  "(?:en |a )(?:la )?pantalla(?: grande)?",
  "(?:lo que |eso que )(?:abriste|hiciste|encontraste|dejaste abierto)",
];
const FILLER = [NAME, "ya", "ok", "oka", "okey", "okay", "bueno", "listo", "lista", "perfecto", "dale", "vale", "oye", "por favor", "porfa", "ahora", "nomas", "no mas", "entonces", "y", "a ver", "centrado", "centrada", "bien", "en la pantalla", "en pantalla"];
const SEQUENCE = new RegExp("^(?:(?:" + FILLER.join("|") + ") )*" + VERB + " (?:" + WHAT.join("|") + ")(?: (?:" + FILLER.join("|") + "))*$");

/** ¿La frase completa del profesional pide ver la pantalla de SpeakDent tal como está (sin nombrar otra cosa)? */
export function isShowScreenPhrase(text: string): boolean {
  const clean = normalizeHangUp(text);
  if (!clean || clean.length > 90) return false;
  return SEQUENCE.test(clean);
}

/** La orden también puede venir al final de una intervención («Ya terminé. Muéstrame la pantalla»). */
export function endsWithShowScreen(text: string): boolean {
  if (isShowScreenPhrase(text)) return true;
  const sentences = text.split(/[.!?¡¿;]+/).map(part => part.trim()).filter(Boolean);
  for (let i = sentences.length - 1; i > 0; i--) {
    if (isShowScreenPhrase(sentences.slice(i).join(" "))) return true;
  }
  return false;
}

// Comparar lo que dice el profesional con los textos de la pantalla (botones, listas y cajas), sin tildes ni mayúsculas.
export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** `dialog`: la ventana que contiene el botón (si está en una); solo ahí dos «Cerrar» idénticos se tratan como el mismo. */
export type ButtonInfo = { label: string; index: number; context?: string; dialog?: unknown; rank?: number };

const DESTRUCTIVE_WORD = /\b(eliminar|elimina|borrar|borra|anular|anula|quitar|quita|descartar|descarta|retirar|retira|desactivar)\b/;
/** ¿La etiqueta es de borrar algo y el profesional NO pidió borrar? Se excluye incluso si es la única coincidencia. */
export const unaskedDestructive = (label: string, wanted: string) => DESTRUCTIVE_WORD.test(normalizeLabel(label)) && !DESTRUCTIVE_WORD.test(normalizeLabel(wanted));

const SAME_CLOSE = /^(cerrar|cerrar ventana|cancelar|volver|salir)$/;

/**
 * Niza a veces repite el botón tal como lo listó la app: «Cerrar (Anamnesis médico-odontológica)» o «Cerrar (2)».
 * Separa el nombre del paréntesis final: un número es «cuál de los repetidos» y un texto es el contexto.
 */
export function splitWantedLabel(wanted: string): { label: string; context?: string; position?: number } | null {
  const found = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(wanted.trim());
  if (!found) return null;
  const qualifier = found[2].trim();
  return /^\d{1,2}$/.test(qualifier) ? { label: found[1], position: Number(qualifier) } : { label: found[1], context: qualifier };
}

/** Elige el botón que pide el profesional: exacto, luego «empieza con», luego «contiene». Varios empates → ambiguo. */
export function pickButton(wanted: string, buttons: ButtonInfo[]): { match?: ButtonInfo; ambiguous?: string[] } {
  const target = normalizeLabel(wanted);
  if (!target) return {};
  const norm = buttons.map(button => ({ button, key: normalizeLabel(button.label) }));
  for (const test of [(key: string) => key === target, (key: string) => key.startsWith(target), (key: string) => key.includes(target)]) {
    let hits = norm.filter(item => item.key && test(item.key) && !unaskedDestructive(item.button.label, wanted));
    // Desempate como lo haría una persona: si el profesional no pidió borrar, jamás se elige «Eliminar a …»; y entre
    // lo demás gana lo que se ve (y está en el contenido, no en el menú). Solo se descarta lo claramente peor.
    const differentContexts = new Set(hits.map(item => item.button.context).filter(Boolean)).size > 1;
    if (hits.length > 1 && !differentContexts) {
      const scored = hits.map(item => ({ item, score: item.button.rank ?? 0 }));
      const best = Math.min(...scored.map(entry => entry.score));
      hits = scored.filter(entry => entry.score === best).map(entry => entry.item);
    }
    if (hits.length === 1) return { match: hits[0].button };
    // Dos «Cerrar» idénticos en la misma ventana (la X de arriba y el de abajo) hacen lo mismo: preguntar cuál no sirve
    // (registro de Luis, 9-dic-2026: «Cerrar» en la anamnesis quedaba sin pulsar). Solo cerrar/cancelar/volver dentro de
    // UNA misma ventana: dos formularios de una página (p. ej. dos «Cancelar» en Controles) siguen siendo ambiguos.
    if (hits.length > 1 && SAME_CLOSE.test(hits[0].key) && hits[0].button.dialog && hits.every(item => item.key === hits[0].key && item.button.dialog === hits[0].button.dialog && (item.button.context ?? "") === (hits[0].button.context ?? ""))) return { match: hits[0].button };
    if (hits.length > 1) return { ambiguous: hits.slice(0, 6).map(({button}, i) => button.label + (button.context ? " (" + button.context + ")" : hits.some(({button: other}, j) => i !== j && other.label === button.label) ? " (" + (i + 1) + ")" : "")) };
  }
  return {};
}

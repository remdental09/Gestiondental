// Comparar lo que dice el profesional con los textos de la pantalla (botones, listas y cajas), sin tildes ni mayúsculas.
export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type ButtonInfo = { label: string; index: number; context?: string };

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
    const hits = norm.filter(item => item.key && test(item.key));
    if (hits.length === 1) return { match: hits[0].button };
    // Dos «Cerrar» idénticos en la misma ventana (la X de arriba y el de abajo) hacen lo mismo: preguntar cuál no sirve
    // (registro de Luis, 9-dic-2026: «Cerrar» en la anamnesis quedaba sin pulsar). Solo para cerrar/cancelar/volver.
    if (hits.length > 1 && SAME_CLOSE.test(hits[0].key) && hits.every(item => item.key === hits[0].key && (item.button.context ?? "") === (hits[0].button.context ?? ""))) return { match: hits[0].button };
    if (hits.length > 1) return { ambiguous: hits.slice(0, 6).map(({button}, i) => button.label + (button.context ? " (" + button.context + ")" : hits.some(({button: other}, j) => i !== j && other.label === button.label) ? " (" + (i + 1) + ")" : "")) };
  }
  return {};
}

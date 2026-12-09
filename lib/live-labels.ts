// Comparar lo que dice el profesional con los textos de la pantalla (botones, listas y cajas), sin tildes ni mayúsculas.
export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type ButtonInfo = { label: string; index: number; context?: string };

/** Elige el botón que pide el profesional: exacto, luego «empieza con», luego «contiene». Varios empates → ambiguo. */
export function pickButton(wanted: string, buttons: ButtonInfo[]): { match?: ButtonInfo; ambiguous?: string[] } {
  const target = normalizeLabel(wanted);
  if (!target) return {};
  const norm = buttons.map(button => ({ button, key: normalizeLabel(button.label) }));
  for (const test of [(key: string) => key === target, (key: string) => key.startsWith(target), (key: string) => key.includes(target)]) {
    const hits = norm.filter(item => item.key && test(item.key));
    if (hits.length === 1) return { match: hits[0].button };
    if (hits.length > 1) return { ambiguous: hits.slice(0, 6).map(({button}, i) => button.label + (button.context ? " (" + button.context + ")" : hits.some(({button: other}, j) => i !== j && other.label === button.label) ? " (" + (i + 1) + ")" : "")) };
  }
  return {};
}

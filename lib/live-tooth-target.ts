import { spokenTooth } from "./live-chart.ts";
import { formatFdiTooth, fdiToChile, isFdiTooth } from "./tooth-numbering.ts";
import { quadrantTabOf } from "./dentition.ts";
import { activeDialog, closeTopWindow, visible } from "./live-ui.ts";
import { hasUnsavedTyping } from "./live-cleanup.ts";

/**
 * «La pieza 2.5» en el odontograma. En un computador corriente el odontograma muestra un cuadrante a la vez, así que las otras
 * 24 piezas no estaban en la página y Niza respondía «No veo pieza 2.5» (22-dic-2026). Aquí se reconoce la pieza dicha y se
 * cambia de cuadrante o de dentición, como haría una persona, hasta tenerla a la vista.
 */
const NAMED = /^(?:(?:selecciona(?:r)?|elige|elegir|abre|abrir|marca|muestra)\s+)?(?:(?:la|el)\s+)?(pieza|diente|muela|molar|premolar|canino|incisivo)?\s*(fdi)?\s*([1-8]\s*(?:[.,]|punto)\s*[1-8]|\d{1,2}|[a-t])(?:\s*,\s*chile\s+\w{1,2}.*)?$/;

/** Pieza (FDI) que nombra el texto. Un número suelto sin «pieza» no cuenta: podría ser una hora o una cantidad. */
export function toothFromLabel(label: unknown): number | null {
  if (typeof label !== "string") return null;
  const said = label.slice(0, 120).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[«»"]/g, "").trim().match(NAMED);
  if (!said) return null;
  const [, noun, fdi, token] = said;
  if (!noun && !fdi && !/[.,]|punto/.test(token)) return null;
  // Igual que en el resto de Niza: número suelto = numeración chilena; el que no existe en Chile (36) solo puede ser FDI.
  return spokenTooth(token, fdi ? "fdi" : undefined) ?? spokenTooth(token, "fdi");
}

const chart = () => Array.from(document.querySelectorAll<HTMLElement>("[data-live-tooth-chart]")).find(visible);
const cellOf = (tooth: number) => Array.from(document.querySelectorAll<HTMLElement>(`[data-tooth-cell="${tooth}"], [data-tooth-mobile="${tooth}"]`)).find(visible);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** El botón de la pieza, ya a la vista. null si no hay odontograma abierto (o una ventana lo tapa). */
export async function toothButton(tooth: number): Promise<HTMLElement | null> {
  const root = chart();
  let dialog = activeDialog();
  // La ventana de otra pieza está encima: una persona la cierra y toca la siguiente. Con algo escrito sin guardar, no.
  if (root && dialog && root.contains(dialog) && !hasUnsavedTyping(dialog)) { await closeTopWindow({}, false); dialog = activeDialog(); }
  if (!root || dialog && !dialog.contains(root)) return null;
  const press = async (selector: string) => {
    const tab = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(visible);
    if (!tab || tab.getAttribute("aria-selected") === "true") return;
    tab.click();
    for (let waited = 0; waited < 600 && tab.getAttribute("aria-selected") !== "true"; waited += 30) await wait(30);
  };
  if (!cellOf(tooth)) await press(`[data-quadrant-tab="${quadrantTabOf(tooth)}"]`);
  if (!cellOf(tooth)) {
    await press(`[data-dentition-tab="${tooth > 50 ? "primary" : "permanent"}"]`);
    if (!cellOf(tooth)) await press(`[data-quadrant-tab="${quadrantTabOf(tooth)}"]`);
  }
  return cellOf(tooth)?.querySelector<HTMLElement>("button") ?? null;
}

export type ScreenTooth = { fdi: string; chile: string };
/** Pieza que el profesional o Niza eligió en el odontograma abierto. La que viene marcada de fábrica no cuenta. */
export function toothOnScreen(): number | null {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return null;
  const tooth = Number(Array.from(document.querySelectorAll<HTMLElement>("[data-live-tooth]")).find(visible)?.getAttribute("data-live-tooth"));
  return isFdiTooth(tooth) ? tooth : null;
}
export const screenTooth = (tooth: number): ScreenTooth => ({ fdi: formatFdiTooth(tooth), chile: fdiToChile(tooth) });

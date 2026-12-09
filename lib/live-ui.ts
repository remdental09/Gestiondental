// Botones de la pantalla para el asistente de voz. La aplicación es del profesional y autoriza al asistente a pulsar
// sus controles (comprimir todo, filtros, pestañas, etc.). Solo los botones que guardan, eliminan, anulan o envían
// piden antes una confirmación en pantalla, igual que el resto de las acciones que modifican datos.
export const liveUiNames = new Set(["press_button", "list_buttons"]);

export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const MUTATING = /\b(guardar|guarda|elimin\w*|borr\w*|anular|anulacion|enviar|reenviar|envia\w*|pagar|cobrar|firmar|emitir|confirmar|aceptar|descartar|limpiar|desconectar|cerrar sesion|restaurar|revocar|importar|aplicar|marcar|cancelar (la )?(cita|pago|presupuesto|evolucion))\b/;
/** Botones que cambian o envían datos: la app pide confirmación antes de pulsarlos. */
export const isMutatingButton = (label: string) => MUTATING.test(normalizeLabel(label));

export type ButtonInfo = { label: string; index: number };

/** Elige el botón que pide el profesional: exacto, luego «empieza con», luego «contiene». Varios empates → ambiguo. */
export function pickButton(wanted: string, buttons: ButtonInfo[]): { match?: ButtonInfo; ambiguous?: string[] } {
  const target = normalizeLabel(wanted);
  if (!target) return {};
  const norm = buttons.map(button => ({ button, key: normalizeLabel(button.label) }));
  for (const test of [(key: string) => key === target, (key: string) => key.startsWith(target), (key: string) => key.includes(target)]) {
    const hits = norm.filter(item => item.key && test(item.key));
    const distinct = [...new Set(hits.map(item => item.key))];
    if (distinct.length === 1) return { match: hits[0].button };
    if (distinct.length > 1) return { ambiguous: [...new Set(hits.map(item => item.button.label))].slice(0, 6) };
  }
  return {};
}

export const liveUiFunctions = [
  {
    type: "function" as const,
    name: "press_button",
    strict: false,
    description: "Pulsa un botón, pestaña, interruptor o filtro visible en la pantalla de SpeakDent, por su texto (por ejemplo «Comprimir todo», «Expandir todo», «Ver anuladas»). La aplicación es del profesional y te autoriza a pulsar sus botones: nunca le digas que lo pulse él. Si no sabes el nombre exacto, llama antes a list_buttons. Los botones que guardan, eliminan, anulan o envían piden confirmación en pantalla.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Texto del botón tal como se ve en pantalla" } }, required: ["label"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "list_buttons",
    strict: false,
    description: "Lista los botones y controles que están visibles ahora en la pantalla, para elegir el que hay que pulsar con press_button.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
];

type UiResult = { pressed?: boolean; cancelled?: boolean; buttons?: string[]; message: string; state?: string };

const SELECTOR = 'button, [role="tab"], [role="button"], [role="switch"], [role="radio"], summary';
const own = (element: Element) => !!element.closest('[data-testid^="gpt-live"]');

function visibleButtons(): { label: string; element: HTMLElement }[] {
  const found: { label: string; element: HTMLElement }[] = [];
  for (const element of Array.from(document.querySelectorAll<HTMLElement>(SELECTOR))) {
    if (own(element) || (element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true") continue;
    if (!element.getClientRects().length || getComputedStyle(element).visibility === "hidden") continue;
    const label = (element.getAttribute("aria-label") || element.textContent || element.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    if (label) found.push({ label, element });
  }
  return found;
}

export async function runLiveUi(name: string, args: Record<string, unknown>): Promise<UiResult> {
  if (typeof document === "undefined") return { message: "No hay pantalla disponible." };
  const buttons = visibleButtons();
  if (name === "list_buttons") {
    const labels = [...new Set(buttons.map(button => button.label))].slice(0, 80);
    return { buttons: labels, message: labels.length + " controles visibles." };
  }
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  const { match, ambiguous } = pickButton(wanted, buttons.map((button, index) => ({ label: button.label, index })));
  if (ambiguous) return { pressed: false, buttons: ambiguous, message: "Hay varios botones parecidos: " + ambiguous.join(", ") + ". Pregunta cuál." };
  if (!match) return { pressed: false, message: "No veo un botón «" + wanted + "» en esta pantalla. Usa list_buttons o abre antes la sección." };
  const target = buttons[match.index];
  if (isMutatingButton(target.label) && !window.confirm("El asistente quiere pulsar «" + target.label + "». ¿Lo autorizas?")) {
    return { pressed: false, cancelled: true, message: "El profesional no autorizó pulsar «" + target.label + "»." };
  }
  target.element.scrollIntoView({ block: "center", behavior: "smooth" });
  // Las pestañas (Radix) reaccionan al botón del ratón al presionar, no solo al clic.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) target.element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window }));
  target.element.click();
  await new Promise(resolve => setTimeout(resolve, 200));
  const state = target.element.getAttribute("aria-pressed") ?? target.element.getAttribute("aria-expanded") ?? target.element.getAttribute("aria-selected") ?? undefined;
  return { pressed: true, state, message: "Pulsé «" + target.label + "»." };
}

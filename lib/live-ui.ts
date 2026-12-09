// Botones de la pantalla para el asistente de voz. La aplicación es del profesional y autoriza al asistente a pulsar
// sus controles (comprimir todo, filtros, pestañas, guardar, enviar, etc.). Solo los botones que eliminan, anulan,
// descartan, cobran, firman o cierran sesión piden antes una confirmación en pantalla.
export const liveUiNames = new Set(["press_button", "list_buttons", "select_option", "fill_field"]);

export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const MUTATING = /\b(elimin\w*|borr\w*|anular|anulacion|pagar|cobrar|firmar|emitir|descartar|limpiar|desconectar|cerrar sesion|restaurar|revocar|cancelar (la )?(cita|pago|presupuesto|evolucion))\b/;
/** Botones destructivos o financieros: la app pide confirmación antes de pulsarlos. Guardar y enviar no la piden. */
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
    description: "Pulsa un botón, pestaña, interruptor o filtro visible en la pantalla de SpeakDent, por su texto (por ejemplo «Comprimir todo», «Expandir todo», «Ver anuladas»). La aplicación es del profesional y te autoriza a pulsar sus botones: nunca le digas que lo pulse él. Si no sabes el nombre exacto, llama antes a list_buttons. Guardar y enviar los pulsas sin preguntar; eliminar, anular, descartar, cobrar o firmar piden confirmación en pantalla.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Texto del botón tal como se ve en pantalla" } }, required: ["label"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "list_buttons",
    strict: false,
    description: "Lista los botones y controles que están visibles ahora en la pantalla, para elegir el que hay que pulsar con press_button.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "select_option",
    strict: false,
    description: "Elige una opción en una lista desplegable visible de la pantalla (por ejemplo el estado de una pieza en el odontograma). Indica el nombre de la lista y el texto de la opción; list_buttons muestra las listas con sus opciones. Úsala cuando las funciones automáticas no cubran lo pedido.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Nombre de la lista tal como se ve" }, option: { type: "string", description: "Texto de la opción a elegir" } }, required: ["label", "option"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "fill_field",
    strict: false,
    description: "Escribe un texto en un campo visible de la pantalla (cuadro de texto, fecha o área de texto) identificado por su nombre. Úsala cuando las funciones automáticas no cubran lo pedido; después pulsa el botón que corresponda con press_button.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Nombre del campo tal como se ve" }, text: { type: "string", description: "Texto a escribir" } }, required: ["label", "text"], additionalProperties: false },
  },
];

type UiResult = { pressed?: boolean; done?: boolean; cancelled?: boolean; buttons?: string[]; selects?: { label: string; value: string; options: string[] }[]; fields?: string[]; message: string; state?: string };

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

type Control = HTMLElement & { disabled: boolean; value: string; labels: NodeListOf<HTMLLabelElement> | null };
const CONTROL = 'select, textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="password"]):not([type="button"]):not([type="submit"])';

function controlLabel(element: Control): string {
  const aria = element.getAttribute("aria-label");
  if (aria) return aria.trim();
  const own = element.labels?.[0]?.textContent;
  if (own) return own.replace(/\s+/g, " ").trim();
  const wrapping = element.closest("label")?.textContent;
  if (wrapping) return wrapping.replace(/\s+/g, " ").trim().slice(0, 80);
  return (element.getAttribute("placeholder") || element.getAttribute("title") || element.getAttribute("name") || "").trim();
}

function visibleControls(): { label: string; element: Control }[] {
  const found: { label: string; element: Control }[] = [];
  for (const element of Array.from(document.querySelectorAll<Control>(CONTROL))) {
    if (own(element) || element.disabled || (element as HTMLInputElement).readOnly) continue;
    if (!element.getClientRects().length || getComputedStyle(element).visibility === "hidden") continue;
    const label = controlLabel(element);
    if (label) found.push({ label, element });
  }
  return found;
}

// React sigue el valor con su propio «setter»: hay que usar el nativo y avisar con un evento.
function setNativeValue(element: Control, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  if (!(element instanceof HTMLSelectElement)) element.dispatchEvent(new Event("change", { bubbles: true }));
}

async function runControlAction(name: string, args: Record<string, unknown>): Promise<UiResult> {
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  const controls = visibleControls();
  const { match, ambiguous } = pickButton(wanted, controls.map((control, index) => ({ label: control.label, index })));
  if (ambiguous) return { done: false, buttons: ambiguous, message: "Hay varios controles parecidos: " + ambiguous.join(", ") + ". Pregunta cuál." };
  if (!match) return { done: false, message: "No veo un control «" + wanted + "» en esta pantalla. Usa list_buttons o abre antes la sección." };
  const target = controls[match.index].element;
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  if (name === "select_option") {
    if (!(target instanceof HTMLSelectElement)) return { done: false, message: "«" + controls[match.index].label + "» no es una lista desplegable; usa fill_field." };
    const wantedOption = typeof args.option === "string" ? args.option.slice(0, 120) : "";
    const options = Array.from(target.options);
    const picked = pickButton(wantedOption, options.map((option, index) => ({ label: option.textContent?.trim() || option.value, index })));
    if (picked.ambiguous) return { done: false, buttons: picked.ambiguous, message: "Hay varias opciones parecidas: " + picked.ambiguous.join(", ") + ". Pregunta cuál." };
    if (!picked.match) return { done: false, buttons: options.map(option => option.textContent?.trim() || option.value).slice(0, 60), message: "Esa opción no existe en la lista. Estas son las que hay." };
    setNativeValue(target, options[picked.match.index].value);
    await new Promise(resolve => setTimeout(resolve, 200));
    return { done: true, message: "Elegí «" + picked.match.label + "» en «" + controls[match.index].label + "»." };
  }
  if (target instanceof HTMLSelectElement) return { done: false, message: "«" + controls[match.index].label + "» es una lista; usa select_option." };
  const text = typeof args.text === "string" ? args.text.slice(0, 4000) : "";
  setNativeValue(target, text);
  await new Promise(resolve => setTimeout(resolve, 150));
  return { done: true, message: "Escribí el texto en «" + controls[match.index].label + "»." };
}

export async function runLiveUi(name: string, args: Record<string, unknown>): Promise<UiResult> {
  if (typeof document === "undefined") return { message: "No hay pantalla disponible." };
  const buttons = visibleButtons();
  if (name === "list_buttons") {
    const labels = [...new Set(buttons.map(button => button.label))].slice(0, 80);
    const selects = visibleControls().filter(control => control.element instanceof HTMLSelectElement).slice(0, 20).map(control => {
      const select = control.element as unknown as HTMLSelectElement;
      return { label: control.label, value: select.selectedOptions[0]?.textContent?.trim() ?? "", options: Array.from(select.options).map(option => option.textContent?.trim() || option.value).slice(0, 40) };
    });
    const fields = [...new Set(visibleControls().filter(control => !(control.element instanceof HTMLSelectElement)).map(control => control.label))].slice(0, 30);
    return { buttons: labels, selects, fields, message: labels.length + " botones, " + selects.length + " listas y " + fields.length + " campos visibles." };
  }
  if (name === "select_option" || name === "fill_field") return runControlAction(name, args);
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

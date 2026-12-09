import { spokenRut } from "./live-patient-intake.ts";
import { askVoiceConfirmation, openAlertDialogs, settleAlertDialog, VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";

// Botones de la pantalla para el asistente de voz. La aplicación es del profesional y autoriza al asistente a pulsar
// sus controles (comprimir todo, filtros, pestañas, guardar, enviar, etc.). Solo los botones que eliminan, anulan,
// descartan, cobran, firman o cierran sesión piden antes el «sí» hablado: nunca una ventana en pantalla (live-voice-confirm).
export const liveUiNames = new Set(["press_button", "list_buttons", "select_option", "fill_field", "scroll_screen"]);

export const normalizeLabel = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const MUTATING = /\b(elimin\w*|borr\w*|anular|anulacion|pagar|cobrar|firmar|emitir|descartar|limpiar|desconectar|cerrar sesion|restaurar|revocar|cancelar (la )?(cita|pago|presupuesto|evolucion))\b/;
/** Botones destructivos o financieros: Niza pregunta en voz alta antes de pulsarlos. Guardar y enviar no lo piden. */
export const isMutatingButton = (label: string) => MUTATING.test(normalizeLabel(label));

export type ButtonInfo = { label: string; index: number; context?: string };
const HUMAN_BUDGET = /\b(presupuest\w*|plan(es)? de tratamiento|cotizaci\w*|carrito de prestaciones)\b/;
export const isHumanBudgetControl = (label: string) => HUMAN_BUDGET.test(normalizeLabel(label));
const HUMAN_ONLY = "[data-live-human-only], #evolucion-presupuestos, [data-budget-print-dialog]";
const HUMAN_MESSAGE = "Los presupuestos los revisa una persona. Puedo abrir la sección para que la revises.";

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

export const liveUiFunctions = [
  {
    type: "function" as const,
    name: "press_button",
    strict: false,
    description: "Pulsa un control visible de SpeakDent por su nombre. Si no lo encuentras, usa list_buttons y vuelve a intentar si hay un único control claro. Si hay varios, usa su contexto. Los presupuestos son de revisión humana: para mostrarlos solo usa open_section u open_patient_record. Las acciones delicadas (eliminar, anular, descartar, cobrar, firmar, cerrar sesión) y las preguntas propias de la app no abren ventanas: devuelven needsVoiceConfirmation con la pregunta que debes hacer en voz alta; con su «sí» repite la llamada con confirmationId.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Texto del botón tal como se ve en pantalla" }, context: { type: "string", description: "Sección o grupo que distingue controles repetidos" }, answer: { type: "string", description: "Respuesta dictada cuando la app pide escribir algo (por ejemplo el motivo de un rechazo)" }, ...VOICE_CONFIRM_PROPERTY }, required: ["label"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "list_buttons",
    strict: false,
    description: "Lista controles visibles, sin incluir presupuestos. Usa query para acotar por nombre o contexto y localizar controles que no aparecen en la primera lista.",
    parameters: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false },
  },
  {
    type: "function" as const, name: "scroll_screen", strict: false,
    description: "Mueve la pantalla actual de SpeakDent hacia arriba, abajo, al inicio o al final. Si hay un diálogo activo, mueve el diálogo.",
    parameters: { type: "object", properties: { direction: { type: "string", enum: ["up", "down", "top", "bottom"] } }, required: ["direction"], additionalProperties: false },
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

const SELECTOR = 'button, a[href], [role="tab"], [role="button"], [role="switch"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], input[type="checkbox"], input[type="radio"], summary';
const visible = (el: HTMLElement) => !el.closest('[hidden], [inert], [aria-hidden="true"]') && !!el.getClientRects().length && !["hidden", "collapse"].includes(getComputedStyle(el).visibility);
const activeDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"], [role="dialog"][aria-modal="true"], [role="alertdialog"]')).filter(visible).at(-1);
const contextLabel = (element: HTMLElement) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const label = labelledBy(parent) || parent.getAttribute("aria-label");
    if (label) return label.trim().slice(0, 90);
  }
  return "";
};
function labelledBy(el: Element) {
  return (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
}
const protectedControl = (el: HTMLElement, label: string) => !!el.closest(HUMAN_ONLY) || isHumanBudgetControl(label);
function allowedLink(el: HTMLElement): boolean {
  if (!(el instanceof HTMLAnchorElement)) return true;
  return el.origin === location.origin && ["http:", "https:"].includes(el.protocol) && !el.hasAttribute("download") && (!el.target || el.target === "_self");
}
function matchesFilter(label: string, context: string, filter: unknown) {
  return typeof filter !== "string" || normalizeLabel(label + " " + context).includes(normalizeLabel(filter.slice(0, 120)));
}
const own = (element: Element) => !!element.closest('[data-testid^="gpt-live"]');

function visibleButtons(): { label: string; context: string; element: HTMLElement }[] {
  const found: { label: string; context: string; element: HTMLElement }[] = [];
  const scope = activeDialog() ?? document;
  for (const element of Array.from(scope.querySelectorAll<HTMLElement>(SELECTOR))) {
    if (own(element) || !visible(element) || element.matches(":disabled") || element.closest('[aria-disabled="true"]') || !allowedLink(element)) continue;
    const label = (element.getAttribute("aria-label") || labelledBy(element) || (element as HTMLInputElement).labels?.[0]?.textContent || element.textContent?.trim() || element.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    if (label && !protectedControl(element, label)) found.push({ label, context: contextLabel(element), element });
  }
  return found;
}

type Control = HTMLElement & { disabled: boolean; value: string; labels: NodeListOf<HTMLLabelElement> | null };
const CONTROL = 'select, textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="password"]):not([type="button"]):not([type="submit"])';

// Texto de una etiqueta sin el de los controles que envuelve (las opciones de una lista no son parte del nombre).
function ownLabelText(label: Element | null | undefined): string {
  if (!label) return "";
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll("select, option, textarea, input, [role=alert]").forEach(node => node.remove());
  return (copy.textContent || "").replace(/\s+/g, " ").trim();
}

function controlLabel(element: Control): string {
  const aria = element.getAttribute("aria-label") || labelledBy(element);
  if (aria) return aria.trim();
  const own = ownLabelText(element.labels?.[0]);
  if (own) return own;
  const wrapping = ownLabelText(element.closest("label"));
  if (wrapping) return wrapping.replace(/\s+/g, " ").trim().slice(0, 80);
  return (element.getAttribute("placeholder") || element.getAttribute("title") || element.getAttribute("name") || "").trim();
}

function visibleControls(): { label: string; element: Control }[] {
  const found: { label: string; element: Control }[] = [];
  const scope = activeDialog() ?? document;
  for (const element of Array.from(scope.querySelectorAll<Control>(CONTROL))) {
    if (own(element) || !visible(element) || element.matches(":disabled") || element.closest('[aria-disabled="true"]') || (element as HTMLInputElement).readOnly) continue;
    const label = controlLabel(element);
    if (label && !protectedControl(element, label)) found.push({ label, element });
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

/** Ajusta el formato a lo que el campo acepta: fecha → AAAA-MM-DD; RUN/RUT dictado → 12.345.678-5. */
export function fieldValue(target: { type?: string } | null, label: string, text: string): string | null {
  if (target?.type === "date") {
    const trimmed = text.trim();
    if (!trimmed) return "";
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
    const [year, month, day] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : local ? [Number(local[3]), Number(local[2]), Number(local[1])] : [0, 0, 0];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (!year || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  if (/\b(rut|run)\b/.test(normalizeLabel(label))) {
    const rut = spokenRut(text);
    if (rut.status === "ok") return rut.rut;
  }
  return text;
}

async function runControlAction(name: string, args: Record<string, unknown>): Promise<UiResult> {
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  if (isHumanBudgetControl(wanted)) return { done: false, message: HUMAN_MESSAGE };
  const controls = visibleControls().filter(control => matchesFilter("", contextLabel(control.element), args.context));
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
  const typed = typeof args.text === "string" ? args.text.slice(0, 4000) : "";
  const text = fieldValue(target as unknown as { type?: string }, controls[match.index].label, typed);
  if (text === null) return { done: false, message: "«" + typed + "» no es una fecha válida para «" + controls[match.index].label + "». Pregunta la fecha (día, mes y año)." };
  setNativeValue(target, text);
  await new Promise(resolve => setTimeout(resolve, 150));
  return { done: true, message: "Escribí el texto en «" + controls[match.index].label + "»." };
}

/** approved=true solo cuando Niza ya oyó el «sí» del profesional para esta misma acción (confirmationId vigente). */
export async function runLiveUi(name: string, args: Record<string, unknown>, approved = false): Promise<UiResult> {
  if (typeof document === "undefined") return { message: "No hay pantalla disponible." };
  const dialog = activeDialog();
  if (dialog?.closest(HUMAN_ONLY)) return { message: HUMAN_MESSAGE };
  if (name === "scroll_screen") {
    const target = dialog ?? document.scrollingElement;
    if (!target || !["up", "down", "top", "bottom"].includes(String(args.direction))) return { done: false, message: "Indica hacia dónde quieres mover la pantalla." };
    const before = target.scrollTop;
    const step = Math.max(160, target.clientHeight * 0.8);
    target.scrollTop = args.direction === "top" ? 0 : args.direction === "bottom" ? target.scrollHeight : before + (args.direction === "down" ? step : -step);
    return { done: target.scrollTop !== before, message: target.scrollTop !== before ? "Moví la pantalla." : "La pantalla ya está en ese extremo." };
  }
  const buttons = visibleButtons();
  if (name === "list_buttons") {
    const labels = buttons.filter(button => matchesFilter(button.label, button.context, args.query)).slice(0, 80).map(button => button.context ? button.label + " (" + button.context + ")" : button.label);
    const controls = visibleControls().filter(control => matchesFilter(control.label, contextLabel(control.element), args.query));
    const selects = controls.filter(control => control.element instanceof HTMLSelectElement).slice(0, 20).map(control => {
      const select = control.element as unknown as HTMLSelectElement;
      return { label: control.label, value: select.selectedOptions[0]?.textContent?.trim() ?? "", options: Array.from(select.options).map(option => option.textContent?.trim() || option.value).slice(0, 40) };
    });
    const fields = [...new Set(controls.filter(control => !(control.element instanceof HTMLSelectElement)).map(control => control.label))].slice(0, 60);
    return { buttons: labels, selects, fields, message: labels.length + " botones, " + selects.length + " listas y " + fields.length + " campos visibles." };
  }
  if (name === "select_option" || name === "fill_field") return runControlAction(name, args);
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  if (isHumanBudgetControl(wanted)) return { pressed: false, message: HUMAN_MESSAGE };
  const candidates = buttons.map((button, index) => ({ label: button.label, context: button.context, index })).filter(button => matchesFilter("", button.context || "", args.context));
  const { match, ambiguous } = pickButton(wanted, candidates);
  if (ambiguous) return { pressed: false, buttons: ambiguous, message: "Hay varios botones parecidos: " + ambiguous.join(", ") + ". Pregunta cuál." };
  if (!match) return { pressed: false, message: "No veo un botón «" + wanted + "» en esta pantalla. Usa list_buttons o abre antes la sección." };
  const target = buttons[match.index];
  // Sin ventanas emergentes: lo delicado se pregunta en voz alta y se pulsa solo con el «sí» hablado.
  if (isMutatingButton(target.label) && !approved) return askVoiceConfirmation("press_button", args, "Voy a pulsar «" + target.label + "»" + (target.context ? " en " + target.context : "") + ". ¿Lo hago?");
  if (!target.element.isConnected || !visible(target.element) || target.element.matches(":disabled") || target.element.closest('[aria-disabled="true"]') || protectedControl(target.element, target.label)) {
    return { pressed: false, message: "La pantalla cambió. Revisa los controles antes de volver a pulsar." };
  }
  target.element.scrollIntoView({ block: "center", behavior: "smooth" });
  // Las pestañas (Radix) reaccionan al botón del ratón al presionar, no solo al clic.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) target.element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window }));
  const dialogsBefore = openAlertDialogs();
  target.element.click();
  // Si la app abrió su propia ventana de advertencia, se resuelve por voz: con el «sí» se acepta, sin él se cierra y se pregunta.
  const warning = await settleAlertDialog(dialogsBefore, approved, likelyAsks(target.label) ? 1200 : 300);
  if (warning && !warning.accepted) return askVoiceConfirmation("press_button", args, /[?¿]/.test(warning.text) ? warning.text : warning.text.replace(/[.!]?$/, ". ¿Lo hago?"));
  // Un clic solo inicia el flujo asíncrono: espera el resultado que muestra la aplicación.
  if (/^(reenviar|enviar) (correo|confirmacion|a )/.test(normalizeLabel(target.label))) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const dialog = document.querySelector('[data-testid="appointment-mail-dialog"]');
      const error = dialog?.querySelector('[data-testid="appointment-mail-error"]')?.textContent?.trim();
      if (error) return { pressed: true, done: false, message: error };
      const sent = dialog?.querySelector('[data-testid="appointment-mail-sent"]')?.textContent?.trim();
      if (sent) return { pressed: true, done: true, message: sent };
      const recipient = dialog?.querySelector('[data-testid="appointment-mail-recipient"]')?.textContent?.trim();
      if (recipient && !/\b(enviar|reenviar) a\b/.test(normalizeLabel(target.label))) {
        const email = dialog?.querySelector('[data-testid="appointment-mail-email"]')?.textContent?.trim() ?? "";
        const date = dialog?.querySelector('[data-testid="appointment-mail-date"]')?.textContent?.trim() ?? "";
        const previous = dialog?.querySelector('[data-testid="appointment-mail-previous"]')?.textContent?.trim();
        return { pressed: true, done: false, message: `Vista previa: ${recipient}, ${email}, ${date}. ${previous || "No consta envío anterior."} Todavía no se ha enviado este correo.` };
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return { pressed: true, done: false, message: "Pulsé el botón, pero no pude comprobar el resultado del correo. Revisa el estado de la cita antes de reenviar." };
  }
  // Las acciones que suelen preguntar algo (enviar, emitir, eliminar…) a veces lo hacen tras una espera: se da tiempo a que pregunte.
  await new Promise(resolve => setTimeout(resolve, likelyAsks(target.label) && !warning ? 1500 : 200));
  const state = target.element.getAttribute("aria-pressed") ?? target.element.getAttribute("aria-expanded") ?? target.element.getAttribute("aria-selected") ?? undefined;
  return { pressed: true, state, message: "Pulsé «" + target.label + "»." };
}

const ASKS = /\b(enviar|reenviar|correo|pdf|imprimir|emitir|elimin\w*|borr\w*|quitar|anular|descartar|limpiar|desconectar|cancelar|cerrar|rechazar|aprobar|vaciar|restaurar|revocar|marcar como realizado|establecer)\b/;
const likelyAsks = (label: string) => ASKS.test(normalizeLabel(label));

export type ScreenDetails = { dialog?: string; pendingFields: string[]; alerts: string[] };

/**
 * Lo que la pantalla le está pidiendo al profesional: el diálogo abierto, los campos obligatorios vacíos o marcados
 * con error y los avisos visibles. Va en la respuesta de cada herramienta de pantalla para que Niza se corrija sola.
 */
export function readScreenDetails(): ScreenDetails {
  if (typeof document === "undefined") return { pendingFields: [], alerts: [] };
  const dialog = activeDialog();
  const scope = dialog ?? document;
  const dialogTitle = dialog ? (dialog.getAttribute("aria-label") || labelledBy(dialog) || dialog.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const pendingFields = [...new Set(visibleControls().filter(({ element }) => {
    const empty = !String(element.value ?? "").trim();
    const required = element.hasAttribute("required") || element.getAttribute("aria-required") === "true";
    return element.getAttribute("aria-invalid") === "true" || (required && empty);
  }).map(control => control.label.slice(0, 60)))].slice(0, 12);
  const alerts = [...new Set(Array.from(scope.querySelectorAll<HTMLElement>('[role="alert"]')).filter(element => !own(element) && visible(element))
    .map(element => (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160)).filter(Boolean))].slice(0, 5);
  return { ...(dialogTitle ? { dialog: dialogTitle } : {}), pendingFields, alerts };
}

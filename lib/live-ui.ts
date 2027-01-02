import { trackUiInterrupt } from "./live-ui-wait.ts";
import { observeDomRescue, readDomView } from "./live-dom-rescue.ts";
import { roomToScroll } from "./live-dialog-state.ts";
import { mixedRutLabel, patientRutLabel } from "./live-rut-field.ts";
import { changeVoiceVolume, VOICE_VOLUME_TOOL } from "./live-voice-volume.ts";
import { EMAIL_SPELL_HINT, emailConfirmHint, spokenEmail } from "./spoken-email.ts";
import { spokenPhone, spokenRut } from "./live-patient-intake.ts";
import { normalizeLabel, pickButton, splitWantedLabel, type ButtonInfo } from "./live-labels.ts";
import { listedDraftButton, verifyListedDraft, watchWindow } from "./niza-window-proof.ts";
import { controlProof, watchToggle } from "./niza-ui-proof.ts";
import { DIALOG_CLOSE, hasUnsavedTyping, isCloseLabel } from "./live-cleanup.ts";
import { pendingVoiceConfirmation, revokeVoiceQuestion, askVoiceConfirmation, openAlertDialogs, settleAlertDialog, VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";
import { normalizeLiveProfileValue, profileKeyForLabel } from "./live-patient-profile.ts";
import { isSaveButton, saveOutcome } from "./live-save-outcome.ts";
import { cleanLabel, confirmFormWrites, spokenOption, formKey, formProgress, isOptionalLabel, liveFormFunctions, newGuide, planForm, type FormBox, type FormGuide } from "./live-form.ts";
import { formById, pickByFieldName, type FormOutline } from "./niza-form-map.ts";
import { spokenDate, spokenTime } from "./spoken-datetime.ts";
import { liveComputerFunctions, liveComputerNames } from "./live-computer-tools.ts";
import { COMPLETE_TASK, liveTaskFunctions } from "./live-task-tools.ts";
import { elementForRef, refFor } from "./live-refs.ts";
import { isMenu, lastExpanded, noteExpanded, openPanel, panelTitle, panelTrigger } from "./live-panel.ts";
import { opensAsList } from "./live-select-list.ts";
import { screenTooth, toothButton, toothFromLabel, toothOnScreen, type ScreenTooth } from "./live-tooth-target.ts";
import { settleScreen } from "./live-settle.ts";
import { actTurn, showAct, showcaseActive } from "./live-showcase.ts";
import { moveUiScroll, revealUiElement, uiScrollBehavior, type ScrollAmount, type ScrollDirection } from "./live-scroll-control.ts";
import { openNewTab, popupBlockedMessage, trackNewTabs } from "./live-popup.ts";
import { changeZoom } from "./live-zoom.ts";
import { adjustOpenImage, zoomScreenWithImage } from "./live-image-view.ts";

export { normalizeLabel, pickButton, splitWantedLabel, type ButtonInfo };

// Botones de la pantalla para el asistente de voz. La aplicación es del profesional y autoriza al asistente a pulsar
// sus controles (comprimir todo, filtros, pestañas, guardar, enviar, etc.). Solo los botones que eliminan, anulan,
// descartan, cobran, firman o cierran sesión piden antes el «sí» hablado: nunca una ventana en pantalla (live-voice-confirm).
export const liveUiNames = new Set(["close_window", "press_button", "list_buttons", "select_option", "fill_field", "scroll_screen", "zoom_screen", "voice_volume", "adjust_image", "fill_form", COMPLETE_TASK, ...liveComputerNames]);


// 31-dic-2026, Luis («Corrígelos»): la palabra sola no basta. «Guardar borrador», «Prestaciones borradas», «Saldo por cobrar», limpiar un
// filtro o una búsqueda y restaurar desde la papelera no eliminan, cobran ni firman: Niza los pulsa como una persona, sin preguntar.
const MUTATING = /\b(elimin(?!ad[ao]s?\b)\w*|borr(?!ador(es)?\b|ad[ao]s?\b)\w*|anular|anulacion|pagar|cobrar|firmar|emitir|descartar|limpiar|desconectar|cerrar sesion|revocar|cancelar (la )?(cita|pago|presupuesto|evolucion))\b/;
/** Botones destructivos o financieros: Niza pregunta en voz alta antes de pulsarlos. Guardar y enviar no lo piden. */
const CLEARS_VIEW = /^(borrar|limpiar) (la |el |los |las )?(busqueda|filtros?)$/;
export const isMutatingButton = (label: string) => {
  const clean = normalizeLabel(label).replace(/\bpor cobrar\b/g, "").trim();
  return !CLEARS_VIEW.test(clean) && MUTATING.test(clean) || isPaymentVoidControl(label);
};
/** data-live-opens marca un botón que solo abre un formulario o su propia pregunta («Anular pago», «Cobrar», «Eliminar evolución»): el «sí» se pide una vez, en el que ejecuta.
 * Igual que isMutatingButton, más los formularios marcados data-live-confirm (p. ej. registrar un pago o abono: su botón
 * «Confirmar y registrar» guarda el pago al instante, así que pide el mismo «sí» hablado que register_budget_payment). */
export const needsSpokenYes = (el: Element | null | undefined, label: string) => !el?.closest?.("[data-live-opens]") && (isMutatingButton(label) || !!el?.closest?.("[data-live-confirm]"));

// 20-dic-2026, Luis: «No debe haber nada que Niza no pueda hacer que haría un humano». Se retiraron las zonas y nombres
// reservados a la persona (presupuestos, planes, cotizaciones, Pagos, Cobrar, abonos, cuotas, enlaces de cobro, revisión
// farmacológica, impresión).

export const liveUiFunctions = [
  {
    type: "function" as const,
    name: "press_button",
    strict: false,
    description: "Pulsa botones, enlaces, pestañas, casillas y controles visibles o enfocables de SpeakDent por su nombre. Si no lo encuentras, usa list_buttons y vuelve a intentar si hay un único control claro. Si hay varios, usa su contexto. Puede pulsar cualquier botón de SpeakDent (presupuestos, pagos, cobrar, cuotas, imprimir incluidos). Para anular pagos usa manage_patient_finance con void_payment. Las acciones delicadas (eliminar, anular, descartar, cobrar, firmar, cerrar sesión) y las preguntas propias de la app no abren ventanas: devuelven needsVoiceConfirmation con la pregunta que debes hacer en voz alta; con su «sí» repite la llamada con confirmationId.",
    parameters: { type: "object", properties: { label: { type: "string", description: "Texto del botón tal como se ve en pantalla" }, context: { type: "string", description: "Sección o grupo que distingue controles repetidos" }, answer: { type: "string", description: "Respuesta dictada cuando la app pide escribir algo (por ejemplo el motivo de un rechazo)" }, ...VOICE_CONFIRM_PROPERTY }, required: ["label"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "close_window",
    strict: false,
    description: "«Cierra» o «ciérrala»: cierra la ventana emergente, panel, menú o lista de arriba con Cerrar o X. all=true solo para «cierra todo». Tras guardar puedes cerrar un resultado. Si pregunta «¿la cierro sin guardar?», repite con confirmationId solo tras el sí. El presupuesto con cambios se minimiza; para minimizar usa minimize=true y para retomarlo show_budget_draft.",
    parameters: { type: "object", properties: { minimize:{type:"boolean"}, all: { type: "boolean", description: "true = cerrar todo lo que esté abierto, no solo lo de más arriba" }, ...VOICE_CONFIRM_PROPERTY }, additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "list_buttons",
    strict: false,
    description: "Lista controles visibles o enfocables de toda la pantalla, presupuestos y pagos incluidos. Incluye botones, enlaces, pestañas, casillas y controles accesibles. Usa query para acotar por nombre o contexto y localizar controles que no aparecen en la primera lista.",
    parameters: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false },
  },
  VOICE_VOLUME_TOOL,
  {
    type: "function" as const, name: "zoom_screen", strict: false,
    description: "Acerca o aleja toda la pantalla de SpeakDent (como el zoom con los dedos) para leer mejor una receta, una evolución o cualquier texto. action: in = un paso más grande (100, 125, 150, 175, 200, 250 %), out = un paso más pequeño, reset = tamaño normal, set = porcentaje exacto en percent. Mantiene a la vista lo que se leía. No cambia datos; se reinicia al abrir la app.",
    parameters: { type: "object", properties: { action: { type: "string", enum: ["in", "out", "reset", "set"] }, percent: { type: "integer", minimum: 100, maximum: 250 } }, required: ["action"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "adjust_image", strict: false,
    description: "Centra, acerca o aleja la radiografía o imagen abierta en el visor de imágenes de la ficha. action: center = dejarla en medio de la pantalla, in / out = un paso más cerca / lejos (100, 150, 200, 300, 400 %), reset = ajustarla completa, set = porcentaje exacto en percent. Abre antes la imagen con open_patient_record (tab imagenes, imageId). Es el zoom de la imagen; para toda la pantalla usa zoom_screen. No cambia la imagen guardada.",
    parameters: { type: "object", properties: { action: { type: "string", enum: ["center", "in", "out", "reset", "set"] }, percent: { type: "integer", minimum: 100, maximum: 400 } }, required: ["action"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "scroll_screen", strict: false,
    description: "Mueve la pantalla actual de SpeakDent hacia arriba, abajo, izquierda, derecha, al inicio o al final. Si hay un diálogo activo, mueve el diálogo; si la página no se mueve, mueve el panel con desplazamiento más grande. Con ref (de look_at_screen) mueve el panel que contiene ese elemento, o lo trae a la vista si no pasas direction. amount=little para «baja un poco» / «sube un poco» (un tercio de la vista); sin amount mueve casi una vista completa.",
    parameters: { type: "object", properties: { direction: { type: "string", enum: ["up", "down", "top", "bottom", "left", "right"] }, ref: { type: "string", description: "Referencia de look_at_screen" }, amount: { type: "string", enum: ["little", "page"], description: "little = un poco; page (o sin amount) = casi una vista" } }, additionalProperties: false },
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
  ...liveFormFunctions,
  ...liveTaskFunctions,
  ...liveComputerFunctions,
];

type UiResult = { visualVerified?:boolean; minimized?:boolean; alreadyAsked?: boolean; popupBlocked?: boolean; needsVoiceConfirmation?: boolean; percent?: number; inProgress?: boolean; atEdge?: string; written?: string[]; problems?: string[]; askTarget?: { text: string; options: string[] }; nextQuestion?: string; summary?: string; boxes?: Array<{ label: string; filled: boolean; required?: boolean }>;  pressed?: boolean; done?: boolean; closed?: boolean; cancelled?: boolean; buttons?: string[]; selects?: { label: string; value: string; options: string[] }[]; fields?: string[]; message: string; state?: string };

export const SELECTOR = 'button, a[href], [role="tab"], [role="button"], [role="switch"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"], label[for], [onclick], [tabindex]:not([tabindex="-1"]), summary';
export const visible = (el: HTMLElement) => !el.closest('[hidden], [inert], [aria-hidden="true"]') && !!el.getClientRects().length && !["hidden", "collapse"].includes(getComputedStyle(el).visibility);
// Una ventana que se está cerrando (animación de salida, data-state="closed") ya no cuenta como abierta.
// Ventana abierta más arriba. Incluye las hojas fijas sin aria-modal (la ficha de la pieza en el celular): sin esto Niza
// miraba y pulsaba la página de atrás en vez de lo que tenía delante (13-dic-2026). Las ayudas en línea (no fijas) no cuentan.
const DIALOG_SELECTOR = '[data-slot="dialog-content"], [role="dialog"], [role="alertdialog"]';
const isModalLike = (el: HTMLElement) => el.matches('[data-slot="dialog-content"], [role="alertdialog"], [aria-modal="true"]') || getComputedStyle(el).position === "fixed";
export const activeDialog = () => Array.from(document.querySelectorAll<HTMLElement>(DIALOG_SELECTOR)).filter(el => visible(el) && el.getAttribute("data-state") !== "closed" && isModalLike(el)).at(-1);
export const contextLabel = (element: HTMLElement) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const label = labelledBy(parent) || parent.getAttribute("aria-label");
    if (label) return label.trim().slice(0, 90);
    if (parent.matches("fieldset,form,section,[role=group],[role=form]")) {
      const title = parent.querySelector(":scope > :is(legend,h1,h2,h3,h4,[role=heading])")?.textContent?.trim();
      if (title) return title.slice(0, 90);
    }
  }
  return "";
};
export function labelledBy(el: Element) {
  return (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
}
// Estas etiquetas requieren confirmación también al activar controles mediante teclado.
const PAYMENT_VOID = /\b(anul\w*|elimin\w*|borr\w*|retir\w*|revert\w*|reembols\w*|devolu\w*|devolver)\b.*\b(pagos?|abonos?|cobros?|vouchers?)\b|\b(pagos?|abonos?|cobros?)\b.*\b(anul\w*|elimin\w*|borr\w*|retir\w*|revert\w*|reembols\w*)\b/;
export const isPaymentVoidControl = (label: string) => PAYMENT_VOID.test(normalizeLabel(label));
/** Todos los enlaces de SpeakDent se pueden abrir, descargas y pestañas nuevas incluidas (20-dic-2026). */
export function allowedLink(_el: HTMLElement): boolean { return true; }
/** Un enlace que saldría de SpeakDent en la misma pestaña cortaría a Niza: se abre en una pestaña nueva. */
export function opensOutside(el: HTMLElement): el is HTMLAnchorElement {
  return el instanceof HTMLAnchorElement && !!el.href && el.origin !== location.origin && (!el.target || el.target === "_self");
}
/** Abre el enlace externo en otra pestaña en vez de salir de SpeakDent. null = no es un enlace externo; blocked = el navegador no la abrió. */
export function openOutside(el: HTMLElement): "opened" | "blocked" | null {
  if (!opensOutside(el)) return null;
  return openNewTab(el.href) ? "opened" : "blocked";
}
/** Señalar un elemento (un pago, una fila): lo trae a la vista y lo marca un momento con un contorno. No cambia nada. */
export function pointAt(el: HTMLElement, scroll = true) {
  if (scroll) el.scrollIntoView?.({ block: "center", behavior: uiScrollBehavior() });
  if (showcaseActive()) { void showAct(el, "point"); return; }
  if (!el.style) return;
  const before = { outline: el.style.outline, offset: el.style.outlineOffset };
  el.style.outline = "3px solid #594775"; el.style.outlineOffset = "2px";
  el.setAttribute("data-niza-pointed", "");
  setTimeout(() => { el.style.outline = before.outline; el.style.outlineOffset = before.offset; el.removeAttribute("data-niza-pointed"); }, 2500);
}
function matchesFilter(label: string, context: string, filter: unknown) {
  return typeof filter !== "string" || normalizeLabel(label + " " + context).includes(normalizeLabel(filter.slice(0, 120)));
}
export const own = (element: Element) => !!element.closest('[data-testid^="gpt-live"]');

const buttonLabel = (element: HTMLElement) => (element.getAttribute("aria-label") || labelledBy(element) || (element as HTMLInputElement).labels?.[0]?.textContent || (element.tagName === "INPUT" ? (element as HTMLInputElement).value : "") || element.innerText?.trim() || element.textContent?.trim() || element.getAttribute("title") || "").replace(/\s+/g, " ").trim();

function visibleButtons(): { label: string; context: string; element: HTMLElement }[] {
  const found: { label: string; context: string; element: HTMLElement }[] = [];
  const dialog = activeDialog(), scope = dialog ?? document;
  // Un menú abierto desde una ventana vive fuera de ella (portal): sus opciones también se pueden pulsar.
  const panel = dialog && openPanel();
  const outside = panel && !dialog.contains(panel) ? Array.from(panel.querySelectorAll<HTMLElement>(SELECTOR)) : [];
  for (const element of [...outside, ...Array.from(scope.querySelectorAll<HTMLElement>(SELECTOR))]) {
    if (own(element) || !visible(element) || element.matches(":disabled") || element.closest('[aria-disabled="true"]') || !allowedLink(element)) continue;
    const label = buttonLabel(element);
    if (label) found.push({ label, context: contextLabel(element), element });
  }
  return found;
}

export const dialogTitle = (dialog: HTMLElement) => (dialog.getAttribute("aria-label") || labelledBy(dialog) || dialog.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Dónde vive cada botón que Niza suele buscar en la pantalla equivocada (registro de fallos, 9-dic-2026). */
export const BUTTON_HOMES: Array<{ test: RegExp; where: string }> = [
  { test: /^editar datos\b/, where: "«Editar datos» está arriba de la ficha clínica, junto al nombre del paciente (en cualquier pestaña): abre la ficha con open_patient_record." },
  { test: /^(enviar confirmacion|reenviar correo|enviar correo)\b/, where: "El correo de confirmación de una cita está en «Próximas citas» de la ficha (a la derecha; en el celular, más abajo: usa scroll_screen) o en la Agenda al abrir la cita. Búscalo con list_buttons query «correo»." },
  { test: /^anamnesis\b/, where: "«Anamnesis» está arriba de la ficha clínica: abre la ficha con open_patient_record." },
];

/**
 * Mensaje cuando no se encuentra el botón. Si hay una ventana abierta, solo se ven sus botones: se dice cuál es y si el
 * botón pedido está detrás de ella (antes Niza repetía «No veo…» sin saber que una ventana lo tapaba).
 */
export function missingButtonMessage(wanted: string, dialog: HTMLElement | undefined): string {
  const plain = splitWantedLabel(wanted)?.label ?? wanted;
  if (dialog) {
    const title = dialogTitle(dialog) || "sin título";
    // Radix marca con aria-hidden lo que queda detrás de la ventana: se busca sin ese filtro, solo para avisar.
    const behind = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter(element => !own(element) && !dialog.contains(element) && !!element.getClientRects().length)
      .map((element, index) => ({ label: buttonLabel(element), index }));
    const hit = pickButton(plain, behind);
    if (hit.match || hit.ambiguous) return `«${plain}» está detrás de la ventana «${title}», que está abierta encima. Termina o cierra esa ventana (con su «sí» si hay cambios sin guardar) y vuelve a intentar; no repitas press_button antes.`;
    return `No veo «${plain}» en la ventana «${title}», que está abierta. Usa list_buttons para ver sus botones.`;
  }
  const home = BUTTON_HOMES.find(item => item.test.test(normalizeLabel(plain)));
  return "No veo un botón «" + plain + "» en esta pantalla. " + (home ? home.where : "Usa list_buttons con query o abre antes la sección.") + " No repitas el mismo press_button sin cambiar algo.";
}

/** Busca el botón pedido; si no calza, prueba el formato con que lo listó la app: «Cerrar (Anamnesis…)» o «Cerrar (2)». */
export function findWantedButton(wanted: string, candidates: ButtonInfo[]): { match?: ButtonInfo; ambiguous?: string[] } {
  // La tarjeta muestra el nombre y la categoría juntos. «Corona» sola sigue siendo ambigua.
  const request = normalizeLabel(wanted);
  if (/^(?:pfu|corona (?:unitaria(?: pfu)?|pfu))$/.test(request)) {
    const crowns = candidates.filter(item => /^corona unitaria\b/.test(normalizeLabel(item.label)));
    if (crowns.length) return pickButton("Corona unitaria", crowns);
  }
  if (/^editar (?:los )?datos(?: del paciente)?$/.test(request)) {
    const edits = candidates.filter(item => /^(?:editar (?:los )?datos(?: personales| del paciente)?|editar paciente|modificar datos del paciente)$/.test(normalizeLabel(item.label)));
    if (edits.length === 1) return { match: edits[0] };
    if (edits.length > 1) return { ambiguous: edits.map(item => item.label) };
    return {};
  }
  const first = pickButton(wanted, candidates);
  if (first.match) return first;
  const split = splitWantedLabel(wanted);
  if (!split) return first;
  const scoped = split.context ? candidates.filter(button => normalizeLabel(button.context ?? "").includes(normalizeLabel(split.context!))) : candidates;
  const again = pickButton(split.label, scoped);
  if (again.match) return again;
  if (split.position) {
    const same = scoped.filter(button => normalizeLabel(button.label) === normalizeLabel(split.label));
    if (same[split.position - 1]) return { match: same[split.position - 1] };
  }
  return again.ambiguous ? again : first;
}

export type Control = HTMLElement & { disabled: boolean; value: string; labels: NodeListOf<HTMLLabelElement> | null };
export const CONTROL = 'select, textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="password"]):not([type="button"]):not([type="submit"])';

// Texto de una etiqueta sin el de los controles que envuelve (las opciones de una lista no son parte del nombre).
function ownLabelText(label: Element | null | undefined): string {
  if (!label) return "";
  const copy = label.cloneNode(true) as Element;
  // Lo que va después de la caja dentro del mismo <label> son avisos («Pendiente de completar.»), no su nombre:
  // antes Niza decía «Escribí Fecha de nacimientoPendiente de completar.» (registro del 9-dic-2026).
  const control = copy.querySelector("select, textarea, input");
  if (control) {
    let node: Node | null = control;
    while (node && node !== copy) {
      let next = node.nextSibling;
      while (next) { const after: ChildNode | null = next.nextSibling; next.parentNode?.removeChild(next); next = after; }
      node = node.parentNode;
    }
  }
  copy.querySelectorAll("select, option, textarea, input, [role=alert]").forEach(node => node.remove());
  const text = (copy.textContent || "").replace(/\s+/g, " ").trim();
  if (text) return text;
  // Caja antes del título (<label><input> Nombre</label>): se usa todo el texto sin los controles, como antes.
  const whole = label.cloneNode(true) as Element;
  whole.querySelectorAll("select, option, textarea, input, [role=alert]").forEach(node => node.remove());
  return (whole.textContent || "").replace(/\s+/g, " ").trim();
}

export function controlLabel(element: Control): string {
  const aria = element.getAttribute("aria-label") || labelledBy(element);
  if (aria) return aria.trim();
  const own = ownLabelText(element.labels?.[0]);
  if (own) return own;
  const wrapping = ownLabelText(element.closest("label"));
  if (wrapping) return wrapping.replace(/\s+/g, " ").trim().slice(0, 80);
  return (nearbyTitle(element) || element.getAttribute("placeholder") || element.getAttribute("title") || element.getAttribute("name") || "").trim();
}

// Título escrito justo encima de la caja pero sin <label> que la nombre (un <span>, <p> o <h3> hermano anterior):
// sigue siendo su título para el profesional, que lo dice para llenarla («en indicaciones pon…»).
function nearbyTitle(element: Element): string {
  let node: Element | null = element;
  for (let level = 0; node && level < 3; level++, node = node.parentElement) {
    const previous = node.previousElementSibling;
    if (previous && /^(LABEL|LEGEND|SPAN|P|H[1-6]|DT|STRONG|B|DIV)$/.test(previous.tagName) && !previous.querySelector("input, textarea, select, button")) {
      const text = (previous.textContent || "").replace(/\s+/g, " ").trim();
      if (text && text.length <= 60) return text;
    }
    if (node.parentElement?.querySelectorAll("input, textarea, select").length !== 1) break;
  }
  return "";
}

function visibleControls(): { label: string; element: Control }[] {
  const found: { label: string; element: Control }[] = [];
  const scope = activeDialog() ?? document;
  for (const element of Array.from(scope.querySelectorAll<Control>(CONTROL))) {
    if (own(element) || !visible(element) || element.matches(":disabled") || element.closest('[aria-disabled="true"]') || (element as HTMLInputElement).readOnly) continue;
    const label = controlLabel(element);
    if (label) found.push({ label, element });
  }
  return found;
}

// React sigue el valor con su propio «setter»: hay que usar el nativo y avisar con un evento.
export function inputProblem(element: Control, expected: string): string | undefined {
  if (!element.isConnected || element.value !== expected)
    return "El campo cambió o no conservó el valor. Revisa el formulario antes de continuar.";
  if (element.getAttribute("aria-invalid") === "true" || element.matches(":invalid"))
    return (element as HTMLInputElement).validationMessage || "El formulario marcó este valor como inválido.";
}

export function setNativeValue(element: Control, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  if (!(element instanceof HTMLSelectElement)) element.dispatchEvent(new Event("change", { bubbles: true }));
}

const santiagoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());

export const isEmailField = (target: { type?: string } | null, label: string) => target?.type === "email" || /\b(correo|e ?mail|mail)\b/.test(normalizeLabel(label));

/** Ajusta el formato a lo que el campo acepta: fecha dicha → AAAA-MM-DD; hora dicha → HH:MM; RUN/RUT dictado → 12.345.678-5. */
export function fieldValue(target: { type?: string } | null, label: string, text: string, today = santiagoToday()): string | null {
  if (target?.type === "date") {
    const trimmed = text.trim();
    return trimmed ? spokenDate(trimmed, today) : "";
  }
  if (target?.type === "time") {
    const trimmed = text.trim();
    return trimmed ? spokenTime(trimmed) : "";
  }
  // Teléfono dicho en palabras («nueve, ocho siete seis cinco…») → cifras. Uno que ya viene en cifras se escribe tal cual.
  if (target?.type === "tel" && /[a-záéíóúñ]/i.test(text)) {
    const phone = spokenPhone(text);
    return "phone" in phone ? phone.phone.replace(/^\+56(\d)(\d{4})(\d{4})$/, "$1 $2 $3") : null;
  }
  // Buscador por nombre o RUT: un RUT dictado se ordena; un nombre, un teléfono o un RUT a medias se escribe tal cual.
  if (target?.type !== "email" && mixedRutLabel(label)) {
    if (/\btelefono\b/.test(normalizeLabel(label)) && /^\+?[\d\s]+$/.test(text.trim())) return text;
    const rut = spokenRut(text);
    return rut.status === "ok" ? rut.rut : text;
  }
  // Correo dictado («luis punto rodriguez arroba gmail punto com», «arroba jotmail») → dirección armada.
  // Si no se entiende, null: nunca se deja escrito «nombre apellido arroba gmail» en la caja (captura de Luis, 10-dic-2026).
  if (isEmailField(target, label)) {
    if (!text.trim()) return "";
    const email = spokenEmail(text);
    return "email" in email ? email.email : null;
  }
  if (/\b(rut|run)\b/.test(normalizeLabel(label))) {
    const rut = spokenRut(text);
    return !text.trim() ? "" : rut.status === "ok" ? rut.rut : null;
  }
  return text;
}

/** Por qué no se escribió lo dictado: nombra lo que la caja espera (antes todo lo no entendido era «no es una fecha»). */
export function fieldProblem(target: { type?: string } | null, label: string, text: string): string {
  if (isEmailField(target, label)) return "No entendí el correo «" + text + "». " + EMAIL_SPELL_HINT;
  if (target?.type === "date") return "«" + text + "» no es una fecha válida para «" + label + "». Pregunta la fecha (día, mes y año).";
  if (target?.type === "time") return "«" + text + "» no es una hora válida para «" + label + "». Pregunta la hora (por ejemplo «diez y media»).";
  if (target?.type === "tel") return "No entendí el teléfono «" + text + "». Pide el número completo.";
  return "«" + text + "» no es un RUT válido para «" + label + "». Pide el RUT completo con su dígito verificador.";
}

/** Opción de una lista como se dice: el texto exacto, el dato del paciente («mujer» → «Femenino») o la medida («una hora» → «1 h»). */
function pickSpokenOption(label: string, said: string, options: ButtonInfo[]) {
  const profileKey = profileKeyForLabel(cleanLabel(label));
  const profile = profileKey && said ? normalizeLiveProfileValue(profileKey, said) : null;
  const picked = pickButton(profile ?? said, options);
  return picked.match || picked.ambiguous ? picked : pickButton(spokenOption(said), options);
}

async function runControlAction(name: string, args: Record<string, unknown>): Promise<UiResult> {
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  const controls = visibleControls().filter(control => matchesFilter("", contextLabel(control.element), args.context));
  const isRut = name === "fill_field" && patientRutLabel(wanted);
  const marked = isRut ? controls.filter(c => c.element.getAttribute("data-patient-rut") === "true") : [];
  if (marked.length > 1) return { done:false, message:"Hay más de una casilla de RUT. Identifica el formulario del paciente." };
  const labels = controls.map((control, index) => {
    if (!isRut) return { label: control.label, index };
    const eligible = marked.length ? control === marked[0] : patientRutLabel(control.label);
    return { label: eligible ? "RUN / RUT" : "", index };
  });
  let { match, ambiguous } = pickButton(isRut ? "RUN / RUT" : wanted, labels);
  // Como lo dice la persona: «celular» → «Número de teléfono», «dirección» → «Calle y número» (lib/niza-form-map.ts).
  if (!match && !ambiguous && !isRut) ({ match, ambiguous } = pickByFieldName(wanted, labels));
  if (ambiguous) return { done: false, buttons: ambiguous, message: "Hay varios controles parecidos: " + ambiguous.join(", ") + ". Pregunta cuál." };
  if (!match) return { done: false, message: "No veo un control «" + wanted + "» en esta pantalla. " + (activeDialog() && controls.length ? "Las cajas de esta ventana son: " + controls.slice(0, 40).map(control => cleanLabel(control.label)).join(", ") + "." : "Usa list_buttons o abre antes la sección.") };
  const target = controls[match.index].element;
  target.scrollIntoView({ block: "center", behavior: uiScrollBehavior() });
  void showAct(target, "write");
  // Lista o caja: la app sabe cuál es. Niza no tiene que acertar entre select_option y fill_field.
  if (target instanceof HTMLSelectElement) {
    const said = name === "select_option" ? args.option : args.text;
    const wantedOption = typeof said === "string" ? said.slice(0, 120) : "";
    const options = Array.from(target.options);
    const picked = pickSpokenOption(controls[match.index].label, wantedOption, options.map((option, index) => ({ label: option.textContent?.trim() || option.value, index })));
    if (picked.ambiguous) return { done: false, buttons: picked.ambiguous, message: "Hay varias opciones parecidas: " + picked.ambiguous.join(", ") + ". Pregunta cuál." };
    if (!picked.match) return { done: false, buttons: options.map(option => option.textContent?.trim() || option.value).slice(0, 60), message: "Esa opción no existe en la lista. Estas son las que hay." };
    const option = options[picked.match.index];
    if (option.matches(":disabled")) return {done:false,message:"La opción está desactivada."};
    setNativeValue(target, option.value);
    await new Promise(resolve => setTimeout(resolve, 200));
    const index = picked.match.index;
    const proof = await controlProof(target, () => inputProblem(target, option.value) ||
      (target.selectedIndex === index ? undefined : "La selección no se conservó."));
    return { done: true, message: "Elegí «" + picked.match.label + "» en «" + controls[match.index].label + "».", ...proof };
  }
  if (name === "select_option") return { done: false, message: "«" + controls[match.index].label + "» no es una lista desplegable; usa fill_field." };
  const typed = typeof args.text === "string" ? args.text.slice(0, 4000) : "";
  const text = fieldValue(target as unknown as { type?: string }, isRut ? "RUN / RUT" : controls[match.index].label, typed);
  if (text === null) return { done: false, message: fieldProblem(target as unknown as { type?: string }, controls[match.index].label, typed) };
  setNativeValue(target, text);
  await new Promise(resolve => setTimeout(resolve, 150));
  const proof = await controlProof(target, () => inputProblem(target, text));
  return { done: true, message: "Escribí el texto en «" + controls[match.index].label + "»." + (text && isEmailField(target as unknown as { type?: string }, controls[match.index].label) ? " " + emailConfirmHint(text) : ""), ...proof };
}

/** approved=true solo cuando Niza ya oyó el «sí» del profesional para esta misma acción (confirmationId vigente). */


/** live-computer.ts se apoya en este archivo: se carga al usarlo para no cruzar los dos al iniciar. */
async function clickRef(el: HTMLElement, approved: boolean): Promise<UiResult> {
  const { runLiveComputer } = await import("./live-computer.ts");
  return runLiveComputer("click", { ref: refFor(el) }, approved);
}

let closeAskedFor: { layer: HTMLElement; offer: ReturnType<typeof askVoiceConfirmation> } | null = null;
export function guardedClose(el: HTMLElement, label: string, escape = false) {
  const dialog = activeDialog();
  if (!dialog || openPanel() || !escape && (!dialog.contains(el) ||
      !(el.matches(DIALOG_CLOSE) || /^(cerrar|cerrar ventana|x|×|✕)$/.test(normalizeLabel(label))))) return false;
  return hasUnsavedTyping(dialog) || dialog.getAttribute("data-live-busy") === "true";
}
export const useWindowClose = { done:false, pressed:false, message:"Hay trabajo pendiente. Usa close_window para comprobar la ventana activa. No intentes otro botón ni Escape." };

/** «Cierra»: cierra la ventana de más arriba con su propio botón (o Escape), preguntando antes si se perdería algo escrito. */
/** Lo que está más arriba: un menú o panel abierto, si no la ventana. */
const topLayer = () => openPanel() ?? activeDialog();

export async function closeTopWindow(args: Record<string, unknown>, approved: boolean): Promise<UiResult> {
  const turn = actTurn();
  if(args.minimize===true&&args.all===true)return {done:false,closed:false,message:"Elige entre minimizar y cerrar todo."};
  const closed: string[] = [];
  let verifiedAll=true;
  let layer = topLayer(), section = layer ? null : lastExpanded();
  if (args.minimize===true&&!layer)return {done:false,closed:false,message:"No hay un editor visible para minimizar."};
  if (!layer && !section) return { closed: false, done: true, message: "No hay ninguna ventana abierta encima; la pantalla ya está despejada." };
  // all = «cierra todo»: de la de más arriba a la de más abajo, hasta la primera que no se pueda cerrar sin preguntar.
  while ((layer || section) && closed.length < 8) {
    if (turn !== actTurn()) return { done:false, cancelled:true, closed:false, message:"Se detuvo el cierre. Revisa la ventana que sigue abierta." };
    const { title, ...result }: UiResult & { title: string } = layer ? await closeLayer(layer, args, approved) : await foldSection(section!);
    if (!result.closed) return closed.length && !result.needsVoiceConfirmation ? { ...result, message: "Cerré " + closed.join(", ") + ". " + result.message } : result;
    if (args.all !== true) return result;
    verifiedAll=verifiedAll&&result.visualVerified===true;
    closed.push(title ? "«" + title + "»" : "una ventana");
    // La ventana de abajo sigue oculta mientras termina la animación de la que se cerró.
    if (!topLayer()) await new Promise(resolve => setTimeout(resolve, 300));
    layer = topLayer();
    section = layer ? null : lastExpanded();
  }
  const left = layer || section;
  return { closed: true, done: !left, visualVerified:!left&&verifiedAll, message: "Cerré " + closed.join(", ") + (left ? "." : ". La pantalla quedó despejada.") };
}

/** Una sección desplegada dentro de la página (Documentación): se pliega con el mismo botón que la abrió. */
async function foldSection(button: HTMLElement): Promise<UiResult & { title: string }> {
  const title = buttonLabel(button);
  if (showcaseActive() && (!await showAct(button, "close") || !button.isConnected || topLayer() || button.getAttribute("aria-expanded") !== "true"))
    return { title, done: false, closed: false, cancelled: true, message: "Se interrumpió el cierre de la sección." };
  button.click();
  await settleScreen({ minMs: 60, quietMs: 100 });
  const shut = !button.isConnected || button.getAttribute("aria-expanded") !== "true";
  return { title, closed: shut, done: shut, message: shut ? "Cerré «" + title + "»." : "Intenté cerrar «" + title + "», pero sigue abierto." };
}

async function closeLayer(layer: HTMLElement, args: Record<string, unknown>, approved: boolean): Promise<UiResult & { title: string }> {
  const turn=actTurn();
  const panel = layer === openPanel();
  const title = panel ? panelTitle(layer) : dialogTitle(layer);
  const named = (panel ? "" : "la ventana ") + (title ? "«" + title + "»" : "abierta");
  // El «sí» vale solo para la ventana por la que se preguntó: si encima quedó otra, se vuelve a preguntar por esa (Codex, PR 937).
  if (layer.getAttribute("data-live-busy") === "true")
    return { title, done:false, closed:false, message:"La ventana sigue procesando el dictado o guardando. Espera a que termine." };
  const interrupted = { title, done:false, closed:false, cancelled:true, message:"Se interrumpió el cierre. Comprueba la ventana activa." };
  const changed = (control: HTMLElement) => !control.isConnected || control.matches(":disabled") || topLayer() !== layer ||
    layer.getAttribute("data-live-busy") === "true";
  const minimize = !panel && layer.querySelector<HTMLButtonElement>('button[data-live-minimize="budget"]');
  if(args.minimize===true&&!minimize)return {title,done:false,closed:false,message:"Esta ventana no admite minimizar. Sigue abierta."};
  if(minimize&&(args.minimize===true||hasUnsavedTyping(layer)||layer.getAttribute("data-live-dirty")!=="false")){
    if(closeAskedFor)revokeVoiceQuestion(closeAskedFor.offer.confirmationId);
    closeAskedFor=null;
    if(showcaseActive() && !minimize.disabled && (!await showAct(minimize, "close") || changed(minimize) || !layer.contains(minimize))) return interrupted;
    const disappeared=watchWindow(layer);
    if(!minimize.disabled)minimize.click();
    const minimized=await disappeared();
    return {title,minimized,visualVerified:minimized,closed:minimized,done:minimized,message:minimized?"Minimicé el editor. Retómalo con show_budget_draft.":"El editor sigue abierto."};
  }
  const prior = closeAskedFor;
  const confirmed = approved && prior?.layer === layer && (args.confirmationId === undefined || args.confirmationId === prior.offer.confirmationId);
  closeAskedFor = null;
  if (!(panel && isMenu(layer)) && hasUnsavedTyping(layer) && !confirmed) {
    if (prior?.layer === layer && pendingVoiceConfirmation("close_window", {...args, confirmationId:prior.offer.confirmationId})) {
      closeAskedFor = prior;
      return { title, ...prior.offer, alreadyAsked:true, message:"La pregunta sigue vigente. Espera la respuesta sin repetirla ni cerrar." };
    }
    if (prior) revokeVoiceQuestion(prior.offer.confirmationId);
    const offer = askVoiceConfirmation("close_window", args, (panel ? "" : "La ventana ") + (title ? "«" + title + "»" : "abierta") + " tiene datos sin guardar. ¿La cierro sin guardar?");
    closeAskedFor = { layer, offer };
    return { title, ...offer };
  }
  if (prior) revokeVoiceQuestion(prior.offer.confirmationId);
  const closer = layer.querySelector<HTMLElement>(DIALOG_CLOSE + ":not(:disabled)")
    ?? Array.from(layer.querySelectorAll<HTMLElement>("button, [role=\"button\"]")).find(el => visible(el) && !el.matches(":disabled") && isCloseLabel(buttonLabel(el)));
  const trigger = panel ? panelTrigger(layer) : null;
  const control = closer ?? (trigger && !isMenu(layer) ? trigger : null);
  if (control && showcaseActive() && (!await showAct(control, "close") || changed(control) ||
      (closer ? !layer.contains(closer) : panelTrigger(layer) !== trigger) ||
      (!confirmed && !(panel && isMenu(layer)) && hasUnsavedTyping(layer)))) return interrupted;
  const disappeared=watchWindow(layer);
  if (closer) closer.click();
  else if (trigger && !isMenu(layer)) trigger.click();
  else layer.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  const gone=await disappeared();
  if(turn!==actTurn())return interrupted;
  if (!gone) return { title, visualVerified:false, closed: false, done: false, message: "Intenté cerrar " + named + ", pero sigue abierta (puede estar guardando). Espera un momento y vuelve a intentarlo; no le pidas al profesional que la toque." };
  const next = topLayer();
  return { title, visualVerified:true, closed: true, done: true, message: "Cerré " + named + "." + (next ? " Debajo queda abierta «" + (next === openPanel() ? panelTitle(next) : dialogTitle(next)) + "»; ciérrala también si el profesional lo pidió." : "") };
}

export async function runLiveUi(name: string, args: Record<string, unknown>, approved = false): Promise<UiResult> {
  const interrupted=trackUiInterrupt();
  const result=await executeUi(name,args,approved);
  return approved ? result : observeDomRescue(name,args,result,topLayer,interrupted);
}

async function executeUi(name: string, args: Record<string, unknown>, approved = false): Promise<UiResult> {
  if (typeof document === "undefined") return { message: "No hay pantalla disponible." };
  if (name === "zoom_screen") {
    const screen = changeZoom(args.action, args.percent);
    // Con una radiografía abierta, agrandar también la imagen: el zoom de la página sola no la agranda dentro de su marco.
    const image = await zoomScreenWithImage(args.action, args.percent);
    return image ? { ...screen, message: screen.message + image } : screen;
  }
  if (name === "voice_volume") return changeVoiceVolume(args.action, args.percent);
  if (name === "adjust_image") return adjustOpenImage(args);
  if (name === "close_window") return closeTopWindow(args, approved);
  const dialog = activeDialog();
  if (name === "scroll_screen") {
    const anchor = typeof args.ref === "string" && args.ref ? elementForRef(args.ref) : null;
    if (typeof args.ref === "string" && args.ref && (!anchor || own(anchor) || !visible(anchor) || dialog && !dialog.contains(anchor)))
      return { done: false, message: "La referencia ya no pertenece a la vista activa. Usa look_at_screen otra vez." };
    if (anchor && !args.direction) {
      const result = await revealUiElement(anchor, dialog ?? null);
      if (result.done) pointAt(anchor, false);
      return result;
    }
    const direction = String(args.direction) as ScrollDirection;
    if (!["up", "down", "top", "bottom", "left", "right"].includes(direction)) return { done: false, message: "Indica hacia dónde quieres mover la pantalla." };
    const focused = document.activeElement;
    const axis = direction === "left" || direction === "right" ? "x" : "y";
    const target = dialog ? (anchor ? scrollTarget(anchor, dialog, axis) : dialogScrollTarget(dialog, axis, direction))
      : scrollTarget(anchor ?? (focused && focused !== document.body && !own(focused) ? focused : null), null, axis);
    if (!target) return { done: false, message: "Esta vista no tiene más contenido desplazable en esa dirección." };
    const amount: ScrollAmount | undefined = args.amount === "little" ? "little" : undefined;
    const moved = await moveUiScroll(target, direction, amount);
    if (moved.moved || moved.cancelled) return moved;
    // Si la página no se mueve, prueba otro panel desplazable de la vista.
    if (!anchor && !dialog) for (const other of (axis === "x" ? scrollablePanels("x") : scrollablePanels())) if (other !== target) {
      const result = await moveUiScroll(other, direction, amount);
      if (result.moved || result.cancelled) return result;
    }
    const edge = direction === "left" ? "izquierda" : direction === "right" ? "derecha" : direction === "up" || direction === "top" ? "inicio" : "final";
    return { done: false, atEdge: edge, message: `Ya está en el extremo ${edge}: no hay más contenido en esa dirección. Díselo al profesional y no vuelvas a mover hacia allá.` };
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
  if (name === "fill_form") return runFillForm(args);
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  const panel = openPanel();
  const candidates = buttons.map((button, index) => ({ label: button.label, context: button.context, index, rank: panel && !panel.contains(button.element) ? 1 : 0, dialog: dialog && dialog.contains(button.element) ? dialog : undefined })).filter(button => matchesFilter("", button.context || "", args.context));
  // «Pieza 2.5»: el odontograma muestra un cuadrante a la vez; se cambia al que corresponde antes de buscarla.
  const tooth = args.context || dialog ? null : toothFromLabel(wanted), cell = tooth ? await toothButton(tooth) : null;
  if (cell) return clickRef(cell, approved);
  const { match, ambiguous } = findWantedButton(wanted, candidates);
  if (!match && !ambiguous) {
    // «Aprieta Estado general»: es una lista, no un botón; se despliega.
    const lists = visibleControls().filter(control => opensAsList(control.element));
    const list = pickButton(wanted, lists.map((control, index) => ({ label: control.label, index })));
    if (list.match) return clickRef(lists[list.match.index].element, approved);
  }
  if (ambiguous) return { pressed: false, buttons: ambiguous, message: "Hay varios botones parecidos: " + ambiguous.join(", ") + ". Pregunta cuál (o repite con context)." };
  if (!match) {
    if (dialog && normalizeLabel(wanted) === "editar datos" && normalizeLabel(dialogTitle(dialog)) === "editar datos del paciente")
      return { pressed: false, done: true, message: "La edición del paciente ya está abierta. Continúa con fill_form sobre este formulario." };
    const visible = candidates.slice(0, 12).map(button => button.label.slice(0, 80));
    return { pressed: false, buttons: visible, message: missingButtonMessage(wanted, dialog) };
  }
  const target = buttons[match.index];
  const listed=listedDraftButton(target.element);
  // Sin ventanas emergentes: lo delicado se pregunta en voz alta y se pulsa solo con el «sí» hablado.
  if (needsSpokenYes(target.element, target.label) && !approved) return askVoiceConfirmation("press_button", args, "Voy a pulsar «" + target.label + "»" + (target.context ? " en " + target.context : "") + ". ¿Lo hago?");
  // En el computador el puntero de Niza llega antes de pulsar (lib/live-showcase.ts); la comprobación de abajo va después de esa espera.
  if (!opensOutside(target.element)) {
    target.element.scrollIntoView({ block: "center", behavior: uiScrollBehavior() });
    if (!await showAct(target.element, "click")) return { pressed: false, message: "El profesional te detuvo antes de pulsar: no hice clic. Espera su próxima indicación." };
  }
  if (!target.element.isConnected || listedDraftButton(target.element)!==listed || !visible(target.element) || target.element.matches(":disabled") || target.element.closest('[aria-disabled="true"]')) {
    return { pressed: false, message: "La pantalla cambió. Revisa los controles antes de volver a pulsar." };
  }
  const front = activeDialog();
  if (front && !front.contains(target.element) && !openPanel()?.contains(target.element))
    return { pressed:false, done:false, message:"Otra ventana cubre ese botón. Revisa la ventana activa." };
  if (guardedClose(target.element,target.label)) return useWindowClose;
  const outside = openOutside(target.element);
  if (outside === "blocked") return { pressed: true, done: false, popupBlocked: true, message: popupBlockedMessage(target.label) };
  if (outside) return { pressed: true, done: true, message: "Abrí «" + target.label + "» en una pestaña nueva; SpeakDent sigue aquí." };
  const tabs = trackNewTabs();
  let result: UiResult;
  try { result = await pressFound(target, dialog, args, approved); } finally { tabs.stop(); }
  return tabs.blocked && !result.needsVoiceConfirmation ? { ...result, pressed: true, done: false, popupBlocked: true, message: popupBlockedMessage(target.label) } : result;
}

/** Pulsa el botón ya elegido y espera lo que la app muestra como resultado. */
async function pressFound(target: { label: string; element: HTMLElement }, dialog: HTMLElement | undefined, args: Record<string, unknown>, approved: boolean): Promise<UiResult> {
  const toggle = watchToggle(target.element);
  const listed=listedDraftButton(target.element);
  const closed = dialog?.contains(target.element) && (target.element.matches(DIALOG_CLOSE) || isCloseLabel(target.label)) ? watchWindow(dialog) : undefined;
  // Las pestañas (Radix) reaccionan al botón del ratón al presionar, no solo al clic.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) target.element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window }));
  const dialogsBefore = openAlertDialogs();
  target.element.click();
  // Si la app abrió su propia ventana de advertencia, se resuelve por voz: con el «sí» se acepta, sin él se cierra y se pregunta.
  const warning = await settleAlertDialog(dialogsBefore, approved, likelyAsks(target.label) ? 1200 : 300);
  if (warning && !warning.accepted) return askVoiceConfirmation("press_button", args, /[?¿]/.test(warning.text) ? warning.text : warning.text.replace(/[.!]?$/, ". ¿Lo hago?"));
  if(listed)return verifyListedDraft(listed);
  // Un clic solo inicia el flujo asíncrono: espera el resultado que muestra la aplicación.
  if (/^(reenviar|enviar) (correo|confirmacion|a )/.test(normalizeLabel(target.label))) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const dialog = document.querySelector('[data-testid="appointment-mail-dialog"]');
      const error = dialog?.querySelector('[data-testid="appointment-mail-error"]')?.textContent?.trim();
      if (error) return { pressed: true, done: false, message: error };
      const sent = dialog?.querySelector('[data-testid="appointment-mail-sent"]')?.textContent?.trim();
      if (sent) {
        // Enviado: la ventana ya solo muestra el resultado. Se cierra sola para no dejarla tapando la pantalla del micrófono.
        const closer = dialog?.querySelector<HTMLElement>(DIALOG_CLOSE);
        const disappeared = closer && dialog instanceof HTMLElement ? watchWindow(dialog) : undefined;
        closer?.click();
        const closed = !!disappeared && await disappeared();
        return { pressed: true, done: true, closed, visualVerified: closed, message: sent + (closed ? " Cerré la ventana del correo; el envío queda marcado en la cita." : " No pude comprobar el cierre de la ventana. No repitas el envío.") };
      }
      const recipient = dialog?.querySelector('[data-testid="appointment-mail-recipient"]')?.textContent?.trim();
      if (recipient && !/\b(enviar|reenviar) a\b/.test(normalizeLabel(target.label))) {
        const email = dialog?.querySelector('[data-testid="appointment-mail-email"]')?.textContent?.trim() ?? "";
        const date = dialog?.querySelector('[data-testid="appointment-mail-date"]')?.textContent?.trim() ?? "";
        const previous = dialog?.querySelector('[data-testid="appointment-mail-previous"]')?.textContent?.trim();
        return { pressed: true, done: false, inProgress: true, message: `Vista previa: ${recipient}, ${email}, ${date}. ${previous || "No consta envío anterior."} Todavía no se ha enviado este correo: dile a quién y para cuándo, y con su «sí» pulsa el botón «Enviar a…» de la vista previa.` };
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return { pressed: true, done: false, message: "Pulsé el botón, pero no pude comprobar el resultado del correo. Revisa el estado de la cita antes de reenviar." };
  }
  // Las acciones que suelen preguntar algo (enviar, emitir, eliminar…) a veces lo hacen tras una espera: se da tiempo a que pregunte.
  const saving = isSaveButton(target.label);
  if (saving) {
    // Guardar: se espera a que la app responda (cierra la ventana o muestra un aviso) y se informa lo que se ve.
    const openedDialog = dialog;
    let screen = { hadDialog: !!openedDialog, stillOpen: false, alerts: [] as string[], pendingFields: [] as string[] };
    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 200));
      const details = readScreenDetails();
      const stillOpen = !!openedDialog && openedDialog.isConnected && visible(openedDialog) && openedDialog.getAttribute("data-state") !== "closed";
      screen = { hadDialog: !!openedDialog, stillOpen, alerts: details.alerts, pendingFields: details.pendingFields };
      if (!stillOpen || details.alerts.length) break;
    }
    const outcome = saveOutcome(screen);
    return { pressed: true, ...outcome };
  }
  // Lo que suele preguntar algo conserva su espera larga; lo demás sigue en cuanto la pantalla queda quieta (antes: 200 ms fijos).
  if (likelyAsks(target.label) && !warning) await new Promise(resolve => setTimeout(resolve, 1500));
  else await settleScreen({ minMs: 60, quietMs: 100 });
  noteExpanded(target.element);
  const state = target.element.getAttribute("aria-pressed") ?? target.element.getAttribute("aria-expanded") ?? target.element.getAttribute("aria-selected") ?? undefined;
  if (closed) {
    const gone = await closed();
    return {pressed:true, done:gone, closed:gone, visualVerified:gone, message:gone ? "La ventana se cerró." : "No se verificó el cierre. Inspecciona la ventana sin volver a pulsar."};
  }
  if (toggle) return { pressed: true, state, message: "Pulsé «" + target.label + "».", ...await toggle() };
  return { pressed: true, state, message: "Pulsé «" + target.label + "»." };
}

type ScrollAxis = "x" | "y";
const scrolls = (el: Element, axis: ScrollAxis = "y") => {
  const excess = axis === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
  if (excess <= 4) return false;
  if (el === document.scrollingElement) return true;
  const style = getComputedStyle(el);
  return /^(auto|scroll|overlay)$/.test(axis === "x" ? style.overflowX : style.overflowY);
};
/** Nunca desplaza el fondo cuando hay una ventana activa. */
function dialogScrollTarget(dialog: HTMLElement, axis: ScrollAxis, direction: ScrollDirection): Element | null {
  const focused = document.activeElement;
  if (focused && dialog.contains(focused)) {
    for (let node: Element | null = focused; node && dialog.contains(node); node = node.parentElement)
      if (!node.matches("input,textarea,[contenteditable=true]") && scrolls(node, axis) && roomToScroll(node,direction)) return node;
  }
  if (scrolls(dialog, axis)) return dialog;
  return Array.from(dialog.querySelectorAll<HTMLElement>("*")).filter(el => !own(el) && scrolls(el, axis) && visible(el))
    .sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] ?? null;
}
/** Paneles visibles con desplazamiento propio, del más grande al más chico. */
function scrollablePanels(axis: ScrollAxis = "y"): Element[] {
  return Array.from(document.querySelectorAll<HTMLElement>("main *, body > div *")).filter(el => !own(el) && scrolls(el, axis) && visible(el))
    .map(el => ({ el, area: el.getBoundingClientRect().width * el.getBoundingClientRect().height })).sort((a, b) => b.area - a.area).slice(0, 6).map(item => item.el);
}
function scrollTarget(start: Element | null, boundary: Element | null = null, axis: ScrollAxis = "y"): Element | null {
  for (let node = start; node; node = node.parentElement) {
    if (scrolls(node, axis)) return node;
    if (node === boundary) break;
  }
  if (boundary) return null;
  const page = document.scrollingElement;
  if (page && scrolls(page, axis)) return page;
  return scrollablePanels(axis)[0] ?? page;
}

const ASKS = /\b(enviar|reenviar|correo|pdf|imprimir|emitir|elimin\w*|borr\w*|quitar|anular|descartar|limpiar|desconectar|cancelar|cerrar|rechazar|aprobar|vaciar|restaurar|revocar|marcar como realizado|establecer)\b/;
export const likelyAsks = (label: string) => ASKS.test(normalizeLabel(label));

// ——— Dictado guiado (fill_form): las cajas del formulario abierto, en orden, con su título. ———
// Fuera de la guía: buscadores y las cajas de dictado libre (la anamnesis tiene su propio dictado que ordena la IA).
const SEARCH_BOX = /^(buscar|busca|filtrar|filtro|search)\b|\bbuscar por\b|\btexto dictado\b|\btranscripcion\b/;
let formGuide: FormGuide = newGuide("");
// El diálogo donde empezó la guía: otro diálogo (otra ficha, aunque tenga el mismo título y las mismas cajas) empieza de cero,
// para que nada pendiente de un paciente termine en el formulario de otro.
let formScope: WeakRef<Element> | null = null;
let additionalProfileScope = false;

function formBoxes(additional = false): Array<{ box: FormBox; element: Control }> {
  return visibleControls().filter(({ label, element }) => (!additional || Boolean(element.closest("[data-testid=patient-edit-profile]") && profileKeyForLabel(label))) && (element as HTMLInputElement).type !== "search" && !element.closest("[data-live-form-skip]") && !SEARCH_BOX.test(normalizeLabel(label)) && !SEARCH_BOX.test(normalizeLabel(element.getAttribute("placeholder") || ""))).slice(0, 40).map(({ label, element }) => {
    const type = (element as HTMLInputElement).type;
    const select = element instanceof HTMLSelectElement ? element : null;
    const kind: FormBox["kind"] = select ? "lista" : type === "date" ? "fecha" : type === "time" ? "hora" : type === "number" ? "numero" : "texto";
    const value = select ? (select.value ? select.selectedOptions[0]?.textContent?.trim() || select.value : "") : String(element.value ?? "");
    const required = !isOptionalLabel(label) && (element.hasAttribute("required") || element.getAttribute("aria-required") === "true" || /\*\s*$/.test(label));
    return { box: { label, value, kind, ...(required ? { required: true } : {}), ...(select ? { options: Array.from(select.options).filter(option => Boolean(option.value)).map(option => option.textContent?.trim() || option.value).slice(0, 12) } : {}) }, element };
  });
}

/** Abre el formulario del mapa con su propio botón, si no está ya abierto. Devuelve el problema, o null si quedó listo. */
async function openMappedForm(id: unknown): Promise<UiResult | null> {
  const form = formById(id);
  if (!form) return { done: false, message: "Ese formulario no está en el mapa. Ábrelo con su botón y usa fill_form sin form." };
  const showing = (title: string) => { const dialog = activeDialog(); return !!dialog && normalizeLabel(dialogTitle(dialog)) === normalizeLabel(title); };
  const isOpen = () => showing(form.title);
  // Con avisos, el botón suma su número («Anamnesis 2»): es el mismo botón.
  const press = (label: string) => {
    const found = visibleButtons().find(button => normalizeLabel(button.label).replace(/ ?\d+$/, "") === normalizeLabel(label));
    if (found) void showAct(found.element, "write");
    found?.element.click();
    return !!found;
  };
  const { via } = form;
  const atSummary = () => !!via && showing(via.title);
  const other = isOpen() || atSummary() ? undefined : activeDialog();
  if (other) return { done: false, message: `Está abierta la ventana «${dialogTitle(other) || "sin título"}». Termínala o ciérrala antes de abrir «${form.title}»; no se escribió nada.` };
  if (!isOpen() && !atSummary() && !press(form.button)) return { done: false, message: `No se abrió «${form.title}»: el botón «${form.button}» está ${form.where}. Ve ahí primero y repite la llamada; no se escribió nada.` };
  // En el celular, Anamnesis muestra antes un resumen: se pasa al formulario con su botón.
  for (let waited = 0; via && waited < 2000 && !isOpen(); waited += 50) {
    if (atSummary() && press(via.button)) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  // Las últimas secciones llegan después («Datos adicionales» se carga aparte): si se dictaba antes, «sexo» o «profesión»
  // no encontraban su caja y se perdían. El mapa dice cuál es la última caja: se escribe recién cuando está.
  const last = normalizeLabel(form.fields.at(-1)!);
  const ready = () => isOpen() && formBoxes().some(({ box }) => normalizeLabel(cleanLabel(box.label)) === last);
  for (let waited = 0; waited < 4000 && !ready(); waited += 50) await new Promise(resolve => setTimeout(resolve, 50));
  if (!isOpen()) return { done: false, message: `Pulsé «${form.button}», pero «${form.title}» no se abrió. No se escribió nada.` };
  if (!ready()) return { done: false, message: `«${form.title}» todavía está cargando. No se escribió nada: repite la misma llamada.` };
  return null;
}

async function runFillForm(args: Record<string, unknown>): Promise<UiResult> {
  if (args.form !== undefined) { const problem = await openMappedForm(args.form); if (problem) return problem; }
  const dialog = activeDialog();
  const scope = dialog ?? document.body;
  if (formScope?.deref() !== scope) additionalProfileScope = false;
  if (args.section === "todo") additionalProfileScope = false;
  if (args.section === "datos_adicionales") additionalProfileScope = true;
  const entries = formBoxes(additionalProfileScope);
  if (!entries.length) return { done: false, message: "No veo cajas para llenar en esta pantalla. Abre antes el formulario (por ejemplo la anamnesis o la cita)." };
  const title = dialog ? (dialog.getAttribute("aria-label") || labelledBy(dialog) || dialog.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent || "") : "";
  const description = dialog ? ((dialog.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || "").join(" ") || dialog.querySelector("[data-slot='dialog-description']")?.textContent || "") : "";
  const key = formKey(title + " " + description.slice(0, 120) + (additionalProfileScope ? " datos adicionales" : ""), entries.map(entry => entry.box));
  if (formGuide.form !== key || formScope?.deref() !== scope) { formGuide = newGuide(key); formScope = scope ? new WeakRef(scope) : null; }
  const plan = planForm(entries.map(entry => entry.box), args, formGuide);
  const written: string[] = [];
  const intended: Array<{ label: string; value: string }> = [];
  let emailWritten = "";
  const problems = [...plan.problems];
  for (const item of plan.writes) {
    const entry = entries.find(candidate => candidate.box.label === item.label);
    if (!entry || !entry.element.isConnected) { problems.push(`La caja «${cleanLabel(item.label)}» ya no está en pantalla.`); continue; }
    void showAct(entry.element, "write");
    const name = cleanLabel(item.label);
    const profileKey = profileKeyForLabel(name);
    const normalizedProfile = profileKey && item.text ? normalizeLiveProfileValue(profileKey, item.text) : null;
    if (entry.element instanceof HTMLSelectElement) {
      const options = Array.from(entry.element.options);
      const optionItems = options.map((option, index) => ({ label: option.textContent?.trim() || option.value, index }));
      if (!item.text) { setNativeValue(entry.element, ""); intended.push({ label: entry.box.label, value: "" }); written.push(name); continue; }
      const picked = pickSpokenOption(entry.box.label, item.text, optionItems.filter(option => Boolean(options[option.index].value)));
      if (!picked.match) { problems.push(picked.ambiguous ? `En «${name}» hay varias opciones parecidas: ${picked.ambiguous.join(", ")}. Pregunta cuál.` : `«${item.text}» no está entre las opciones de «${name}»: ${options.map(option => option.textContent?.trim()).filter(Boolean).slice(0, 10).join(", ")}.`); continue; }
      setNativeValue(entry.element as Control, options[picked.match.index].value);
      intended.push({ label: entry.box.label, value: optionItems[picked.match.index].label });
      written.push(name);
      continue;
    }
    const value = fieldValue(entry.element as unknown as { type?: string }, entry.box.label, normalizedProfile ?? item.text);
    if (value === null) { problems.push(fieldProblem(entry.element as unknown as { type?: string }, name, item.text)); continue; }
    if (value && isEmailField(entry.element as unknown as { type?: string }, entry.box.label)) emailWritten = value;
    const previous = String(entry.element.value ?? "").trim();
    const finalValue = item.append && previous && value ? previous + (/[.!?]$/.test(previous) ? " " : ". ") + value.charAt(0).toLocaleUpperCase("es-CL") + value.slice(1) : value;
    setNativeValue(entry.element, finalValue);
    intended.push({ label: entry.box.label, value: finalValue });
    written.push(value ? name : `${name}: vacía`);
  }
  if (plan.writes.length) await new Promise(resolve => setTimeout(resolve, 150));
  const after = formBoxes(additionalProfileScope).map(entry => entry.box);
  // Relectura de la pantalla: lo escrito debe haber quedado en las cajas.
  const reread = confirmFormWrites(intended, after);
  for (const miss of reread.unconfirmed) problems.push(`La caja «${miss.label}» no quedó con lo dictado (se ve «${miss.actual.slice(0, 80)}»). Vuelve a dictarla y revisa.`);
  const progress = formProgress(after, plan.guide, args.finish === true);
  formGuide = { ...progress.guide, ...(plan.guide.pending ? { pending: plan.guide.pending } : {}) };
  if (plan.askTarget) formGuide.asked = undefined;
  const first = entries.find(entry => entry.box.label === (progress.asked ?? plan.writes[0]?.label));
  first?.element.scrollIntoView({ block: "center", behavior: uiScrollBehavior() });
  const message = plan.askTarget ? `¿En qué caja lo pongo? ${plan.askTarget.options.join(", ")}.`
    : problems.length ? problems[0]
    : progress.done ? "Listo. " + (emailWritten ? emailConfirmHint(emailWritten) + " " : "") + progress.summary
    : (written.length ? "Escribí " + written.join(", ") + ". " : "") + (emailWritten ? emailConfirmHint(emailWritten) + " " : "") + progress.nextQuestion;
  return {
    // done=true solo con el formulario completo: recién ahí Niza lee summary y ofrece guardar.
    done: !problems.length && !plan.askTarget && progress.done,
    // Preguntar la caja siguiente o «¿en qué caja lo pongo?» es el paso normal de la guía, no un fallo.
    ...(!problems.length && !progress.done ? { inProgress: true } : {}), written, ...(problems.length ? { problems } : {}), ...(plan.askTarget ? { askTarget: plan.askTarget } : {}),
    ...(progress.nextQuestion && !plan.askTarget ? { nextQuestion: progress.nextQuestion } : {}),
    ...(progress.done || args.finish === true ? { summary: progress.summary } : {}),
    ...(intended.length ? (reread.unconfirmed.length ? { verified: false, unconfirmed: reread.unconfirmed.map(miss => miss.label) } : { verified: true, verifiedBy: "pantalla" }) : {}),
    boxes: progress.boxes, message,
  };
}

export type ScreenDetails = { domView?: ReturnType<typeof readDomView>; dialog?: string; panel?: string; tooth?: ScreenTooth; pendingFields: string[]; alerts: string[] };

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
  const panel = openPanel(), tooth = toothOnScreen();
  const domView=readDomView(()=>panel ?? dialog);
  return { ...(domView ? {domView} : {}), ...(dialogTitle ? { dialog: dialogTitle } : {}), ...(panel ? { panel: panelTitle(panel) } : {}), ...(tooth ? { tooth: screenTooth(tooth) } : {}), pendingFields, alerts };
}

/**
 * Estructura del formulario abierto en una ventana: cajas (con su tipo, opciones y si están llenas), casillas y botones.
 * Va una vez en state.form para que Niza lo conozca entero apenas se abre. No incluye lo escrito en las cajas, solo si están llenas y qué casillas están marcadas.
 */
export function readFormOutline(): FormOutline | null {
  if (typeof document === "undefined") return null;
  // Un panel abierto (Alertas del paciente) es lugar de trabajo igual que una ventana; un menú se lee al abrirlo.
  const panel = openPanel(), within = panel && !isMenu(panel) ? panel : null;
  const dialog = within ?? activeDialog();
  if (!dialog) return null;
  const entries = formBoxes().filter(entry => !within || within.contains(entry.element));
  const title = within ? panelTitle(within) : dialogTitle(dialog);
  const boxes = entries.map(({ box }) => {
    const notes = [box.kind === "texto" ? "" : box.kind, box.required ? "obligatoria" : "", box.value.trim() ? "llena" : "vacía"].filter(Boolean).join(", ");
    const options = box.kind === "lista" && box.options?.length ? ": " + box.options.slice(0, 8).join("; ") + (box.options.length > 8 ? "…" : "") : "";
    return `${cleanLabel(box.label)} (${notes})${options}`;
  });
  const groups = new Map<string, string[]>();
  const buttons: string[] = [];
  for (const { label, context, element } of visibleButtons()) {
    if (element.matches("label") || !dialog.contains(element)) continue;
    if (element.matches('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="switch"]')) {
      const marked = (element as HTMLInputElement).checked || element.getAttribute("aria-checked") === "true";
      const group = context || title;
      groups.set(group, [...(groups.get(group) ?? []), label.slice(0, 60) + (marked ? " (marcada)" : "")]);
    } else if (!buttons.includes(label)) buttons.push(label.slice(0, 60));
  }
  if (!boxes.length && !buttons.length) return null;
  return {
    title, boxes,
    choices: [...groups].slice(0, 6).map(([group, items]) => `${group.slice(0, 60)}: ${items.slice(0, 20).join("; ")}`),
    // Los del final (Cancelar, Guardar) importan más que una lista larga de horas o días.
    buttons: buttons.length > 14 ? [...buttons.slice(0, 8), "…", ...buttons.slice(-5)] : buttons,
    empty: entries.filter(entry => !entry.box.value.trim()).map(entry => cleanLabel(entry.box.label)),
    key: normalizeLabel(title + " " + entries.map(entry => entry.box.label).join(" ")),
  };
}

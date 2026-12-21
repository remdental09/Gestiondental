import { EMAIL_SPELL_HINT, emailConfirmHint } from "./spoken-email.ts";
import { normalizeLabel, pickButton } from "./live-labels.ts";
import { askVoiceConfirmation, openAlertDialogs, settleAlertDialog } from "./live-voice-confirm.ts";
import {
  activeDialog, inputProblem, allowedLink, CONTROL, contextLabel, controlLabel, fieldValue, isEmailField, isPaymentVoidControl, openOutside, pointAt, PAYMENT_VOID_MESSAGE,
  needsSpokenYes, labelledBy, likelyAsks, own, protectedControl, SELECTOR, setNativeValue, visible, type Control,
} from "./live-ui.ts";
import { LIVE_COMPUTER_KEYS } from "./live-computer-tools.ts";
import { elementForRef, refFor } from "./live-refs.ts";
import { watchScreen, type ScreenWatch } from "./live-settle.ts";
import { revealUiElement, stopUiActions, uiElementInView } from "./live-scroll-control.ts";

export { liveComputerFunctions, liveComputerNames, LIVE_COMPUTER_INSTRUCTION } from "./live-computer-tools.ts";

/**
 * Niza opera la pantalla como una persona (ver live-computer-tools.ts). Todo pasa en el navegador del profesional:
 * lee el DOM (no una imagen), así que ve exactamente los textos y estados que la app muestra, sin costo de visión.
 */

export type ComputerResult = {
  done?: boolean; pressed?: boolean; message: string; view?: string[]; more?: string; changed?: string[];
  options?: string[]; candidates?: string[]; needsVoiceConfirmation?: boolean; confirmationId?: string; question?: string;
  inView?: boolean; moved?: boolean; cancelled?: boolean; matches?: UiMatch[]; total?: number;
};

type UiMatch = { ref: string; label: string; context: string; kind: string; inView: boolean };

// ——— Qué es interactivo ———
const EXTRA = '[contenteditable="true"], [contenteditable=""], [role="combobox"], [role="textbox"], [role="slider"], [role="spinbutton"], [role="treeitem"], [role="gridcell"][tabindex], [data-tooth-cell]';
export const INTERACTIVE = SELECTOR + ", " + CONTROL + ", " + EXTRA;
// Durante una lectura de pantalla cada elemento se consulta dos veces (él y como padre de sus hijos): se recuerda la respuesta.
let pointerCache: WeakMap<Element, boolean> | null = null;
const pointer = (el: Element) => {
  const known = pointerCache?.get(el);
  if (known !== undefined) return known;
  let result = false;
  try { result = getComputedStyle(el).cursor === "pointer"; } catch { result = false; }
  pointerCache?.set(el, result);
  return result;
};

const LOCAL_TARGETS = '[data-niza-control], [data-tooth-mobile], canvas[aria-label], [aria-label].cursor-pointer, [data-testid="indicadores"].cursor-help';
const NATIVE = 'button, a[href], select, textarea, input, summary, [role="tab"], [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="combobox"], [role="textbox"], [role="slider"], [contenteditable="true"]';

const CONTAINER_ROLES = new Set(["tablist", "tabpanel", "menu", "menubar", "listbox", "dialog", "alertdialog", "group", "toolbar", "radiogroup", "grid", "region", "list", "tree", "navigation", "main", "form", "table", "rowgroup"]);

export function isInteractive(el: HTMLElement): boolean {
  if (el.matches('label[for]')) return false; // su control ya aparece
  if (CONTAINER_ROLES.has(el.getAttribute("role") ?? "")) return false; // contenedores: se recorre lo de adentro
  // Un contenedor grande enfocable (panel con scroll) no es «un botón»: se recorre su contenido.
  if (!el.matches(NATIVE + ",[data-tooth-cell]," + LOCAL_TARGETS) && el.querySelector(INTERACTIVE) && (el.innerText ?? el.textContent ?? "").length > 200) return false;
  if (el.matches(INTERACTIVE + "," + LOCAL_TARGETS)) return true;
  // Filas, tarjetas, días de la agenda e íconos con onClick de React: la manito del mouse los delata.
  return pointer(el) && !(el.parentElement && pointer(el.parentElement)) && !el.closest("button, a[href], [role=button]");
}

const clean = (text: string | null | undefined, max = 120) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function elementLabel(el: HTMLElement): string {
  if (el.matches("[data-tooth-cell],[data-tooth-mobile]")) {
    const code = el.dataset.toothCell || el.dataset.toothMobile || "";
    return "Pieza FDI " + code.replace(/^(\d)(\d)$/, "$1.$2");
  }
  if (el.matches(CONTROL)) return clean(controlLabel(el as Control), 80);
  if (el.matches('input[type=password],input[type=file],input[type=hidden]')) return "";
  const aria = el.getAttribute("aria-label") || labelledBy(el);
  if (aria) return clean(aria, 90);
  const own = (el as HTMLInputElement).labels?.[0]?.textContent;
  if (own) return clean(own, 90);
  if (el.tagName === "INPUT") return clean(el.title || (el.matches('input[type=button],input[type=submit]') ? (el as HTMLInputElement).value : el.getAttribute("name")),90);
  if (el.isContentEditable || el.matches('[role=textbox],[role=spinbutton]')) return clean(el.title || el.getAttribute("aria-placeholder") || el.getAttribute("data-placeholder"),90);
  const text = clean(el.innerText ?? el.textContent, 90);
  if (text) return text;
  const inner = el.querySelector("img[alt], svg title, [aria-label]");
  return clean(el.getAttribute("title") || inner?.getAttribute("alt") || inner?.getAttribute("aria-label") || inner?.textContent || el.getAttribute("data-tooth-cell") && "Pieza " + el.getAttribute("data-tooth-cell"), 90);
}

export function kindOf(el: HTMLElement): string {
  const role = el.getAttribute("role");
  const tag = el.tagName;
  const type = (el as HTMLInputElement).type;
  if (tag === "SELECT" || role === "combobox" || el.getAttribute("aria-haspopup") === "listbox") return "lista";
  if (el.getAttribute("aria-haspopup") === "menu" || el.getAttribute("aria-haspopup") === "true") return "menú";
  if (tag === "TEXTAREA" || el.isContentEditable || role === "textbox") return "caja";
  if (tag === "INPUT") {
    if (type === "checkbox") return "casilla";
    if (type === "radio") return "opción";
    if (type === "date") return "fecha";
    if (type === "time") return "hora";
    if (type === "search") return "buscador";
    if (type === "button" || type === "submit") return "botón";
    return "caja";
  }
  if (role === "tab") return "pestaña";
  if (role === "checkbox") return "casilla";
  if (role === "switch") return "interruptor";
  if (role === "radio") return "opción";
  if (role === "menuitem" || role === "menuitemcheckbox" || role === "menuitemradio") return "opción de menú";
  if (role === "option") return "opción";
  if (role === "slider") return "deslizador";
  if (tag === "A") return "enlace";
  if (tag === "BUTTON" || role === "button" || tag === "SUMMARY") return "botón";
  if (el.hasAttribute("data-tooth-cell")) return "pieza";
  if (tag === "TR" || role === "row") return "fila";
  return "elemento";
}

function stateOf(el: HTMLElement): string[] {
  const states: string[] = [];
  const attr = (name: string) => el.getAttribute(name);
  if (el.matches(":disabled") || attr("aria-disabled") === "true") states.push("desactivado");
  if (attr("aria-selected") === "true" || attr("data-state") === "active" && attr("role") === "tab") states.push("seleccionada");
  if ((el as HTMLInputElement).checked || attr("aria-checked") === "true" || attr("data-state") === "checked") states.push("marcada");
  else if (["checkbox", "radio"].includes((el as HTMLInputElement).type) || ["checkbox", "switch", "radio", "menuitemcheckbox"].includes(attr("role") ?? "")) states.push("sin marcar");
  if (attr("aria-expanded") === "true") states.push("abierto");
  if (attr("aria-pressed") === "true") states.push("activado");
  if (attr("aria-current") && attr("aria-current") !== "false") states.push("actual");
  if (attr("aria-invalid") === "true") states.push("con error");
  if (el.hasAttribute("required") || attr("aria-required") === "true") states.push("obligatoria");
  return states;
}

function valueOf(el: HTMLElement): string | null {
  if (el instanceof HTMLSelectElement) return clean(el.selectedOptions[0]?.textContent || el.value, 80);
  if (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(el.type)) return el.type === "password" ? "••••" : clean(el.value, 120);
  if (el instanceof HTMLTextAreaElement) return clean(el.value, 160);
  if (el.isContentEditable) return clean(el.innerText, 160);
  if (el.getAttribute("role") === "combobox") return clean(el.innerText || el.getAttribute("aria-valuetext") || (el as HTMLInputElement).value, 80);
  if (el.getAttribute("role") === "slider") return el.getAttribute("aria-valuetext") || el.getAttribute("aria-valuenow");
  return null;
}

function describe(el: HTMLElement): string {
  const ref = refFor(el);
  const kind = kindOf(el);
  const label = elementLabel(el);
  const value = valueOf(el);
  const states = stateOf(el);
  let line = `${ref} ${kind} «${label || "sin nombre"}»`;
  if (value !== null) line += value ? ` = «${value}»` : " (vacía)";
  if (el instanceof HTMLSelectElement) line += ` [opciones: ${Array.from(el.options).map(option => clean(option.textContent, 30)).filter(Boolean).slice(0, 12).join(", ")}${el.options.length > 12 ? "…" : ""}]`;
  if (states.length) line += ` (${states.join(", ")})`;
  const context = contextLabel(el);
  if (context && normalizeLabel(context) !== normalizeLabel(label)) line += ` — en ${clean(context, 50)}`;
  return line;
}

// ——— Lo que se ve ———
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "svg", "SVG", "OPTION", "HEAD"]);
const POPUPS = '[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"]';

function scopes(): HTMLElement[] {
  const dialog = activeDialog();
  const base = dialog ?? document.body;
  // Menús y listas abiertas viven fuera (en un portal): también se ven.
  const popups = Array.from(document.querySelectorAll<HTMLElement>(POPUPS)).filter(el => visible(el) && !base.contains(el) && !own(el) && !el.parentElement?.closest(POPUPS));
  return [...popups, base];
}

// En estos controles el navegador recibe el clic en un input transparente.
// Para señalar usamos la etiqueta pintada, sin incluir inputs ocultos ni habilitar su activación.
export function pointingLabelInput(label: HTMLElement): HTMLInputElement | null {
  if (label.tagName !== "LABEL") return null;
  const input = (label as HTMLLabelElement).control;
  if (!(input instanceof HTMLInputElement) || input.parentElement !== label ||
      !input.matches('fieldset.hq :is(.yn,.pg) > label > input[type=radio],label[data-testid="signature-ink-otro"] > input[type=color]') ||
      input.closest(":disabled,[aria-disabled=true]") || !visible(input) || !visible(label) ||
      !label.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      getComputedStyle(input).opacity !== "0") return null;
  const rect = label.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1 ? input : null;
}

/** Los mismos ámbitos y nombres para señalar, numerar y consultar la vista. Nunca se leen valores de campos. */
export function screenControls(forPointing = false) {
  const found = new Set<HTMLElement>();
  for (const root of scopes()) {
    const pointOnly = forPointing ? ',[role=searchbox],[role=link],[role=listbox],[contenteditable=plaintext-only],[data-slot=context-menu-trigger],[data-slot=select-scroll-up-button],[data-slot=select-scroll-down-button]' : "";
    for (const el of root.querySelectorAll<HTMLElement>(INTERACTIVE + ",input," + LOCAL_TARGETS + pointOnly)) {
      if (el.matches('input[type=hidden]')) continue;
      if (el.closest("[data-niza-results]") && !(forPointing && el.matches("button[data-niza-guide-result]"))) continue;
      if (!forPointing && (own(el) || el.matches('input[type=password],input[type=file]'))) continue;
      // No reservar un número a listas vacías o enlaces sin área visible.
      if (forPointing && (el.offsetWidth === 0 || el.offsetHeight === 0)) continue;
      if (forPointing && el.tagName === "INPUT" && el.parentElement && pointingLabelInput(el.parentElement) === el) {
        found.add(el.parentElement);
        continue;
      }
      const direct = forPointing && el.matches("input,textarea,select,button,summary,a[href]" + pointOnly);
      // Radix oculta las flechas de desplazamiento al lector de pantalla. Sólo se pueden señalar.
      const arrow = forPointing && el.matches('[data-slot=select-scroll-up-button],[data-slot=select-scroll-down-button]') && el.parentElement && visible(el.parentElement);
      if ((direct || isInteractive(el)) && (visible(el) || arrow) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) found.add(el);
    }
  }
  return Array.from(found);
}

const UI_SEARCH = INTERACTIVE + ', h1, h2, h3, h4, h5, h6, legend, [role="heading"], p, dt, th, [data-niza-anchor]';

/** Busca también títulos fuera del área visible, conservando la referencia del elemento real. */
function locateUi(args: Record<string, unknown>): { elements: HTMLElement[]; matches: UiMatch[] } {
  const query = normalizeLabel(typeof args.query === "string" ? args.query.slice(0, 120) : "");
  const context = normalizeLabel(typeof args.context === "string" ? args.context.slice(0, 120) : "");
  const kind = String(args.kind ?? "any");
  if (!query) return { elements: [], matches: [] };
  const found: Array<{ element: HTMLElement; label: string; context: string; kind: string; rank: number }> = [];
  const seen = new Set<HTMLElement>();
  for (const root of scopes()) for (const el of root.querySelectorAll<HTMLElement>(UI_SEARCH)) {
    if (seen.has(el) || own(el) || !visible(el)) continue;
    seen.add(el);
    const heading = el.matches('h1,h2,h3,h4,h5,h6,legend,[role="heading"],[data-niza-anchor]');
    const control = !heading && isInteractive(el);
    const category = heading ? "heading" : control ? "control" : "text";
    if (kind !== "any" && kind !== category) continue;
    if (el instanceof HTMLInputElement && el.type === "password") continue;
    const label = elementLabel(el);
    if (!label) continue;
    const group = contextLabel(el);
    if (context && !normalizeLabel(group).includes(context)) continue;
    const normalized = normalizeLabel(label);
    const rank = normalized === query ? 0 : normalized.startsWith(query) ? 1 : normalized.includes(query) ? 2 : 3;
    if (rank < 3) found.push({ element: el, label, context: group, kind: category, rank });
  }
  // Una coincidencia exacta tiene prioridad sobre textos largos que contienen la misma palabra.
  found.sort((a, b) => a.rank - b.rank);
  const best = found.length ? found.filter(row => row.rank === found[0].rank) : [];
  return { elements: best.map(row => row.element), matches: best.slice(0, 12).map(row => ({
    ref: refFor(row.element), label: row.label, context: row.context, kind: row.kind,
    inView: uiElementInView(row.element, activeDialog() ?? null),
  })) };
}

async function scrollToUi(args: Record<string, unknown>): Promise<ComputerResult> {
  const boundary = activeDialog() ?? null;
  let el: HTMLElement | null = null;
  if (typeof args.ref === "string" && args.ref.trim()) {
    el = elementForRef(args.ref);
    if (!el || !visible(el) || own(el) || !scopes().some(root => root.contains(el!)))
      return { done: false, inView: false, message: "La referencia ya no pertenece a la vista activa. Consulta find_ui_element otra vez." };
  } else {
    const found = locateUi(args);
    if (found.elements.length > 1) return { done: false, matches: found.matches, total: found.elements.length, message: "Hay varios destinos. Elige una referencia de matches." };
    el = found.elements[0] ?? null;
  }
  if (!el) return { done: false, inView: false, message: "No encontré ese destino en la vista activa. Indica su nombre o contexto." };
  // Un menú en un portal tiene su propio contenedor visible.
  const limit = boundary?.contains(el) ? boundary : scopes().find(root => root !== document.body && root.contains(el!)) ?? null;
  return revealUiElement(el, limit);
}

function inView(el: Element): -1 | 0 | 1 {
  const rect = el.getBoundingClientRect();
  if (rect.bottom <= 0) return -1;
  if (rect.top >= (window.innerHeight || document.documentElement.clientHeight)) return 1;
  return 0;
}

type Snapshot = { lines: string[]; elements: HTMLElement[]; above: number; below: number; truncated: boolean };

export function snapshot(options: { all?: boolean; query?: string; maxLines?: number; maxChars?: number } = {}): Snapshot {
  const lines: string[] = [];
  const elements: HTMLElement[] = [];
  const max = options.maxLines ?? 160;
  const maxChars = options.maxChars ?? 9000;
  let above = 0, below = 0, chars = 0, truncated = false;
  const filter = options.query ? normalizeLabel(options.query.slice(0, 120)) : "";
  const push = (line: string, el?: HTMLElement) => {
    if (filter && !normalizeLabel(line).includes(filter)) return;
    if (lines.length >= max || chars > maxChars) { truncated = true; return; }
    if (!el && lines.at(-1) === line) return;
    lines.push(line); chars += line.length;
    if (el) elements.push(el);
  };
  const where = (el: Element) => {
    if (options.all) return true;
    const pos = inView(el);
    if (pos < 0) above++; else if (pos > 0) below++;
    return pos === 0;
  };
  const walk = (el: HTMLElement, textAllowed: boolean) => {
    if (SKIP_TAGS.has(el.tagName) && !el.hasAttribute("data-tooth-cell")) {
      // Un dibujo con nombre (odontograma, gráfico) se menciona, sin su detalle.
      const name = el.getAttribute("aria-label");
      if (name && where(el)) push("dibujo: " + clean(name, 80));
      return;
    }
    if (own(el) || el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("inert")) return;
    if (!el.getClientRects().length) {
      let style: CSSStyleDeclaration | null = null;
      try { style = getComputedStyle(el); } catch { /* sin estilos */ }
      if (style?.display !== "contents") return;
    }
    if (isInteractive(el)) {
      const label = elementLabel(el);
      // Anular/eliminar un pago: Niza lo ve y lo señala, pero no lo pulsa (único límite, 20-dic-2026).
      if (where(el)) push(describe(el) + (protectedControl(el, label) ? " [solo a mano: puedes señalarlo]" : ""), el);
      // Una fila o tarjeta clicable puede tener botones adentro: también se ven.
      if (!el.matches(NATIVE)) for (const child of Array.from(el.children)) walk(child as HTMLElement, false);
      return;
    }
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag) || el.getAttribute("role") === "heading") {
      const text = clean(el.textContent, 120);
      if (text && where(el)) push("# " + text);
      for (const child of Array.from(el.children)) walk(child as HTMLElement, false);
      return;
    }
    if (tag === "TR" && textAllowed) {
      const cells = Array.from(el.children).map(cell => clean((cell as HTMLElement).innerText ?? cell.textContent, 60)).filter(Boolean);
      if (cells.length && where(el)) push((el.parentElement?.tagName === "THEAD" ? "columnas: " : "fila: ") + cells.join(" | "));
      for (const child of Array.from(el.children)) walk(child as HTMLElement, false);
      return;
    }
    if (textAllowed) {
      const own = Array.from(el.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent ?? "").join(" ");
      const text = clean(own, 160);
      if (text.length > 1 && where(el)) push((el.getAttribute("role") === "alert" || el.getAttribute("role") === "status" ? "aviso: " : "") + text);
    }
    for (const child of Array.from(el.children)) walk(child as HTMLElement, textAllowed);
  };
  pointerCache = new WeakMap();
  try { for (const scope of scopes()) walk(scope, true); } finally { pointerCache = null; }
  return { lines, elements, above, below, truncated };
}

function screenTitle(): string {
  const dialog = activeDialog();
  if (dialog) return "Ventana abierta: «" + clean(dialog.getAttribute("aria-label") || labelledBy(dialog) || dialog.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent, 80) + "»";
  return "Página: " + clean(document.title, 60);
}

function moreHint(shot: Snapshot): string | undefined {
  const parts: string[] = [];
  if (shot.above) parts.push("hay más arriba");
  if (shot.below) parts.push("hay más abajo (scroll_screen down o look_at_screen all=true)");
  if (shot.truncated) parts.push("lista recortada: usa query para acotar");
  return parts.length ? parts.join("; ") : undefined;
}

function look(args: Record<string, unknown>): ComputerResult {
  const shot = snapshot({ all: args.all === true, query: typeof args.query === "string" ? args.query : undefined });
  const view = [screenTitle(), ...shot.lines];
  received = { url: location.pathname + location.search, dialog: activeDialog() ? screenTitle() : "", lines: new Set(shot.lines) };
  return { done: true, view, ...(moreHint(shot) ? { more: moreHint(shot) } : {}), message: shot.lines.length ? `Veo ${shot.elements.length} elementos con que interactuar.` : args.query ? "No veo nada que calce con eso; prueba all=true o sin query." : "La pantalla está vacía o cargando." };
}

// ——— Encontrar el elemento pedido ———
type Found = { element?: HTMLElement; error?: ComputerResult };
function findTarget(args: Record<string, unknown>, accept: (el: HTMLElement) => boolean = () => true): Found {
  if (typeof args.ref === "string" && args.ref.trim()) {
    const element = elementForRef(args.ref);
    if (!element || !visible(element)) return { error: { done: false, message: `«${args.ref}» ya no está en pantalla (la pantalla cambió). Usa look_at_screen otra vez.` } };
    if (!accept(element) || !scopes().some(root => root.contains(element)) || own(element) ||
        (typeof args.context === "string" && !normalizeLabel(contextLabel(element)).includes(normalizeLabel(args.context))) ||
        (typeof args.label === "string" && args.label.trim() && normalizeLabel(args.label) !== normalizeLabel(elementLabel(element)))) {
      return {error:{done:false,message:"La referencia no coincide con el control o formulario activo. Vuelve a consultar look_at_screen."}};
    }
    return { element };
  }
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  if (!wanted) return { error: { done: false, message: "Dime qué elemento: usa la referencia de look_at_screen (ref) o su texto (label)." } };
  if (isPaymentVoidControl(wanted)) return { error: { done: false, message: PAYMENT_VOID_MESSAGE } };
  // Buscar por texto recorre toda la pantalla: el tope de caracteres es para lo que se le muestra a Niza, no para buscar
  // (en una ficha larga dejaba fuera los botones del final y Niza tenía que volver a mirar y desplazarse).
  const shot = snapshot({ all: true, maxLines: 600, maxChars: 60_000 });
  const candidates = shot.elements.filter(el => accept(el) && (typeof args.context !== "string" || normalizeLabel(contextLabel(el)).includes(normalizeLabel(args.context))));
  const { match, ambiguous } = pickButton(wanted, candidates.map((el, index) => ({ label: elementLabel(el), context: clean(contextLabel(el), 50), index, rank: (uiElementInView(el) ? 0 : 1) + (el.closest("header, nav, aside, [role=banner], [role=navigation]") ? 2 : 0) })));
  if (ambiguous) return { error: { done: false, candidates: ambiguous, message: "Hay varios parecidos: " + ambiguous.join(", ") + ". Usa look_at_screen y elige por referencia, o pregunta cuál." } };
  if (!match) return { error: { done: false, message: `No veo «${wanted}» en esta pantalla. Usa look_at_screen (all=true) o desplázate.` } };
  return { element: candidates[match.index] };
}

// ——— Lo que cambió tras actuar ———
type Fingerprint = { url: string; dialog: string; text: number; refs: Set<string>; focus: string };
type Before = Fingerprint & { watch: ScreenWatch };
function fingerprintOf(shot: Snapshot): Fingerprint {
  const dialog = activeDialog();
  const focused = document.activeElement as HTMLElement | null;
  return { url: location.pathname + location.search, dialog: dialog ? screenTitle() : "", text: (document.body.innerText ?? "").length, refs: new Set(shot.elements.map(refFor)), focus: focused && focused !== document.body ? refFor(focused) : "" };
}
/** Foto de la pantalla antes de actuar; desde aquí se vigila cuándo vuelve a quedar quieta (lib/live-settle.ts). */
function fingerprint(): Before {
  const watch = watchScreen();
  return { ...fingerprintOf(snapshot({ maxLines: AFTER_LINES })), watch };
}
function changes(before: Fingerprint, after: Fingerprint): string[] {
  const out: string[] = [];
  if (before.url !== after.url) out.push("cambió de pantalla");
  if (before.dialog !== after.dialog) out.push(after.dialog ? "se abrió: " + after.dialog.replace(/^Ventana abierta: /, "") : "se cerró la ventana");
  const added = [...after.refs].filter(ref => !before.refs.has(ref)).length;
  const removed = [...before.refs].filter(ref => !after.refs.has(ref)).length;
  if (added) out.push(`aparecieron ${added} elementos`);
  if (removed) out.push(`desaparecieron ${removed} elementos`);
  if (!out.length && before.text !== after.text) out.push("cambió el contenido");
  if (before.focus !== after.focus && after.focus) out.push("foco en " + after.focus);
  return out.length ? out : ["no se ve ningún cambio"];
}
/** Lo último que se le entregó a Niza en una vista (y en qué pantalla): base para mostrar solo lo que cambió. */
let received: { url: string; dialog: string; lines: Set<string> } | null = null;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** Cuántas líneas se comparan para «qué cambió» y cuántas se le muestran a Niza en view. */
const AFTER_LINES = 400;
const VIEW_LINES = 70;
/** Vista corta tras actuar: desde cuántas líneas se usa y cuántas líneas nuevas como máximo. */
const DELTA_MIN_LINES = 25;
const DELTA_MAX_FRESH = 30;

async function afterAction(before: Before, message: string, extra: Partial<ComputerResult> = {}): Promise<ComputerResult> {
  // Espera a que la pantalla se asiente (animaciones, datos que llegan): sin pausas fijas, en cuanto deja de cambiar.
  // La vigilancia empezó antes de actuar, así que la ventana de aviso (settleAlertDialog) ya cuenta como espera.
  try { await before.watch.quiet(); } finally { before.watch.stop(); }
  // Una sola lectura sirve para comparar y para mostrar (antes se recorría la página 3 o más veces).
  const shot = snapshot({ maxLines: AFTER_LINES });
  const after = fingerprintOf(shot);
  // Misma pantalla y poco cambio: solo lo nuevo o distinto frente a lo que Niza YA recibió (las referencias eHH siguen
  // valiendo para lo demás). Cada clic devolvía la pantalla entera, con el menú lateral repetido (auditoría de escritorio, 20-dic-2026).
  // La base es lo último entregado a Niza, no la pantalla de antes de actuar: lo que cargó solo entre dos lecturas, o lo que
  // una vista recortada dejó fuera, no se da por conocido.
  const known = received && received.url === after.url && received.dialog === after.dialog ? received.lines : null;
  const fresh = known ? shot.lines.filter(line => !known.has(line)) : shot.lines;
  const delta = !!known && known.size > 0 && shot.lines.length > DELTA_MIN_LINES && fresh.length <= Math.min(DELTA_MAX_FRESH, Math.floor(shot.lines.length / 2));
  const shown = (delta ? fresh : shot.lines).slice(0, VIEW_LINES);
  const view = { ...shot, lines: shown, truncated: shot.truncated || (!delta && shot.lines.length > VIEW_LINES) };
  received = { url: after.url, dialog: after.dialog, lines: new Set(delta ? [...known!, ...shown] : shown) };
  const note = delta ? [fresh.length ? `(solo lo que cambió; otras ${shot.lines.length - fresh.length} líneas siguen igual y sus referencias valen. look_at_screen muestra todo)` : `(nada nuevo a la vista; ${shot.lines.length} líneas siguen igual y sus referencias valen. look_at_screen muestra todo)`] : [];
  return { done: true, ...extra, message, changed: changes(before, after), view: [screenTitle(), ...view.lines, ...note], ...(moreHint(view) ? { more: moreHint(view) } : {}) };
}

// ——— Mouse como persona ———
function mouse(type: string, target: Element, x: number, y: number, extra: MouseEventInit = {}) {
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: type.endsWith("down") ? 1 : 0, view: window, ...extra };
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : null;
  const event = type.startsWith("pointer") && Pointer ? new Pointer(type, { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, init);
  return target.dispatchEvent(event);
}

export async function humanClick(el: HTMLElement, options: { double?: boolean; hover?: boolean } = {}) {
  el.scrollIntoView?.({ block: "center", inline: "nearest" });
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  // Lo que está justo bajo el puntero (un ícono dentro del botón), siempre que sea parte del elemento.
  const hit = document.elementFromPoint?.(x, y);
  const target = hit && el.contains(hit) ? hit : el;
  for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(type, target, x, y);
  if (options.hover) return;
  const times = options.double ? 2 : 1;
  for (let i = 0; i < times; i++) {
    mouse("pointerdown", target, x, y);
    mouse("mousedown", target, x, y);
    if (el.matches(CONTROL + ', [contenteditable="true"], [tabindex], button, a[href]')) el.focus?.({ preventScroll: true });
    mouse("pointerup", target, x, y);
    mouse("mouseup", target, x, y);
    // click() hace además lo propio del navegador (seguir enlace, marcar casilla).
    if (target === el) el.click(); else mouse("click", target, x, y, { detail: i + 1 });
  }
  if (options.double) mouse("dblclick", target, x, y, { detail: 2 });
}

function blockedReason(el: HTMLElement, label: string): string | null {
  if (protectedControl(el, label)) { pointAt(el); return PAYMENT_VOID_MESSAGE; }
  if (el.matches('input[type="file"]')) return "Elegir un archivo del dispositivo requiere tocar la pantalla; puedo abrir la sección para que lo hagas cuando puedas.";
  if (el.matches(":disabled") || el.closest('[aria-disabled="true"]')) return `«${label}» está desactivado: probablemente falta llenar algo antes. Revisa con look_at_screen.`;
  return null;
}

async function click(args: Record<string, unknown>, approved: boolean): Promise<ComputerResult> {
  const found = findTarget(args, isInteractive);
  if (!found.element) return found.error!;
  const el = found.element;
  const label = elementLabel(el);
  const blocked = blockedReason(el, label);
  if (blocked) return { done: false, pressed: false, message: blocked };
  if (!args.hover && needsSpokenYes(el, label) && !approved) return askVoiceConfirmation("click", args, `Voy a pulsar «${label}». ¿Lo hago?`);
  if (!args.hover && openOutside(el)) return { done: true, pressed: true, message: `Abrí «${label}» en una pestaña nueva; SpeakDent sigue aquí.` };
  const before = fingerprint();
  const dialogs = openAlertDialogs();
  await humanClick(el, { double: args.double === true, hover: args.hover === true });
  if (!args.hover) {
    const warning = await settleAlertDialog(dialogs, approved, likelyAsks(label) ? 1200 : 300);
    if (warning && !warning.accepted) { before.watch.stop(); return askVoiceConfirmation("click", args, /[?¿]/.test(warning.text) ? warning.text : warning.text.replace(/[.!]?$/, ". ¿Lo hago?")); }
  }
  const result = await afterAction(before, (args.hover ? "Pasé el puntero sobre «" : args.double ? "Hice doble clic en «" : "Hice clic en «") + label + "».", { pressed: !args.hover });
  if (!args.hover && el instanceof HTMLButtonElement && el.type==="submit" && el.form?.isConnected) {
    const invalid = el.form.querySelector<HTMLElement>(":invalid, [aria-invalid=true]");
    if (invalid) return {...result,done:false,message:"Formulario pendiente. Revisa " + elementLabel(invalid) + ". " + ((invalid as HTMLInputElement).validationMessage || "")};
  }
  return result;
}

// ——— Escribir ———
const isTextTarget = (el: HTMLElement) => el.isContentEditable || el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file", "hidden", "range", "color"].includes(el.type)) || el.getAttribute("role") === "textbox";

function typeIntoEditable(el: HTMLElement, text: string, mode: string) {
  el.focus();
  const selection = document.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(el);
    if (mode === "append") range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  // execCommand mantiene informados a los editores (Quill, ProseMirror) como si se tecleara.
  const insert = mode === "clear" ? "" : (mode === "append" && clean(el.innerText) ? " " : "") + text;
  const ok = insert ? document.execCommand?.("insertText", false, insert) : document.execCommand?.("delete", false);
  if (!ok) {
    el.textContent = mode === "append" ? (el.textContent ?? "") + insert : insert;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: insert }));
  }
}

async function typeText(args: Record<string, unknown>, approved: boolean): Promise<ComputerResult> {
  let found: Found;
  if (!args.ref && !args.label && !args.context) {
    const focused = document.activeElement as HTMLElement | null;
    found = focused && focused !== document.body && isTextTarget(focused) ? { element: focused } : { error: { done: false, message: "¿En qué caja escribo? Usa look_at_screen y pasa su referencia." } };
  } else found = findTarget(args, isTextTarget);
  if (!found.element) return found.error!;
  let el = found.element;
  // Si apuntó a la etiqueta o al contenedor, la caja de adentro.
  if (!isTextTarget(el)) el = el.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable="true"]') ?? el;
  const label = elementLabel(el);
  if (!isTextTarget(el)) return { done: false, message: `«${label}» no es una caja para escribir. Si es una lista usa choose_option; si es un botón, click.` };
  const blocked = blockedReason(el, label);
  if (blocked) return { done: false, message: blocked };
  if (el instanceof HTMLInputElement && el.type === "password") return { done: false, message: "Las contraseñas no se dictan en voz alta; que la escriba el profesional cuando pueda." };
  if ((el as HTMLInputElement).readOnly) return { done: false, message: `«${label}» es solo de lectura.` };
  const mode = args.mode === "append" || args.mode === "clear" ? args.mode : "replace";
  const raw = typeof args.text === "string" ? args.text.slice(0, 4000) : "";
  if (!raw && mode !== "clear") return { done: false, message: "¿Qué escribo?" };
  const before = fingerprint();
  let emailHint = "";
  let expected: string | undefined;
  el.scrollIntoView?.({ block: "center" });
  if (el.isContentEditable || el.getAttribute("role") === "textbox" && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) typeIntoEditable(el, raw, mode);
  else {
    const control = el as Control;
    const email = isEmailField(el as unknown as { type?: string }, label);
    const converted = mode === "clear" ? "" : fieldValue(el as unknown as { type?: string }, label, raw);
    if (converted === null) { before.watch.stop(); return { done: false, message: email ? `No entendí el correo «${raw}». ${EMAIL_SPELL_HINT}` : `«${raw}» no es ${(el as HTMLInputElement).type === "time" ? "una hora" : "una fecha"} válida para «${label}». Pregúntala de nuevo.` }; }
    const previous = String(control.value ?? "");
    control.focus?.({ preventScroll: true });
    // Un correo no se agrega al texto anterior: la caja queda con la dirección armada.
    expected = mode === "append" && previous && !email ? previous + (/\s$/.test(previous) ? "" : " ") + converted : converted;
    setNativeValue(control, expected);
    const problem = inputProblem(control, expected);
    if (problem) { before.watch.stop(); return {done:false,message:problem}; }
    if (email && converted) emailHint = " " + emailConfirmHint(converted);
  }
  if (args.enter === true) {
    const pressed = await pressKey({ key: "Enter", ref: refFor(el), confirmationId: args.confirmationId }, approved, "type_text", args);
    if (pressed.needsVoiceConfirmation || pressed.done === false) { before.watch.stop(); return pressed; }
  }
  const result = await afterAction(before, mode === "clear" ? `Vacié «${label}».` : `Escribí en «${label}»${args.enter === true ? " y pulsé Enter" : ""}.${emailHint}`);
  const problem = expected !== undefined && args.enter !== true && inputProblem(el as Control, expected);
  return problem ? {...result,done:false,message:problem} : result;
}

// ——— Teclas ———
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const KEY_CODES: Record<string, string> = { Enter: "Enter", Escape: "Escape", Tab: "Tab", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Backspace: "Backspace", Space: "Space" };

function key(type: string, target: Element, keyName: string, shift: boolean) {
  const value = keyName === "Space" ? " " : keyName;
  return target.dispatchEvent(new KeyboardEvent(type, { key: value, code: KEY_CODES[keyName] ?? keyName, bubbles: true, cancelable: true, composed: true, shiftKey: shift, view: window } as KeyboardEventInit));
}

async function pressKey(args: Record<string, unknown>, approved: boolean, askAs = "press_key", askArgs: Record<string, unknown> = args): Promise<ComputerResult> {
  const raw = String(args.key ?? "");
  if (!(LIVE_COMPUTER_KEYS as readonly string[]).includes(raw)) return { done: false, message: "Tecla no disponible. Usa: " + LIVE_COMPUTER_KEYS.join(", ") + "." };
  const shift = raw === "Shift+Tab";
  const name = shift ? "Tab" : raw;
  let target: HTMLElement = (document.activeElement as HTMLElement) ?? document.body;
  if (typeof args.ref === "string" && args.ref) {
    const element = elementForRef(args.ref);
    if (!element || !visible(element) || own(element) || !scopes().some(root=>root.contains(element))) return { done: false, message: `«${args.ref}» ya no está en pantalla. Usa look_at_screen otra vez.` };
    target = element;
    target.focus?.({ preventScroll: true });
  }
  if (own(target)) target = document.body;
  if (name === "Enter" && openOutside(target)) return { done: true, message: "Abrí el enlace en una pestaña nueva; SpeakDent sigue aquí." };
  const label = elementLabel(target);
  if ((name === "Enter" || name === " " || name === "Space") && protectedControl(target, label)) { pointAt(target); return { done: false, message: PAYMENT_VOID_MESSAGE }; }
  // Enter/Space activan el botón con foco o envían el formulario: lo delicado igual pide el «sí».
  const form = target.closest("form");
  const submitter = name === "Enter" && form && target instanceof HTMLInputElement ? form.querySelector<HTMLElement>('button[type=submit], button:not([type]), input[type=submit]') : null;
  const activates = (name === "Enter" || name === "Space") && target.matches('button, a[href], [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="switch"], summary, input[type=checkbox], input[type=radio]');
  const acting = activates ? label : submitter ? elementLabel(submitter) : "";
  if (acting && needsSpokenYes(activates ? target : submitter, acting) && !approved) return askVoiceConfirmation(askAs, askArgs, `Voy a pulsar «${acting}». ¿Lo hago?`);
  const before = fingerprint();
  const dialogs = openAlertDialogs();
  const allowed = key("keydown", target, name, shift);
  if (allowed) {
    if (activates && !target.matches("a[href]") || activates && name === "Enter") target.click();
    else if (submitter && form) form.requestSubmit(submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined);
    else if (name === "Tab") {
      const scope = activeDialog() ?? document.body;
      const list = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => visible(el) && !own(el) && allowedLink(el));
      const index = list.indexOf(target);
      const nextIndex = index < 0 ? (shift ? list.length - 1 : 0) : (index + (shift ? -1 : 1) + list.length) % list.length;
      list[nextIndex]?.focus();
    } else if (name === "Backspace" && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) setNativeValue(target as unknown as Control, target.value.slice(0, -1));
    else if (["PageUp", "PageDown", "Home", "End"].includes(name) && !target.matches(CONTROL)) {
      const scroller = activeDialog() ?? document.scrollingElement;
      if (scroller) scroller.scrollTop = name === "Home" ? 0 : name === "End" ? scroller.scrollHeight : scroller.scrollTop + (name === "PageDown" ? 1 : -1) * scroller.clientHeight * 0.85;
    }
  }
  key("keyup", target, name, shift);
  if (acting) {
    const warning = await settleAlertDialog(dialogs, approved, likelyAsks(acting) ? 1200 : 300);
    if (warning && !warning.accepted) return askVoiceConfirmation(askAs, askArgs, /[?¿]/.test(warning.text) ? warning.text : warning.text.replace(/[.!]?$/, ". ¿Lo hago?"));
  }
  return afterAction(before, `Pulsé ${raw}${label ? " en «" + label + "»" : ""}.`);
}

// ——— Listas ———
const OPTION = '[role="option"], [role="menuitemradio"], [role="menuitem"], [data-slot="select-item"], [data-slot="combobox-item"]';
const isListTarget = (el: HTMLElement) => el instanceof HTMLSelectElement || el.matches('[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="menu"], [role="radiogroup"], [data-slot="select-trigger"], [data-slot="combobox-trigger"]') || (el instanceof HTMLInputElement && el.getAttribute("list") !== null);

async function choose(args: Record<string, unknown>): Promise<ComputerResult> {
  const wantedOption = typeof args.option === "string" ? args.option.slice(0, 120) : "";
  if (!wantedOption) return { done: false, message: "¿Qué opción elijo?" };
  const found = findTarget(args, el => isListTarget(el) || kindOf(el) === "lista");
  if (!found.element) return found.error!;
  let el = found.element;
  if (!isListTarget(el)) el = el.querySelector<HTMLElement>('select, [role="combobox"], [role="radiogroup"]') ?? el;
  const label = elementLabel(el);
  const blocked = blockedReason(el, label);
  if (blocked) return { done: false, message: blocked };
  if (el instanceof HTMLSelectElement) {
    const options = Array.from(el.options);
    const picked = pickButton(wantedOption, options.map((option, index) => ({ label: clean(option.textContent) || option.value, index })));
    if (picked.ambiguous) return { done: false, options: picked.ambiguous, message: "Hay varias opciones parecidas: " + picked.ambiguous.join(", ") + ". Pregunta cuál." };
    if (!picked.match) return { done: false, options: options.map(option => clean(option.textContent)).filter(Boolean).slice(0, 40), message: `«${wantedOption}» no está en «${label}». Estas son las opciones.` };
    const option = options[picked.match.index];
    if (option.matches(":disabled")) return {done:false,message:"La opción está desactivada."};
    const before = fingerprint();
    setNativeValue(el as unknown as Control, option.value);
    const result = await afterAction(before, `Elegí «${picked.match.label}» en «${label}».`);
    const problem = inputProblem(el as unknown as Control, option.value);
    return problem || el.selectedIndex !== picked.match.index ? {...result,done:false,message:problem || "La selección no se conservó."} : result;
  }
  if (el.getAttribute("role") === "radiogroup") {
    const radios = Array.from(el.querySelectorAll<HTMLElement>('[role="radio"], input[type="radio"]')).filter(visible);
    const picked = pickButton(wantedOption, radios.map((radio, index) => ({ label: elementLabel(radio), index })));
    if (!picked.match) return { done: false, options: picked.ambiguous ?? radios.map(elementLabel), message: picked.ambiguous ? "Hay varias parecidas; pregunta cuál." : `«${wantedOption}» no está en «${label}».` };
    const radio = radios[picked.match.index];
    const reason = blockedReason(radio, elementLabel(radio));
    if (reason) return {done:false,message:reason};
    const before = fingerprint();
    await humanClick(radio);
    const result = await afterAction(before, `Elegí «${picked.match.label}» en «${label}».`);
    const checked = radio instanceof HTMLInputElement ? radio.checked : radio.getAttribute("aria-checked")==="true";
    return radio.isConnected && checked ? result : {...result,done:false,message:"No pude comprobar la opción marcada."};
  }
  const previousOptions = new Set(Array.from(document.querySelectorAll<HTMLElement>(OPTION)).filter(visible));
  // Lista de la app (Radix/Base UI): se abre con un clic, se busca la opción en el menú que aparece y se pulsa.
  if (el instanceof HTMLInputElement) { el.focus(); setNativeValue(el as unknown as Control, wantedOption); }
  else if (el.getAttribute("aria-expanded") !== "true") await humanClick(el);
  let options: HTMLElement[] = [];
  for (let waited = 0; waited < 1500 && !options.length; waited += 100) {
    await wait(100);
    if (!el.isConnected) return {done:false,message:"Cambió la lista. Revisa el formulario."};
    const ids = (el.getAttribute("aria-controls") || el.getAttribute("aria-owns") || "").split(/\s+/).filter(Boolean);
    options = Array.from(document.querySelectorAll<HTMLElement>(OPTION)).filter(option =>
      visible(option) && !own(option) &&
      (ids.length ? ids.some(id => document.getElementById(id)?.contains(option)) :
        el.contains(option) || !previousOptions.has(option) && !!el.closest("form,fieldset,[role=dialog]") &&
          el.closest("form,fieldset,[role=dialog]") === option.closest("form,fieldset,[role=dialog]")));
  }
  if (!options.length) return { done: false, message: `Abrí «${label}» pero no apareció ninguna lista. Usa look_at_screen para ver qué pasó.` };
  const picked = pickButton(wantedOption, options.map((option, index) => ({ label: elementLabel(option), index })));
  if (!picked.match) {
    if (!(el instanceof HTMLInputElement)) key("keydown", document.activeElement ?? el, "Escape", false);
    return { done: false, options: picked.ambiguous ?? options.map(elementLabel).slice(0, 40), message: picked.ambiguous ? "Hay varias opciones parecidas: " + picked.ambiguous.join(", ") + ". Pregunta cuál." : `«${wantedOption}» no está en «${label}». Estas son las opciones.` };
  }
  const option = options[picked.match.index];
  const reason = blockedReason(option, elementLabel(option));
  if (reason) return {done:false,message:reason};
  const before = fingerprint();
  await humanClick(option);
  const result = await afterAction(before, `Elegí «${picked.match.label}» en «${label}».`);
  const value = el instanceof HTMLInputElement ? el.value : el.innerText;
  if (el.isConnected && (option.getAttribute("aria-selected")==="true" ||
      normalizeLabel(value) === normalizeLabel(picked.match.label))) return result;
  return {...result,done:false,message:"Pulsé la opción pero no pude verificar la selección. Revisa el campo."};
}

/** approved=true solo con el «sí» hablado vigente para esta misma llamada (confirmationId). */
export async function runLiveComputer(name: string, args: Record<string, unknown>, approved = false): Promise<ComputerResult> {
  if (typeof document === "undefined") return { done: false, message: "No hay pantalla disponible." };
  switch (name) {
    case "look_at_screen": return look(args);
    case "find_ui_element": {
      const found = locateUi(args);
      return { done: true, matches: found.matches, total: found.elements.length,
        message: found.elements.length ? "Encontré destinos en la vista activa." : "No encontré ese elemento en la vista activa." };
    }
    case "scroll_to_element": return scrollToUi(args);
    case "stop_ui_actions": return { done: true, ...stopUiActions(), message: "Detuve el desplazamiento en curso, si lo había." };
    case "click": return click(args, approved);
    case "type_text": return typeText(args, approved);
    case "press_key": return pressKey(args, approved);
    case "choose_option": return choose(args);
    default: return { done: false, message: "Acción de pantalla desconocida." };
  }
}

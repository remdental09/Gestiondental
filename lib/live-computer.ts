import { trackUiInterrupt, waitForUiMatch } from "./live-ui-wait.ts";
import { domTargetChanged, observeDomRescue } from "./live-dom-rescue.ts";
import type { UiIssue } from "./niza-ui-diagnosis.ts";
import { controlProof, watchToggle } from "./niza-ui-proof.ts";
import { DIALOG_CLOSE, isCloseLabel } from "./live-cleanup.ts";
import { editorInFront, listedDraftButton, verifyListedDraft, watchWindow } from "./niza-window-proof.ts";
import { EMAIL_SPELL_HINT, emailConfirmHint } from "./spoken-email.ts";
import { normalizeLabel, pickButton, unaskedDestructive } from "./live-labels.ts";
import { askVoiceConfirmation, openAlertDialogs, settleAlertDialog } from "./live-voice-confirm.ts";
import {
  activeDialog, guardedClose, useWindowClose, inputProblem, allowedLink, CONTROL, contextLabel, controlLabel, fieldProblem, fieldValue, isEmailField, isPaymentVoidControl, openOutside, pointAt,
  missingButtonMessage, needsSpokenYes, labelledBy, likelyAsks, own, SELECTOR, setNativeValue, visible, type Control,
} from "./live-ui.ts";
import { LIVE_COMPUTER_KEYS } from "./live-computer-tools.ts";
import { elementForRef, noteRef, refFor, refNote } from "./live-refs.ts";
import { isMenu, noteExpanded, openPanel, panelTitle } from "./live-panel.ts";
import { closeSelectList, openSelectList, opensAsList } from "./live-select-list.ts";
import { toothButton, toothFromLabel, toothOnScreen } from "./live-tooth-target.ts";
import { pickByFieldName } from "./niza-form-map.ts";
import { showAct } from "./live-showcase.ts";
import { watchScreen, type ScreenWatch } from "./live-settle.ts";
import { popupBlockedMessage, trackNewTabs } from "./live-popup.ts";
import { revealUiElement, stopUiActions, uiElementInView } from "./live-scroll-control.ts";

export { liveComputerFunctions, liveComputerNames, LIVE_COMPUTER_INSTRUCTION } from "./live-computer-tools.ts";

/**
 * Niza opera la pantalla como una persona (ver live-computer-tools.ts). Todo pasa en el navegador del profesional:
 * lee el DOM (no una imagen), así que ve exactamente los textos y estados que la app muestra, sin costo de visión.
 */

export type ComputerResult = {
  visualVerified?: boolean;
  closed?: boolean;
  uiIssue?: UiIssue;
  done?: boolean; pressed?: boolean; message: string; view?: string[]; more?: string; changed?: string[];
  options?: string[]; candidates?: string[]; needsVoiceConfirmation?: boolean; confirmationId?: string; question?: string;
  inView?: boolean; moved?: boolean; cancelled?: boolean; matches?: UiMatch[]; total?: number;
  /** true: lo esperado se ve en pantalla. false: no se ve, o el clic no cambió nada. */
  verified?: boolean; onScreen?: boolean; popupBlocked?: boolean;
};

type UiMatch = { ref: string; label: string; context: string; kind: string; inView: boolean; folded?: boolean };

// ——— Qué es interactivo ———
const EXTRA = '[contenteditable="true"], [contenteditable=""], [role="combobox"], [role="textbox"], [role="slider"], [role="spinbutton"], [role="treeitem"], [role="gridcell"][tabindex], [data-tooth-cell]';
const INTERACTIVE = SELECTOR + ", " + CONTROL + ", " + EXTRA;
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

const NATIVE = 'button, a[href], select, textarea, input, summary, [role="tab"], [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="combobox"], [role="textbox"], [role="slider"], [contenteditable="true"]';

const CONTAINER_ROLES = new Set(["tablist", "tabpanel", "menu", "menubar", "listbox", "dialog", "alertdialog", "group", "toolbar", "radiogroup", "grid", "region", "list", "tree", "navigation", "main", "form", "table", "rowgroup"]);

function isInteractive(el: HTMLElement): boolean {
  if (el.matches('label[for]')) return false; // su control ya aparece
  if (CONTAINER_ROLES.has(el.getAttribute("role") ?? "")) return false; // contenedores: se recorre lo de adentro
  // Un contenedor grande enfocable (panel con scroll) no es «un botón»: se recorre su contenido.
  if (!el.matches(NATIVE) && el.querySelector(INTERACTIVE) && (el.innerText ?? el.textContent ?? "").length > 200) return false;
  if (el.matches(INTERACTIVE)) return true;
  // Filas, tarjetas, días de la agenda e íconos con onClick de React: la manito del mouse los delata.
  return pointer(el) && !(el.parentElement && pointer(el.parentElement)) && !el.closest("button, a[href], [role=button]");
}

/** Contenido de un <details> cerrado: existe en la página pero no se ve hasta desplegarlo (la fila que lo abre sí se ve). */
function foldedIn(el: Element): HTMLDetailsElement | null {
  for (let box = el.parentElement?.closest<HTMLDetailsElement>("details:not([open])") ?? null; box; box = box.parentElement?.closest<HTMLDetailsElement>("details:not([open])") ?? null)
    if (!box.querySelector(":scope > summary")?.contains(el)) return box;
  return null;
}
/** Despliega lo necesario para que el elemento se vea, como lo haría una persona: tocando la fila que lo abre. */
async function unfold(el: Element): Promise<void> {
  for (let level = 0, box = foldedIn(el); box && level < 6; level++, box = foldedIn(el)) {
    // El más externo primero: uno interno no se puede tocar mientras el de afuera esté cerrado.
    for (let outer = foldedIn(box); outer; outer = foldedIn(box)) box = outer;
    box.querySelector<HTMLElement>(":scope > summary")?.click();
    if (!box.open) box.open = true;
    await wait(0);
  }
}

/** Zonas de un dibujo que se pueden pulsar (las caras de una pieza). Las de solo lectura no reciben el mouse. */
const drawingZones = (svg: Element) => Array.from(svg.querySelectorAll<HTMLElement>('[role="button"], a[href]')).filter(zone => zone.getClientRects().length && getComputedStyle(zone).pointerEvents !== "none");

const clean = (text: string | null | undefined, max = 120) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function elementLabel(el: HTMLElement): string {
  if (el.matches(CONTROL)) return clean(controlLabel(el as Control), 80);
  const aria = el.getAttribute("aria-label") || labelledBy(el);
  if (aria) return clean(aria, 90);
  const own = (el as HTMLInputElement).labels?.[0]?.textContent;
  if (own) return clean(own, 90);
  if (el.tagName === "INPUT") return clean((el as HTMLInputElement).value, 90);
  const text = clean(el.innerText ?? el.textContent, 90);
  if (text) return text;
  const inner = el.querySelector("img[alt], svg title, [aria-label]");
  return clean(el.getAttribute("title") || inner?.getAttribute("alt") || inner?.getAttribute("aria-label") || inner?.textContent || el.getAttribute("data-tooth-cell") && "Pieza " + el.getAttribute("data-tooth-cell"), 90);
}

function kindOf(el: HTMLElement): string {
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
  if (tag === "SUMMARY") return "desplegable";
  if (tag === "BUTTON" || role === "button") return "botón";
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
  if (el.tagName === "SUMMARY") states.push((el.parentElement as HTMLDetailsElement | null)?.open ? "abierto" : "plegado");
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

function describe(el: HTMLElement, place = placeNow()): string {
  const ref = refFor(el);
  const kind = kindOf(el);
  const label = elementLabel(el);
  const value = valueOf(el);
  const states = stateOf(el);
  let line = `${ref} ${kind} «${label || "sin nombre"}»`;
  if (value !== null) line += value ? ` = «${value}»` : " (vacía)";
  if (el instanceof HTMLSelectElement) line += ` [opciones: ${Array.from(el.options).map(option => clean(option.textContent, 30)).filter(Boolean).slice(0, 12).join(", ")}${el.options.length > 12 ? "…" : ""}]`;
  if (states.length) line += ` (${states.join(", ")})`;
  const double = el.getAttribute("data-live-double") || el.parentElement?.getAttribute("data-live-double");
  if (double) line += ` [doble clic: ${double}]`;
  const context = contextLabel(el);
  noteRef(ref, { label, context, kind, place });
  if (context && normalizeLabel(context) !== normalizeLabel(label)) line += ` — en ${clean(context, 50)}`;
  return line;
}

/** Pantalla en que se entregó una referencia: la ruta, la ficha (va en el título de la página) y la ventana abierta. */
function placeNow(): string {
  const dialog = activeDialog();
  return [location.pathname, location.search, document.title, dialog ? screenTitle() : "", toothOnScreen() ?? ""].join("|");
}

// ——— Lo que se ve ———
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "svg", "SVG", "OPTION", "HEAD"]);
const POPUPS = '[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"]';

function scopes(): HTMLElement[] {
  const dialog = activeDialog();
  const base = dialog ?? document.body;
  // Menús y listas abiertas viven fuera (en un portal): también se ven.
  const popups = Array.from(document.querySelectorAll<HTMLElement>(POPUPS)).filter(el => visible(el) && !base.contains(el) && !own(el) && !el.parentElement?.closest(POPUPS));
  // Un panel de la propia página (Alertas, Acceso rápido) va primero: es donde se está trabajando.
  const panel = openPanel();
  if (panel && !popups.some(el => el.contains(panel) || panel.contains(el))) popups.unshift(panel);
  return [...popups, base];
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
    if (seen.has(el) || own(el) || !visible(el) || el.closest("svg") && getComputedStyle(el).pointerEvents === "none") continue;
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
    inView: !foldedIn(row.element) && uiElementInView(row.element, activeDialog() ?? null),
    ...(foldedIn(row.element) ? { folded: true } : {}),
  })) };
}

async function scrollToUi(args: Record<string, unknown>): Promise<ComputerResult> {
  const boundary = activeDialog() ?? null;
  const chartScope = !args.context || typeof args.context === "string" && /^(?:odontograma|odontograma de la ficha)$/.test(normalizeLabel(args.context));
  const tooth = !args.ref && chartScope ? toothFromLabel(args.query) : null;
  let el: HTMLElement | null = tooth ? await toothButton(tooth) : null;
  if (typeof args.ref === "string" && args.ref.trim()) {
    el = elementForRef(args.ref);
    if (!el || !visible(el) || own(el) || !scopes().some(root => root.contains(el!)))
      return { done: false, inView: false, message: "La referencia ya no pertenece a la vista activa. Consulta find_ui_element otra vez." };
  } else if (!el) {
    const found = locateUi(args);
    if (found.elements.length > 1) return { done: false, matches: found.matches, total: found.elements.length, message: "Hay varios destinos. Elige una referencia de matches." };
    el = found.elements[0] ?? null;
  }
  if (!el) {
    const alternatives = args.context || args.kind ? locateUi({ query: args.query }) : null;
    if (alternatives?.matches.length) return { done: false, inView: false, matches: alternatives.matches, total: alternatives.elements.length,
      uiIssue:"ui_wrong_context",message: "El contexto pedido no coincide. Revisa las referencias y la pieza en matches antes de desplazarte." };
    return { done: false, inView: false, view: [...viewHead(), ...snapshot({ maxLines: VIEW_LINES }).lines], message: "No encontré ese destino en la vista activa. Revisa view antes de repetir." };
  }
  await unfold(el);
  // Un menú en un portal tiene su propio contenedor visible.
  const limit = boundary?.contains(el) ? boundary : scopes().find(root => root !== document.body && root.contains(el!)) ?? null;
  const result = await revealUiElement(el, limit);
  if (result.done) pointAt(el, false);
  return result;
}

function inView(el: Element): -1 | 0 | 1 {
  const rect = el.getBoundingClientRect();
  if (rect.bottom <= 0) return -1;
  if (rect.top >= (window.innerHeight || document.documentElement.clientHeight)) return 1;
  return 0;
}

type Snapshot = { lines: string[]; elements: HTMLElement[]; above: number; below: number; truncated: boolean };

export function snapshot(options: { all?: boolean; query?: string; maxLines?: number; maxChars?: number; deep?: boolean; only?: HTMLElement } = {}): Snapshot {
  const lines: string[] = [];
  const elements: HTMLElement[] = [];
  const place = placeNow();
  const max = options.maxLines ?? 160;
  const maxChars = options.maxChars ?? 9000;
  let above = 0, below = 0, chars = 0, truncated = false;
  const filter = options.query ? normalizeLabel(options.query.slice(0, 120)) : "";
  // Al buscar también cuenta lo plegado y las zonas de los dibujos; al mirar solo se avisa que están.
  const deep = options.deep === true || !!filter;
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
  const roots = options.only ? [options.only] : scopes();
  let root: HTMLElement | undefined;
  const walk = (el: HTMLElement, textAllowed: boolean) => {
    if (SKIP_TAGS.has(el.tagName) && !el.hasAttribute("data-tooth-cell")) {
      // Un dibujo con nombre (odontograma, gráfico) se menciona, sin su detalle.
      const name = el.getAttribute("aria-label");
      const zones = el.tagName.toLowerCase() === "svg" ? drawingZones(el) : [];
      if (name && where(el)) push("dibujo: " + clean(name, 80) + (zones.length ? ` (${zones.length} zonas que se pueden pulsar: búscalas con query)` : ""));
      if (deep) for (const zone of zones) if (where(zone)) push(describe(zone, place), zone);
      return;
    }
    if (el !== root && roots.includes(el)) return; // ya se leyó, o se leerá, por su cuenta
    if (own(el) || el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("inert")) return;
    if (!el.getClientRects().length) {
      let style: CSSStyleDeclaration | null = null;
      try { style = getComputedStyle(el); } catch { /* sin estilos */ }
      if (style?.display !== "contents") return;
    }
    if (isInteractive(el)) {
      if (where(el)) push(describe(el, place), el);
      // Una fila o tarjeta clicable puede tener botones adentro: también se ven.
      if (!el.matches(NATIVE)) for (const child of Array.from(el.children)) walk(child as HTMLElement, false);
      return;
    }
    if (el instanceof HTMLDetailsElement && !el.open && !deep) {
      const summary = el.querySelector<HTMLElement>(":scope > summary");
      if (summary) walk(summary, textAllowed);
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
  try { for (root of roots) walk(root, true); } finally { pointerCache = null; }
  return { lines, elements, above, below, truncated };
}

const dialogName = (dialog: HTMLElement) => clean(dialog.getAttribute("aria-label") || labelledBy(dialog) || dialog.querySelector("h1, h2, h3, [data-slot='dialog-title']")?.textContent, 80);
function screenTitle(): string {
  const dialog = activeDialog();
  if (dialog) return "Ventana abierta: «" + dialogName(dialog) + "»";
  return "Página: " + clean(document.title, 60);
}

/** Encabezado de la vista: la pantalla y, si hay algo abierto encima, qué es y cómo se cierra. */
function viewHead(): string[] {
  const panel = openPanel();
  return [screenTitle(), ...(panel ? [`Encima está abierto ${isMenu(panel) ? "el menú" : "el panel"} «${panelTitle(panel)}» (se cierra con close_window)`] : [])];
}
/** Nombre de lo que está encima (panel o ventana), para saber si se abrió o se cerró algo. */
function layerTitle(): string {
  const panel = openPanel();
  return [activeDialog() ? screenTitle() : "", panel ? "«" + panelTitle(panel) + "»" : ""].filter(Boolean).join(" › ");
}

function moreHint(shot: Snapshot): string | undefined {
  const parts: string[] = [];
  if (shot.above) parts.push("hay más arriba");
  if (shot.below) parts.push("hay más abajo (scroll_screen down o look_at_screen all=true)");
  if (shot.truncated) parts.push("lista recortada: usa query para acotar");
  return parts.length ? parts.join("; ") : undefined;
}

async function look(args: Record<string, unknown>): Promise<ComputerResult> {
  const check = expected(args) ? await verifyShown(expected(args)) : null;
  const shot = snapshot({ all: args.all === true, query: typeof args.query === "string" ? args.query : undefined });
  const view = [...viewHead(), ...shot.lines];
  received = { url: location.pathname + location.search, dialog: layerTitle(), lines: new Set(shot.lines) };
  if (check) return { done: check.verified, verified: check.verified, ...(check.onScreen === undefined ? {} : { onScreen: check.onScreen }), view, ...(moreHint(shot) ? { more: moreHint(shot) } : {}), message: check.note.trim() };
  return { done: true, ...(args.query && !shot.lines.length ? {uiIssue:"ui_missing" as const} : {}), view, ...(moreHint(shot) ? { more: moreHint(shot) } : {}), message: shot.lines.length ? `Veo ${shot.elements.length} elementos con que interactuar.` : args.query ? "No veo nada que calce con eso; prueba all=true o sin query." : "La pantalla está vacía o cargando." };
}

// ——— Encontrar el elemento pedido ———
const KIND_WORDS = /^\s*(?:(?:el|la|los|las|en|al)\s+)*(?:bot[oó]n|pestaña|[ií]cono|casilla|men[uú]|campo|enlace|link|opci[oó]n|secci[oó]n)\s+(?:(?:de|del|que dice)\s+)?(?:(?:la|el)\s+)?/i;

/** Segunda lectura local y sin efectos. Solo se propone una referencia del contexto solicitado. */
export function preciseControl(args:Record<string,unknown>,tool:string) {
  const raw=args.query??args.label;
  if(typeof raw!=="string"||raw.length>120||args.ref||args.expect||
    (args.kind && args.kind!=="control" && args.kind!=="any"))return;
  const label=raw.replace(KIND_WORDS,"").trim();
  if(!normalizeLabel(label)||isPaymentVoidControl(label))return;
  const context=normalizeLabel(typeof args.context==="string"?args.context:"");
  const fields=["fill_field","type_text","select_option","choose_option","focus_field"].includes(tool);
  const controls=new Map<HTMLElement,{el:HTMLElement;label:string;context:string}>();
  for(const root of scopes())for(const el of root.querySelectorAll<HTMLElement>(INTERACTIVE)){
    if(controls.has(el)||own(el)||!visible(el)||!isInteractive(el)||el.matches('input[type=password],input[type=file]'))continue;
    if(fields && !el.matches(CONTROL) && !isTextTarget(el) && !opensAsList(el))continue;
    const name=elementLabel(el);
    if(!name||isPaymentVoidControl(name)||unaskedDestructive(name,label))continue;
    const group=contextLabel(el);
    if(context&&!normalizeLabel(group).includes(context))continue;
    controls.set(el,{el,label:name,context:group});
  }
  const items=[...controls.values()];
  const exact=items.filter(item=>normalizeLabel(item.label)===normalizeLabel(label));
  if(exact.length>1)return;
  const hit=exact[0]??(tool==="press_button"?undefined:pickByFieldName(label,items.filter(({el})=>el.matches(CONTROL)||isTextTarget(el))).match);
  if(!hit||hit.el.matches(":disabled")||hit.el.closest('[aria-disabled=true]'))return;
  const ref=refFor(hit.el);
  noteRef(ref,{label:hit.label,context:hit.context,kind:kindOf(hit.el),place:placeNow()});
  return {ref,label:hit.label,context:hit.context,kind:"control",
    inView:uiElementInView(hit.el,activeDialog()??null)};
}

/** Nombres que comparten alguna palabra con lo pedido: ayudan a Niza a corregirse sin volver a mirar toda la pantalla. */
export function similarLabels(wanted: string, labels: string[]): string[] {
  const words = normalizeLabel(wanted).split(" ").filter(word => word.length > 3).map(word => word.slice(0, 5));
  if (!words.length) return [];
  const scored = [...new Set(labels.filter(Boolean))].map(label => ({ label, hits: words.filter(word => (" " + normalizeLabel(label)).includes(" " + word)).length })).filter(item => item.hits);
  return scored.sort((a, b) => b.hits - a.hits).slice(0, 6).map(item => item.label);
}

type Found = { element?: HTMLElement; error?: ComputerResult };
/** La referencia ya no existe porque la pantalla se redibujó: el mismo control (nombre, tipo, grupo y ficha), si queda uno solo. */
function relocate(ref: string, accept: (el: HTMLElement) => boolean): HTMLElement | null {
  const note = refNote(ref);
  if (!note?.label || note.place !== placeNow()) return null;
  const same = snapshot({ all: true, deep: true, maxLines: 600, maxChars: 60_000 }).elements
    .filter(el => accept(el) && elementLabel(el) === note.label && kindOf(el) === note.kind && contextLabel(el) === note.context);
  // Lo delicado nunca se reubica: su «sí» hablado vale para el elemento por el que se preguntó.
  return same.length === 1 && !needsSpokenYes(same[0], note.label) ? same[0] : null;
}

function findTarget(args: Record<string, unknown>, accept: (el: HTMLElement) => boolean = () => true): Found {
  if (typeof args.ref === "string" && args.ref.trim()) {
    let current = elementForRef(args.ref);
    if (!current || !visible(current)) current = relocate(args.ref, accept);
    if (!current) {
      // Con la pantalla de ahora en la misma respuesta, Niza corrige sin otra vuelta.
      const shot = snapshot({ maxLines: VIEW_LINES });
      received = { url: location.pathname + location.search, dialog: layerTitle(), lines: new Set(shot.lines) };
      return { error: { done: false, view: [...viewHead(), ...shot.lines], message: `«${args.ref}» ya no está en pantalla (la pantalla cambió). En view está la pantalla de ahora: elige ahí y repite.` } };
    }
    if(domTargetChanged(args.ref,current))return {error:{done:false,uiIssue:"ui_stale",
      message:"La referencia ya no coincide con el control observado. Consulta la pantalla antes de actuar."}};
    const note = refNote(args.ref);
    const target = current;
    if (!accept(target) || !scopes().some(root => root.contains(target)) || own(target) ||
        (note && note.place !== placeNow() && isListTarget(target)) ||
        (typeof args.context === "string" && !normalizeLabel(contextLabel(target)).includes(normalizeLabel(args.context))) ||
        (typeof args.label === "string" && args.label.trim() && normalizeLabel(args.label) !== normalizeLabel(elementLabel(target)))) {
      const shot = snapshot({ all: true, deep: true, maxLines: 600, maxChars: 60_000 });
      const choices = shot.elements.filter(el => accept(el) && !own(el)).slice(0, 12).map(el => describe(el));
      return { error: { done: false, view: [...viewHead(), ...choices], message: "La referencia no coincide con el control o formulario activo. Revisa las referencias actuales en view y confirma el contexto antes de elegir." } };
    }
    return { element: target };
  }
  const wanted = typeof args.label === "string" ? args.label.slice(0, 120) : "";
  if (!wanted) return { error: { done: false, uiIssue:"ui_target_required",message: "Dime qué elemento: usa la referencia de look_at_screen (ref) o su texto (label)." } };
  // Buscar por texto recorre toda la pantalla: el tope de caracteres es para lo que se le muestra a Niza, no para buscar
  // (en una ficha larga dejaba fuera los botones del final y Niza tenía que volver a mirar y desplazarse).
  const shot = snapshot({ all: true, deep: true, maxLines: 600, maxChars: 60_000 });
  const candidates = shot.elements.filter(el => accept(el) && (typeof args.context !== "string" || normalizeLabel(contextLabel(el)).includes(normalizeLabel(args.context))));
  const panel = openPanel();
  const options = candidates.map((el, index) => ({ label: elementLabel(el), context: clean(contextLabel(el), 50), index, rank: (panel && !panel.contains(el) ? 8 : 0) + (uiElementInView(el) ? 0 : 1) + (foldedIn(el) ? 4 : 0) + (el.closest("header, nav, aside, [role=banner], [role=navigation]") ? 2 : 0) }));
  let { match, ambiguous } = pickButton(wanted, options);
  // «el botón Guardar», «la pestaña Pagos»: se dice qué es, pero en pantalla solo está el nombre.
  if (!match && !ambiguous) ({ match, ambiguous } = pickButton(wanted.replace(KIND_WORDS, ""), options));
  if (ambiguous) return { error: { done: false, candidates: ambiguous, message: "Hay varios parecidos: " + ambiguous.join(", ") + ". Usa look_at_screen y elige por referencia, o pregunta cuál." } };
  if (!match) {
    const boxes = candidates.filter(el => el.matches(CONTROL) || isTextTarget(el)).map(el => ({ label: elementLabel(el), el }));
    const byName = pickByFieldName(wanted, boxes);
    if (byName.match) return { element: byName.match.el };
  }
  if (!match) {
    const similar = similarLabels(wanted, options.map(option => option.label));
    const dialog = activeDialog();
    return { error: { done: false, ...(similar.length ? { candidates: similar } : {}), message: dialog ? missingButtonMessage(wanted.replace(KIND_WORDS, ""), dialog)
      : `No veo «${wanted}» en esta pantalla (busqué también fuera de la vista y en lo plegado). ` + (similar.length ? "Lo más parecido: " + similar.join(", ") + ". Si es uno de esos, úsalo; si no, abre antes la sección que corresponda." : "Abre antes la sección o pestaña que corresponda.") } };
  }
  return { element: candidates[match.index] };
}

/** Encuentra el elemento y, si estaba en una sección plegada, la despliega antes de usarlo. */
async function reach(args: Record<string, unknown>, accept?: (el: HTMLElement) => boolean): Promise<Found> {
  const found = findTarget(args, accept);
  if (found.element) await unfold(found.element);
  return found;
}

// ——— Lo que cambió tras actuar ———
type Fingerprint = { url: string; dialog: string; text: number; lines: Set<string>; refs: Set<string>; focus: string };
type Before = Fingerprint & { watch: ScreenWatch };
function fingerprintOf(shot: Snapshot): Fingerprint {
  const focused = document.activeElement as HTMLElement | null;
  return { url: location.pathname + location.search, dialog: layerTitle(), text: (document.body.innerText ?? "").length, lines: new Set(shot.lines), refs: new Set(shot.elements.map(refFor)), focus: focused && focused !== document.body ? refFor(focused) : "" };
}
/** Foto de la pantalla antes de actuar; desde aquí se vigila cuándo vuelve a quedar quieta (lib/live-settle.ts). */
function fingerprint(): Before {
  const watch = watchScreen();
  return { ...fingerprintOf(snapshot({ maxLines: AFTER_LINES })), watch };
}
const NO_CHANGE = "no se ve ningún cambio";
function changes(before: Fingerprint, after: Fingerprint): string[] {
  const out: string[] = [];
  if (before.url !== after.url) out.push("cambió de pantalla");
  if (before.dialog !== after.dialog) out.push(after.dialog ? "se abrió: " + after.dialog.replace(/^Ventana abierta: /, "") : "se cerró la ventana");
  const added = [...after.refs].filter(ref => !before.refs.has(ref)).length;
  const removed = [...before.refs].filter(ref => !after.refs.has(ref)).length;
  if (added) out.push(`aparecieron ${added} elementos`);
  if (removed) out.push(`desaparecieron ${removed} elementos`);
  // Una casilla marcada o una pestaña elegida no agrega elementos: el cambio está en la línea que los describe.
  if (!out.length) {
    const fresh = [...after.lines].filter(line => !before.lines.has(line));
    if (fresh.length) out.push("cambió " + fresh.slice(0, 3).map(line => clean(line, 90)).join(" · "));
    else if (before.text !== after.text || before.lines.size !== after.lines.size) out.push("cambió el contenido");
  }
  if (before.focus !== after.focus && after.focus) out.push("foco en " + after.focus);
  return out.length ? out : [NO_CHANGE];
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
  // Se abrió un menú o un panel sobre la misma página: basta con lo que trae; la página de atrás no cambió.
  const panel = after.dialog !== before.dialog && after.url === before.url ? openPanel() : undefined;
  if (panel) {
    const inside = snapshot({ all: true, only: panel, maxLines: VIEW_LINES });
    received = { url: after.url, dialog: after.dialog, lines: new Set([...(received?.url === after.url ? received.lines : []), ...inside.lines]) };
    return { done: true, ...extra, message, changed: changes(before, after), view: [...viewHead(), ...inside.lines, "(solo lo que se abrió; lo de atrás sigue igual)"], ...(inside.truncated ? { more: moreHint(inside) } : {}) };
  }
  const known = received && received.url === after.url && received.dialog === after.dialog ? received.lines : null;
  const fresh = known ? shot.lines.filter(line => !known.has(line)) : shot.lines;
  const delta = !!known && known.size > 0 && shot.lines.length > DELTA_MIN_LINES && fresh.length <= Math.min(DELTA_MAX_FRESH, Math.floor(shot.lines.length / 2));
  const shown = (delta ? fresh : shot.lines).slice(0, VIEW_LINES);
  const view = { ...shot, lines: shown, truncated: shot.truncated || (!delta && shot.lines.length > VIEW_LINES) };
  received = { url: after.url, dialog: after.dialog, lines: new Set(delta ? [...known!, ...shown] : shown) };
  const note = delta ? [fresh.length ? `(solo lo que cambió; otras ${shot.lines.length - fresh.length} líneas siguen igual y sus referencias valen. look_at_screen muestra todo)` : `(nada nuevo a la vista; ${shot.lines.length} líneas siguen igual y sus referencias valen. look_at_screen muestra todo)`] : [];
  return { done: true, ...extra, message, changed: changes(before, after), view: [...viewHead(), ...view.lines, ...note], ...(moreHint(view) ? { more: moreHint(view) } : {}) };
}

// ——— Mouse como persona ———
function mouse(type: string, target: Element, x: number, y: number, extra: MouseEventInit = {}) {
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: type.endsWith("down") ? 1 : 0, view: window, ...extra };
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : null;
  const event = type.startsWith("pointer") && Pointer ? new Pointer(type, { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, init);
  return target.dispatchEvent(event);
}

export async function humanClick(el: HTMLElement, options: { double?: boolean; hover?: boolean } = {}) {
  el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  // Lo que está justo bajo el puntero (un ícono dentro del botón), siempre que sea parte del elemento.
  const under = () => { const hit = document.elementFromPoint?.(x, y); return hit && el.contains(hit) ? hit : el; };
  let target = under();
  for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(type, target, x, y);
  if (options.hover) return;
  const interrupted=trackUiInterrupt();
  const times = options.double ? 2 : 1;
  for (let i = 0; i < times; i++) {
    if (i) {
      // El primer clic pudo redibujar lo de adentro: el segundo va a lo que hay ahora bajo el puntero, y nunca a otro elemento.
      await wait(40);
      if (interrupted()||!el.isConnected) return;
      target = under();
    }
    mouse("pointerdown", target, x, y, { detail: i + 1 });
    mouse("mousedown", target, x, y, { detail: i + 1 });
    if (el.matches(CONTROL + ', [contenteditable="true"], [tabindex], button, a[href]')) el.focus?.({ preventScroll: true });
    mouse("pointerup", target, x, y, { detail: i + 1 });
    mouse("mouseup", target, x, y, { detail: i + 1 });
    // click() hace además lo propio del navegador (seguir enlace, marcar casilla). Un dibujo (SVG) no lo tiene.
    if (target === el && !options.double && typeof el.click === "function") el.click(); else mouse("click", target, x, y, { detail: i + 1 });
  }
  if (options.double && el.isConnected) mouse("dblclick", under(), x, y, { detail: 2 });
}

// ——— Comprobar que se ve ———
const EXPECT_MS = 4000;

/** La pieza ya se veía antes del doble clic. Solo su propia ventana prueba que se amplió. */
export function toothDetailMatches(fdi: string, current: string | null): boolean {
  return /^[1-8][1-8]$/.test(fdi) && fdi === current;
}

async function verifyToothDetail(fdi: string) {
  const current=await waitForUiMatch(()=>activeDialog()?.getAttribute("data-live-tooth-detail")||null,1500);
  if (toothDetailMatches(fdi, current)) return { verified: true, note: " Se abrió el detalle de la pieza solicitada." };
  return { verified: false, note: " No aparece el detalle de esa pieza." };
}

/** El elemento más interno, dentro de una zona, cuyo texto contiene lo buscado. */
function innermostWith(el: HTMLElement, query: string): HTMLElement | null {
  // El panel de Niza repite lo que se pidió: su propio texto no prueba que la app lo muestre.
  if (own(el) || !visible(el) || !normalizeLabel(el.innerText ?? "").includes(query)) return null;
  for (const child of Array.from(el.children)) { const inner = innermostWith(child as HTMLElement, query); if (inner) return inner; }
  if (!el.querySelector('[data-testid^="gpt-live"]')) return el;
  return normalizeLabel(Array.from(el.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent ?? "").join(" ")).includes(query) ? el : null;
}

function findShown(text: string, editor?: HTMLElement): HTMLElement | null {
  const query = normalizeLabel(text.slice(0, 160));
  if (!query) return null;
  // Los avisos («Guardado») pueden vivir fuera de la ventana abierta.
  const notices = editor ? [] : Array.from(document.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]')).filter(el => visible(el) && !own(el));
  for (const root of editor ? [editor] : [...scopes(), ...notices]) { const el = innermostWith(root, query); if (el) return el; }
  // Nombres sin texto propio (un ícono) y valores escritos en una caja.
  return snapshot({ all: true, maxLines: 600, maxChars: 60_000 }).elements.find(el => (!editor || editor.contains(el)) && normalizeLabel(elementLabel(el) + " " + (valueOf(el) ?? "")).includes(query)) ?? null;
}

/** Qué hay encima del centro del elemento; null si nada lo tapa. */
function coveredBy(el: Element): Element | null {
  const rect = el.getBoundingClientRect();
  const hit = document.elementFromPoint?.(rect.left + rect.width / 2, rect.top + rect.height / 2);
  // El botón «Detener» flota un momento sobre la pantalla: no cuenta como algo que la tape.
  return !hit || el.contains(hit) || hit.contains(el) || hit.closest('[data-testid="gpt-live-stop"]') ? null : hit;
}

/** Espera a que lo esperado aparezca, lo lleva a la vista y comprueba que nada lo tape. */
async function verifyShown(text: string, editor?: HTMLElement): Promise<{ verified: boolean; onScreen?: boolean; uiIssue?: UiIssue; note: string }> {
  const interrupted=trackUiInterrupt();
  const el=await waitForUiMatch(()=>findShown(text,editor),EXPECT_MS);
  if(interrupted())return {verified:false,note:" Se interrumpió la comprobación."};
  if (!el) return { verified: false, note: ` No se ve «${clean(text, 80)}»: no afirmes que resultó; revisa view.` };
  const dialog = activeDialog();
  if (!uiElementInView(el, dialog?.contains(el) ? dialog : null)) await revealUiElement(el, dialog?.contains(el) ? dialog : null);
  if(interrupted()||!el.isConnected||!visible(el))return {verified:false,note:" La vista cambió durante la comprobación."};
  const cover = coveredBy(el);
  if (cover) return own(cover)
    ? { verified: true, onScreen: false, uiIssue:"ui_covered", note: ` «${clean(text, 80)}» está en la app, pero lo tapa tu propia pantalla de micrófono: el profesional no lo está viendo.` }
    : { verified: false, onScreen: false, uiIssue:"ui_covered", note: ` «${clean(text, 80)}» existe, pero otra ventana lo tapa: el profesional no lo ve.` };
  const inView = uiElementInView(el, dialog?.contains(el) ? dialog : null);
  return { verified: inView, onScreen: inView, note: inView ? ` Comprobado: se ve «${clean(text, 80)}».` : ` «${clean(text, 80)}» existe, pero no quedó a la vista.` };
}
const expected = (args: Record<string, unknown>) => typeof args.expect === "string" ? args.expect.trim() : "";

function blockedReason(el: HTMLElement, label: string): string | null {
  if (el.matches('input[type="file"]')) return "Elegir un archivo del dispositivo requiere tocar la pantalla; puedo abrir la sección para que lo hagas cuando puedas.";
  if (el.matches(":disabled") || el.closest('[aria-disabled="true"]')) return `«${label}» está desactivado: probablemente falta llenar algo antes. Revisa con look_at_screen.`;
  return null;
}

function clickBlock(el:HTMLElement,message:string):ComputerResult{
  const uiIssue=el.matches('input[type="file"]')?"ui_manual":"ui_disabled";
  return {done:false,pressed:false,uiIssue,message};
}

async function click(args: Record<string, unknown>, approved: boolean): Promise<ComputerResult> {
  const interrupted=trackUiInterrupt();
  const stopped=(pressed:boolean):ComputerResult=>({done:false,verified:false,cancelled:true,pressed,message:pressed?"Interrumpiste la comprobación tras el clic. Revisa el efecto sin repetirlo.":"Se canceló antes del clic."});
  // «La pieza 2.5»: si está en otro cuadrante o dentición, primero se muestra.
  const tooth = args.ref || args.context ? null : toothFromLabel(args.label), cell = tooth && !activeDialog() ? await toothButton(tooth) : null;
  const found = cell ? { element: cell } : await reach(args, isInteractive);
  if(interrupted())return stopped(false);
  if (!found.element) return found.error!;
  const el = found.element;
  const label = elementLabel(el);
  const blocked = blockedReason(el, label);
  const listed=args.hover?undefined:listedDraftButton(el);
  const draftExpected=/^(?:el )?borrador de(?:l)? presupuesto$/.test(normalizeLabel(expected(args)));
  if(!args.hover&&draftExpected&&!listed)return {done:false,pressed:false,verified:false,
    message:"No se identificó el botón del borrador. Usa show_budget_draft con su identificador."};
  if (blocked) return clickBlock(el,blocked);
  if (!args.hover && needsSpokenYes(el, label) && !approved) return askVoiceConfirmation("click", args, `Voy a pulsar «${label}». ¿Lo hago?`);
  const outside = args.hover ? null : openOutside(el);
  if (outside === "blocked") return { done: false, pressed: true, popupBlocked: true, message: popupBlockedMessage(label) };
  if (outside) return { done: true, pressed: true, message: `Abrí «${label}» en una pestaña nueva; SpeakDent sigue aquí.` };
  if (!args.hover) {
    // En el computador el puntero de Niza llega antes de pulsar; si en ese instante cambió la pantalla, no se pulsa.
    if (!await showAct(el, "click")) return { done: false, pressed: false, uiIssue:"human_stop", message: "El profesional te detuvo antes de pulsar: no hice clic. Espera su próxima indicación." };
    if (!el.isConnected || !visible(el) || listedDraftButton(el)!==listed || domTargetChanged(args.ref,el)) return {done:false,pressed:false,uiIssue:"ui_stale",message:"La pantalla cambió antes de pulsar. Revisa con look_at_screen."};
    const front=activeDialog();
    if(front&&!front.contains(el)&&!openPanel()?.contains(el))return {done:false,pressed:false,uiIssue:"ui_covered",message:"Otra ventana cubre el control. Revisa la ventana activa."};
    if(guardedClose(el,elementLabel(el)))return useWindowClose;
    const changed=blockedReason(el,elementLabel(el));
    if(changed)return clickBlock(el,changed);
  }
  // Primero se trae a la vista: así «qué cambió» compara la misma parte de la pantalla y no cuenta el desplazamiento.
  el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
  const wasActive = /\((?:[^()]*, )?(?:seleccionada|actual|marcada|activado)\b/.test(describe(el));
  const before = fingerprint();
  const dialogs = openAlertDialogs();
  const tabs = trackNewTabs();
  try {
  if (!args.hover && opensAsList(el)) {
    const list = el as unknown as HTMLSelectElement;
    openSelectList(list, label);
    const options = Array.from(list.options).map(option => clean(option.textContent)).filter(Boolean).slice(0, 40);
    return await afterAction(before, `Desplegué «${label}»: ${options.length} opciones a la vista.`, { pressed: true, options });
  }
  const detailFdi = args.double === true && !args.hover ? el.closest("[data-tooth-cell]")?.getAttribute("data-tooth-cell") : null;
  const layer = !args.hover && !args.double ? (openPanel() ?? activeDialog()) : null;
  const close = layer?.contains(el) && (el.matches(DIALOG_CLOSE) || isCloseLabel(label)) ? watchWindow(layer) : undefined;
  const toggle = !args.hover && !args.double ? watchToggle(el) : undefined;
  await humanClick(el, { double: args.double === true, hover: args.hover === true });
  if (!args.hover) {
    const warning = await settleAlertDialog(dialogs, approved, likelyAsks(label) ? 1200 : 300);
    if (warning && !warning.accepted) { before.watch.stop(); return askVoiceConfirmation("click", args, /[?¿]/.test(warning.text) ? warning.text : warning.text.replace(/[.!]?$/, ". ¿Lo hago?")); }
  }
  // La comprobación va antes de leer la pantalla: lo que tardó en llegar (o el desplazamiento) queda en la vista que recibe Niza.
  if(listed&&!tabs.blocked){
    before.watch.stop();
    if(interrupted())return stopped(true);
    const proof=await verifyListedDraft(listed);
    if(interrupted())return stopped(true);
    if(!proof.verified||!expected(args)||draftExpected)return proof;
    // Un título compartido por varios borradores solo vale dentro del editor solicitado.
    const editor=activeDialog();
    const key=editor?.dataset.nizaBudgetEditor;
    if(editor&&key&&editor.dataset.nizaBudgetBoundId===listed){
      const text=await verifyShown(expected(args),editor);
      if(interrupted())return stopped(true);
      if(text.verified&&text.onScreen&&editor.isConnected&&editor.dataset.nizaBudgetBoundId===listed&&
        editor.dataset.nizaBudgetEditor===key&&editorInFront(key))return {...proof,message:proof.message+text.note};
    }
    return {...proof,done:false,verified:false,visualVerified:false,onScreen:false,
      message:"No comprobé el contenido solicitado en ese borrador. Revisa la vista sin repetir el clic."};
  }
  let check: Awaited<ReturnType<typeof verifyShown>> | null = null;
  if (expected(args) || detailFdi) {
    await before.watch.quiet();
    if(interrupted()){before.watch.stop();return stopped(!args.hover);}
    if (!tabs.blocked) {
      if (detailFdi) check = await verifyToothDetail(detailFdi);
      const genericDetail = /^(?:(?:vista|ventana|detalle|imagen) (?:de )?(?:la )?pieza|pieza(?: en grande| ampliada| 3d)?|vista 3d|odontograma en grande)$/.test(normalizeLabel(expected(args)));
      if (!interrupted() && expected(args) && (!check || check.verified && !genericDetail)) check = await verifyShown(expected(args));
    }
  }
  if(interrupted()){before.watch.stop();return stopped(!args.hover);}
  const result = await afterAction(before, (args.hover ? "Pasé el puntero sobre «" : args.double ? "Hice doble clic en «" : "Hice clic en «") + label + "».", { pressed: !args.hover });
  if (!args.hover) noteExpanded(el);
  if (tabs.blocked) return { ...result, done: false, popupBlocked: true, message: popupBlockedMessage(label) };
  if (!args.hover && el instanceof HTMLButtonElement && el.type==="submit" && el.form?.isConnected) {
    const invalid = el.form.querySelector<HTMLElement>(":invalid, [aria-invalid=true]");
    if (invalid) return {...result,done:false,uiIssue:"ui_form_invalid",message:"Formulario pendiente. Revisa " + elementLabel(invalid) + ". " + ((invalid as HTMLInputElement).validationMessage || "")};
  }
  if (close) {
    const gone = await close();
    if (!gone) return {...result,done:false,closed:false,visualVerified:false,message:"No se verificó el cierre. Inspecciona la ventana sin volver a pulsar."};
    result.closed = true;
    result.visualVerified = true;
    if (!check) return result;
  }
  if (check) {
    if (!check.verified && args.double === true) {
      const shot = snapshot({ maxLines: VIEW_LINES });
      return { ...result, done: false, verified: false, ...(check.uiIssue?{uiIssue:check.uiIssue}:{}), view: [...viewHead(), ...shot.lines],
        message: "No pude verificar el resultado del doble clic. No lo repitas. Revisa la ventana y los controles de view." + check.note };
    }
    return { ...result, done: check.verified, verified: check.verified, ...(check.uiIssue?{uiIssue:check.uiIssue}:{}), ...(check.onScreen === undefined ? {} : { onScreen: check.onScreen }), message: result.message + check.note };
  }
  // El foco cambia con cualquier clic: por sí solo no prueba que haya pasado algo.
  if (toggle && !tabs.opened) return {...result,...await toggle()};
  if (!args.hover && !tabs.opened && result.changed?.every(line => line === NO_CHANGE || line.startsWith("foco en ")) && !el.matches(CONTROL))
    return wasActive ? { ...result, message: `«${label}» ya estaba activo; la pantalla sigue igual.` }
      : { ...result, verified: false, message: result.message + " No se ve ningún cambio en pantalla: no afirmes que resultó ni repitas el mismo clic. Si era algo que se abre en grande prueba double=true; si falta un dato, revisa view." };
  return result;
  } finally { tabs.stop(); }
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
  } else found = await reach(args, isTextTarget);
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
  void showAct(el, "write");
  const before = fingerprint();
  let emailHint = "";
  let expected: string | undefined;
  el.scrollIntoView?.({ block: "center" });
  if (el.isContentEditable || el.getAttribute("role") === "textbox" && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) typeIntoEditable(el, raw, mode);
  else {
    const control = el as Control;
    const email = isEmailField(el as unknown as { type?: string }, label);
    const converted = mode === "clear" ? "" : fieldValue(el as unknown as { type?: string }, label, raw);
    if (converted === null) { before.watch.stop(); return { done: false, message: fieldProblem(el as unknown as { type?: string }, label, raw) }; }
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
  if (expected === undefined || args.enter === true) return result;
  const value = expected;
  return {...result,...await controlProof(el, () => inputProblem(el as Control, value))};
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
  if ((name === "Escape" || name === "Enter" || name === "Space") &&
      guardedClose(target,elementLabel(target),name === "Escape")) return useWindowClose;
  const outside = name === "Enter" ? openOutside(target) : null;
  if (outside === "blocked") return { done: false, popupBlocked: true, message: popupBlockedMessage(elementLabel(target)) };
  if (outside) return { done: true, message: "Abrí el enlace en una pestaña nueva; SpeakDent sigue aquí." };
  const label = elementLabel(target);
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
  const found = await reach(args, el => isListTarget(el) || kindOf(el) === "lista");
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
    void showAct(el as unknown as HTMLElement, "write");
    const before = fingerprint();
    setNativeValue(el as unknown as Control, option.value);
    closeSelectList();
    const where = clean(contextLabel(el as unknown as HTMLElement), 60);
    const result = await afterAction(before, `Elegí «${picked.match.label}» en «${label}»${where && where !== label ? ` (${where})` : ""}.`);
    // La app pide revisar antes de guardar: no falló, falta la respuesta del profesional.
    const review = activeDialog();
    if (review && result.changed?.some(line => line.startsWith("se abrió: "))) return { ...result, message: `Elegí «${picked.match.label}» en «${label}» y la app abrió «${dialogName(review)}»: todavía NO está guardado. Lee lo que dice y pregunta si lo confirma; según su respuesta pulsa el botón que corresponde.` };
    const index = picked.match.index;
    // El DOM y los tipos de Workers difieren en la sobrecarga remove de select.
    return {...result,...await controlProof(el as unknown as HTMLElement, () => inputProblem(el as unknown as Control, option.value) ||
      (el.selectedIndex === index ? undefined : "La selección no se conservó."))};
  }
  if (el.getAttribute("role") === "radiogroup") {
    const radios = Array.from(el.querySelectorAll<HTMLElement>('[role="radio"], input[type="radio"]')).filter(visible);
    const picked = pickButton(wantedOption, radios.map((radio, index) => ({ label: elementLabel(radio), index })));
    if (!picked.match) return { done: false, options: picked.ambiguous ?? radios.map(elementLabel), message: picked.ambiguous ? "Hay varias parecidas; pregunta cuál." : `«${wantedOption}» no está en «${label}».` };
    const radio = radios[picked.match.index];
    const reason = blockedReason(radio, elementLabel(radio));
    if (reason) return {done:false,message:reason};
    void showAct(radio, "write");
    const before = fingerprint();
    await humanClick(radio);
    const result = await afterAction(before, `Elegí «${picked.match.label}» en «${label}».`);
    return {...result,...await controlProof(radio, () =>
      (radio instanceof HTMLInputElement ? radio.checked : radio.getAttribute("aria-checked")==="true") ? undefined : "No pude comprobar la opción marcada.")};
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
  void showAct(option, "write");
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
  const interrupted=trackUiInterrupt();
  const result=await executeComputer(name,args,approved);
  return approved ? result : observeDomRescue(name,args,result,()=>openPanel() ?? activeDialog(),interrupted,(ref,label)=>{
    // Misma búsqueda y ámbito que la orden original, incluidos los controles fuera de vista.
    const el=elementForRef(ref);
    if(!el || args.context || args.kind && args.kind!=="control" && args.kind!=="any" ||
        own(el) || !isInteractive(el) || !visible(el))return;
    const found=locateUi(args);
    if(found.elements.length!==1 || found.elements[0]!==el || !found.matches[0]?.inView)return;
    if(name==="look_at_screen"){
      if(interrupted() || !el.isConnected || args.expect || args.context || args.ref)return;
      const shot=snapshot({query:label});
      if(!shot.elements.includes(el))return;
      const view=[...viewHead(),...shot.lines];
      received={url:location.pathname+location.search,dialog:layerTitle(),lines:new Set(shot.lines)};
      return {done:true,view,message:"Control visible en la pantalla actualizada."};
    }
    return {done:true,total:found.elements.length,matches:[{ref,label,context:"",kind:"control",inView:true}],
      message:"Encontré el destino en la vista actualizada."};
  });
}

async function executeComputer(name: string, args: Record<string, unknown>, approved = false): Promise<ComputerResult> {
  if (typeof document === "undefined") return { done: false, uiIssue:"ui_no_screen", message: "No hay pantalla disponible." };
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

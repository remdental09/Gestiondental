import {
  INTERACTIVE,
  elementLabel,
  kindOf,
  pointingLabelInput,
  screenControls,
} from "./live-computer.ts";
import { contextLabel, own, labelledBy, CONTROL } from "./live-ui.ts";

export const normalizeTarget = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export const isField = (el: HTMLElement) =>
  !!pointingLabelInput(el) ||
  el.matches(
    "input:not([type=button],[type=submit],[type=reset],[type=image]),select,textarea,[role=textbox],[role=searchbox],[role=combobox],[role=listbox],[role=spinbutton],[role=checkbox],[role=radio],[role=switch],[role=slider],[contenteditable]:not([contenteditable=false])",
  );
export const canFocus = (el: HTMLElement) =>
  el.matches(
    CONTROL +
      ", [role=textbox],[role=searchbox],[contenteditable]:not([contenteditable=false])",
  ) &&
  !el.closest("[readonly],[aria-readonly=true]") &&
  !pointOnly(el);
export function pointOnly(el: HTMLElement) {
  return (
    own(el) ||
    el.hasAttribute("data-niza-guide-result") ||
    !!pointingLabelInput(el) ||
    !(el instanceof HTMLElement) ||
    !!el.closest(":disabled,[aria-disabled=true]") ||
    el.matches(
      "[data-slot=context-menu-trigger],[data-slot=select-scroll-up-button],[data-slot=select-scroll-down-button],input[type=password],input[type=file],input[type=reset],input[type=image],canvas,[aria-label].cursor-pointer:not(button,input,select,textarea,a,[role=button])",
    )
  );
}
export function targetName(el: HTMLElement) {
  const result = el.getAttribute("data-niza-guide-result");
  if (result) return "Resultado de guía " + result;
  const proxy = pointingLabelInput(el);
  if (proxy) return proxy.getAttribute("aria-label") || el.innerText.trim();
  if (el.dataset.slot === "select-scroll-up-button") return "Subir en la lista";
  if (el.dataset.slot === "select-scroll-down-button")
    return "Bajar en la lista";
  if (el.dataset.slot === "context-menu-trigger" && !el.textContent?.trim())
    return "Menú contextual";
  const explicit = el.getAttribute("aria-label") || labelledBy(el);
  if (el.matches("input[type=password],input[type=file]"))
    return (
      explicit ||
      (el.matches("[type=password]") ? "Contraseña" : "Seleccionar archivo")
    );
  if (
    el.matches(
      "[role=searchbox],[role=combobox],[role=listbox],[contenteditable]:not([contenteditable=false])",
    ) &&
    !el.matches("input,textarea,select")
  )
    return (
      explicit ||
      el.getAttribute("aria-placeholder") ||
      el.getAttribute("data-placeholder") ||
      el.title ||
      ""
    );
  return (
    elementLabel(el) ||
    el.getAttribute("alt") ||
    el.getAttribute("data-testid")?.replace(/[-_]+/g, " ") ||
    ""
  );
}
const badges = new WeakMap<HTMLElement, number>();
export function markNumber(el: HTMLElement, n?: number) {
  if (n) badges.set(el, n);
  else badges.delete(el);
}
export const shownNumber = (el: HTMLElement) => badges.get(el);
// La lista y el vocabulario siguen las vistas que terminan de montar tras la navegación.
// Ignorar los resultados generados y los indicadores del panel para evitar realimentación.
export function observeTargets(update: () => void) {
  const selector =
    INTERACTIVE +
    ",input,summary,[data-tooth-mobile],option,[data-niza-control]";
  let timer = 0;
  const observer = new MutationObserver((changes) => {
    const changed = changes.some((change) => {
      const target = change.target;
      if (
        !(target instanceof Element) ||
        target.closest("[data-niza-numbers],[data-niza-results]")
      )
        return false;
      if (change.type === "attributes")
        return !own(target) || target.matches("details");
      if (!own(target) && target.matches(selector)) return true;
      return [...change.addedNodes, ...change.removedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches(selector) || node.querySelector(selector)),
      );
    });
    if (!changed) return;
    clearTimeout(timer);
    timer = window.setTimeout(update, 180);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributeFilter: [
      "open",
      "hidden",
      "inert",
      "disabled",
      "aria-label",
      "aria-hidden",
      "aria-disabled",
      "aria-selected",
    ],
  });
  return () => {
    observer.disconnect();
    clearTimeout(timer);
  };
}
export function targetList({
  includeDisabled = false,
  includeResults = true,
} = {}) {
  const normal: HTMLElement[] = [],
    reserved: HTMLElement[] = [];
  const disabled: HTMLElement[] = [],
    results: HTMLElement[] = [];
  for (const el of screenControls(true)) {
    if (el.closest(":disabled,[aria-disabled=true]")) {
      if (includeDisabled) disabled.push(el);
      continue;
    }
    // Numerar las filas al final. La lista que las genera nunca debe enumerarse a sí misma.
    if (el.hasAttribute("data-niza-guide-result")) {
      if (includeResults) results.push(el);
    } else (pointOnly(el) ? reserved : normal).push(el);
  }
  return normal.concat(reserved, results, disabled);
}
export function describeTarget(el: HTMLElement, index: number) {
  const kind = kindOf(el);
  const name = targetName(el);
  return {
    el,
    index,
    name,
    kind,
    context: contextLabel(el),
    reserved: pointOnly(el),
    field: isField(el),
    disabled: !!el.closest(":disabled,[aria-disabled=true]"),
  };
}
export type Target = ReturnType<typeof describeTarget>;
export function sameTarget(t: Target, list: HTMLElement[]) {
  return (
    list[t.index] === t.el &&
    t.el.isConnected &&
    targetName(t.el) === t.name &&
    kindOf(t.el) === t.kind &&
    contextLabel(t.el) === t.context &&
    pointOnly(t.el) === t.reserved &&
    !!t.el.closest(":disabled,[aria-disabled=true]") === t.disabled &&
    isField(t.el) === t.field
  );
}
const units =
  "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(
    " ",
  );
const tens =
  "cero diez veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa".split(
    " ",
  );
function sayDigits(code: string): string {
  const n = Number(code);
  if (code.length > 2 || (code.length > 1 && code.startsWith("0")))
    return Array.from(code, (d) => units[Number(d)]).join(" ");
  return (
    units[n] ?? tens[Math.floor(n / 10)] + (n % 10 ? " y " + units[n % 10] : "")
  );
}
// La etiqueta visible conserva su ortografía. El vocabulario local recibe sólo palabras.
export const spokenLabel = (text: string) =>
  text
    .toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1 punto ")
    .replace(/\d+/g, sayDigits)
    .replace(/%/g, " por ciento ")
    .replace(/[^a-záéíóúüñ]+/g, " ")
    .trim();

export function namedTargets(items: Target[]) {
  const groups = new Map<
    string,
    { total: number; contexts: Map<string, number> }
  >();
  const labels = items.map((item) => {
    const label = spokenLabel(item.name);
    const key = String(item.field) + normalizeTarget(label);
    const context = spokenLabel(item.context);
    const place = normalizeTarget(context);
    const group = groups.get(key) ?? {
      total: 0,
      contexts: new Map<string, number>(),
    };
    group.contexts.set(place, (group.contexts.get(place) ?? 0) + 1);
    groups.set(key, group);
    return { item, label, context, place, group, ordinal: ++group.total };
  });
  return labels.map(({ item, label, context, place, group, ordinal }) => {
    const section = context && group.contexts.get(place) === 1;
    const qualifier =
      group.total === 1
        ? ""
        : section
          ? " en " + context
          : " coincidencia " + sayDigits(String(ordinal));
    const phrase = label ? label + qualifier : "";
    return {
      item,
      phrase,
      method:
        group.total === 1
          ? "Nombre"
          : section
            ? "Nombre y sección"
            : "Nombre y orden",
      command: phrase
        ? "señala el " + (item.field ? "campo " : "botón ") + phrase
        : "",
    };
  });
}
export function matchTargets(items: Target[], wanted: string, type?: string) {
  const candidates = items.filter(
    (t) => !type || (type === "campo" ? t.field : !t.field),
  );
  const name = normalizeTarget(wanted);
  if (!name) return [];
  const direct = candidates.filter(
    (t) => t.name && normalizeTarget(t.name) === name,
  );
  if (direct.length) return direct;
  const same = (label: string) => normalizeTarget(spokenLabel(label)) === name;
  const simple = candidates.filter((t) => t.name && same(t.name));
  if (simple.length) return simple;
  const qualified = candidates.filter(
    (t) =>
      t.context &&
      t.name &&
      (same(t.name + " en " + t.context) ||
        normalizeTarget(t.name + " en " + t.context) === name),
  );
  if (qualified.length) return qualified;
  const indexed = namedTargets(candidates)
    .filter((t) => normalizeTarget(t.phrase) === name)
    .map((t) => t.item);
  if (indexed.length) return indexed;
  return candidates.filter(
    (t) =>
      t.el instanceof HTMLSelectElement &&
      Array.from(t.el.options).some(
        (o) =>
          !o.hidden && (normalizeTarget(o.label) === name || same(o.label)),
      ),
  );
}

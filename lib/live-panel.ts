import { activeDialog, dialogTitle, own, visible } from "./live-ui.ts";
import { openedList } from "./live-select-list.ts";

/**
 * Lo que se abre encima de la página sin ser una ventana: menús (Documentación), paneles (Alertas del paciente, Acceso rápido),
 * ayudas y listas desplegadas. Para el profesional son «la ventana que se abrió»; Niza los trata igual: los reconoce como su
 * lugar de trabajo, busca primero ahí y los cierra con close_window (22-dic-2026: respondía «No hay ninguna ventana abierta»
 * con las alertas abiertas delante).
 */
const POPPER = "[data-radix-popper-content-wrapper]";
const floats = (el: HTMLElement) => ["absolute", "fixed"].includes(getComputedStyle(el).position);
const closing = (el: HTMLElement) => ["closed", "closing"].includes(el.getAttribute("data-state") ?? "");

/** El menú, panel o lista abierto más arriba; undefined si no hay ninguno (las ventanas las da activeDialog). */
export function openPanel(): HTMLElement | undefined {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return undefined;
  const dialog = activeDialog();
  const usable = (el: HTMLElement | null | undefined): el is HTMLElement => !!el && el !== dialog && !own(el) && visible(el) && !closing(el);
  const list = openedList();
  if (usable(list)) return list;
  // Menús de Radix: viven en un portal, encima de todo. Los globos de ayuda (tooltip) no son un lugar de trabajo.
  const menu = Array.from(document.querySelectorAll<HTMLElement>(POPPER)).map(box => box.firstElementChild as HTMLElement | null)
    .filter(usable).filter(el => el.getAttribute("role") !== "tooltip" && !el.querySelector('[role="tooltip"]')).at(-1);
  if (menu) return menu;
  const inline = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(floats);
  const controlled = Array.from(document.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-controls]'))
    .map(trigger => document.getElementById(trigger.getAttribute("aria-controls") ?? "")).filter((el): el is HTMLElement => !!el && floats(el));
  // Con una ventana abierta, lo que quedó detrás no cuenta.
  return [...controlled, ...inline].filter(usable).filter(el => !dialog || dialog.contains(el)).at(-1);
}

let expanded: WeakRef<HTMLElement> | null = null;
/** Recuerda el último botón que desplegó algo dentro de la página (Documentación): «ciérrala» lo vuelve a plegar. */
export function noteExpanded(el: HTMLElement) {
  if (el.isConnected && el.getAttribute("aria-expanded") === "true") expanded = new WeakRef(el);
}
export function lastExpanded(): HTMLElement | null {
  const el = expanded?.deref();
  return el && el.isConnected && visible(el) && el.getAttribute("aria-expanded") === "true" ? el : null;
}

/** Un menú o una lista: se usa y se cierra solo; no tiene cajas ni datos por perder. */
export const isMenu = (panel: HTMLElement) => panel.matches('[role="menu"], [role="listbox"]');

export function panelTitle(panel: HTMLElement): string {
  return dialogTitle(panel) || (panel.querySelector("p, strong")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || (isMenu(panel) ? "menú" : "panel");
}

/** El botón que lo abrió, cuando la página lo dice: volver a pulsarlo lo cierra. */
export const panelTrigger = (panel: HTMLElement): HTMLElement | null =>
  panel.id ? Array.from(document.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-controls]')).find(el => el.getAttribute("aria-controls") === panel.id) ?? null : null;

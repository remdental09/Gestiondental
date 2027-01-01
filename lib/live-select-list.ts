import { setNativeValue, visible, type Control } from "./live-ui.ts";

/**
 * Desplegar una lista (<select>) por voz. El navegador solo deja abrir su menú propio con un toque real, así que el clic de Niza
 * la enfocaba y no se abría nada (22-dic-2026, Luis: «abrir desplegables, además de enfocarlos»). Se muestran las mismas opciones
 * en una lista propia junto a la caja: el profesional las ve y puede tocar una, y Niza las lee y elige. Es solo otra forma de
 * mostrar la misma caja: elegir escribe en ella y la aplicación sigue como siempre.
 */
let current: { box: HTMLElement; select: HTMLSelectElement; stop: () => void } | null = null;

export const openedList = (): HTMLElement | null => current?.box ?? null;

export function closeSelectList(): boolean {
  if (!current) return false;
  const { box, stop } = current;
  current = null;
  stop();
  box.remove();
  return true;
}

/** Una lista corriente, de una sola opción: las de selección múltiple o siempre desplegadas no necesitan abrirse. */
export const opensAsList = (el: HTMLElement): boolean => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1;

export function openSelectList(select: HTMLSelectElement, label: string): HTMLElement {
  closeSelectList();
  const box = document.createElement("div");
  box.setAttribute("data-niza-list", "");
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", label);
  Object.assign(box.style, {
    position: "fixed", inset: "auto", margin: "0", zIndex: "2147483000", overflowY: "auto", overscrollBehavior: "contain", padding: "4px", boxSizing: "border-box",
    background: "#fff", color: "#342e44", border: "1px solid #d7cec6", borderRadius: "12px", boxShadow: "0 18px 44px -14px rgba(48,35,79,.45)", fontSize: "14px", pointerEvents: "auto",
  });
  let group: Element | null = null;
  for (const option of Array.from(select.options)) {
    const parent = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
    if (parent && parent !== group) {
      const title = document.createElement("div");
      title.textContent = parent.label;
      title.setAttribute("role", "presentation");
      Object.assign(title.style, { padding: "8px 12px 2px", fontSize: "12px", fontWeight: "600", color: "#6e6b7b" });
      box.appendChild(title);
    }
    group = parent;
    const text = (option.textContent ?? "").replace(/\s+/g, " ").trim() || option.value;
    if (!text || option.hidden) continue;
    const row = document.createElement("div");
    const off = option.matches(":disabled");
    row.textContent = text;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(option.selected));
    row.tabIndex = -1;
    if (off) row.setAttribute("aria-disabled", "true");
    Object.assign(row.style, { padding: "10px 12px", borderRadius: "8px", cursor: off ? "default" : "pointer", opacity: off ? ".5" : "1", background: option.selected ? "#efe9f6" : "transparent", fontWeight: option.selected ? "600" : "400" });
    if (!off) row.addEventListener("click", () => { closeSelectList(); if (select.isConnected && !select.disabled) setNativeValue(select as unknown as Control, option.value); });
    box.appendChild(row);
  }
  // Va dentro de la ventana que contiene la caja: afuera, la ventana la tomaría por un toque en el fondo y se cerraría.
  (select.closest<HTMLElement>('[data-slot="dialog-content"], [role="dialog"], [role="alertdialog"]') ?? document.body).appendChild(box);
  // Capa superior del navegador: ninguna ventana con scroll o animación la recorta.
  try { box.popover = "manual"; box.showPopover(); } catch { box.removeAttribute("popover"); }

  const place = () => {
    if (!select.isConnected || !visible(select as unknown as HTMLElement)) { closeSelectList(); return; }
    const rect = select.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12, above = rect.top - 12;
    const under = below >= Math.min(240, box.scrollHeight) || below >= above;
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - 16);
    Object.assign(box.style, {
      width: width + "px", left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + "px",
      maxHeight: Math.max(120, Math.min(360, under ? below : above)) + "px",
      top: under ? rect.bottom + 4 + "px" : "auto", bottom: under ? "auto" : window.innerHeight - rect.top + 4 + "px",
    });
  };
  // Lo que pasa dentro de la lista no llega a la ventana de atrás (algunas se cierran con cualquier toque en su fondo).
  const contain = (event: Event) => event.stopPropagation();
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick", "touchstart"]) box.addEventListener(type, contain);
  const outside = (event: Event) => { if (!box.contains(event.target as Node)) closeSelectList(); };
  const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSelectList(); } };
  const done = () => { closeSelectList(); };
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", escape, true);
  document.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  select.addEventListener("change", done);
  // Si la pantalla cambia por otro camino, la lista no queda suelta.
  const watch = setInterval(place, 400);
  current = { box, select, stop: () => {
    clearInterval(watch);
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
    document.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    select.removeEventListener("change", done);
  } };
  place();
  box.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  return box;
}


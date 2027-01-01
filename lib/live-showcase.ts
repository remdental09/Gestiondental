// Que el profesional VEA en el computador lo que Niza va haciendo (22-dic-2026, Luis: «la idea es que el dentista vaya
// viendo qué va haciendo Niza en el PC»). Un puntero propio viaja hasta el botón que va a pulsar y cada caja que llena queda
// enmarcada un momento. Solo dibuja en una capa aparte: no toca los elementos de la app, no recibe clics y no cambia datos.
// Apagado por defecto; el panel lo enciende solo en el computador, en modo con pantalla y con la conversación abierta.

import { interruptUiWaits } from "./live-ui-wait.ts";
import { isMobilePhoneBrowser } from "./live-call-interruption.ts";

export type ShowcaseKind = "click" | "write" | "point" | "close";
/** Lo que tarda el puntero en llegar antes del clic: se alcanza a seguir con la vista sin volver lenta a Niza. */
export const SHOWCASE_TRAVEL_MS = 180;
const RING_MS = 1800;
const REST_MS = 4000;
const MAX_RINGS = 12;

let enabled = false;
let layer: HTMLDivElement | null = null;
let pointer: HTMLDivElement | null = null;
let rings: Array<{ el: HTMLElement; box: HTMLDivElement; until: number }> = [];
let target: HTMLElement | null = null;
type Direction = "up" | "down" | "left" | "right";
type Point = { x: number; y: number };
let scrolling: { el: Element; direction: Direction; axis: "x" | "y"; from: number; delta: number } | null = null;
let position: Point | null = null;
let cueLabel: HTMLSpanElement | null = null;
const pending = new Set<() => void>();
let restAt = 0;
let frame = 0;
let cancelled = 0;

const reduced = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** Las correcciones sobre el mismo campo no necesitan otro viaje. */
export function cursorTravelMs(distance: number, reduce: boolean) {
  if (reduce || distance < 4) return 0;
  return Math.min(SHOWCASE_TRAVEL_MS, Math.round(55 + Math.sqrt(distance) * 4));
}

function waitForTravel(ms: number) {
  return new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); pending.delete(finish); resolve(); };
    const timer = setTimeout(finish, ms);
    pending.add(finish);
  });
}

function hideOnLeave() {
  if (document.hidden) cancelPendingAct();
}

function manualControl(event: Event) {
  if (event.isTrusted && pending.size) cancelPendingAct();
}

/** «Detener», el control tomado a mano o el cierre anulan el clic que esperaba al puntero, aunque luego se reanude. */
export function cancelPendingAct(): void {
  interruptUiWaits();
  ++cancelled;
  pending.forEach(finish => finish());
  if (frame) cancelAnimationFrame(frame);
  frame = 0; target = null; scrolling = null; rings = [];
  layer?.remove(); layer = null; pointer = null; position = null; cueLabel = null;
}
/** Cambia cuando se detiene a Niza: una tarea de varios pasos lo mira entre un paso y el siguiente. */
export const actTurn = (): number => cancelled;

export function setShowcase(on: boolean): void {
  enabled = on && !isMobilePhoneBrowser();
  if (typeof document !== "undefined") {
    const method = enabled ? "addEventListener" : "removeEventListener";
    document[method]("visibilitychange", hideOnLeave);
    for (const type of ["pointerdown", "wheel", "keydown"]) document[method](type, manualControl, true);
  }
  if (!enabled) cancelPendingAct();
}

export const showcaseActive = () => enabled && typeof document !== "undefined" && !document.hidden;

function ensureLayer(): HTMLDivElement {
  if (layer?.isConnected && pointer) return layer;
  layer = document.createElement("div");
  // El prefijo gpt-live marca lo propio de Niza: ni look_at_screen ni la espera de pantalla quieta lo toman por la app.
  layer.setAttribute("data-testid", "gpt-live-showcase");
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  layer.className = "niza-showcase";
  pointer = document.createElement("div");
  pointer.className = "niza-pointer";
  pointer.hidden = true;
  layer.appendChild(pointer);
  document.body.appendChild(layer);
  return layer;
}

// Solo verbos locales. No copiar texto de la ficha en la capa.
function labelAction(kind: ShowcaseKind) {
  if (!pointer) return;
  const badge = document.createElement("span");
  badge.textContent = ({ click: "Pulsar", write: "Escribir", close: "Cerrar", point: "Aquí" })[kind];
  badge.style.cssText = "position:absolute;padding:2px 7px;border-radius:6px;background:#372855;color:white;font:600 12px/17px system-ui;white-space:nowrap;box-shadow:0 0 0 1px white";
  pointer.dataset.action = kind;
  pointer.replaceChildren(badge);
  cueLabel = badge;
}

function place(at: Point, travel = false) {
  if (!pointer) return 0;
  const distance = position ? Math.hypot(at.x - position.x, at.y - position.y) : 0;
  const ms = travel ? cursorTravelMs(distance, reduced()) : 0;
  if (cueLabel) {
    cueLabel.style.left = at.x > window.innerWidth - 90 ? "-72px" : "18px";
    cueLabel.style.top = at.y < 28 ? "42px" : "-26px";
  }
  // El destino que se mueve al hacer scroll se sigue exactamente, sin encadenar transiciones.
  if (!position || distance > 0 || travel) {
    pointer.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.6,.3,1)` : "none";
    pointer.style.transform = `translate(${at.x}px, ${at.y}px)`;
    position = at;
  }
  return ms;
}

/** Una ventana que se abrió encima (a menudo por ese mismo clic) tapa el elemento: el recuadro no debe flotar sobre ella. */
function isCovered(el: HTMLElement, r: DOMRect): boolean {
  if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return true;
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return Boolean(top) && !el.contains(top) && !top!.contains(el);
}

/** Coordenadas dentro de la parte visible del panel, aunque el documento sea muy largo. */
export function scrollCue(r: Pick<DOMRect, "left" | "top" | "right" | "bottom">, width: number, height: number, direction: Direction) {
  const left = Math.max(0, r.left), top = Math.max(0, r.top);
  const w = Math.min(width, r.right) - left, h = Math.min(height, r.bottom) - top;
  if (w < 24 || h < 24) return null;
  const x = left + w * (direction === "left" ? .2 : .8);
  const y = top + h * (direction === "up" ? .2 : direction === "down" ? .8 : .5);
  return { x, y };
}

/** Solo dibuja. No desplaza, no cambia el foco y nunca simula eventos de entrada. */
export function showScroll(el: Element, axis: "x" | "y", delta: number) {
  if (!showcaseActive() || !el.isConnected || !delta) return;
  ensureLayer();
  target = null;
  const direction = axis === "x" ? delta < 0 ? "left" : "right" : delta < 0 ? "up" : "down";
  scrolling = { el, direction, axis, delta, from: axis === "x" ? el.scrollLeft : el.scrollTop };
  restAt = performance.now() + 1300;
  const arrow = document.createElement("span");
  arrow.style.cssText = "position:absolute;left:28px;top:0;width:13px;height:13px;border:solid #594775;border-width:0 4px 4px 0;filter:drop-shadow(0 0 2px white)";
  arrow.style.transform = "rotate(" + ({ up: 225, right: -45, down: 45, left: 135 })[direction] + "deg)";
  cueLabel = null;
  delete pointer!.dataset.action;
  pointer!.replaceChildren(arrow);
  pointer!.dataset.scroll = direction;
  pointer!.hidden = false;
  if (frame) cancelAnimationFrame(frame);
  paint();
}

export function hideScroll() {
  if (!scrolling || !pointer) return;
  scrolling = null;
  delete pointer.dataset.scroll;
  pointer.replaceChildren();
  pointer.hidden = true;
}

/** Sigue a los elementos mientras la página se desplaza; se apaga solo. */
function paint(travel = false): number {
  frame = 0;
  if (!layer || !pointer) return 0;
  let duration = 0;
  const time = performance.now();
  rings = rings.filter(ring => {
    const keep = ring.until > time && ring.el.isConnected;
    if (!keep) { ring.box.remove(); return false; }
    const r = ring.el.getBoundingClientRect();
    ring.box.hidden = isCovered(ring.el, r);
    ring.box.style.transform = `translate(${r.left - 4}px, ${r.top - 4}px)`;
    ring.box.style.width = r.width + 8 + "px";
    ring.box.style.height = r.height + 8 + "px";
    return true;
  });
  if (scrolling) {
    const { el, direction, axis, from, delta } = scrolling;
    const rect = el.getBoundingClientRect();
    const cue = el.isConnected && scrollCue(rect, window.innerWidth, window.innerHeight, direction);
    if (!cue) hideScroll();
    else {
      if (!reduced()) {
        const progress = Math.min(1, Math.max(0, ((axis === "x" ? el.scrollLeft : el.scrollTop) - from) / delta));
        const key = axis === "x" ? "x" : "y";
        const middle = axis === "x"
          ? (Math.max(0, rect.left) + Math.min(window.innerWidth, rect.right)) / 2
          : (Math.max(0, rect.top) + Math.min(window.innerHeight, rect.bottom)) / 2;
        cue[key] = middle + (cue[key] - middle) * progress;
      }
      const top = document.elementFromPoint(cue.x, cue.y);
      pointer.style.opacity = top && el.contains(top) ? "1" : "0";
      place(cue);
    }
  } else if (target?.isConnected) {
    const r = target.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 120), y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    pointer.style.opacity = top && target.contains(top) && !isCovered(target, r) ? "1" : "0";
    duration = place({ x, y }, travel);
  } else {
    target = null;
    pointer.hidden = true;
  }
  if (time > restAt || document.hidden) { hideScroll(); pointer.hidden = true; target = null; }
  if (rings.length || target || scrolling) frame = requestAnimationFrame(() => paint());
  return duration;
}

/** Muestra dónde actúa Niza; false = se detuvo mientras el puntero viajaba y no se debe pulsar. En un clic espera a que el puntero llegue; al escribir no espera (varias cajas a la vez). */
export async function showAct(el: HTMLElement, kind: ShowcaseKind): Promise<boolean> {
  if (!showcaseActive() || !el.isConnected) return true;
  hideScroll();
  const turn = cancelled;
  if (kind === "click") {
    // Lo que va a pulsar tiene que verse: si quedó fuera de la pantalla, primero se trae a la vista.
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight || isCovered(el, r)) el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
  }
  const host = ensureLayer();
  labelAction(kind);
  const time = performance.now();
  const known = rings.find(ring => ring.el === el);
  if (known) known.until = time + RING_MS;
  else {
    const box = document.createElement("div");
    box.className = "niza-ring";
    host.appendChild(box);
    rings.push({ el, box, until: time + RING_MS });
    if (rings.length > MAX_RINGS) rings.shift()!.box.remove();
  }
  if (pointer!.hidden) {
    // Aparece desde donde está Niza (abajo a la derecha) y viaja hasta el elemento.
    place({ x: window.innerWidth - 60, y: window.innerHeight - 60 });
    pointer!.hidden = false;
    void pointer!.offsetWidth;
  }
  target = el;
  restAt = time + REST_MS;
  if (frame) cancelAnimationFrame(frame);
  const travel = paint(true);
  if (kind === "click" || kind === "close") {
    // Incluso sin viaje, una pausa en el mismo turno debe invalidar el clic.
    await waitForTravel(travel);
    return turn === cancelled && showcaseActive() && el.isConnected;
  }
  return turn === cancelled;
}

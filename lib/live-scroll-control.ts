import { normalizeHangUp } from "./live-hangup.ts";
import { hideScroll, showAct, showScroll, showcaseActive } from "./live-showcase.ts";

/** Desplazamiento de la interfaz autenticada. No accede a otras pestañas ni al escritorio. */
export type ScrollDirection = "up" | "down" | "top" | "bottom" | "left" | "right";
type ScrollRun = { id: number; moving: Set<Element>; cleanup: () => void };
let sequence = 0;
let current: ScrollRun | null = null;

/** Solo una orden completa interrumpe el movimiento. Una frase clínica con «pausa» sigue intacta. */
export function isStopUiOrder(text: string): boolean {
  return /^(?:(?:niza|nisa|nissa|nizza|oye|por favor|porfa) )*(?:detente|para|pausa|alto|yo lo hago|yo sigo|para el scroll|pausa el scroll|deten el scroll|deten el desplazamiento|no (?:hagas nada|sigas|continues|toques nada|hagas nada mas)|espera(?:me)?(?: un (?:momento|segundo|minuto|poco))?|deja todo como esta)(?: (?:por favor|porfa|ahora|niza))?$/.test(normalizeHangUp(text));
}

const reducedMotion = () => typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
export const uiScrollBehavior = (): ScrollBehavior => reducedMotion() ? "instant" : "smooth";
const pageScroller = () => document.scrollingElement ?? document.documentElement;
const scrollable = (el: Element) => {
  const style = getComputedStyle(el);
  const allows = (value: string) => /^(auto|scroll|overlay|hidden)$/.test(value);
  return (el.scrollHeight > el.clientHeight + 2 && (el === pageScroller() || allows(style.overflowY))) ||
    (el.scrollWidth > el.clientWidth + 2 && (el === pageScroller() || allows(style.overflowX)));
};

function freeze(el: Element) {
  el.scrollTo({ top: el.scrollTop, left: el.scrollLeft, behavior: "instant" });
}

/** Interrumpe el movimiento y evita que una operación anterior continúe desplazando. */
export function stopUiActions(): { stopped: boolean } {
  hideScroll();
  const run = current;
  ++sequence;
  if (!run) return { stopped: false };
  current = null;
  run.cleanup();
  for (const el of run.moving) freeze(el);
  return { stopped: true };
}

function begin(): ScrollRun {
  stopUiActions();
  const id = sequence;
  const interrupt = () => { stopUiActions(); };
  const events = ["pointerdown", "touchstart", "wheel", "keydown"] as const;
  for (const event of events) window.addEventListener(event, interrupt, { capture: true, passive: true });
  const run: ScrollRun = {
    id, moving: new Set(),
    cleanup: () => { for (const event of events) window.removeEventListener(event, interrupt, true); },
  };
  current = run;
  return run;
}

function finish(run: ScrollRun) {
  run.cleanup();
  if (current === run) current = null;
}

/** Limita el área visible a la ventana y a los ancestros que recortan contenido. */
export function clipRect(
  rect: { top: number; bottom: number; left: number; right: number },
  clips: Array<{ top: number; bottom: number; left: number; right: number }>,
) {
  return clips.reduce((r, c) => ({
    top: Math.max(r.top, c.top), bottom: Math.min(r.bottom, c.bottom),
    left: Math.max(r.left, c.left), right: Math.min(r.right, c.right),
  }), rect);
}

export function hasVisibleArea(rect: ReturnType<typeof clipRect>): boolean {
  return rect.bottom - rect.top >= 2 && rect.right - rect.left >= 2;
}

function clientRect(el: Element) {
  const r = el.getBoundingClientRect();
  const top = r.top + el.clientTop, left = r.left + el.clientLeft;
  return { top, left, bottom: top + el.clientHeight, right: left + el.clientWidth };
}

function viewport() {
  const visual = window.visualViewport;
  const top = visual?.offsetTop ?? 0, left = visual?.offsetLeft ?? 0;
  return { top, left, bottom: top + (visual?.height ?? window.innerHeight), right: left + (visual?.width ?? window.innerWidth) };
}

function stickyTop(): number {
  let bottom = 0;
  for (const el of document.querySelectorAll<HTMLElement>('header, [data-testid^="ficha-di"]')) {
    const style = getComputedStyle(el);
    if (style.position !== "fixed" && style.position !== "sticky") continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.top <= 120 && r.bottom > 0) bottom = Math.max(bottom, r.bottom);
  }
  return Math.min(bottom, window.innerHeight);
}

export function uiElementInView(el: Element, boundary: Element | null = null): boolean {
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const view = viewport();
  if (!boundary) view.top = Math.max(view.top, stickyTop());
  const clips = [view];
  for (let parent = el.parentElement; parent && parent !== pageScroller(); parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const box = clientRect(parent);
    const clipsY = /^(auto|scroll|overlay|hidden|clip)$/.test(style.overflowY);
    const clipsX = /^(auto|scroll|overlay|hidden|clip)$/.test(style.overflowX);
    if (clipsY || clipsX) clips.push({
      top: clipsY ? box.top : -Infinity, bottom: clipsY ? box.bottom : Infinity,
      left: clipsX ? box.left : -Infinity, right: clipsX ? box.right : Infinity,
    });
    if (parent === boundary) break;
  }
  const clipped = clipRect(r, clips);
  return hasVisibleArea(clipped) && r.top >= clipped.top - 2 &&
    clipped.bottom - clipped.top >= Math.min(r.height, 24) - 2 &&
    clipped.right - clipped.left >= Math.min(r.width, 8) - 2;
}

/** Espera a la posición real. La intervención manual invalida el movimiento en curso. */
async function move(run: ScrollRun, el: Element, position: number, axis: "x" | "y" = "y"): Promise<boolean> {
  if (current !== run || sequence !== run.id) return false;
  const read = () => axis === "x" ? el.scrollLeft : el.scrollTop;
  const before = read();
  const max = Math.max(0, axis === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight);
  const wanted = Math.max(0, Math.min(max, position));
  if (Math.abs(wanted - before) < 1) return false;
  run.moving.add(el);
  showScroll(el, axis, wanted - before);
  el.scrollTo({ ...(axis === "x" ? { left: wanted } : { top: wanted }), behavior: uiScrollBehavior() });
  const deadline = Date.now() + 900;
  let last = before, stable = 0;
  while (current === run && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 25));
    const next = read();
    stable = Math.abs(next - last) < 0.5 ? stable + 1 : 0;
    last = next;
    if (Math.abs(next - wanted) < 1 || (stable >= 4 && Math.abs(next - before) >= 1)) break;
  }
  run.moving.delete(el);
  return current === run && Math.abs(read() - before) >= 1;
}

/** Revela un destino recorriendo sus propios contenedores, desde el interior hacia afuera.
 * Con un diálogo activo nunca desplaza el fondo de la página.
 */
export async function revealUiElement(el: Element, boundary: Element | null = null) {
  if (!el.isConnected || (boundary && !boundary.contains(el))) return { done: false, inView: false, uiIssue:"ui_stale" as const, message: "El elemento ya no pertenece a la vista activa." };
  const run = begin();
  let moved = false;
  try {
    if (!uiElementInView(el, boundary)) {
      const ancestors: Element[] = [];
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (scrollable(parent)) ancestors.push(parent);
        if (parent === boundary || parent === pageScroller()) break;
      }
      if (!boundary && !ancestors.includes(pageScroller())) ancestors.push(pageScroller());
      for (const parent of ancestors) {
        if (current !== run || !el.isConnected) break;
        const rect = el.getBoundingClientRect();
        const box = parent === pageScroller() ? { ...viewport(), top: Math.max(stickyTop(), viewport().top) } : clientRect(parent);
        const delta = (rect.top + rect.bottom - box.top - box.bottom) / 2;
        if (rect.top < box.top || rect.bottom > box.bottom) moved = await move(run, parent, parent.scrollTop + delta) || moved;
        if (current !== run) break;
        const after = el.getBoundingClientRect();
        if (after.left < box.left || after.right > box.right) {
          const horizontal = (after.left + after.right - box.left - box.right) / 2;
          moved = await move(run, parent, parent.scrollLeft + horizontal, "x") || moved;
        }
      }
    }
    const interrupted = current !== run;
    const stale=!el.isConnected||!!boundary&&!boundary.contains(el);
    const inView = !interrupted && !stale && uiElementInView(el, boundary);
    if (inView && showcaseActive() && el instanceof HTMLElement) void showAct(el, "point");
    return {
      done: inView, inView, moved, ...(interrupted ? { cancelled: true } : stale ? {uiIssue:"ui_stale" as const} : {}),
      message: interrupted ? "El desplazamiento se detuvo." : inView ? "El elemento quedó a la vista." : "No pude dejar el elemento a la vista. Revisa la vista activa.",
    };
  } finally { finish(run); }
}

/** «Baja un poco» mueve un tercio de la vista; sin amount, casi una vista completa (como antes). */
export type ScrollAmount = "little" | "page";
export const scrollStep = (size: number, amount?: ScrollAmount) => amount === "little" ? Math.max(80, size * 0.35) : Math.max(120, size * 0.8);

export async function moveUiScroll(el: Element, direction: ScrollDirection, amount?: ScrollAmount) {
  const run = begin();
  try {
    const horizontal = direction === "left" || direction === "right";
    const size = horizontal ? el.clientWidth : el.clientHeight;
    const max = Math.max(0, horizontal ? el.scrollWidth - size : el.scrollHeight - size);
    const step = scrollStep(size, amount);
    const position = direction === "top" ? 0 : direction === "bottom" ? max
      : (horizontal ? el.scrollLeft : el.scrollTop) + (direction === "down" || direction === "right" ? step : -step);
    const moved = await move(run, el, position, horizontal ? "x" : "y");
    const cancelled = current !== run;
    return { done: moved && !cancelled, moved, ...(cancelled ? { cancelled: true } : {}),
      message: cancelled ? "El desplazamiento se detuvo." : moved ? "Moví la pantalla." : "La vista ya está en ese extremo." };
  } finally { finish(run); }
}

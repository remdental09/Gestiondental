// Que el profesional VEA en el computador lo que Niza va haciendo (22-dic-2026, Luis: «la idea es que el dentista vaya
// viendo qué va haciendo Niza en el PC»). Un puntero propio viaja hasta el botón que va a pulsar y cada caja que llena queda
// enmarcada un momento. Solo dibuja en una capa aparte: no toca los elementos de la app, no recibe clics y no cambia datos.
// Apagado por defecto; el panel lo enciende solo en el computador, en modo con pantalla y con la conversación abierta.

export type ShowcaseKind = "click" | "write";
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
let restAt = 0;
let frame = 0;
let cancelled = 0;

const reduced = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** «Detener», el control tomado a mano o el cierre anulan el clic que esperaba al puntero, aunque luego se reanude. */
export function cancelPendingAct(): void { ++cancelled; }
/** Cambia cuando se detiene a Niza: una tarea de varios pasos lo mira entre un paso y el siguiente. */
export const actTurn = (): number => cancelled;

export function setShowcase(on: boolean): void {
  enabled = on;
  if (!on) cancelPendingAct();
  if (on || typeof document === "undefined") return;
  if (frame) cancelAnimationFrame(frame);
  frame = 0; rings = []; target = null;
  layer?.remove(); layer = null; pointer = null;
}

function ensureLayer(): HTMLDivElement {
  if (layer?.isConnected && pointer) return layer;
  layer = document.createElement("div");
  // El prefijo gpt-live marca lo propio de Niza: ni look_at_screen ni la espera de pantalla quieta lo toman por la app.
  layer.setAttribute("data-testid", "gpt-live-showcase");
  layer.setAttribute("aria-hidden", "true");
  layer.className = "niza-showcase";
  pointer = document.createElement("div");
  pointer.className = "niza-pointer";
  pointer.hidden = true;
  layer.appendChild(pointer);
  document.body.appendChild(layer);
  return layer;
}

/** Una ventana que se abrió encima (a menudo por ese mismo clic) tapa el elemento: el recuadro no debe flotar sobre ella. */
function isCovered(el: HTMLElement, r: DOMRect): boolean {
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return Boolean(top) && !el.contains(top) && !top!.contains(el);
}

/** Sigue a los elementos mientras la página se desplaza; se apaga solo. */
function paint() {
  frame = 0;
  if (!layer || !pointer) return;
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
  if (target?.isConnected) {
    const r = target.getBoundingClientRect();
    pointer.style.opacity = isCovered(target, r) ? "0" : "1";
    pointer.style.transform = `translate(${r.left + Math.min(r.width / 2, 120)}px, ${r.top + r.height / 2}px)`;
  }
  if (time > restAt) { pointer.hidden = true; target = null; }
  if (rings.length || target) frame = requestAnimationFrame(paint);
}

/** Muestra dónde actúa Niza; false = se detuvo mientras el puntero viajaba y no se debe pulsar. En un clic espera a que el puntero llegue; al escribir no espera (varias cajas a la vez). */
export async function showAct(el: HTMLElement, kind: ShowcaseKind): Promise<boolean> {
  if (!enabled || typeof document === "undefined" || !el.isConnected) return true;
  const turn = cancelled;
  if (kind === "click") {
    // Lo que va a pulsar tiene que verse: si quedó fuera de la pantalla, primero se trae a la vista.
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight || isCovered(el, r)) el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
  }
  const host = ensureLayer();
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
    pointer!.style.transform = `translate(${window.innerWidth - 60}px, ${window.innerHeight - 60}px)`;
    pointer!.hidden = false;
    void pointer!.offsetWidth;
  }
  target = el;
  restAt = time + REST_MS;
  if (frame) cancelAnimationFrame(frame);
  paint();
  if (kind === "click" && !reduced()) await new Promise(resolve => setTimeout(resolve, SHOWCASE_TRAVEL_MS));
  return turn === cancelled;
}

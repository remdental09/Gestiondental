// Llevar la vista al punto de interés cuando Niza abre algo (13-dic-2026, Luis): abrir la pestaña no basta,
// la pantalla tiene que quedar donde está lo pedido (p. ej. el periodontograma, no los antecedentes de arriba).
// Sirve igual en manos libres (antes de retirar la pantalla del micrófono) y con pantalla. No lee ni cambia datos.
import { patientTabLabel } from "./speakdent-map.ts";
import type { LiveNavigation } from "./live-navigation.ts";
import { scrollSettled } from "./live-settle.ts";

export type PointResult = { inView: boolean; point: string; message: string };

/** Posición de scroll que deja el inicio del punto justo bajo lo que queda fijo arriba (cabecera y franja de la ficha). */
export function scrollTopFor(elementTopInPage: number, stickyBottom: number, margin = 8): number {
  return Math.max(0, Math.round(elementTopInPage - stickyBottom - margin));
}

/** ¿El inicio del punto quedó a la vista: bajo lo fijo y con espacio para ver su contenido? */
export function startsInView(top: number, stickyBottom: number, viewportHeight: number): boolean {
  return top >= stickyBottom - 4 && top <= viewportHeight - 96;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const reduceMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** Borde inferior de lo que se queda fijo arriba (cabecera y franja con el nombre del paciente). */
function stickyBottom(): number {
  let bottom = 0;
  for (const element of document.querySelectorAll<HTMLElement>('header, [data-testid^="ficha-di"]')) {
    const position = getComputedStyle(element).position;
    if (position !== "sticky" && position !== "fixed") continue;
    const rect = element.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > 0 && rect.top < 120) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

/** Panel de la pestaña abierta; espera a que termine de cargar (las pestañas pesadas cargan perezosas). */
async function activePanel(timeoutMs: number): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const panel = document.querySelector<HTMLElement>('[data-slot="tabs-content"][data-state="active"]');
    if (panel && panel.getBoundingClientRect().height > 40 && !panel.querySelector('[role="status"]')) return panel;
    if (Date.now() >= deadline) return panel;
    await wait(100);
  }
}

/**
 * ¿Ya se ve parte de la pestaña abierta (aunque no su inicio)? Al «mostrar lo que estás viendo» no se mueve la vista:
 * puede estar justo en la evolución o el punto que se comentaba.
 */
export function activePanelVisible(): boolean {
  if (typeof document === "undefined") return false;
  const panel = document.querySelector<HTMLElement>('[data-slot="tabs-content"][data-state="active"]');
  if (!panel) return false;
  const rect = panel.getBoundingClientRect();
  return rect.height > 40 && rect.bottom > stickyBottom() + 40 && rect.top < window.innerHeight - 96;
}

function highlight(element: HTMLElement) {
  element.classList.add("niza-point");
  window.setTimeout(() => element.classList.remove("niza-point"), 2200);
}

/**
 * Deja a la vista lo que se abrió. Pestañas de la ficha: baja hasta el inicio de su contenido y lo resalta un momento.
 * Secciones y agenda: sube al inicio. Piezas, evoluciones concretas e imágenes ya se enfocan solas (se comprueba que se vean).
 */
export async function bringPointIntoView(target: LiveNavigation): Promise<PointResult | null> {
  if (typeof document === "undefined") return null;
  if (target.kind === "received_file") return null;
  if (target.kind !== "patient") {
    window.scrollTo({ top: 0, behavior: "auto" });
    return { inView: true, point: "inicio de la pantalla", message: "La pantalla quedó al inicio." };
  }
  if (target.imageId !== undefined) return null;
  const label = patientTabLabel(target.tab);
  const panel = await activePanel(3000);
  if (!panel) return { inView: false, point: label, message: `No logré ubicar «${label}» en la pantalla; usa scroll_screen o look_at_screen.` };
  const ownScroll = target.tooth !== undefined || target.expandAll === true || (target.evolutionIds?.length ?? 0) > 0;
  if (!ownScroll) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const sticky = stickyBottom();
      const top = panel.getBoundingClientRect().top;
      if (startsInView(top, sticky, window.innerHeight)) break;
      window.scrollTo({ top: window.scrollY + top - sticky - 8, behavior: reduceMotion() ? "auto" : "smooth" });
      // Se sigue en cuanto el desplazamiento suave termina (antes: 450 ms y 250 ms fijos).
      await scrollSettled(window, attempt === 0 ? 700 : 450);
    }
  } else await wait(500);
  const rect = panel.getBoundingClientRect();
  const inView = ownScroll ? rect.top < window.innerHeight - 96 && rect.bottom > stickyBottom() + 40 : startsInView(rect.top, stickyBottom(), window.innerHeight);
  if (inView) { highlight(panel); try { panel.focus({ preventScroll: true }); } catch { /* sin foco */ } }
  return {
    inView, point: label,
    message: inView ? `«${label}» quedó a la vista desde su inicio.` : `«${label}» está abierta pero no quedó a la vista; usa scroll_screen hasta dejarla visible.`,
  };
}

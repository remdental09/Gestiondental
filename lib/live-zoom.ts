// Zoom de toda la pantalla por voz o con botones (13-dic-2026, Luis: leer mejor recetas, letras y evoluciones).
// Es un zoom de la página (como acercar con los dedos, pero sin tocar el del navegador): no cambia datos ni configuración
// y se reinicia solo al recargar o abrir la app.

export const ZOOM_STEPS = [100, 125, 150, 175, 200, 250] as const;
export const ZOOM_MIN = ZOOM_STEPS[0];
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1];
/** Evento con el porcentaje vigente, para que los botones y el rótulo sigan los cambios hechos por voz. */
export const ZOOM_EVENT = "gd-zoom";

export const LIVE_ZOOM_INSTRUCTION = "Zoom: si el profesional pide agrandar, acercar, «no veo bien» o «más grande», usa zoom_screen con action in (sube un paso: 100, 125, 150, 175, 200, 250 por ciento); out para alejar; reset para «tamaño normal»; set con percent para un tamaño dicho («ponlo al 150»). Es un zoom de toda la pantalla y mantiene a la vista lo que leía. Dile en una frase el tamaño que quedó y que puede decir «tamaño normal» para volver; si devuelve atEdge, ya está en el límite. No lo uses si no lo pide. Si hay una radiografía o imagen abierta en el visor, zoom_screen también la agranda o achica junto con la pantalla; para solo la imagen o para centrarla usa adjust_image.";

export type ZoomChange = { percent: number; atEdge?: "min" | "max" } | { error: string };

/** Siguiente tamaño entre `steps` según la orden. `set` acepta cualquier entero dentro del rango (se ajusta al límite). */
export function stepZoom(steps: readonly number[], current: number, action: unknown, percent?: unknown): ZoomChange {
  const min = steps[0], max = steps[steps.length - 1];
  const now = Number.isFinite(current) ? current : min;
  if (action === "reset") return { percent: min };
  if (action === "in") {
    const next = steps.find(step => step > now + 0.5);
    return next === undefined ? { percent: max, atEdge: "max" } : { percent: next };
  }
  if (action === "out") {
    const previous = [...steps].reverse().find(step => step < now - 0.5);
    return previous === undefined ? { percent: min, atEdge: "min" } : { percent: previous };
  }
  if (action === "set") {
    const wanted = typeof percent === "string" ? Number(percent.replace("%", "")) : percent;
    if (typeof wanted !== "number" || !Number.isFinite(wanted)) return { error: `Indica el tamaño en porcentaje, entre ${min} y ${max}.` };
    const rounded = Math.round(wanted);
    if (rounded > max) return { percent: max, atEdge: "max" };
    if (rounded < min) return { percent: min, atEdge: "min" };
    return { percent: rounded };
  }
  return { error: "Indica action: in, out, reset o set." };
}

/** Siguiente tamaño de la pantalla según la orden. */
export const nextZoom = (current: number, action: unknown, percent?: unknown): ZoomChange => stepZoom(ZOOM_STEPS, current, action, percent);

export function zoomMessage(change: { percent: number; atEdge?: "min" | "max" }): string {
  if (change.percent === ZOOM_MIN) return change.atEdge === "min" ? "Ya está en tamaño normal." : "Tamaño normal.";
  const base = change.atEdge === "max" ? `Ya está en el máximo, ${change.percent} por ciento.` : `Pantalla al ${change.percent} por ciento.`;
  return base + " Dile «tamaño normal» para volver.";
}

export function currentZoom(): number {
  if (typeof document === "undefined") return ZOOM_MIN;
  const value = Number.parseFloat(document.documentElement.style.zoom || "1");
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : ZOOM_MIN;
}

/** Aplica el zoom a toda la página y deja centrado lo que se estaba leyendo. */
export function applyZoom(percent: number) {
  if (typeof document === "undefined") return;
  const anchor = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
  document.documentElement.style.zoom = percent === ZOOM_MIN ? "" : String(percent / 100);
  window.dispatchEvent(new CustomEvent(ZOOM_EVENT, { detail: percent }));
  if (anchor && anchor !== document.body && anchor !== document.documentElement) requestAnimationFrame(() => anchor.scrollIntoView({ block: "center", inline: "nearest" }));
}

/** Cambia el zoom con la misma regla para voz y botones. */
export function changeZoom(action: unknown, percent?: unknown): { done: boolean; percent: number; atEdge?: "min" | "max"; message: string } {
  const change = nextZoom(currentZoom(), action, percent);
  if ("error" in change) return { done: false, percent: currentZoom(), message: change.error };
  applyZoom(change.percent);
  return { done: true, percent: change.percent, ...(change.atEdge ? { atEdge: change.atEdge } : {}), message: zoomMessage(change) };
}

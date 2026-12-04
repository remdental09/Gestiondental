/**
 * Android: el botón o gesto «atrás» debe cerrar la ventana abierta, no cambiar la pantalla de abajo.
 *
 * Se usa CloseWatcher (la API del navegador para esto): mientras hay una ventana a la vista se registra un observador y,
 * al tocar «atrás», se envía «Escape» a la ventana, así cada una conserva sus reglas (confirmar antes de perder lo
 * escrito, no cerrar mientras guarda). No toca el historial. Sin CloseWatcher, todo queda como antes.
 *
 * Si en la ventana se escribió algo, antes pregunta (`data-back="confirma"`: la ventana ya pregunta sola).
 * `data-back="retener"` (mientras graba, con o sin ventana): «atrás» no hace nada. `data-back="ignorar"` (pasos obligatorios):
 * «atrás» navega como siempre.
 */
export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export const BACK_TARGETS = [
  '[data-slot="dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="alert-dialog-content"]',
  '[aria-modal="true"]',
  '[data-back="cerrar"]',
  '[data-back="confirma"]',
].join(",");

/** Además de las ventanas, una grabación en la página (sin ventana) también detiene «atrás». */
export const BACK_WATCHED = `${BACK_TARGETS},[data-back="retener"]`;

export type Watcher = { onclose: (() => void) | null; destroy: () => void };
export type BackTarget = { getAttribute: (name: string) => string | null; getClientRects: () => { length: number }; querySelector?: (selector: string) => unknown };

/** Hay una grabación en curso en la ventana: «atrás» no debe cerrarla. */
export const isHeld = (target: BackTarget) => target.getAttribute("data-back") === "retener" || Boolean(target.querySelector?.('[data-back="retener"]'));

/** La ventana de encima que «atrás» debe atender (la última en el documento), o null. */
export function topTarget<T extends BackTarget>(found: ArrayLike<T>): T | null {
  for (let i = found.length - 1; i >= 0; i--) {
    const element = found[i];
    if (element.getAttribute("data-state") === "closed" || !element.getClientRects().length) continue;
    return element.getAttribute("data-back") === "ignorar" ? null : element;
  }
  return null;
}

/**
 * Para ventanas con su propio «Escape»: ¿esa tecla ya es de otra capa? Sí, si alguien la atendió o hay una ventana encima.
 */
export function escapeTaken(event: { defaultPrevented: boolean }, own: unknown): boolean {
  if (event.defaultPrevented) return true;
  if (!own || typeof document === "undefined") return false;
  const top = topTarget(document.querySelectorAll<HTMLElement>(BACK_TARGETS));
  return top !== null && top !== own;
}

export function createBackController(env: { top: () => BackTarget | null; watcher: () => Watcher; escape: () => void; later: (run: () => void) => void; mayLose?: (target: BackTarget) => boolean }) {
  let current: Watcher | null = null;
  const sync = () => {
    const open = env.top() !== null;
    if (open && !current) {
      const watcher = env.watcher();
      watcher.onclose = () => {
        current = null; // el navegador ya lo desactivó
        const target = env.top();
        if (target && !isHeld(target) && (env.mayLose?.(target) ?? true)) env.escape();
        // Si la ventana sigue ahí (confirmación cancelada, grabando, o había otra debajo), se vuelve a observar.
        env.later(sync);
      };
      current = watcher;
    } else if (!open && current) {
      current.destroy();
      current = null;
    }
  };
  const stop = () => { current?.destroy(); current = null; };
  return { sync, stop };
}

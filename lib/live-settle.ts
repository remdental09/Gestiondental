// Esperar a que la pantalla se asiente sin esperas fijas (16-dic-2026, Luis: «¿el sistema para mover el mouse y navegar es acelerable?»).
// Antes cada clic de Niza sumaba pausas fijas (150 ms + 120 ms por vuelta + 300 ms del panel) aunque la pantalla ya estuviera quieta.
// Ahora se escucha la página: en cuanto deja de cambiar se sigue; si sigue cambiando (datos que llegan, una ventana que abre o
// cierra, un indicador girando) se espera lo que haga falta, con tope. No decide nada ni toca datos: solo mide cuándo seguir.

/** Silencio que cuenta como «pantalla quieta»: sin cambios en el DOM durante este tiempo. */
export const QUIET_MS = 140;
/** Tope de espera para que la pantalla se asiente (antes: 150 + 10 × 120 = 1.350 ms). */
export const SETTLE_MAX_MS = 1500;
/** Mínimo desde la acción: da tiempo a que React pinte lo que llega justo después del clic. */
export const SETTLE_MIN_MS = 220;

/** El propio panel de Niza (medidor de voz, transcripción) cambia todo el tiempo: no cuenta como «la pantalla cambió». */
const OWN = '[data-testid^="gpt-live"]';
const ownNode = (node: Node) => {
  const element = (typeof (node as Element).closest === "function" ? node : node.parentElement) as Element | null;
  return !!element?.closest(OWN);
};

/** Vida máxima de una vigilancia que nadie cerró. */
const WATCH_LIFETIME_MS = 10_000;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Avisos de carga de la app: «Cargando…», «Buscando la ficha…», «Revisando…». */
export const LOADING_TEXT = /^(cargando|buscando|revisando)\b/i;

/** Lo que todavía se está moviendo: ventanas o menús cerrándose, ruedas y avisos de «cargando» a la vista. */
export function screenBusy(root: ParentNode = document): boolean {
  if (root.querySelector('[data-state="closed"]:is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])')) return true;
  if (root.querySelector('[aria-busy="true"]')) return true;
  for (const spinner of Array.from(root.querySelectorAll<HTMLElement>(".animate-spin")).slice(0, 20)) {
    if (spinner.closest(OWN)) continue;
    if (spinner.getClientRects().length) return true;
  }
  // Los «Cargando odontograma…» de las pestañas (Suspense) son role="status" sin aria-busy ni rueda (Codex, PR 976).
  for (const status of Array.from(root.querySelectorAll<HTMLElement>('[role="status"]')).slice(0, 60)) {
    if (status.closest(OWN) || !status.getClientRects().length) continue;
    if (LOADING_TEXT.test((status.textContent ?? "").trim())) return true;
  }
  return false;
}

export type ScreenWatch = {
  /** Espera a que la pantalla lleve quietMs sin cambios (y sin nada «cargando»), contando desde que empezó la vigilancia. */
  quiet(options?: { quietMs?: number; minMs?: number; maxMs?: number; busy?: () => boolean }): Promise<{ waitedMs: number; settled: boolean }>;
  stop(): void;
};

/**
 * Empieza a vigilar la pantalla ANTES de actuar: así, si la pantalla ya estaba quieta durante la ventana de aviso
 * (settleAlertDialog), no se espera de nuevo.
 */
export function watchScreen(root: Node | null = typeof document !== "undefined" ? document.body : null): ScreenWatch {
  const started = now();
  let lastChange = started;
  let observer: MutationObserver | null = null;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  if (root && typeof MutationObserver === "function") {
    observer = new MutationObserver(records => { if (records.some(record => !ownNode(record.target))) lastChange = now(); });
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    // Si una acción termina antes (pregunta por voz, opción inexistente), la vigilancia no queda colgada.
    lifetime = setTimeout(() => { observer?.disconnect(); observer = null; }, WATCH_LIFETIME_MS);
    (lifetime as { unref?: () => void }).unref?.();
  }
  return {
    async quiet(options = {}) {
      const quietMs = options.quietMs ?? QUIET_MS;
      const minMs = options.minMs ?? SETTLE_MIN_MS;
      const maxMs = options.maxMs ?? SETTLE_MAX_MS;
      const busy = options.busy ?? (() => typeof document !== "undefined" && screenBusy());
      // Sin MutationObserver (pruebas sin navegador) no hay cómo saber: se espera el mínimo y se sigue.
      if (!observer) { const rest = minMs - (now() - started); if (rest > 0) await wait(rest); return { waitedMs: Math.round(now() - started), settled: false }; }
      for (;;) {
        const t = now();
        const elapsed = t - started;
        const silent = t - lastChange;
        if (elapsed >= minMs && silent >= quietMs && !busy()) return { waitedMs: Math.round(elapsed), settled: true };
        if (elapsed >= maxMs) return { waitedMs: Math.round(elapsed), settled: false };
        const until = Math.max(minMs - elapsed, quietMs - silent, 30);
        await wait(Math.min(until, maxMs - elapsed, 120));
      }
    },
    stop() { clearTimeout(lifetime); observer?.disconnect(); observer = null; },
  };
}

/** Atajo: vigilar desde ahora y esperar a que la pantalla se asiente. */
export async function settleScreen(options: { quietMs?: number; minMs?: number; maxMs?: number; ready?: () => boolean } = {}): Promise<{ waitedMs: number; settled: boolean }> {
  const watch = watchScreen();
  // Un DOM que dejó de cambiar no prueba por sí solo que React haya
  // publicado la ficha. Compartir límite y observador entre ambas señales.
  const { ready, ...timing } = options;
  try {
    return await watch.quiet({ ...timing, busy: () => (ready && !ready()) || (typeof document !== "undefined" && screenBusy()) });
  } finally { watch.stop(); }
}

/** Espera a que un desplazamiento suave termine (la posición deja de moverse), en vez de una pausa fija. */
export async function scrollSettled(element: Element | Window | null = typeof window !== "undefined" ? window : null, maxMs = 700): Promise<void> {
  if (!element) return;
  const position = () => "scrollY" in element ? (element as Window).scrollY : (element as Element).scrollTop;
  const started = now();
  let last = position(), still = 0;
  // Un fotograma para que el desplazamiento empiece antes de medir.
  await wait(32);
  while (now() - started < maxMs) {
    const current = position();
    still = Math.abs(current - last) < 0.5 ? still + 1 : 0;
    last = current;
    if (still >= 3) return;
    await wait(30);
  }
}

/**
 * Control humano de la pantalla, como en Skydive de OpenAI (20-dic-2026, auditoría de escritorio): lo que haga el
 * profesional con sus propias manos manda sobre lo que Niza esté haciendo.
 *
 * - Esc dos veces seguidas (dentro de un segundo) detiene a Niza.
 * - Un clic, la rueda o una tecla del profesional MIENTRAS Niza actúa la pausan (el movimiento suelto del mouse no:
 *   sería ruido). Niza no retoma hasta que él dé una orden nueva.
 * - El botón «Detener» hace lo mismo con un toque.
 * Solo cuentan eventos reales (isTrusted): los clics y teclas que genera Niza al operar la pantalla no se pausan a sí mismos.
 * Lo que se pausa es la cola de Niza (lib/live-stop-ledger.ts); lo que ya llegó al servidor no se deshace.
 */
export const DOUBLE_ESCAPE_MS = 1000;
export const HUMAN_STOP_NOTICE = "Niza se detuvo porque tomaste el control. Dale una orden nueva para seguir.";
export const BUTTON_STOP_NOTICE = "Niza se detuvo. Lo preparado quedó tal cual; dale una orden nueva para seguir.";

type Piece = { type: string; key?: string; isTrusted?: boolean; repeat?: boolean; target?: unknown };

/** Esc dos veces seguidas. Guarda solo la hora de la última pulsación. */
export class DoubleEscape {
  private last = 0;
  press(now: number): boolean {
    const twice = this.last > 0 && now - this.last <= DOUBLE_ESCAPE_MS;
    this.last = twice ? 0 : now;
    return twice;
  }
  reset(): void { this.last = 0; }
}

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock", "AltGraph", "Fn", "Dead", "Unidentified"]);

/**
 * ¿Este evento del profesional debe pausar a Niza? `working`: Niza está actuando ahora. `inOwnPanel`: el evento ocurrió
 * dentro del panel de Niza (su chat, su micrófono): ahí escribir o tocar es hablarle, no quitarle el control.
 */
export function humanTakesOver(event: Piece, working: boolean, inOwnPanel: boolean): boolean {
  if (!working || inOwnPanel || event.isTrusted !== true) return false;
  if (event.type === "pointerdown" || event.type === "wheel") return true;
  if (event.type === "keydown") return !event.repeat && event.key !== "Escape" && !!event.key && !MODIFIERS.has(event.key);
  return false;
}

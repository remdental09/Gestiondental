/**
 * Orden nueva tras «detente» o tras tomar el control con el mouse o el teclado (21-dic-2026, captura de Luis: Niza quedó
 * diciendo «Dale una orden nueva para seguir» y rechazó tres veces abrir el presupuesto).
 *
 * La pausa solo se levantaba con la transcripción FINAL de la frase o con el aviso de fin de voz. GPT-Live puede entregar
 * la frase solo por trozos (deltas), sin ninguno de los dos: la orden nueva nunca contaba y Niza seguía detenida hasta
 * cerrar la conversación. Aquí se arma la frase con los trozos: cuenta como nueva si empezó después de la pausa y no es
 * la continuación de lo que se venía diciendo.
 */
import { isStopUiOrder } from "./live-scroll-control.ts";

/** Silencio entre trozos que separa una frase de la siguiente (el mismo de lib/live-hangup.ts). */
export const NEW_ORDER_GAP_MS = 1500;
/** Sin trozos nuevos por este tiempo, la frase se da por terminada. */
export const ORDER_SETTLE_MS = 900;

export class OrderAfterStop {
  private lastAt = Number.NEGATIVE_INFINITY;
  private stopped = false;
  private fresh = false;
  private text = "";

  /** Niza quedó detenida: lo dicho hasta aquí ya no reanuda. */
  stop(): void { this.stopped = true; this.fresh = false; this.text = ""; }
  resume(): void { this.stopped = false; this.fresh = false; this.text = ""; }

  /** Trozo de la voz del profesional. Se llama siempre, también sin pausa, para saber cuándo habló por última vez. */
  heard(delta: string, now: number): void {
    if (!/[\p{L}\p{N}]/u.test(delta)) { if (this.fresh) this.text += delta; return; }
    const newPhrase = now - this.lastAt > NEW_ORDER_GAP_MS;
    this.lastAt = now;
    if (!this.stopped) return;
    if (newPhrase) { this.fresh = true; this.text = ""; }
    if (this.fresh) this.text = (this.text + delta).slice(-600);
  }

  /** ¿Ya hay una orden nueva (que no es otro «detente»)? */
  ready(): boolean { return this.stopped && this.fresh && !!this.text.trim() && !isStopUiOrder(this.text); }
}

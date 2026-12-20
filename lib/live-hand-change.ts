import { describeScreen, type LiveScreen } from "./live-screen.ts";

/**
 * Niza se entera de lo que el profesional cambia a mano (20-dic-2026, auditoría de escritorio: Skydive ve la pantalla en
 * video continuo; Niza solo veía lo que ella misma pedía mirar y podía seguir actuando sobre una ficha o pestaña que él
 * ya había dejado atrás).
 *
 * Si la sección, la pestaña o la ficha cambian SIN que Niza esté operando (ninguna función en curso y pasado un rato desde
 * la última), el cambio es del profesional. El aviso viaja en el siguiente resultado de cualquier función
 * (`handChange`), una sola vez: no abre mensajes ni respuestas nuevas, así que no interrumpe lo que Niza esté diciendo.
 * Lo que Niza misma navega se adopta en silencio. Solo se guardan los nombres de las pantallas, nunca datos clínicos.
 */
export const HAND_QUIET_MS = 2500;

export type HandContext = { open: boolean; working: boolean; sinceToolMs: number };

const keyOf = (screen: LiveScreen | undefined) => screen?.section ? [screen.section, screen.tab ?? "", screen.patientId ?? ""].join("|") : "";

export class HandChangeWatch {
  private key: string | null = null;
  private label = "";
  private pending: { from: string; to: string; fromKey: string; toKey: string } | null = null;

  observe(screen: LiveScreen | undefined, context: HandContext): void {
    const key = keyOf(screen);
    if (!key) return;
    const label = describeScreen(screen, true);
    if (this.key === null) { this.key = key; this.label = label; return; }
    if (key === this.key) { this.label = label; return; }
    const byHand = context.open && !context.working && context.sinceToolMs > HAND_QUIET_MS;
    if (byHand) this.pending = { from: this.pending?.from ?? this.label, to: label, fromKey: this.pending?.fromKey ?? this.key, toKey: key };
    else this.pending = null; // Niza navegó (o aún opera): lo que había pendiente ya no describe la pantalla.
    this.key = key; this.label = label;
  }

  /** Aviso para el siguiente resultado, una sola vez. */
  take(): string | undefined {
    const change = this.pending;
    this.pending = null;
    // Volver al punto de partida no es un cambio; se compara por identidad (sección, pestaña y ficha), no por el texto mostrado.
    if (!change || change.fromKey === change.toKey) return undefined;
    return `El profesional cambió la pantalla a mano: de «${change.from}» a «${change.to}». Lo que sabías de la pantalla anterior puede ya no valer: mira antes de actuar y no sobrescribas lo que él hizo.`;
  }

  /** Al cerrar la sesión: borra el aviso pendiente pero conserva la pantalla de referencia. */
  clearPending(): void { this.pending = null; }
}

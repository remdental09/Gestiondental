// Niza por el parlante del teléfono, sin cancelación de eco (13-dic-2026, Luis/Alejandro, Android).
// Para que los botones físicos muevan la voz de Niza hay que abrir el micrófono sin cancelación de eco (así Chrome
// no pone el teléfono en «modo llamada»). Sin ella, el micrófono oiría a Niza por el parlante y se cortaría sola.
// Solución: mientras Niza habla, el micrófono se silencia (media dúplex) y se reabre apenas termina, con un
// pequeño margen para que no capte la cola de su voz. Contrapartida: no se le puede hablar encima.

export const HALF_DUPLEX_HOLD_MS = 450;
/** Seguro: si por algún motivo «habla» no termina, el micrófono se reabre igual. */
export const HALF_DUPLEX_MAX_MUTE_MS = 45_000;

export type HalfDuplex = {
  /** El medidor de la voz de Niza avisa si está sonando. */
  update: (speaking: boolean, now?: number) => void;
  /** Vuelve a abrir el micrófono y deja de vigilar (colgar, o pista nueva: se aplica el estado actual con `apply`). */
  stop: () => void;
  apply: () => void;
  muted: () => boolean;
};

export function createHalfDuplex(setMic: (enabled: boolean) => void, now: () => number = Date.now): HalfDuplex {
  let muted = false, heardAt = 0, mutedAt = 0, stopped = false;
  const set = (value: boolean, at: number) => { if (muted === value) return; muted = value; if (value) mutedAt = at; setMic(!value); };
  return {
    update(speaking, at = now()) {
      if (stopped) return;
      if (speaking) heardAt = at;
      if (!muted && speaking) set(true, at);
      else if (muted && (at - mutedAt > HALF_DUPLEX_MAX_MUTE_MS || (!speaking && at - heardAt >= HALF_DUPLEX_HOLD_MS))) set(false, at);
    },
    apply() { if (!stopped) setMic(!muted); },
    stop() { stopped = true; if (muted) { muted = false; setMic(true); } },
    muted: () => muted,
  };
}

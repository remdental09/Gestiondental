/**
 * Turno de voz del profesional. Un ruido (o el eco de Niza) abre `speech_started` sin palabras: no debe borrar la
 * orden ya transcrita ni cambiar de turno, porque la herramienta que Niza llama espera ESA orden. El turno nuevo
 * empieza solo cuando llegan palabras de verdad.
 */
export type TurnState = { turn: number; final: boolean; text: string; fresh: boolean };

/** Solo lectura. No finaliza el turno ni autoriza guardar, descartar, imprimir o enviar. */
export function settledDraftView(text: string, endedAt: number, lastInput: number, now: number): boolean {
  if (!endedAt || !lastInput || now - Math.max(endedAt, lastInput) < 1200 || now - endedAt > 10000) return false;
  const phrase = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[.,!¡]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:niza )?(?:por favor )?(?:muestrame|muestra|ensename|quiero ver|abre) (?:el |mi |este )?(?:borrador(?: del presupuesto)?|presupuesto)(?: en pantalla)?(?: por favor)?$/.test(phrase);
}

const hasWords = (value: string) => /[\p{L}\p{N}]/u.test(value);
/** Palabras que llegan tras una frase ya final (o con voz nueva sin resolver) son una orden nueva, no la continuación de la anterior. */
const begin = (s: TurnState): TurnState => s.fresh || s.final ? { turn: s.turn + 1, final: false, text: "", fresh: false } : s;

export function onSpeechStarted(s: TurnState): TurnState { return { ...s, fresh: true }; }

/** La voz nueva no trajo palabras a tiempo (ruido o eco sin transcripción): la orden vigente vuelve a valer. */
export function onNoise(s: TurnState): TurnState { return s.fresh ? { ...s, fresh: false } : s; }

export function onDelta(s: TurnState, delta: string): TurnState {
  if ((s.fresh || s.final) && !hasWords(delta)) return s;
  const base = begin(s);
  return { ...base, text: (base.text + delta).slice(-600) };
}

/** `done` marca la frase completa; si el turno no traía palabras (ruido), se ignora y la orden anterior sigue vigente. */
export function onDone(s: TurnState, said: string): TurnState {
  // Un final sin palabras (ruido) nunca borra la orden vigente ni abre turno.
  if (!hasWords(said)) return s.fresh ? { ...s, fresh: false } : { ...s, final: true };
  if (!s.fresh && s.final && said.trim() && said.slice(-600) === s.text) return s; // el mismo final repetido
  const base = begin(s);
  return { ...base, final: true, text: said.trim() ? said.slice(-600) : base.text };
}

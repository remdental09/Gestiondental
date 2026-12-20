/**
 * Turno de voz del profesional. Un ruido (o el eco de Niza) abre `speech_started` sin palabras: no debe borrar la
 * orden ya transcrita ni cambiar de turno, porque la herramienta que Niza llama espera ESA orden. El turno nuevo
 * empieza solo cuando llegan palabras de verdad.
 */
export type TurnState = { turn: number; final: boolean; text: string; fresh: boolean };

const hasWords = (value: string) => /[\p{L}\p{N}]/u.test(value);
const begin = (s: TurnState): TurnState => s.fresh ? { turn: s.turn + 1, final: false, text: "", fresh: false } : s;

export function onSpeechStarted(s: TurnState): TurnState { return { ...s, fresh: true }; }

export function onDelta(s: TurnState, delta: string): TurnState {
  if (s.fresh && !hasWords(delta)) return s;
  const base = begin(s);
  return { ...base, text: (base.text + delta).slice(-600) };
}

/** `done` marca la frase completa; si el turno no traía palabras (ruido), se ignora y la orden anterior sigue vigente. */
export function onDone(s: TurnState, said: string): TurnState {
  if (s.fresh && !hasWords(said)) return { ...s, fresh: false };
  const base = begin(s);
  return { ...base, final: true, text: said.trim() ? said.slice(-600) : base.text };
}

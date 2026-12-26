import { fold } from "./dictation/spoken.ts";

/**
 * Hora de una atención dictada a Niza («la atendí hace tres días a las diez»). La evolución solo tiene campo para el día,
 * así que la hora dicha queda escrita al comienzo del texto (Luis, 26-dic-2026).
 */
export function validAttentionTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export const attentionTimeLine = (time: string) => `Atención realizada a las ${time}.`;

/** Agrega la hora una sola vez. Un texto vacío queda vacío: la hora sola no es una evolución. */
export function withAttentionTime(body: string, time: string): string {
  if (!body.trim() || !validAttentionTime(time)) return body;
  const line = attentionTimeLine(time);
  return fold(body).includes(fold(line)) ? body : `${line}\n\n${body}`;
}

/** Tramo de una cita («Desde – Hasta») en horas HH:MM del mismo día. */
const clock = (value: string): number | null => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** Hora de término: `from` más `minutes`, sin pasar de las 23:59. */
export function endOf(from: string, minutes: number): string {
  const start = clock(from);
  if (start === null) return "";
  const end = Math.min(23 * 60 + 59, start + minutes);
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

/** Duración del tramo; `null` si falta una hora o «Hasta» no es posterior a «Desde». */
export function tramoMinutes(from: string, to: string): number | null {
  const start = clock(from), end = clock(to);
  return start !== null && end !== null && end > start ? end - start : null;
}

/** Al mover «Desde», «Hasta» se corre igual para conservar la duración. */
export function moveStart(from: string, to: string, next: string): string {
  const minutes = tramoMinutes(from, to);
  return minutes && clock(next) !== null ? endOf(next, minutes) : to;
}

export function tramoLabel(from: string, to: string): string {
  const total = tramoMinutes(from, to);
  if (!total) return "«Hasta» debe ser después de «Desde».";
  const hours = Math.floor(total / 60), rest = total % 60;
  return `De ${from} a ${to} (${[hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ")})`;
}

/** Duración que acepta el servidor al editar; cualquier otra cosa conserva la que había. */
export const validMinutes = (value: unknown): number | undefined => {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 5 && minutes <= 720 ? minutes : undefined;
};

/** Solo se manda la duración si cambió respecto de `before`; si no, la cita conserva la que tenía. */
export function changedMinutes(before: number | null, from: string, to: string): { minutes?: number } {
  const minutes = tramoMinutes(from, to);
  return minutes && minutes !== before ? { minutes } : {};
}

/** Carga de la agenda alrededor de una franja (14-dic-2026, pedido de Luis): al agendar o mover, Niza avisa
 * cuántos pacientes hay antes y después de esa hora, el mismo día y dentro de la misma franja (mañana o tarde).
 * No bloquea nada: es solo un aviso para que el profesional decida. Solo cuenta citas activas.
 */
export type LoadRow = { key?: string; start: string; minutes: number; status: string };
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const active = (row: LoadRow) => row.status !== "cancelada" && row.status !== "reagendada";

export type DayLoad = {
  franja: "mañana" | "tarde";
  sameDay: { before: number; after: number };
  inFranja: { before: number; after: number };
  overlapping: number;
  previousEndsAt: string | null;
  nextStartsAt: string | null;
  summary: string;
};

export function dayLoad(rows: LoadRow[], slot: { time: string; minutes: number; excludeKey?: string }): DayLoad {
  const start = minutesOf(slot.time), end = start + slot.minutes;
  const others = rows.filter(row => active(row) && (slot.excludeKey === undefined || row.key !== slot.excludeKey));
  const franja = start < 13 * 60 ? "mañana" as const : "tarde" as const;
  const inSame = (row: LoadRow) => (minutesOf(row.start) < 13 * 60) === (franja === "mañana");
  const before = others.filter(row => minutesOf(row.start) + row.minutes <= start);
  const after = others.filter(row => minutesOf(row.start) >= end);
  const overlapping = others.length - before.length - after.length;
  const clock = (value: number) => String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
  const previous = before.length ? Math.max(...before.map(row => minutesOf(row.start) + row.minutes)) : null;
  const next = after.length ? Math.min(...after.map(row => minutesOf(row.start))) : null;
  const plural = (n: number) => n === 1 ? "1 paciente" : `${n} pacientes`;
  const load: DayLoad = {
    franja, sameDay: { before: before.length, after: after.length },
    inFranja: { before: before.filter(inSame).length, after: after.filter(inSame).length },
    overlapping, previousEndsAt: previous === null ? null : clock(previous), nextStartsAt: next === null ? null : clock(next), summary: "",
  };
  load.summary = `En la ${franja}: ${plural(load.inFranja.before)} antes y ${plural(load.inFranja.after)} después de las ${slot.time}`
    + ` (en todo el día: ${load.sameDay.before} antes y ${load.sameDay.after} después).`
    + (overlapping ? ` Atención: ${plural(overlapping)} se cruzan con esa hora.` : "");
  return load;
}

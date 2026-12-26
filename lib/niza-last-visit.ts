import { chileDayTime } from "./calendar-two-way.ts";

export type VisitRow = {
  patientId: number; day: string | null; time: string | null; instant: string | null;
  status: string | null; cancelled: number | null; appId: number | null; calendarId: number | null;
};

// Solo filas enlazadas a la ficha. Sirve para fechar la evolución, no para acreditar la asistencia: si el dentista está
// evolucionando, el paciente vino (Luis, 23-dic-2026: «el dentista solo quiere evolucionar»). Por eso nunca devuelve preguntas.
export function lastVisit(rows: VisitRow[], patientId: number, declined: Set<number>, now: string): { clinicalDate?: string; time?: string } {
  const clock = chileDayTime(now);
  if (!clock) throw Error("Hora inválida");
  const [last] = rows.flatMap(row => {
    if (row.patientId !== patientId || row.cancelled ||
        ["cancelada","reagendada","inasistida"].includes(row.status ?? "") ||
        (row.appId && declined.has(-row.appId)) || (row.calendarId && declined.has(row.calendarId))) return [];
    const at = row.instant ? chileDayTime(row.instant) : row;
    if (!at?.day || !at.time || !/^\d{4}-\d\d-\d\d$/.test(at.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at.time)) return [];
    if (at.day > clock.day || (at.day === clock.day && at.time > clock.time)) return [];
    return [{ day: at.day, time: at.time }];
  }).sort((a,b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
  return last ? { clinicalDate: last.day, time: last.time } : {};
}

export function asksLastVisit(text: string) {
  return /\bultim[ao]\s+(cita|atencion|control|consulta|visita|sesion)\b/.test(
    text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase());
}

export type VisitResult = { patientId?: number; clinicalDate?: string; evolutionIds?: number[] };

const dayMonth = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", timeZone: "UTC" });
/** «21 de diciembre», y «a las 10:00» si dictó la hora (con año solo si no es el actual); undefined si es hoy o la fecha no sirve. */
export function spokenVisitDate(date: string | undefined, today: string, time?: string): string | undefined {
  if (!date || date === today || !/^\d{4}-\d\d-\d\d$/.test(date)) return undefined;
  const at = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(at.getTime())) return undefined;
  return dayMonth.format(at) + (date.slice(0,4) === today.slice(0,4) ? "" : " de " + date.slice(0,4)) + (time ? " a las " + time : "");
}

/**
 * Fecha de una evolución de «la última cita», sin frenar nunca el dictado: manda la que dijo el profesional; si no dijo,
 * la de la última cita de la agenda; si no hay (o la agenda no respondió), hoy. dateNote es un aviso corto, no una pregunta,
 * solo cuando la fecha usada no es la que él podría esperar.
 */
export function visitForDictation(value: VisitResult | null, patientId: number, date: unknown): { clinicalDate?: string; dateNote?: string } {
  const found = value?.patientId === patientId ? value.clinicalDate : undefined;
  if (typeof date === "string" && date) return { clinicalDate: date };
  if (found) return { clinicalDate: found };
  return { dateNote: "No hay una cita anterior en la agenda: quedó con fecha de hoy. Dilo en pocas palabras, sin preguntar." };
}

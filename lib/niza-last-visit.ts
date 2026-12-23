import { chileDayTime } from "./calendar-two-way.ts";

export type VisitRow = {
  patientId: number; day: string | null; time: string | null; instant: string | null;
  status: string | null; cancelled: number | null; appId: number | null; calendarId: number | null;
};

// Solo filas enlazadas a la ficha. Una confirmación de reserva no acredita una atención.
export function lastVisit(rows: VisitRow[], patientId: number, declined: Set<number>, now: string) {
  const clock = chileDayTime(now);
  if (!clock) throw Error("Hora inválida");
  const visits = rows.flatMap(row => {
    if (row.patientId !== patientId || row.cancelled ||
        ["cancelada","reagendada","inasistida"].includes(row.status ?? "") ||
        (row.appId && declined.has(-row.appId)) || (row.calendarId && declined.has(row.calendarId))) return [];
    const at = row.instant ? chileDayTime(row.instant) : row;
    if (!at?.day || !at.time || !/^\d{4}-\d\d-\d\d$/.test(at.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at.time)) return [];
    if (at.day > clock.day || (at.day === clock.day && at.time > clock.time)) return [];
    return [{ day: at.day, time: at.time, attended: row.status === "atendida" }];
  }).sort((a,b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
  const first = visits[0];
  if (!first) return { nextQuestion: "No encontré una cita pasada vinculada a esta ficha. ¿Qué fecha tuvo la atención?" };
  const sameDay = visits.filter(v => v.day === first.day);
  if (sameDay.length > 1) return { candidateDate: first.day, times: sameDay.map(v => v.time),
    nextQuestion: "Hay varias citas el " + first.day + ". ¿A qué atención corresponde el dictado?" };
  if (!first.attended) return { candidateDate: first.day, time: first.time,
    nextQuestion: "¿La atención fue el " + first.day + " a las " + first.time + "? La asistencia no está registrada." };
  return { clinicalDate: first.day, time: first.time };
}

export function asksLastVisit(text: string) {
  return /\bultim[ao]\s+(cita|atencion|control|consulta|visita|sesion)\b/.test(
    text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase());
}

export type VisitResult = { patientId?: number; clinicalDate?: string; candidateDate?: string;
  evolutionIds?: number[]; nextQuestion?: string };

export function visitForDictation(value: VisitResult | null, patientId: number, date: unknown, evolutionId: unknown, clarified = false) {
  if (!value || value.patientId !== patientId || !Array.isArray(value.evolutionIds))
    return { nextQuestion: "No pude verificar la agenda de esta ficha. ¿Qué fecha tuvo la atención?" };
  const ids = value.evolutionIds;
  if (clarified && !value.clinicalDate && value.candidateDate && date === value.candidateDate) {
    value = {...value, clinicalDate:value.candidateDate, nextQuestion:undefined};
  }
  if (!value.clinicalDate) return { nextQuestion: value.nextQuestion || "¿Qué fecha tuvo la atención?" };
  if (date !== undefined && date !== value.clinicalDate)
    return { nextQuestion: "La última atención figura el " + value.clinicalDate + ". ¿Qué fecha debo usar?" };
  if (evolutionId != null && !ids.includes(Number(evolutionId)))
    return { nextQuestion: "Esa evolución no corresponde a la atención encontrada. ¿Cuál quieres complementar?" };
  if (ids.length && evolutionId == null)
    return { nextQuestion: value.nextQuestion || "Ya hay una evolución ese día. ¿Quieres complementarla?" };
  return { clinicalDate: value.clinicalDate };
}

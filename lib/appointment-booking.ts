/** Reglas comunes para impedir citas retroactivas y cruces de agenda. */
export const APPOINTMENT_FUTURE_ERROR = "La fecha y la hora deben ser futuras.";

export type AppointmentCandidate = {
  patientId: number | null;
  day: string;
  time: string;
  minutes?: number | null;
  reason: string;
  boxId?: number | null;
  professionalId?: number | null;
  /** Solo para lo que la app agenda sola: no repetir el motivo del paciente ese día, a ninguna hora. */
  oncePerDay?: boolean;
  /** Sobrecupo ordenado por el profesional (Niza, tras avisar el cruce): el box o el profesional pueden quedar con dos citas a la vez.
   * Un mismo paciente nunca queda con dos citas cruzadas. */
  allowOverlap?: boolean;
};
export type ExistingAppointment = {
  id: number;
  patient_id: number | null;
  time: string;
  minutes: number | null;
  box_id: number | null;
  professional_id: number | null;
  reason: string;
  status?: string | null;
};

export function chileDateTime(now = new Date()): { day: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function isFutureChileAppointment(day: string, time: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const [year, month, date] = day.split("-").map(Number);
  const parsedDay = new Date(Date.UTC(year, month - 1, date));
  if (parsedDay.getUTCFullYear() !== year || parsedDay.getUTCMonth() !== month - 1 || parsedDay.getUTCDate() !== date) return false;
  const today = chileDateTime(now);
  return day > today.day || (day === today.day && time > today.time);
}

export function normalizedAppointmentText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function clockMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function appointmentConflictMessage(candidate: AppointmentCandidate, rows: ExistingAppointment[]): string | null {
  const reason = normalizedAppointmentText(candidate.reason);
  const start = clockMinutes(candidate.time);
  const end = start + Math.max(5, Number(candidate.minutes) || 30);
  for (const row of rows) {
    if (row.status === "cancelada" || row.status === "reagendada") continue;
    const samePatient = candidate.patientId !== null && row.patient_id === candidate.patientId;
    // A pedido del usuario, dos citas con el mismo motivo el mismo día se permiten si no se cruzan en horario.
    if (candidate.oncePerDay && samePatient && reason && reason !== "atencion" && normalizedAppointmentText(row.reason) === reason) {
      return "Este paciente ya tiene una cita con el mismo motivo ese día.";
    }
    const otherStart = clockMinutes(row.time);
    const otherEnd = otherStart + Math.max(5, Number(row.minutes) || 30);
    const overlaps = start < otherEnd && otherStart < end;
    if (!overlaps) continue;
    if (samePatient) return "Este paciente ya tiene otra cita en ese horario.";
    if (candidate.allowOverlap) continue;
    if (candidate.boxId != null && row.box_id === candidate.boxId) return "El box ya tiene otra cita en ese horario.";
    if (candidate.professionalId != null && row.professional_id === candidate.professionalId) return "El profesional ya tiene otra cita en ese horario.";
  }
  return null;
}

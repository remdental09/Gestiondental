/** Texto de la advertencia antes de eliminar una cita: de quién es y cuándo, para no borrar la equivocada. */
export type CitaPorBorrar = { who: string; when: string; detail?: string };

const dia = (date: Date, timeZone: string) => new Intl.DateTimeFormat("es-CL", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(date).replace(",", "");

export function eventoPorBorrar(event: { title: string; startAt: string; allDay?: boolean }): CitaPorBorrar {
  const start = new Date(event.startAt);
  if (Number.isNaN(start.getTime())) return { who: event.title, when: event.startAt };
  // Un evento de día completo se guarda a medianoche UTC: leerlo en Chile mostraría el día anterior.
  if (event.allDay) return { who: event.title, when: dia(new Date(`${event.startAt.slice(0, 10)}T12:00:00Z`), "UTC") };
  const hour = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
  return { who: event.title, when: `${dia(start, "America/Santiago")} a las ${hour}` };
}

export function citaFichaPorBorrar(appointment: { day: string; time: string; reason: string }, patientName: string | undefined): CitaPorBorrar {
  // En la ficha el día llega como DD-MM-AAAA.
  const iso = /^\d{2}-\d{2}-\d{4}$/.test(appointment.day) ? appointment.day.split("-").reverse().join("-") : appointment.day;
  const date = new Date(`${iso}T12:00:00Z`);
  const day = Number.isNaN(date.getTime()) ? appointment.day : dia(date, "UTC");
  return { who: patientName?.trim() || "este paciente", when: `${day} a las ${appointment.time}`, detail: appointment.reason };
}

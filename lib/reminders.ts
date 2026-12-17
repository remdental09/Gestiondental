/**
 * Recordatorios del profesional («recuérdame 3 días antes que revise los insumos para la cirugía de…»).
 * Niza los anota por voz o se escriben en el panel de Inicio; cuando llega la hora aparece una ventana amarilla
 * que lo lee en voz alta. Lógica pura (sin red ni base de datos) para poder probarla.
 *
 * Mismo vocabulario que las citas prioritarias (lib/priority.ts): `remindDays` = cuántos días antes empezar;
 * `repeatEvery` = 0 una vez, N > 0 cada N días, N < 0 cada -N horas. Las horas son de Chile (America/Santiago).
 */

export const REMINDER_ZONE = "America/Santiago";
export const DEFAULT_REMINDER_TIME = "09:00";
export const MAX_REMINDER_DAYS = 60;
export const MAX_REMINDER_REPEAT_DAYS = 30;
export const MAX_REMINDER_REPEAT_HOURS = 23;
export const MAX_REMINDER_TEXT = 300;
/** Los avisos cada pocas horas no salen de noche: entre estas horas (Chile). */
export const REMINDER_AWAKE_FROM = 8;
export const REMINDER_AWAKE_TO = 22;

/** Plazos y ritmos que se eligen con un toque; «Otro» deja escribir el número. */
export const REMINDER_DAY_CHOICES = [0, 1, 3, 7] as const;
export const REMINDER_REPEAT_CHOICES: Array<{ value: number; label: string }> = [
  { value: 0, label: "Una vez" },
  { value: -2, label: "Cada 2 horas" },
  { value: -4, label: "Cada 4 horas" },
  { value: 1, label: "Cada día" },
];
/** «Más tarde» en la ventana amarilla, en minutos. 0 = mañana a la hora del recordatorio. */
export const REMINDER_SNOOZE_CHOICES: Array<{ minutes: number; label: string }> = [
  { minutes: 15, label: "15 min" },
  { minutes: 60, label: "1 hora" },
  { minutes: 0, label: "Mañana" },
];

export type Reminder = {
  id: number;
  text: string;
  /** Ficha vinculada (opcional) y su nombre, para el botón «Abrir ficha». */
  patientId: number | null;
  patientName: string;
  /** Día del evento (la cirugía, la entrega…), AAAA-MM-DD en Chile. */
  eventDay: string;
  /** Hora del día en que suena el aviso, HH:MM en Chile. */
  time: string;
  remindDays: number;
  repeatEvery: number;
  /** Próxima vez que aparece la ventana (ISO UTC); null = ya no vuelve a avisar. */
  nextAt: string | null;
  doneAt: string | null;
  lastShownAt: string | null;
  createdAt: string;
  /** El evento mismo se repite (cumpleaños cada año, arriendo cada mes, reunión cada semana). "" = una sola vez. */
  eventRepeat: EventRepeat;
  /** Día del mes con que se anotó (1-31): un evento del 31 que pasa por febrero vuelve al 31. 0 = el de eventDay. */
  eventAnchor: number;
};

/**
 * Recordatorios de la vida personal del profesional (Luis, 17-dic-2026: «que sean parte de la vida personal del dentista,
 * aunque no guarden relación con la ficha»): cumpleaños, pagos, trámites. Muchos se repiten; pasado el día del evento
 * el recordatorio pasa solo a la siguiente fecha y vuelve a avisar con los mismos días antes y la misma frecuencia.
 */
export type EventRepeat = "" | "semana" | "mes" | "año";
export const EVENT_REPEAT_CHOICES: Array<{ value: EventRepeat; label: string }> = [
  { value: "", label: "No se repite" },
  { value: "semana", label: "Cada semana" },
  { value: "mes", label: "Cada mes" },
  { value: "año", label: "Cada año" },
];

/** Lo que dice Niza o el panel («cada año», «anual», «mensual», «semanal»…) → EventRepeat; lo que no se entiende = "". */
export function cleanEventRepeat(value: unknown): EventRepeat {
  const said = String(value ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  if (!said) return "";
  if (/\b(ano|anos|anual|anualmente|year|yearly)\b/.test(said)) return "año";
  if (/\b(mes|meses|mensual|mensualmente|month|monthly)\b/.test(said)) return "mes";
  if (/\b(semana|semanas|semanal|semanalmente|week|weekly|lunes|martes|miercoles|jueves|viernes|sabado|sabados|domingo|domingos)\b/.test(said)) return "semana";
  return "";
}

export const eventRepeatLabel = (repeat: EventRepeat) => repeat === "año" ? "cada año" : repeat === "mes" ? "cada mes" : repeat === "semana" ? "cada semana" : "";

/** Día del mes de una fecha AAAA-MM-DD (0 si no hay fecha): el ancla de los eventos que se repiten. */
export const anchorOf = (day: string) => isIsoDay(day) ? Number(day.slice(8, 10)) : 0;

/**
 * Siguiente fecha del evento: +7 días, +1 mes o +1 año. `anchor` = día del mes original: si el mes es más corto se usa
 * su último día (31 → 28 de febrero), pero el siguiente vuelve al ancla (31 de marzo); un 29 de febrero vuelve en año bisiesto.
 */
export function nextEventDay(day: string, repeat: EventRepeat, anchor = 0): string {
  if (repeat === "semana") return addDays(day, 7);
  const [year, month, date] = day.split("-").map(Number);
  const target = repeat === "año" ? { y: year + 1, m: month } : { y: month === 12 ? year + 1 : year, m: month === 12 ? 1 : month + 1 };
  const last = new Date(Date.UTC(target.y, target.m, 0)).getUTCDate();
  return `${target.y}-${pad(target.m)}-${pad(Math.min(anchor >= 1 && anchor <= 31 ? anchor : date, last))}`;
}

/**
 * Un evento que se repite y cuyo día ya terminó pasa a su próxima fecha: vuelve a quedar pendiente (aunque se haya marcado
 * «Hecho» la vez anterior) y su primer aviso se calcula de nuevo. null = no hay que moverlo.
 */
export function rollRepeatingReminder(item: Pick<Reminder, "eventDay" | "eventRepeat" | "time" | "remindDays"> & { eventAnchor?: number }, now: Date): { eventDay: string; nextAt: string | null } | null {
  if (!item.eventRepeat || !isIsoDay(item.eventDay)) return null;
  if (now.getTime() < reminderEndAt(item.eventDay).getTime()) return null;
  let eventDay = item.eventDay;
  // Tope de vueltas: una reunión semanal olvidada por años igual llega a hoy sin quedar en un bucle.
  for (let i = 0; i < 600 && now.getTime() >= reminderEndAt(eventDay).getTime(); i++) eventDay = nextEventDay(eventDay, item.eventRepeat, item.eventAnchor || anchorOf(item.eventDay));
  return { eventDay, nextAt: firstReminderAt({ eventDay, time: item.time, remindDays: item.remindDays }, now) };
}

export type ReminderInput = { text: string; patientId: number | null; patientName: string; eventDay: string; time: string; remindDays: number; repeatEvery: number; /** undefined = no se dijo (al editar se conserva). */ eventRepeat?: EventRepeat };

const pad = (value: number) => String(value).padStart(2, "0");
export const isIsoDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
export const isClock = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Día y hora de Chile de un instante. */
export function chileParts(at: Date): { day: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: REMINDER_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Instante (UTC) de un día y hora de Chile; tolera el cambio de horario (busca el desfase de ese momento). */
export function chileInstant(day: string, time: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wanted = Date.UTC(year, month - 1, date, hour, minute);
  let guess = wanted + 3 * 3_600_000; // Chile está entre UTC-3 y UTC-4
  for (let i = 0; i < 3; i++) {
    const seen = chileParts(new Date(guess));
    const [y, m, d] = seen.day.split("-").map(Number);
    const [h, mi] = seen.time.split(":").map(Number);
    const diff = wanted - Date.UTC(y, m - 1, d, h, mi);
    if (!diff) break;
    guess += diff;
  }
  return new Date(guess);
}

export function cleanReminderDays(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_REMINDER_DAYS) : 0;
}

export function cleanReminderRepeat(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= -MAX_REMINDER_REPEAT_HOURS && n <= MAX_REMINDER_REPEAT_DAYS ? n || 0 : 0;
}

/**
 * Lo que entiende Niza de «una vez», «cada día», «cada 3 horas», «cada dos días»… → repeatEvery.
 * Un número suelto o `everyHours`/`everyDays` también sirven. Lo que no se entiende = una vez.
 */
export function repeatFromWords(frequency: unknown, everyHours?: unknown, everyDays?: unknown): number {
  const hours = Number(everyHours), days = Number(everyDays);
  if (Number.isInteger(hours) && hours > 0) return -Math.min(hours, MAX_REMINDER_REPEAT_HOURS);
  if (Number.isInteger(days) && days > 0) return Math.min(days, MAX_REMINDER_REPEAT_DAYS);
  if (typeof frequency === "number") return cleanReminderRepeat(frequency);
  const said = String(frequency ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  if (!said || /\b(una vez|solo una|unica)\b/.test(said)) return 0;
  const words: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, doce: 12 };
  const count = (raw?: string) => !raw ? 1 : /^\d+$/.test(raw) ? Number(raw) : words[raw] ?? 1;
  const hourly = /cada\s+(\d+|\w+)?\s*(?:hora|horas|hr|hrs|h)\b/.exec(said);
  if (hourly) return -Math.min(Math.max(count(hourly[1]), 1), MAX_REMINDER_REPEAT_HOURS);
  if (/\b(diari|todos los dias|cada dia|una vez al dia|a diario)/.test(said)) return 1;
  const daily = /cada\s+(\d+|\w+)?\s*dias?\b/.exec(said);
  if (daily) return Math.min(Math.max(count(daily[1]), 1), MAX_REMINDER_REPEAT_DAYS);
  if (/cada semana|semanal/.test(said)) return 7;
  return 0;
}

/** Validación común (panel y voz). Devuelve el problema en palabras para mostrarlo o para que Niza pregunte. */
export function cleanReminderInput(raw: Record<string, unknown>): { input: ReminderInput | null; problem: string } {
  const text = typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim().slice(0, MAX_REMINDER_TEXT) : "";
  if (!text) return { input: null, problem: "Falta qué hay que recordar." };
  const eventDay = typeof raw.eventDay === "string" ? raw.eventDay.trim() : "";
  // Nota sin fecha («anota que…»): queda en el panel y Niza la lee si se la preguntan, pero no hace sonar la ventana.
  const note = raw.note === true && !eventDay;
  if (!note && !isIsoDay(eventDay)) return { input: null, problem: "Falta la fecha (AAAA-MM-DD)." };
  const time = raw.time === undefined || raw.time === null || raw.time === "" ? DEFAULT_REMINDER_TIME : raw.time;
  if (!isClock(time)) return { input: null, problem: "La hora debe ser HH:MM." };
  const id = Number(raw.patientId);
  const patientId = Number.isSafeInteger(id) && id > 0 ? id : null;
  const patientName = typeof raw.patientName === "string" ? raw.patientName.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const eventRepeat = note ? "" : raw.eventRepeat === undefined || raw.eventRepeat === null ? undefined : cleanEventRepeat(raw.eventRepeat);
  return { input: { text, patientId, patientName, eventDay, time, remindDays: note ? 0 : cleanReminderDays(raw.remindDays), repeatEvery: note ? 0 : cleanReminderRepeat(raw.repeatEvery), ...(eventRepeat === undefined ? {} : { eventRepeat }) }, problem: "" };
}

/** Fin de los avisos: termina el día del evento (Chile). */
export const reminderEndAt = (eventDay: string) => chileInstant(addDays(eventDay, 1), "00:00");

const awakeShift = (at: Date): Date => {
  const { day, time } = chileParts(at);
  const hour = Number(time.slice(0, 2));
  if (hour < REMINDER_AWAKE_FROM) return chileInstant(day, `${pad(REMINDER_AWAKE_FROM)}:00`);
  if (hour >= REMINDER_AWAKE_TO) return chileInstant(addDays(day, 1), `${pad(REMINDER_AWAKE_FROM)}:00`);
  return at;
};

/**
 * Primer aviso: N días antes del evento, a la hora elegida. Si ese momento ya pasó (se anotó tarde), suena ahora,
 * salvo que el evento ya haya terminado (entonces no hay aviso).
 */
export function firstReminderAt(input: Pick<ReminderInput, "eventDay" | "time" | "remindDays">, now: Date): string | null {
  if (!input.eventDay) return null;
  const end = reminderEndAt(input.eventDay);
  if (now.getTime() >= end.getTime()) return null;
  const first = chileInstant(addDays(input.eventDay, -input.remindDays), input.time);
  return (first.getTime() < now.getTime() ? now : first).toISOString();
}

/**
 * Después de mostrar la ventana y que el profesional diga «Entendido»: cuándo vuelve a sonar.
 * Una vez → null. Cada N días → N días después a la misma hora. Cada N horas → N horas después, de día.
 * Nunca pasado el día del evento.
 */
export function nextReminderAt(item: Pick<Reminder, "eventDay" | "time" | "repeatEvery">, now: Date): string | null {
  if (!item.repeatEvery || !item.eventDay) return null;
  const end = reminderEndAt(item.eventDay).getTime();
  let next: Date;
  if (item.repeatEvery < 0) next = awakeShift(new Date(now.getTime() - item.repeatEvery * 3_600_000));
  else {
    let day = addDays(chileParts(now).day, item.repeatEvery);
    // Si se atendió el aviso antes de su hora, el siguiente igual va N días después de hoy.
    next = chileInstant(day, item.time);
    while (next.getTime() <= now.getTime()) { day = addDays(day, item.repeatEvery); next = chileInstant(day, item.time); }
  }
  return next.getTime() < end ? next.toISOString() : null;
}

/** «Más tarde»: N minutos, o mañana a la hora del recordatorio (0). Nunca pasado el día del evento. */
export function snoozeReminderAt(item: Pick<Reminder, "eventDay" | "time">, minutes: number, now: Date): string | null {
  if (!item.eventDay) return null;
  const end = reminderEndAt(item.eventDay).getTime();
  const next = minutes > 0 ? new Date(now.getTime() + Math.min(minutes, 24 * 60) * 60_000) : chileInstant(addDays(chileParts(now).day, 1), item.time);
  return next.getTime() < end ? next.toISOString() : null;
}

/** Al cambiar la frecuencia o los días: se recalcula desde ahora (lo ya avisado no vuelve a sonar de inmediato). */
export function rescheduleReminder(item: Pick<Reminder, "eventDay" | "time" | "remindDays" | "repeatEvery" | "lastShownAt" | "doneAt">, now: Date): string | null {
  if (item.doneAt) return null;
  const first = firstReminderAt(item, now);
  if (!first) return null;
  // Ya avisó y el nuevo plazo ya empezó: sigue el ritmo nuevo desde el último aviso, sin volver a sonar de inmediato.
  if (item.lastShownAt && Date.parse(first) <= now.getTime()) return nextReminderAt(item, new Date(Date.parse(item.lastShownAt)));
  return first;
}

export type ReminderState = "ahora" | "programado" | "nota" | "terminado";
export function reminderState(item: Pick<Reminder, "nextAt" | "doneAt" | "eventDay">, now: Date): ReminderState {
  if (item.doneAt) return "terminado";
  if (!item.eventDay) return "nota";
  // Pasado el día del evento ya no avisa, aunque la app haya estado cerrada cuando tocaba.
  if (now.getTime() >= reminderEndAt(item.eventDay).getTime()) return "terminado";
  // Ya avisó y no quedan avisos («Entendido» en uno de una sola vez), pero el evento aún no llega:
  // sigue pendiente en el panel y en los post-it de Inicio hasta su día (Luis, 14-dic-2026: «no veo todas las notas»).
  if (!item.nextAt) return "programado";
  return Date.parse(item.nextAt) <= now.getTime() ? "ahora" : "programado";
}

/** Clave de un aviso: el mismo recordatorio vuelve a sonar cuando cambia su próxima hora (repetición o posponer). */
export const reminderAlertKey = (item: Pick<Reminder, "id" | "nextAt">) => `${item.id}|${item.nextAt ?? ""}`;

/**
 * Al abrir la app no salta la ventana amarilla (Luis, 13-dic-2026: «cancela los recordatorios en la apertura de Niza, son molestos»).
 * Lo que ya estaba por sonar al abrir queda callado en esta visita y se ve en el panel y los post-it de Inicio;
 * los que se repiten pasan en silencio a su siguiente hora (components/reminders.tsx) y ahí vuelven a avisar.
 * Los que llegan a su hora con la app abierta avisan como siempre.
 */
export function quietOnOpen(items: Reminder[], now: Date): string[] {
  return items.filter(item => reminderState(item, now) === "ahora").map(reminderAlertKey);
}

/** Los que hay que mostrar ya (llegó su hora con la app abierta), el más antiguo primero. */
export const dueReminders = (items: Reminder[], now: Date, quiet: ReadonlySet<string> = new Set()) =>
  items.filter(item => reminderState(item, now) === "ahora" && !quiet.has(reminderAlertKey(item))).sort((a, b) => String(a.nextAt).localeCompare(String(b.nextAt)));

export function dayLabel(day: string): string {
  if (!isIsoDay(day)) return "sin fecha";
  return new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(/[.,]/g, "");
}

export function repeatLabel(repeatEvery: number): string {
  if (!repeatEvery) return "una vez";
  if (repeatEvery === 1) return "cada día";
  if (repeatEvery === -1) return "cada hora";
  return repeatEvery < 0 ? `cada ${-repeatEvery} horas` : `cada ${repeatEvery} días`;
}

export const daysBeforeLabel = (days: number) => days === 0 ? "el mismo día" : days === 1 ? "1 día antes" : `${days} días antes`;

/** «Te aviso 3 días antes (lun 14 dic a las 09:00), cada día, hasta el jue 17 dic.» */
export function reminderSummary(item: Pick<Reminder, "eventDay" | "time" | "remindDays" | "repeatEvery" | "nextAt" | "doneAt"> & { eventRepeat?: EventRepeat }): string {
  const again = item.eventRepeat && item.eventDay ? ` Se repite ${eventRepeatLabel(item.eventRepeat)}: después del ${dayLabel(item.eventDay)} vuelve a avisar para la siguiente fecha.` : "";
  if (item.doneAt) return `Hecho.${again}`;
  if (!item.eventDay) return "Nota, sin aviso.";
  const start = addDays(item.eventDay, -item.remindDays);
  const base = `Te aviso ${daysBeforeLabel(item.remindDays)} (${dayLabel(start)} a las ${item.time})`;
  const rhythm = item.repeatEvery ? `, ${repeatLabel(item.repeatEvery)}${item.repeatEvery < 0 ? ` entre las ${REMINDER_AWAKE_FROM}:00 y las ${REMINDER_AWAKE_TO}:00` : ""}, hasta el ${dayLabel(item.eventDay)}` : "";
  return `${base}${rhythm}.${item.nextAt || again ? "" : " Ya no quedan avisos."}${again}`;
}

/** Lo que se lee en voz alta al aparecer la ventana. */
export function reminderSpeech(item: Pick<Reminder, "text" | "eventDay"> & { patientName?: string }, now: Date): string {
  const today = chileParts(now).day;
  const days = Math.round((Date.parse(`${item.eventDay}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const when = days <= 0 ? "Es hoy" : days === 1 ? "Es mañana" : `Faltan ${days} días`;
  const text = item.text.replace(/[.\s]+$/, "");
  // El paciente se dice primero, salvo que el texto ya lo nombre.
  const patient = item.patientName?.trim();
  const named = patient && !text.toLowerCase().includes(patient.toLowerCase());
  return `Recordatorio${named ? ` sobre ${patient}` : ""}: ${text.charAt(0).toLowerCase() + text.slice(1)}. ${when}.`;
}

/** Texto corto para la lista y la ventana: «en 3 días», «mañana», «hoy». */
export function countdown(eventDay: string, now: Date): string {
  if (!eventDay) return "nota";
  const days = Math.round((Date.parse(`${eventDay}T12:00:00Z`) - Date.parse(`${chileParts(now).day}T12:00:00Z`)) / 86_400_000);
  return days < 0 ? "ya pasó" : days === 0 ? "hoy" : days === 1 ? "mañana" : `en ${days} días`;
}

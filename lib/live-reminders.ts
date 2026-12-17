// Recordatorios por voz: «Niza, recuérdame 3 días antes que tengo que revisar los insumos para la cirugía de Ana Prueba».
// Se guardan en /api/recordatorios (lib/reminders.ts, app/reminders-db.ts) y, cuando llega la hora, la app muestra una
// ventana amarilla que lo lee en voz alta (components/reminders.tsx). Crear y cambiar se hace sin preguntar; eliminar
// pide el «sí» hablado (needsVoiceConfirmation), como toda eliminación de Niza.
import { spokenDate, spokenTime } from "./spoken-datetime.ts";
import { parseSpokenReminder } from "./reminder-dictation.ts";
import { anchorOf, cleanEventRepeat, cleanReminderInput, countdown, eventRepeatLabel, nextEventDay, daysBeforeLabel, repeatFromWords, reminderState, reminderSummary, repeatLabel, type Reminder } from "./reminders.ts";

export const liveReminderNames = new Set(["create_reminder", "list_reminders", "update_reminder", "delete_reminder"]);
/** Evento de ventana para que el panel y la ventana amarilla se actualicen tras una orden de voz. */
export const REMINDERS_UPDATED_EVENT = "gd-reminders-updated";

export const LIVE_REMINDER_INSTRUCTION = "Recordatorios: si el profesional dice «recuérdame…», «anota que…», «avísame…», usa create_reminder (no una evolución ni una cita). Los recordatorios también son de su vida personal, sin relación con fichas ni pacientes («el cumpleaños de mi mamá», «pagar la luz», «la reunión del colegio de mi hija», «renovar la licencia», «comprar pan»): anótalos igual, sin preguntar si es clínico, sin cuestionarlo y sin buscar pacientes; un familiar, amigo o persona nombrada por su relación («mi mamá», «mi señora», «el contador») no es un paciente, así que no llames find_patient ni pases patientName salvo que diga que es paciente. Si el evento mismo se repite («cada año», «todos los meses», «cada lunes»; un cumpleaños o aniversario se repite cada año aunque no lo diga), pasa repeatEvent (año, mes o semana): pasado su día, el recordatorio vuelve solo a avisar para la siguiente fecha. repeatEvent no es frequency: frequency es cada cuánto suena el aviso antes del evento. text = lo que hay que recordar, en su forma corta («Revisar los insumos para la cirugía de Ana Prueba»). eventDate = el día del evento (la cirugía, la entrega), como lo dijo («15 de diciembre», «el viernes» → calcúlalo desde la fecha local). daysBefore = cuántos días antes empezar a avisar («3 días antes» → 3; si no lo dice, 0 = el mismo día). frequency = una vez, cada día, cada N horas o cada N días, como lo dijo; si no lo dice, una vez. time = la hora del aviso si la dijo (si no, 09:00). Si nombra un paciente, SIEMPRE pasa patientName (el recordatorio se muestra y se lee «sobre [paciente]»): si tiene ficha, búscalo antes con find_patient y pasa también patientId; si no aparece, igual guarda patientName con el nombre dicho. Si dice «recuérdame» o «avísame» y falta la fecha del evento, pregunta solo eso. Una nota sin fecha («anota que…», «toma nota de…») se guarda con note=true y sin eventDate: queda en el panel, sin ventana. Si pregunta «¿qué recordatorios tengo?», «¿qué tenía pendiente?», «¿qué notas tengo?» o «¿qué tengo que hacer para la cirugía de…?», llama list_reminders y léele los pendientes en frases cortas (los que suenan ahora primero), sin leer ids. Se guarda sin preguntar; después lee summary en una frase («Listo: te aviso el lunes a las nueve, una vez»). Para cambiar la frecuencia, los días o marcarlo hecho usa update_reminder; para «¿qué recordatorios tengo?» usa list_reminders. Eliminar pide su «sí» hablado. Pide la lista completa con list_agenda solo si quiere ver todas las citas.";

const FREQUENCY = { type: "string", description: "Frecuencia tal como la dijo: «una vez», «cada día», «cada 2 horas», «cada 3 días». Por defecto, una vez." };
const fields = {
  text: { type: "string", description: "Qué hay que recordar, corto y claro" },
  eventDate: { type: "string", description: "Día del evento: AAAA-MM-DD o como lo dijo («15 de diciembre»)" },
  daysBefore: { type: "integer", minimum: 0, maximum: 60, description: "Días antes del evento para empezar a avisar (0 = el mismo día)" },
  time: { type: "string", description: "Hora del aviso, HH:MM o dicha («a las diez»); por defecto 09:00" },
  frequency: FREQUENCY,
  everyHours: { type: "integer", minimum: 1, maximum: 23, description: "Cada cuántas horas repetir (alternativa a frequency)" },
  everyDays: { type: "integer", minimum: 1, maximum: 30, description: "Cada cuántos días repetir (alternativa a frequency)" },
  patientId: { type: "integer", minimum: 1, description: "Ficha del paciente si la identificaste con find_patient" },
  patientName: { type: "string", description: "Nombre del paciente tal como aparece en la ficha" },
  note: { type: "boolean", description: "true = nota sin fecha ni aviso («anota que…»); va sin eventDate" },
  repeatEvent: { type: "string", enum: ["no", "semana", "mes", "año"], description: "Si el evento mismo se repite: cumpleaños o aniversario = año; pagar el arriendo cada mes = mes; reunión de cada lunes = semana. Pasado el día, vuelve a avisar para la siguiente fecha. No es frequency." },
};

export const liveReminderFunctions = [{
  type: "function" as const, name: "create_reminder", strict: false,
  description: "Anota un recordatorio o una nota del profesional, de trabajo o de su vida personal («recuérdame 3 días antes que revise los insumos para la cirugía de…», «recuérdame el cumpleaños de mi mamá el 3 de marzo»); no necesita paciente. Cuando llega la hora aparece una ventana amarilla en SpeakDent que lo lee en voz alta, con la frecuencia elegida hasta el día del evento. Se guarda sin preguntar; devuelve summary para leerlo.",
  parameters: { type: "object", properties: fields, required: ["text"], additionalProperties: false },
}, {
  type: "function" as const, name: "list_reminders", strict: false,
  description: "Lista los recordatorios y notas pendientes del profesional con su id, fecha, frecuencia y estado (avisando ahora, programado, nota). Úsala para «¿qué recordatorios tengo?», «¿qué tenía pendiente?» o «¿qué notas tengo?».",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}, {
  type: "function" as const, name: "update_reminder", strict: false,
  description: "Cambia un recordatorio (usa list_reminders para el id): frecuencia, días antes, hora, fecha o texto; status=hecho deja de avisar, status=pendiente lo reabre, snoozeMinutes lo pospone.",
  parameters: { type: "object", properties: { id: { type: "integer", minimum: 1 }, ...fields, status: { type: "string", enum: ["hecho", "pendiente"] }, snoozeMinutes: { type: "integer", minimum: 5, maximum: 1440 } }, required: ["id"], additionalProperties: false },
}, {
  type: "function" as const, name: "delete_reminder", strict: false,
  description: "Elimina un recordatorio (usa list_reminders para el id). Pide el «sí» hablado: la primera llamada devuelve needsVoiceConfirmation.",
  parameters: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
}];

type Raw = Record<string, unknown>;

/** Argumentos de Niza → cuerpo para /api/recordatorios. `base` = el recordatorio que se cambia (update). */
export function reminderBody(rawArgs: Raw, today: string, base?: Reminder): { body: Raw | null; problem: string } {
  let args = rawArgs;
  // Si Niza pasó la frase entera en text (con día, «3 días antes» o frecuencia), se separa con el mismo analizador del dictado.
  if (!base && typeof args.text === "string" && args.note !== true) {
    const spoken = parseSpokenReminder(args.text, today);
    const missing = (key: string) => args[key] === undefined || args[key] === null || args[key] === "";
    args = { ...args, ...(spoken.text ? { text: spoken.text } : {}), ...(missing("eventDate") && spoken.eventDay ? { eventDate: spoken.eventDay } : {}), ...(missing("daysBefore") && spoken.remindDays !== null ? { daysBefore: spoken.remindDays } : {}), ...(missing("time") && spoken.time ? { time: spoken.time } : {}), ...(missing("frequency") && missing("everyHours") && missing("everyDays") && spoken.repeatEvery !== null ? { frequency: spoken.repeatEvery } : {}), ...(missing("repeatEvent") && spoken.eventRepeat ? { repeatEvent: spoken.eventRepeat } : {}) };
  }
  const has = (key: string) => args[key] !== undefined && args[key] !== null && args[key] !== "";
  let eventDay = base?.eventDay ?? "";
  if (has("eventDate")) {
    const said = String(args.eventDate);
    eventDay = spokenDate(said, today) ?? "";
    if (!eventDay) return { body: null, problem: `No entendí la fecha «${said.slice(0, 40)}». Pregunta qué día es el evento.` };
    // Un evento que se repite (cumpleaños que ya pasó este año) va a su próxima fecha en vez de rechazarse.
    const repeat = has("repeatEvent") ? cleanEventRepeat(args.repeatEvent) : base?.eventRepeat ?? "";
    const anchor = anchorOf(eventDay);
    for (let i = 0; repeat && eventDay < today && i < 600; i++) eventDay = nextEventDay(eventDay, repeat, anchor);
    if (eventDay < today) return { body: null, problem: "Esa fecha ya pasó. Pregunta qué día es el evento." };
  }
  let time = base?.time ?? "";
  if (has("time")) {
    time = spokenTime(String(args.time)) ?? "";
    if (!time) return { body: null, problem: "No entendí la hora del aviso. Pregunta a qué hora quiere que le avise." };
  }
  const repeatSaid = has("frequency") || has("everyHours") || has("everyDays");
  const note = args.note === true ? !eventDay : !has("eventDate") && !!base && !base.eventDay;
  const body: Raw = {
    note,
    text: has("text") ? args.text : base?.text,
    eventDay,
    time: time || undefined,
    remindDays: has("daysBefore") ? args.daysBefore : base?.remindDays ?? 0,
    repeatEvery: repeatSaid ? repeatFromWords(args.frequency, args.everyHours, args.everyDays) : base?.repeatEvery ?? 0,
    patientId: has("patientId") ? args.patientId : base?.patientId ?? null,
    patientName: has("patientName") ? args.patientName : base?.patientName ?? "",
    eventRepeat: has("repeatEvent") ? cleanEventRepeat(args.repeatEvent) : base?.eventRepeat ?? "",
  };
  const { input, problem } = cleanReminderInput(body);
  if (!input) return { body: null, problem: problem === "Falta la fecha (AAAA-MM-DD)." ? "Falta el día del evento. Pregunta qué día es." : problem === "Falta qué hay que recordar." ? "Falta qué hay que recordar. Pregúntalo." : problem };
  return { body: { ...input, eventRepeat: input.eventRepeat ?? "", note }, problem: "" };
}

/** Lo que Niza necesita saber de cada recordatorio, sin datos de más. */
export const reminderForVoice = (item: Reminder, now: Date) => ({
  id: item.id, text: item.text, ...(item.patientName ? { patient: item.patientName } : {}),
  eventDate: item.eventDay, when: countdown(item.eventDay, now), daysBefore: daysBeforeLabel(item.remindDays), time: item.time, frequency: repeatLabel(item.repeatEvery), ...(item.eventRepeat ? { repeatsEvent: eventRepeatLabel(item.eventRepeat) } : {}),
  status: item.doneAt ? "hecho" : ({ ahora: "avisando ahora", programado: "programado", nota: "nota", terminado: "terminado" } as const)[reminderState(item, now)],
  ...(item.nextAt ? { nextAt: item.nextAt } : {}), summary: reminderSummary(item),
});

type Fetcher = (body: Raw | null) => Promise<{ ok: boolean; data: Raw }>;

/** Relectura independiente (verificador común): vuelve a pedir la lista y compara con lo que se pidió guardar.
 * «present» = debe estar con esos datos; «absent» = ya no debe estar. null = no se pudo releer (no es un desacuerdo). */
async function reread(call: Fetcher, id: number, expect: "absent" | Partial<Reminder>): Promise<{ verified: boolean } | null> {
  try {
    const list = await call(null);
    if (!list.ok || !Array.isArray(list.data.items)) return null;
    const found = (list.data.items as Reminder[]).find(item => item.id === id);
    if (expect === "absent") return { verified: !found };
    if (!found) return { verified: false };
    return { verified: (Object.keys(expect) as (keyof Reminder)[]).every(key => found[key] === expect[key]) };
  } catch { return null; }
}

/** Agrega el resultado de la relectura a lo que se informa a Niza. */
function withVerification(result: Raw, check: { verified: boolean } | null): Raw {
  if (!check) return { ...result, verified: false, verificationUnavailable: true, verificationNote: "No se pudo releer para verificar. Dilo así: guardado, sin verificar." };
  if (check.verified) return { ...result, verified: true, verifiedBy: "relectura" };
  return { ...result, verified: false, verificationFailed: true, message: "SpeakDent informó el cambio, pero al releer la lista no coincide con lo pedido. No lo repitas: pide revisar el panel de recordatorios." };
}

const fieldsOf = (body: Raw): Partial<Reminder> => ({ text: body.text as string, eventDay: body.eventDay as string, time: body.time as string, remindDays: body.remindDays as number, repeatEvery: body.repeatEvery as number, eventRepeat: body.eventRepeat as Reminder["eventRepeat"] });

/** Ejecuta la orden de voz en el navegador. El «sí» para eliminar lo pide el panel de Niza antes de llamar aquí. */
export async function runLiveReminder(name: string, args: Raw, call: Fetcher, today: string, now = new Date()): Promise<Raw> {
  if (name === "list_reminders") {
    const { ok, data } = await call(null);
    if (!ok) return { done: false, message: String(data.error ?? "No se pudieron leer los recordatorios.") };
    const rank = (item: Reminder) => !item.eventDay ? 2 : item.nextAt && Date.parse(item.nextAt) <= now.getTime() ? 0 : 1;
    const items = (data.items as Reminder[] | undefined ?? []).filter(item => reminderState(item, now) !== "terminado").sort((a, b) => rank(a) - rank(b));
    return { done: true, count: items.length, reminders: items.slice(0, 20).map(item => reminderForVoice(item, now)), message: items.length ? "" : "No hay recordatorios ni notas pendientes." };
  }
  if (name === "create_reminder") {
    const { body, problem } = reminderBody(args, today);
    if (!body) return { done: false, saved: false, message: problem };
    const { ok, data } = await call({ action: "create", ...body });
    if (!ok || !data.item) return { done: false, saved: false, message: String(data.error ?? "No se pudo guardar el recordatorio.") };
    const item = data.item as Reminder;
    return withVerification({ done: true, saved: true, reminder: reminderForVoice(item, now), summary: reminderSummary(item), message: "Recordatorio guardado. Léele summary en una frase." }, await reread(call, item.id, fieldsOf(body)));
  }
  const id = Number(args.id);
  if (!Number.isSafeInteger(id) || id <= 0) return { done: false, message: "Falta cuál recordatorio: usa list_reminders y pregunta cuál." };
  if (name === "delete_reminder") {
    const { ok, data } = await call({ action: "remove", id, confirmRemoval: true });
    return ok ? withVerification({ done: true, deleted: true, message: "Recordatorio eliminado." }, await reread(call, id, "absent")) : { done: false, message: String(data.error ?? "No se pudo eliminar.") };
  }
  // update_reminder: primero el estado y la posposición; luego, si cambió algo más, los datos.
  if (args.status === "hecho" || args.status === "pendiente") {
    const { ok, data } = await call({ action: args.status === "hecho" ? "done" : "undo", id });
    if (!ok) return { done: false, message: String(data.error ?? "No se pudo cambiar el recordatorio.") };
  }
  if (typeof args.snoozeMinutes === "number") {
    const { ok, data } = await call({ action: "snooze", id, minutes: args.snoozeMinutes });
    if (!ok) return { done: false, message: String(data.error ?? "No se pudo posponer.") };
  }
  const changes = ["text", "eventDate", "daysBefore", "time", "frequency", "everyHours", "everyDays", "patientId", "patientName", "note", "repeatEvent"].some(key => args[key] !== undefined);
  const list = await call(null);
  const current = (list.data.items as Reminder[] | undefined ?? []).find(item => item.id === id);
  if (!current) return { done: false, message: "No encontré ese recordatorio. Usa list_reminders." };
  if (!changes) return { done: true, reminder: reminderForVoice(current, now), summary: reminderSummary(current), message: "Listo." };
  const { body, problem } = reminderBody(args, today, current);
  if (!body) return { done: false, message: problem };
  const { ok, data } = await call({ action: "update", id, ...body });
  if (!ok || !data.item) return { done: false, message: String(data.error ?? "No se pudo cambiar el recordatorio.") };
  const item = data.item as Reminder;
  return withVerification({ done: true, updated: true, reminder: reminderForVoice(item, now), summary: reminderSummary(item), message: "Recordatorio cambiado. Léele summary en una frase." }, await reread(call, id, fieldsOf(body)));
}

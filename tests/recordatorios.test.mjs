import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  chileInstant, chileParts, cleanReminderInput, dueReminders, quietOnOpen, reminderAlertKey, firstReminderAt, nextReminderAt, repeatFromWords, reminderSpeech, reminderState,
  reminderSummary, rescheduleReminder, snoozeReminderAt,
} from "../lib/reminders.ts";
import { liveReminderFunctions, liveReminderNames, reminderBody, runLiveReminder } from "../lib/live-reminders.ts";
import { NIZA_EXAMPLES, consultNizaManual } from "../lib/niza-manual.ts";

// Datos ficticios; sin pacientes reales. Hora de Chile en diciembre = UTC-3.
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const chile = (day, time) => chileInstant(day, time).toISOString();
const base = { text: "Revisar los insumos para la cirugía", eventDay: "2026-12-18", time: "09:00", remindDays: 3, repeatEvery: 0, nextAt: null, doneAt: null, lastShownAt: null };

test("hora de Chile ↔ UTC, también con el cambio de horario", () => {
  assert.equal(chile("2026-12-15", "09:00"), "2026-12-15T12:00:00.000Z");
  assert.equal(chile("2026-07-15", "09:00"), "2026-07-15T13:00:00.000Z"); // invierno, UTC-4
  assert.deepEqual(chileParts(new Date("2026-12-15T12:00:00.000Z")), { day: "2026-12-15", time: "09:00" });
});

test("«3 días antes de la cirugía»: el primer aviso es 3 días antes a la hora elegida", () => {
  const now = new Date("2026-12-10T22:00:00.000Z");
  assert.equal(firstReminderAt(base, now), chile("2026-12-15", "09:00"));
  // Anotado tarde (el plazo ya empezó): suena ahora; pasado el evento, no hay aviso.
  assert.equal(firstReminderAt(base, new Date(chile("2026-12-16", "15:00"))), chile("2026-12-16", "15:00"));
  assert.equal(firstReminderAt(base, new Date(chile("2026-12-19", "00:00"))), null);
});

test("frecuencia: una vez, cada día y cada N horas (de día), nunca pasado el evento", () => {
  const shown = new Date(chile("2026-12-15", "09:02"));
  assert.equal(nextReminderAt({ ...base, repeatEvery: 0 }, shown), null);
  assert.equal(nextReminderAt({ ...base, repeatEvery: 1 }, shown), chile("2026-12-16", "09:00"));
  assert.equal(nextReminderAt({ ...base, repeatEvery: 2 }, shown), chile("2026-12-17", "09:00"));
  assert.equal(nextReminderAt({ ...base, repeatEvery: -2 }, shown), chile("2026-12-15", "11:02"));
  // De noche no suena: pasa a las 8:00 del día siguiente.
  assert.equal(nextReminderAt({ ...base, repeatEvery: -3 }, new Date(chile("2026-12-15", "20:30"))), chile("2026-12-16", "08:00"));
  // El día del evento es el último.
  assert.equal(nextReminderAt({ ...base, repeatEvery: 1 }, new Date(chile("2026-12-18", "09:01"))), null);
});

test("«Más tarde» y cambiar frecuencia o días desde la ventana", () => {
  const now = new Date(chile("2026-12-15", "09:05"));
  assert.equal(snoozeReminderAt(base, 15, now), chile("2026-12-15", "09:20"));
  assert.equal(snoozeReminderAt(base, 0, now), chile("2026-12-16", "09:00"));
  assert.equal(snoozeReminderAt(base, 0, new Date(chile("2026-12-18", "10:00"))), null);
  // Ya avisó hoy y ahora quiere «cada día»: el próximo es mañana, no de inmediato.
  assert.equal(rescheduleReminder({ ...base, repeatEvery: 1, lastShownAt: chile("2026-12-15", "09:01") }, now), chile("2026-12-16", "09:00"));
  // Cambia a «1 día antes»: el plazo empieza más tarde.
  assert.equal(rescheduleReminder({ ...base, remindDays: 1, lastShownAt: chile("2026-12-15", "09:01") }, now), chile("2026-12-17", "09:00"));
  assert.equal(rescheduleReminder({ ...base, doneAt: "x" }, now), null);
});

test("estado, lista de los que suenan y lo que se dice en voz alta", () => {
  const now = new Date(chile("2026-12-15", "10:00"));
  const items = [
    { ...base, id: 1, nextAt: chile("2026-12-15", "09:00") },
    { ...base, id: 2, nextAt: chile("2026-12-16", "09:00") },
    { ...base, id: 3, nextAt: null, doneAt: "2026-12-15T12:00:00.000Z" },
    { ...base, id: 4, eventDay: "", nextAt: null },
  ];
  assert.deepEqual(items.map(item => reminderState(item, now)), ["ahora", "programado", "terminado", "nota"]);
  assert.deepEqual(dueReminders(items, now).map(item => item.id), [1]);
  assert.equal(reminderSpeech(base, now), "Recordatorio: revisar los insumos para la cirugía. Faltan 3 días.");
  // El paciente se dice primero, salvo que el texto ya lo nombre.
  assert.equal(reminderSpeech({ ...base, patientName: "Ana Prueba" }, now), "Recordatorio sobre Ana Prueba: revisar los insumos para la cirugía. Faltan 3 días.");
  assert.equal(reminderSpeech({ ...base, text: "Revisar insumos de Ana Prueba", patientName: "Ana Prueba" }, now), "Recordatorio: revisar insumos de Ana Prueba. Faltan 3 días.");
  assert.equal(reminderSummary({ ...base, repeatEvery: 1, nextAt: "x" }), "Te aviso 3 días antes (mar 15 dic a las 09:00), cada día, hasta el vie 18 dic.");
  assert.equal(reminderSummary({ ...base, eventDay: "" }), "Nota, sin aviso.");
});

test("uno de una sola vez ya avisado sigue pendiente (post-it de Inicio) hasta el día del evento", () => {
  const now = new Date(chile("2026-12-16", "10:00"));
  const avisado = { ...base, nextAt: null, lastShownAt: chile("2026-12-15", "09:00") };
  assert.equal(reminderState(avisado, now), "programado");
  assert.deepEqual(dueReminders([avisado], now), []);
  assert.equal(reminderState(avisado, new Date(chile("2026-12-19", "00:00"))), "terminado");
});

test("un recordatorio vencido no suena después del día del evento y reabrir parte de cero", () => {
  const late = new Date(chile("2026-12-25", "10:00"));
  const stale = { ...base, nextAt: chile("2026-12-17", "09:00") };
  assert.equal(reminderState(stale, late), "terminado");
  assert.deepEqual(dueReminders([stale], late), []);
  // Reabrir una vez-sola ya avisada, con el plazo ya empezado: vuelve a sonar ahora.
  const now = new Date(chile("2026-12-16", "10:00"));
  assert.equal(rescheduleReminder({ ...base, lastShownAt: null }, now), now.toISOString());
  assert.match(source("app/reminders-db.ts"), /done_at: null, last_shown_at: null/);
});

test("al abrir la app no salta la ventana: lo que ya sonaba queda callado hasta su siguiente hora", () => {
  const morning = new Date(chile("2026-12-16", "10:00"));
  const programmed = { ...base, id: 1, nextAt: chile("2026-12-16", "11:00") };
  const overdue = { ...base, id: 2, nextAt: chile("2026-12-16", "09:00") };
  // Antes de su hora no suena, aunque esté en su plazo.
  assert.deepEqual(dueReminders([programmed], morning), []);
  // El que ya estaba por sonar al abrir queda callado en esta visita.
  const quiet = new Set(quietOnOpen([programmed, overdue], morning));
  assert.deepEqual([...quiet], [reminderAlertKey(overdue)]);
  assert.deepEqual(dueReminders([programmed, overdue], morning, quiet), []);
  // Con la app abierta, el que llega a su hora avisa como siempre.
  assert.deepEqual(dueReminders([programmed, overdue], new Date(chile("2026-12-16", "11:00")), quiet).map(item => item.id), [1]);
  // Repetido o pospuesto (otra próxima hora): vuelve a avisar.
  const repeated = { ...overdue, nextAt: chile("2026-12-16", "10:30") };
  assert.deepEqual(dueReminders([repeated], new Date(chile("2026-12-16", "10:30")), quiet).map(item => item.id), [2]);
  assert.match(source("components/reminders.tsx"), /quietOnOpen\(data\.items/);
  assert.doesNotMatch(source("components/reminders.tsx"), /dueOnOpen/);
  // Los que se repiten no quedan callados para siempre: al abrir pasan a su siguiente hora.
  assert.match(source("components/reminders.tsx"), /item\.repeatEvery[\s\S]{0,300}send\(\{ action: "seen", id: item\.id \}\)[\s\S]{0,300}No se pudo reprogramar/);
});

test("frecuencia dicha por voz", () => {
  assert.equal(repeatFromWords("una vez"), 0);
  assert.equal(repeatFromWords(""), 0);
  assert.equal(repeatFromWords("cada día"), 1);
  assert.equal(repeatFromWords("todos los días"), 1);
  assert.equal(repeatFromWords("cada 2 horas"), -2);
  assert.equal(repeatFromWords("cada dos horas"), -2);
  assert.equal(repeatFromWords("cada hora"), -1);
  assert.equal(repeatFromWords("cada tres días"), 3);
  assert.equal(repeatFromWords(undefined, 4), -4);
  assert.equal(repeatFromWords(undefined, undefined, 2), 2);
});

test("validación: falta qué recordar o la fecha; la nota no necesita fecha", () => {
  assert.equal(cleanReminderInput({ eventDay: "2026-12-18" }).problem, "Falta qué hay que recordar.");
  assert.equal(cleanReminderInput({ text: "x" }).problem, "Falta la fecha (AAAA-MM-DD).");
  assert.equal(cleanReminderInput({ text: "x", eventDay: "2026-12-18", time: "9" }).problem, "La hora debe ser HH:MM.");
  const note = cleanReminderInput({ text: "Pedir anestesia", note: true, remindDays: 3, repeatEvery: 1 }).input;
  assert.deepEqual([note.eventDay, note.remindDays, note.repeatEvery], ["", 0, 0]);
  assert.equal(cleanReminderInput({ text: "x", eventDay: "2026-12-18", patientId: -3 }).input.patientId, null);
});

test("Niza: lo dictado se convierte en el recordatorio y pregunta lo que falta", () => {
  const today = "2026-12-10";
  const { body } = reminderBody({ text: "Revisar insumos", eventDate: "18 de diciembre", daysBefore: 3, frequency: "cada día", time: "a las ocho y media" }, today);
  assert.deepEqual({ ...body }, { text: "Revisar insumos", eventDay: "2026-12-18", time: "08:30", remindDays: 3, repeatEvery: 1, patientId: null, patientName: "", eventRepeat: "", note: false });
  assert.match(reminderBody({ text: "Revisar insumos" }, today).problem, /Pregunta qué día/);
  assert.match(reminderBody({ text: "x", eventDate: "el día del níspero" }, today).problem, /No entendí la fecha/);
  assert.match(reminderBody({ text: "x", eventDate: "2026-12-01" }, today).problem, /ya pasó/);
  assert.equal(reminderBody({ text: "Pedir anestesia", note: true }, today).body.note, true);
});

test("Niza: crear, consultar «¿qué recordatorios tengo?», marcar hecho y cambiar la frecuencia", async () => {
  const now = new Date(chile("2026-12-15", "10:00"));
  const store = [];
  const calls = [];
  const call = async body => {
    calls.push(body);
    if (!body) return { ok: true, data: { items: store } };
    if (body.action === "create") { const item = { ...body, id: store.length + 1, time: body.time ?? "09:00", nextAt: firstReminderAt(body, now), doneAt: null, lastShownAt: null }; store.push(item); return { ok: true, data: { item } }; }
    const item = store.find(entry => entry.id === body.id);
    if (body.action === "update") { Object.assign(item, body, { nextAt: rescheduleReminder({ ...item, ...body }, now) }); return { ok: true, data: { item } }; }
    if (body.action === "done") { item.doneAt = now.toISOString(); item.nextAt = null; return { ok: true, data: { item } }; }
    return { ok: false, data: { error: "?" } };
  };
  const created = await runLiveReminder("create_reminder", { text: "Revisar los insumos", eventDate: "2026-12-18", daysBefore: 3 }, call, "2026-12-15", now);
  assert.equal(created.saved, true);
  assert.match(created.summary, /3 días antes/);
  await runLiveReminder("create_reminder", { text: "Pedir anestesia", note: true }, call, "2026-12-15", now);
  const listed = await runLiveReminder("list_reminders", {}, call, "2026-12-15", now);
  assert.equal(listed.count, 2);
  assert.deepEqual(listed.reminders.map(item => item.status), ["avisando ahora", "nota"]);
  const changed = await runLiveReminder("update_reminder", { id: 1, frequency: "cada 2 horas" }, call, "2026-12-15", now);
  assert.equal(changed.done, true);
  assert.equal(store[0].repeatEvery, -2);
  assert.equal(store[0].eventDay, "2026-12-18", "lo que no cambió se conserva");
  await runLiveReminder("update_reminder", { id: 1, status: "hecho" }, call, "2026-12-15", now);
  assert.equal((await runLiveReminder("list_reminders", {}, call, "2026-12-15", now)).count, 1);
  // Uno de una sola vez ya avisado («Entendido») sigue pendiente para Niza hasta su día, igual que en Inicio.
  store.push({ ...store[0], id: 99, text: "Llamar al laboratorio", doneAt: null, nextAt: null, repeatEvery: 0, lastShownAt: now.toISOString() });
  const afterSeen = await runLiveReminder("list_reminders", {}, call, "2026-12-15", now);
  assert.equal(afterSeen.count, 2);
  assert.equal(afterSeen.reminders.find(item => item.id === 99).status, "programado");
  assert.equal((await runLiveReminder("update_reminder", {}, call, "2026-12-15", now)).done, false);
});

test("Niza tiene las funciones, eliminar pide el «sí» hablado y el manual trae ejemplos", () => {
  assert.deepEqual(liveReminderFunctions.map(fn => fn.name).sort(), [...liveReminderNames].sort());
  assert.match(source("lib/live-clinical.ts"), /liveReminderFunctions/);
  assert.match(source("lib/live-clinical.ts"), /fn\.name === "delete_reminder"/);
  const panel = source("components/gpt-live-panel.tsx");
  assert.match(panel, /item\.name === "delete_reminder" && !voiceApproved/);
  assert.match((source("app/api/live/session/route.ts") + source("lib/niza-instructions.ts")), /LIVE_REMINDER_INSTRUCTION/);
  const examples = NIZA_EXAMPLES.filter(item => item.topic === "recordatorios");
  assert.ok(examples.length >= 4);
  for (const example of examples) assert.equal(consultNizaManual({ query: example.phrase }).topics[0].id, "recordatorios", example.phrase);
  for (const example of examples.filter(item => item.call?.name === "create_reminder")) assert.ok(reminderBody(example.call.args, "2026-12-10").body, example.phrase);
});

test("ventana amarilla y panel en la app; tabla con migración y fuera de la copia de la ficha", () => {
  const page = source("app/page.tsx");
  assert.match(page, /<ReminderAlert /);
  assert.match(page, /<RemindersPanel /);
  const ui = source("components/reminders.tsx");
  assert.match(ui, /role="alertdialog"/);
  assert.match(ui, /bg-amber-100/);
  assert.match(ui, /speechSynthesis/);
  assert.match(ui, /Frecuencia y días/);
  assert.match(source("drizzle/0061_reminders.sql"), /CREATE TABLE IF NOT EXISTS `reminders`/);
  assert.match(source("db/schema.ts"), /sqliteTable\("reminders"/);
  assert.match(source("lib/drive-backup-tables.ts"), /\n {2}reminders: /);
  // Cada profesional ve solo los suyos.
  assert.match(source("app/reminders-db.ts"), /owner_id = \? AND person_id = \?/);
});

test("recordatorios: se relee la lista antes de decir «verificado» (datos ficticios)", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  let store = [];
  let next = 1;
  const make = (call) => async body => call(body);
  const call = async body => {
    if (!body) return { ok: true, data: { items: store } };
    if (body.action === "create") { const item = { id: next++, ...body, nextAt: now.toISOString(), doneAt: null, lastShownAt: null }; store.push(item); return { ok: true, data: { item } }; }
    if (body.action === "remove") { store = store.filter(item => item.id !== body.id); return { ok: true, data: {} }; }
    if (body.action === "update") { const item = store.find(entry => entry.id === body.id); Object.assign(item, body); return { ok: true, data: { item } }; }
    return { ok: false, data: { error: "?" } };
  };
  const created = await runLiveReminder("create_reminder", { text: "Revisar los insumos", eventDate: "2026-12-18", daysBefore: 3 }, make(call), "2026-12-15", now);
  assert.equal(created.verified, true);
  assert.equal(created.verifiedBy, "relectura");
  const changed = await runLiveReminder("update_reminder", { id: 1, frequency: "cada 2 horas" }, make(call), "2026-12-15", now);
  assert.equal(changed.verified, true);
  const deleted = await runLiveReminder("delete_reminder", { id: 1 }, make(call), "2026-12-15", now);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.verified, true);
});

test("recordatorios: si la lista releída no coincide o no se puede leer, no se dice verificado", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  // La escritura responde bien pero la lista no la trae: desacuerdo real.
  const lost = async body => body ? { ok: true, data: { item: { id: 5, ...body, nextAt: now.toISOString(), doneAt: null } } } : { ok: true, data: { items: [] } };
  const missing = await runLiveReminder("create_reminder", { text: "Pedir anestesia", eventDate: "2026-12-18" }, lost, "2026-12-15", now);
  assert.equal(missing.verificationFailed, true);
  // La lista no se puede leer: guardado, sin verificar.
  const blind = async body => body ? { ok: true, data: { item: { id: 5, ...body, nextAt: now.toISOString(), doneAt: null } } } : { ok: false, data: {} };
  const unread = await runLiveReminder("create_reminder", { text: "Pedir anestesia", eventDate: "2026-12-18" }, blind, "2026-12-15", now);
  assert.equal(unread.verificationUnavailable, true);
  assert.equal(unread.saved, true);
  // Un recordatorio que sigue en la lista tras eliminarlo no se da por eliminado.
  const stuck = async body => body ? { ok: true, data: {} } : { ok: true, data: { items: [{ id: 5, text: "x" }] } };
  assert.equal((await runLiveReminder("delete_reminder", { id: 5 }, stuck, "2026-12-15", now)).verificationFailed, true);
});


test("eliminar exige confirmación expresa en servidor y las notas permanentes se pueden reabrir", () => {
  const route = source("app/api/recordatorios/route.ts");
  assert.match(route, /if \(body\.confirmRemoval !== true\) return json/);
  assert.match(route, /confirmRemoval !== true[\s\S]*?await removeReminder\(who, id\)/);
  assert.match(source("components/reminders.tsx"), /window\.confirm\("¿Eliminar este recordatorio\?"\)\) void run\(\{ action: "remove", id: item\.id, confirmRemoval: true \}\)/);
  assert.match(source("lib/live-reminders.ts"), /call\(\{ action: "remove", id, confirmRemoval: true \}\)/);
  const db = source("app/reminders-db.ts");
  assert.match(db, /removed_at IS NULL AND \(event_day = '' OR event_repeat != '' OR event_day >= \?/);
});

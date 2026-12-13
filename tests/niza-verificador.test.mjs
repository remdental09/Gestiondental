import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pageLiveRead } from "../lib/live-read-pagination.ts";
import { verifyWrite, verifiedWriteNames } from "../lib/live-write-verify.ts";
import { operationPhase } from "../lib/live-orchestrator.ts";
import { summarizeToothMarks } from "../lib/live-chart.ts";

// Datos ficticios: ninguna ficha real.
const created = { created: true, appointment: { id: 7, patient_id: 3, day: "2027-01-05", time: "10:30", minutes: 30, reason: "Control" }, calendar: "ok", syncedToGoogle: true };
const agenda = rows => async (name, args) => { assert.equal(name, "list_app_appointments"); return { day: args.day, appointments: rows }; };
const row = (patch = {}) => ({ appointmentId: 7, patientId: 3, day: "2027-01-05", time: "10:30", minutes: 30, status: "agendada", ...patch });
const run = async (name, args, value, read) => JSON.parse(await verifyWrite(name, args, JSON.stringify(value), read));

test("cita nueva releída en la agenda: guardada y verificada", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, agenda([row()]));
  assert.equal(out.verified, true);
  assert.equal(out.saved, true);
  assert.equal(operationPhase(out), "verified_success");
});

test("si la agenda releída no tiene la cita, no se dice verificado ni se repite", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, agenda([row({ time: "11:00" })]));
  assert.equal(out.verified, false);
  assert.equal(out.verificationFailed, true);
  assert.equal(operationPhase(out), "failed");
});

test("lo guardado debe ser lo pedido: otra hora que la dicha no se verifica", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "09:00" }, created, agenda([row()]));
  assert.equal(out.verificationFailed, true);
});

test("una cita anulada en la relectura no cuenta como verificada", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, agenda([row({ status: "cancelada" })]));
  assert.equal(out.verificationFailed, true);
});

test("si no se puede releer: guardado, sin verificar (no es fallo)", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, async () => { throw new Error("red"); });
  assert.equal(out.verified, false);
  assert.equal(out.verificationUnavailable, true);
  assert.equal(operationPhase(out), "reported_success");
});

test("mover una cita se verifica en el día nuevo", async () => {
  const moved = { changed: true, appointment: { id: 7, patient_id: 3, day: "2027-01-06", time: "12:00", minutes: 30 }, googleSync: "ok" };
  let askedDay = "";
  const out = await run("move_app_appointment", { appointmentId: 7, patientId: 3, day: "2027-01-06", time: "12:00" }, moved, async (name, args) => { askedDay = args.day; return { appointments: [row({ day: "2027-01-06", time: "12:00" })] }; });
  assert.equal(askedDay, "2027-01-06");
  assert.equal(out.verified, true);
  assert.equal(operationPhase(out), "verified_success");
});

test("anular una cita se verifica con el estado releído y no se confunde con «desistió»", async () => {
  const out = await run("cancel_app_appointment", { appointmentId: 7, patientId: 3 }, { cancelled: true, appointmentId: 7, patientId: 3, status: "cancelada", googleSync: "ok" }, agenda([]));
  assert.equal(out.verified, true);
  assert.equal(operationPhase(out), "verified_success");
  // El profesional que dice «no» sigue siendo un paso normal.
  assert.equal(operationPhase({ cancelled: true }), "observed");
});

test("sin escritura (falta el sí, error) no se relee nada", async () => {
  let reads = 0;
  const read = async () => { reads++; return {}; };
  for (const value of [{ created: false, needsConfirmation: true }, { created: false, error: "Ese horario ya tiene una cita." }]) {
    assert.deepEqual(await run("create_appointment", {}, value, read), value);
  }
  assert.equal(reads, 0);
});

test("lo que ya viene verificado por su función se respeta tal cual", async () => {
  const value = { saved: true, verified: true, toothFDI: 36 };
  assert.deepEqual(await run("set_tooth_status", {}, value, agenda([])), value);
  assert.ok(!verifiedWriteNames.has("set_tooth_status"));
});

test("odontograma por piezas: verificado solo si cada pieza se releyó", () => {
  const actions = [{ name: "set_tooth_status", args: { toothFDI: 36 } }, { name: "set_tooth_status", args: { toothFDI: 37 } }];
  const all = summarizeToothMarks(actions, [{ saved: true, verified: true }, { saved: true, verified: true }]);
  assert.equal(all.verified, true);
  assert.equal(operationPhase(all), "verified_success");
  const one = summarizeToothMarks(actions, [{ saved: true, verified: true }, { saved: true }]);
  assert.equal(one.verified, false);
  assert.equal(operationPhase(one), "reported_success");
});

// Lectura larga (muchas citas del día): llega en fragmentos de transporte, como en /api/live/action.
const paged = value => async (name, args) => pageLiveRead(name, value, args.responseOffset ?? 0, args.responseVersion);
const manyRows = (extra = []) => ({ day: "2027-01-05", appointments: [...Array.from({ length: 80 }, (_, i) => row({ appointmentId: 100 + i, status: "cancelada", reason: "Motivo ficticio largo ".repeat(2) })), ...extra] });

test("una lista larga llega en fragmentos: se arma completa antes de comparar", async () => {
  const value = manyRows([row()]);
  assert.ok(JSON.stringify(value).length > 6000);
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, paged(value));
  assert.equal(out.verified, true);
});

test("una lista larga sin la cita sigue siendo un desacuerdo real", async () => {
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, paged(manyRows()));
  assert.equal(out.verificationFailed, true);
});

test("una lectura incompleta o que cambió no es un desacuerdo: queda sin verificar", async () => {
  const value = manyRows([row()]);
  const flaky = async (name, args) => (args.responseOffset ? { readChanged: true, message: "cambió" } : pageLiveRead(name, value, 0, undefined));
  const out = await run("create_appointment", { patientId: 3, day: "2027-01-05", time: "10:30" }, created, flaky);
  assert.equal(out.verified, false);
  assert.equal(out.verificationUnavailable, true);
  assert.equal(out.verificationFailed, undefined);
});

test("el panel relee las citas y Niza recibe la regla de «verificado»", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /verifiedWriteNames\.has\(item\.name\)\) output = await trace\.run\("post_read"/);
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.match(readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8"), /VERIFY_INSTRUCTION/);
});

// ---- Ingreso de paciente (datos ficticios) ----
const closed = { filled: true, created: true, saved: true, inProgress: false, patientId: 12, name: "Paciente Ficticio Uno", written: ["nombre"] };
const record12 = (name = "Paciente Ficticio Uno") => async (readName, args) => { assert.equal(readName, "get_patient_record"); assert.equal(args.patientId, 12); return { found: true, patient: { id: 12, name }, evolutions: [] }; };

test("ingreso cerrado: la ficha releída con el mismo nombre queda verificada", async () => {
  const out = await run("fill_new_patient_form", {}, closed, record12());
  assert.equal(out.verified, true);
  assert.equal(operationPhase(out), "verified_success");
});

test("ingreso cerrado: si la ficha no está o el nombre no coincide, no se dice verificado", async () => {
  assert.equal((await run("fill_new_patient_form", {}, closed, record12("Otro Nombre"))).verificationFailed, true);
  assert.equal((await run("fill_new_patient_form", {}, closed, async () => ({ found: false, error: "No encontré esa ficha." }))).verificationFailed, true);
  const unavailable = await run("fill_new_patient_form", {}, closed, async () => { throw new Error("red"); });
  assert.equal(unavailable.verificationUnavailable, true);
});

test("ingreso en curso (faltan preguntas) no se relee", async () => {
  let reads = 0;
  const value = { ...closed, inProgress: true, nextQuestion: "¿Cuál es el RUT?" };
  assert.deepEqual(await run("fill_new_patient_form", {}, value, async () => { reads++; return {}; }), value);
  assert.equal(reads, 0);
});

test("ingreso con guardado directo (sin saved ni inProgress) también se relee", async () => {
  const direct = { created: true, patientId: 12, name: "Paciente Ficticio Uno" };
  const out = await run("fill_new_patient_form", {}, direct, record12());
  assert.equal(out.verified, true);
  const open = { created: true, inProgress: true, patientId: 12, name: "Paciente Ficticio Uno" };
  assert.equal((await run("fill_new_patient_form", {}, open, record12())).verified, undefined);
});

test("una edición verificada de recordatorio cuenta como éxito verificado", () => {
  assert.equal(operationPhase({ done: true, updated: true, verified: true }), "verified_success");
  assert.equal(operationPhase({ done: true, updated: true }), "reported_success");
});

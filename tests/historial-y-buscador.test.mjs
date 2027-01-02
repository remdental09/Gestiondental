import test from "node:test";
import assert from "node:assert/strict";
import { buildPatientTimeline, filterTimeline } from "../lib/patient-timeline.ts";
import { isSearchShortcut, rememberPatient, searchPatients } from "../lib/patient-search.ts";
import { tabAllowed } from "../lib/role-policy.ts";
import { buildAppUrl, parseAppUrl } from "../lib/app-url.ts";

// Datos inventados: ninguna ficha real.
const patients = [
  { id: 1, name: "Ana Prueba Muñoz Soto", rut: "11.111.111-1", phone: "+56 9 1111 2222" },
  { id: 2, name: "Bruno Ejemplo Rojas Díaz", rut: "22222222-2", phone: "" },
  { id: 3, name: "Mariana Ficticia Pérez Lagos", rut: "", phone: "+56 9 3333 4444" },
];

test("buscador: nombre sin tildes, en cualquier orden, y primero lo que empieza así", () => {
  assert.deepEqual(searchPatients(patients, "munoz ana").map(p => p.id), [1]);
  assert.deepEqual(searchPatients(patients, "ana").map(p => p.id), [1, 3]);
  assert.deepEqual(searchPatients(patients, "  "), []);
  assert.deepEqual(searchPatients(patients, "zzz"), []);
});

test("buscador: RUT con o sin puntos y teléfono", () => {
  assert.deepEqual(searchPatients(patients, "111111111").map(p => p.id), [1]);
  assert.deepEqual(searchPatients(patients, "22.222.222").map(p => p.id), [2]);
  assert.deepEqual(searchPatients(patients, "9 3333 4444").map(p => p.id), [3]);
});

test("buscador: atajos y fichas recientes", () => {
  const key = (over) => ({ key: "k", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over });
  assert.ok(isSearchShortcut(key({ metaKey: true }), { mac: true, typing: true }));
  assert.ok(!isSearchShortcut(key({ ctrlKey: true }), { mac: true, typing: true }), "en Mac, Ctrl K es del campo de texto");
  assert.ok(isSearchShortcut(key({ ctrlKey: true }), { mac: false, typing: false }));
  assert.ok(isSearchShortcut(key({ key: "/" }), { mac: false, typing: false }));
  assert.ok(!isSearchShortcut(key({ key: "/" }), { mac: false, typing: true }));
  assert.ok(!isSearchShortcut(key({}), { mac: false, typing: false }));
  assert.deepEqual(rememberPatient([2, 1, 3, 4, 5], 3), [3, 2, 1, 4, 5]);
  assert.deepEqual(rememberPatient([1, 2, 3, 4, 5], 9), [9, 1, 2, 3, 4]);
});

const base = {
  clinical: true,
  patientName: "Ana Prueba Muñoz Soto",
  events: [], appointments: [], attendance: {}, marks: { confirmed: {}, declined: [], sent: {} },
  notes: [], documents: [], budgets: [], payments: [], controls: [], examDates: [], images: [],
  now: new Date("2026-06-15T15:00:00Z"),
};
const all = { kind: "todo", month: "", showAnnulled: false };

test("historial: la cita de la ficha y su copia de Calendar son una sola visita con sus marcas", () => {
  const entries = buildPatientTimeline({ ...base,
    events: [
      { id: -7, title: "Ana Prueba Muñoz Soto · Control", startAt: "2026-06-10T14:00:00.000Z", status: "confirmed" },
      { id: 40, title: "Ana Prueba Muñoz Soto · Control", startAt: "2026-06-10T14:00:00.000Z", status: "confirmed" },
    ],
    attendance: { "app:7": "atendida" },
    marks: { confirmed: {}, declined: [], sent: { 40: "2026-06-09T13:00:00.000Z" } },
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, "Control");
  assert.equal(entries[0].time, "10:00");
  assert.deepEqual(entries[0].badges.map(b => b.text), ["Atendida"]);
  assert.match(entries[0].lines[0], /09-06-2026 a las 09:00/);
});

test("historial: una cita pasada sin marca queda «sin registrar», no como atendida ni inasistida", () => {
  const [past, next] = buildPatientTimeline({ ...base, events: [
    { id: 1, title: "Evaluación", startAt: "2026-06-01T14:00:00.000Z", status: "confirmed" },
    { id: 2, title: "Control", startAt: "2026-06-20T14:00:00.000Z", status: "confirmed" },
  ] });
  assert.equal(past.badges[0].text, "Asistencia sin registrar");
  assert.equal(past.upcoming, false);
  assert.equal(next.badges[0].text, "Agendada");
  assert.equal(next.upcoming, true);
});

test("historial: un control agendado va dentro de su cita; uno sin cita se muestra aparte", () => {
  const entries = buildPatientTimeline({ ...base,
    appointments: [{ id: 7, day: "20-06-2026", time: "10:00", reason: "Control" }],
    events: [{ id: -7, title: "Ana Prueba Muñoz Soto · Control", startAt: "2026-06-20T14:00:00.000Z", status: "confirmed" }],
    controls: [
      { id: 1, dueOn: "2026-06-20", reason: "Revisión de sutura", note: "", status: "agendado", appointmentId: 7 },
      { id: 2, dueOn: "2026-05-01", reason: "Higiene", note: "", status: "pendiente", appointmentId: 0 },
      { id: 3, dueOn: "2026-07-01", reason: "Descartado", note: "", status: "descartado", appointmentId: null },
    ],
  });
  assert.equal(entries.length, 3);
  const visit = entries.find(e => e.kind === "cita");
  assert.ok(visit.lines.includes("Control: Revisión de sutura"));
  assert.ok(visit.badges.some(b => b.text === "Control"));
  assert.deepEqual(entries.find(e => e.key === "control:2").badges.map(b => b.text), ["Pendiente", "Fecha pasada"]);
  assert.equal(entries.find(e => e.key === "control:3").annulled, true);
});

test("historial: orden, anuladas ocultas, filtros por tipo y mes, sin fecha al final", () => {
  const entries = buildPatientTimeline({ ...base,
    notes: [
      { id: 1, title: "Evolución", body: "Texto de prueba.", clinicalDate: "2026-05-02", recordedAt: "2026-05-02T15:30:00.000Z" },
      { id: 2, title: "Evolución", body: "Anulada de prueba.", clinicalDate: "2026-06-02", status: "anulada" },
      { id: 3, title: "Evolución", body: "Importada sin fecha." },
    ],
    payments: [{ id: 1, budgetId: 5, amount: 40000, method: "debito", concept: "Abono", paidOn: "2026-06-03" }],
    budgets: [{ id: 5, title: "Plan de prueba", status: "Aprobado", createdOn: "2026-05-01", items: [{ label: "Prestación", amount: 100000, discountPercent: 10 }] }],
  });
  const view = filterTimeline(entries, all);
  assert.deepEqual(view.past.map(d => d.day), ["2026-06-03", "2026-05-02", "2026-05-01", ""]);
  assert.equal(view.annulled, 1);
  assert.deepEqual(view.months, ["2026-06", "2026-05"]);
  assert.equal(filterTimeline(entries, { ...all, showAnnulled: true }).counts.evolucion, 3);
  assert.equal(filterTimeline(entries, { ...all, kind: "pago" }).shown, 1);
  assert.equal(filterTimeline(entries, { ...all, month: "2026-05" }).shown, 2);
  const payment = entries.find(e => e.kind === "pago");
  assert.match(payment.title, /\$40\.000/);
  assert.equal(payment.badges[0].text, "Débito");
  assert.ok(payment.lines.includes("Plan: Plan de prueba"));
  assert.match(entries.find(e => e.kind === "presupuesto").lines[0], /\$90\.000/);
});

test("historial: la fecha es la de Chile y una hora de otro día no se atribuye a la atención", () => {
  const entries = buildPatientTimeline({ ...base,
    documents: [{ id: 1, title: "Receta médica", status: "anulado", createdAt: "2026-06-10T01:30:00.000Z", revokedAt: "2026-06-11T15:00:00.000Z", revokedReason: "anulado" }],
    notes: [{ id: 1, title: "Evolución", body: "Registrada después.", clinicalDate: "2026-06-01", recordedAt: "2026-06-05T15:00:00.000Z" }],
    images: [{ id: 1, kind: "Radiografía", name: "a", addedOn: "2026-06-09" }, { id: 2, kind: "Radiografía", name: "b", addedOn: "2026-06-09" }],
  });
  const document = entries.find(e => e.kind === "documento");
  assert.equal(document.day, "2026-06-09");
  assert.equal(document.annulled, true);
  assert.equal(entries.find(e => e.kind === "evolucion").time, "");
  assert.equal(entries.find(e => e.kind === "imagen").title, "2 imágenes · Radiografía");
});

test("historial: Recepción no recibe nada clínico aunque llegue en los datos", () => {
  const entries = buildPatientTimeline({ ...base, clinical: false,
    notes: [{ id: 1, title: "Evolución", body: "Clínico.", clinicalDate: "2026-06-01" }],
    documents: [{ id: 1, title: "Receta médica", status: "emitido", createdAt: "2026-06-01T15:00:00.000Z" }],
    examDates: [{ id: 1, recordedAt: "2026-06-01T15:00:00.000Z" }],
    images: [{ id: 1, kind: "Radiografía", name: "a", addedOn: "2026-06-01" }],
    payments: [{ id: 1, budgetId: null, amount: 1000, method: "Efectivo", concept: "Abono", paidOn: "2026-06-01" }],
  });
  assert.deepEqual(entries.map(e => e.kind), ["pago"]);
});

test("historial: la pestaña está disponible para los roles y tiene dirección propia", () => {
  assert.ok(tabAllowed("recepcion", "historial"));
  assert.ok(tabAllowed("asistente", "historial"));
  assert.ok(!tabAllowed("recepcion", "evoluciones"));
  const url = buildAppUrl({ section: "Ficha clínica", patientId: 9, tab: "historial" });
  assert.equal(url, "/?paciente=9&seccion=historial");
  assert.equal(parseAppUrl(url.slice(1)).tab, "historial");
});

test("buscador: el corte por lotes respeta la prioridad, la estabilidad de empates y los límites", () => {
  const repeated = Array(30).fill(patients).flat();
  for (const query of ["ana", "á", "munoz ana", "111111111", "9 3333 4444", "zzz"]) {
    const allMatches = searchPatients(repeated, query, repeated.length);
    for (const limit of [0, 1, 2, 5, 8, 30, 31]) {
      assert.deepEqual(searchPatients(repeated, query, limit), allMatches.slice(0, limit));
    }
  }
  assert.deepEqual(searchPatients([...Array(30).fill(patients[2]), patients[0]], "ana", 1), [patients[0]]);
});

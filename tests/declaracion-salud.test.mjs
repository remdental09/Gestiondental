import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HEALTH_QUESTIONS, parseHealthDeclaration, declarationToAnamnesis, declarationHighlights, readHealthDeclaration } from "../lib/health-declaration.ts";
import { anamnesisAlerts, normalizeAnamnesis } from "../lib/anamnesis.ts";

// Datos ficticios: ninguna respuesta corresponde a un paciente real.
const allNo = () => Object.fromEntries(HEALTH_QUESTIONS.map(q => [q.id, { a: "no", d: "" }]));
const base = (answers = allNo(), extra = {}) => ({ answers, pregnancy: "no-aplica", signer: "Persona Ficticia", accepted: true, ...extra });
const NOW = new Date("2026-12-09T15:00:00Z");

test("exige responder todas las preguntas, embarazo, firma y aceptación", () => {
  const partial = allNo(); delete partial.diabetes;
  assert.equal(parseHealthDeclaration(base(partial), NOW).ok, false);
  assert.equal(parseHealthDeclaration(base(allNo(), { pregnancy: "" }), NOW).ok, false);
  assert.equal(parseHealthDeclaration(base(allNo(), { accepted: false }), NOW).ok, false);
  assert.equal(parseHealthDeclaration(base(allNo(), { signer: " " }), NOW).ok, false);
  const ok = parseHealthDeclaration(base(), NOW);
  assert.equal(ok.ok, true);
  // Queda guardado el texto exacto aceptado, con el consentimiento para que lo vea el personal de la clínica.
  assert.match(ok.value.accepted, /Declaro que la información entregada es verdadera/);
  assert.match(ok.value.accepted, /personal de la clínica/);
  assert.match(ok.value.accepted, /Ley 19\.628/);
});

test("el detalle solo se guarda cuando la respuesta es sí y se recorta", () => {
  const answers = allNo();
  answers.diabetes = { a: "no", d: "no debería guardarse" };
  answers.alergias = { a: "si", d: "x".repeat(900) };
  const r = parseHealthDeclaration(base(answers), NOW);
  assert.ok(r.ok);
  assert.equal(r.value.answers.diabetes.d, "");
  assert.equal(r.value.answers.alergias.d.length, 300);
});

test("todo «No»: queda como «niega», sin alertas y sin enfermedades inventadas", () => {
  const r = parseHealthDeclaration(base(), NOW); assert.ok(r.ok);
  const a = normalizeAnamnesis(declarationToAnamnesis(r.value));
  assert.match(a.allergies, /^Niega/);
  assert.equal(a.anticoagulants, "no");
  assert.deepEqual(a.conditions, []);
  assert.equal(a.anesthesiaReactions, "");
  assert.match(a.observations, /Niega: hipertensión, diabetes, enfermedad cardíaca/);
  assert.match(a.observations, /Pendiente de confirmar/);
  assert.deepEqual(anamnesisAlerts(a), []);
  assert.deepEqual(declarationHighlights(r.value), []);
});

test("alergia y anticoagulante declarados generan las alertas destacadas de la ficha", () => {
  const answers = allNo();
  answers.alergias = { a: "si", d: "Penicilina, ronchas" };
  answers.anticoagulantes = { a: "si", d: "Aspirina 100 mg" };
  answers.diabetes = { a: "si", d: "Tipo 2" };
  const r = parseHealthDeclaration(base(answers, { pregnancy: "embarazada" }), NOW); assert.ok(r.ok);
  const a = normalizeAnamnesis(declarationToAnamnesis(r.value));
  const alerts = anamnesisAlerts(a);
  assert.ok(alerts.includes("Alergias: Penicilina, ronchas"));
  assert.ok(alerts.includes("Usa anticoagulantes / antiagregantes"));
  assert.ok(alerts.includes("Diabetes"));
  assert.ok(alerts.includes("Embarazo"));
  assert.match(a.medications, /Anticoagulante\/antiagregante: Aspirina 100 mg/);
  const hl = declarationHighlights(r.value);
  assert.ok(hl.includes("⚠ Alergia: Penicilina, ronchas"));
  assert.ok(hl.includes("⚠ Anticoagulantes/antiagregantes: Aspirina 100 mg"));
  assert.ok(hl.includes("Diabetes: Tipo 2"));
  assert.ok(hl.includes("⚠ Embarazada"));
});

test("una declaración dañada no se inventa", () => {
  assert.equal(readHealthDeclaration("{no es json"), null);
  assert.equal(readHealthDeclaration(null), null);
  const r = parseHealthDeclaration(base(), NOW); assert.ok(r.ok);
  assert.deepEqual(readHealthDeclaration(JSON.stringify(r.value)), r.value);
});

test("el formulario público pide la declaración y el servidor la valida y guarda", () => {
  const src = readFileSync(new URL("../app/api/ingreso-paciente/route.ts", import.meta.url), "utf8");
  assert.match(src, /healthSection\(input\)/);
  assert.match(src, /esc\(HEALTH_CONSENT_TEXT\)/);
  assert.match(src, /parseHealthDeclaration\(body\.health\)/);
  assert.equal((src.match(/submittedHealth,/g) || []).length, 2);
  const clinical = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
  assert.match(clinical, /saveAnamnesis\(ownerId, p\.id, declarationToAnamnesis\(intakeHealth\)\)/);
  assert.match(readFileSync(new URL("../drizzle/0059_intake_health_declaration.sql", import.meta.url), "utf8"), /ADD COLUMN `submitted_health`/);
});

test("todo «Sí» con el detalle más largo cabe completo en la anamnesis (sin recortes)", () => {
  const answers = Object.fromEntries(HEALTH_QUESTIONS.map(q => [q.id, { a: "si", d: `${q.id} ${"x".repeat(400)}` }]));
  const r = parseHealthDeclaration(base(answers, { signer: "N".repeat(120) }), NOW); assert.ok(r.ok);
  const proposed = declarationToAnamnesis(r.value);
  const saved = normalizeAnamnesis(proposed);
  for (const key of Object.keys(proposed)) assert.deepEqual(saved[key], proposed[key], `se recortó ${key}`);
  assert.match(saved.otherConditions, /Cáncer \/ quimio o radioterapia: cancer x+/);
  assert.match(saved.observations, /Pendiente de confirmar en la consulta\.$/);
});

test("si la anamnesis no se guarda, la ficha se deshace y el preingreso queda pendiente", () => {
  const clinical = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
  const save = clinical.indexOf("saveAnamnesis(ownerId, p.id, declarationToAnamnesis(intakeHealth))");
  const link = clinical.indexOf("db.update(patientIntakeLinks).set({ patientId: p.id })");
  assert.ok(save > 0 && link > save, "la declaración se copia antes de asociar el preingreso");
  assert.match(clinical.slice(save, link), /db\.delete\(patients\)[\s\S]*No se pudo copiar la declaración de salud/);
});

test("la vista de antecedentes no muestra lo negado, pero la declaración lo conserva", async () => {
  const { anamnesisSummary } = await import("../lib/anamnesis.ts");
  const answers = allNo(); answers.bruxismo = { a: "si", d: "De noche" };
  const a = declarationToAnamnesis({ answers, pregnancy: "no-aplica", signer: "Persona Ficticia", declaredAt: "2026-12-17T10:00:00Z" });
  assert.match(a.observations, /Niega:/);
  const obs = anamnesisSummary(a).find(([k]) => k === "Observaciones")[1];
  assert.doesNotMatch(obs, /Niega|diabetes/);
  assert.match(obs, /Bruxismo: De noche/);
});

test("el resumen de antecedentes omite los «No» y deja lo afirmativo", async () => {
  const { anamnesisSummary, emptyAnamnesis } = await import("../lib/anamnesis.ts");
  const a = { ...emptyAnamnesis(), anticoagulants: "no", bruxism: "no", gumBleeding: "no", smoking: "No", pregnancy: "no-aplica", surgeries: "Apendicitis", medications: "Eutirox 75 mg" };
  assert.deepEqual(anamnesisSummary(a), [["Medicamentos", "Eutirox 75 mg"], ["Cirugías", "Apendicitis"]]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { structureTranscript, proposeFromTranscript, includedTeeth } from "../lib/dictation/proposal.ts";
import { suggestPrestaciones } from "../lib/dictation/prestaciones.ts";
import { eventsFrom } from "../lib/dictation/tooth-model.ts";

// Hallazgos de la segunda revisión independiente de la rama de coherencia dictado–odontograma–arancel. Textos ficticios.
const odo = (proposal) => proposal.odontogram.map((item) => `${item.tooth} ${item.kind}${item.surface ? ` ${item.surface}` : ""}${item.status ? ` ${item.status}` : ""}${item.foundation ? `:${item.foundation}` : ""}${item.advisory ? " [aviso]" : ""}`);
const today = { today: "2026-12-06" };

test("corona sobre el pilar de un puente: es diente natural, no implante", () => {
  const items = odo(structureTranscript("Se cementa corona definitiva de zirconio sobre el pilar 1.4 del puente.", today));
  assert.ok(!items.some((item) => /Implante|implant/.test(item)), items.join(" | "));
  // Con torque o tornillo, el pilar sí es de implante.
  assert.ok(odo(structureTranscript("Se instala corona en la pieza 1.6 sobre el pilar con torque de 30 newton.", today)).includes("16 crown Corona:implant"));
});

test("instalación de implante elegida por la IA: se conserva con la pieza dictada sin punto o con pilar de cicatrización", () => {
  const sinPunto = suggestPrestaciones([], ["Se instala implante en 36 con pilar de cicatrización."], [{ text: "Instalación de implante", evidence: "Se instala implante en 36", code: "5011001" }], "Se instala implante Neodent en 36 con pilar de cicatrización.");
  assert.ok(sinPunto.some((item) => item.code === "5011001"));
  const conPilar = suggestPrestaciones([], ["Se coloca en 3.6 un implante Neodent y pilar de cicatrización."], [{ text: "Instalación de implante pieza 3.6", evidence: "Se coloca en 3.6 un implante Neodent y pilar de cicatrización.", code: "5011001" }], "Se coloca en 3.6 un implante Neodent y pilar de cicatrización.");
  assert.ok(conPilar.some((item) => item.code === "5011001"));
});

test("cierre de chimenea con composite no se traga la obturación dictada a continuación", () => {
  assert.equal(eventsFrom(["Se realiza cierre de chimenea con composite y obturación oclusal en la pieza 2.6."]).surfaceWork, true);
  assert.equal(eventsFrom(["Se realiza cierre de chimenea con composite A2."]).surfaceWork, false);
});

test("sellante sin cara en un molar: va en oclusal pero sin marcar, para confirmar la cara", () => {
  assert.deepEqual(odo(structureTranscript("Se coloca sellante en la pieza 1.6.", today)), ["16 surface O [aviso]"]);
});

test("«incluida» solo alcanza a las piezas de su enumeración", () => {
  assert.deepEqual([...includedTeeth("Se observa caries en 1.6, 1.7, 3.8 incluida.")], [38]);
  assert.deepEqual([...includedTeeth("En el escáner se observan las piezas 1.8 y 2.8 ausentes, y las piezas 1.7, 3.8 y 4.8 incluidas.")].sort(), [17, 38, 48]);
  assert.deepEqual([...includedTeeth("Se observan las piezas 1.7, 3.8 y 4.8 incluidas.")].sort(), [17, 38, 48]);
});

test("un deseo o plan del paciente en el plan no se mueve al motivo", async () => {
  const plan = "Paciente refiere que desea evaluar implantes a futuro. Se indica control.";
  const mock = { id: "mock", model: "mock", async complete() { return JSON.stringify({ nota: { motivo: "", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: "Se realiza destartraje.", plan, indicaciones: "", presupuesto: "" }, hallazgos: [], procedimientos: [], presupuesto: [], ficha: [], texto_corregido: plan, periodonto: [], pagos: [], citas: [], diagnosticos: [], diagnosticos_sugeridos: [], dudas: [], actos: [], lista_clinica: [] }); } };
  const { proposal } = await proposeFromTranscript({ transcript: `${plan} Se realiza destartraje.`, chart: [] }, mock, () => {}, today);
  assert.match(proposal.evolution.body, /Plan de tratamiento\nPaciente refiere que desea evaluar implantes a futuro/);
});

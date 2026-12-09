import test from "node:test";
import assert from "node:assert/strict";
import { cleanStoredNoteBody, looksLikeEditorJson, richTextToPlain } from "../lib/rich-text.ts";
import { buildNoteRows, importedEvolutionBody } from "../lib/patient-import.ts";
import { importedNoteBody, plainNoteText } from "../lib/platform-import.ts";

// Textos inventados (sin datos de pacientes), con la forma que exportan otras plataformas.
const delta = text => JSON.stringify({ ops: [{ insert: text }] });

test("Quill Delta simple → texto", () => {
  assert.equal(richTextToPlain(delta("Obturaciones\n")), "Obturaciones");
  assert.equal(richTextToPlain(delta("limpieza,seguir con caries\n")), "limpieza,seguir con caries");
});

test("Delta con varios insertos, formato y viñetas conserva los saltos de línea", () => {
  const raw = JSON.stringify({ ops: [{ insert: "Control " }, { insert: "pieza 1.6", attributes: { bold: true } }, { insert: "\nResina\n" }, { insert: "anestesia" }, { insert: "\n", attributes: { list: "bullet" } }, { insert: { image: "x.png" } }] });
  assert.equal(richTextToPlain(raw), "Control pieza 1.6\nResina\n• anestesia");
});

test("Delta con saltos de línea reales dentro de las comillas (JSON inválido) también se lee", () => {
  const raw = '{"ops":[{"insert":"limpieza, pto y tiene\nunas heridas en el paladar\\n"}]}';
  assert.equal(richTextToPlain(raw), "limpieza, pto y tiene\nunas heridas en el paladar");
});

test("Delta cortado se rescata a partir de los insertos", () => {
  assert.equal(richTextToPlain('{"ops":[{"insert":"pd 30, puede ser incrustación o corona\\n"},{"insert":"contr'), "pd 30, puede ser incrustación o corona\ncontr");
});

test("Delta guardado dos veces como texto JSON", () => {
  assert.equal(richTextToPlain(JSON.stringify(delta("se hizo incrustación\n"))), "se hizo incrustación");
});

test("ProseMirror y texto común", () => {
  assert.equal(richTextToPlain(JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hola" }] }] })), "Hola");
  assert.equal(richTextToPlain("Texto normal {con llaves}"), "Texto normal {con llaves}");
  assert.equal(looksLikeEditorJson("[1, 2]"), false);
  assert.equal(richTextToPlain("[pendiente] revisar"), "[pendiente] revisar");
});

test("Importar pacientes (planilla): la evolución se guarda como texto y el id no cambia", () => {
  const rut = "11111111-1";
  const mapping = ["rut", "fechaAtencion", "evolucion"];
  const [row] = buildNoteRows([[rut, "08/11/2024", delta("Obturaciones\n")]], mapping, new Set([rut]), 2, new Date("2026-12-09T12:00:00Z"));
  assert.equal(row.text, "Obturaciones");
  const [plain] = buildNoteRows([[rut, "08/11/2024", "Obturaciones"]], mapping, new Set([rut]), 2, new Date("2026-12-09T12:00:00Z"));
  assert.notEqual(row.requestId, plain.requestId, "el id sigue saliendo del texto original: reimportar no duplica lo ya importado");
});

test("Importar desde otra plataforma usa el mismo traductor", () => {
  assert.equal(plainNoteText(delta("cervical\n")), "cervical");
});

test("Limpieza de evoluciones ya guardadas: ambos formatos de importación", () => {
  const platform = `${delta("Obturaciones\n")}\n\n— Importada desde la plataforma anterior · profesional: Dra. Prueba.`;
  assert.equal(cleanStoredNoteBody(platform), importedNoteBody({ text: "Obturaciones", professional: "Dra. Prueba", zoneText: "" }));
  const sheet = importedEvolutionBody({ text: delta("cervical\n"), professional: "", pieza: "" }, "Dentalsoft u otro sistema");
  assert.equal(cleanStoredNoteBody(sheet), "Importada desde Dentalsoft u otro sistema\n\ncervical");
  // Un salto doble real dentro del JSON parte el bloque: igual se limpia y se conserva la procedencia.
  const split = '{"ops":[{"insert":"primera línea\n\nsegunda\\n"}]}\n\n— Importada desde la plataforma anterior.';
  assert.equal(cleanStoredNoteBody(split), "primera línea\n\nsegunda\n\n— Importada desde la plataforma anterior.");
});

test("Limpieza no toca evoluciones normales", () => {
  const body = "Procedimientos realizados\nResina oclusal pieza 1.6";
  assert.equal(cleanStoredNoteBody(body), body);
  const quoted = 'Paciente dice "ops": nada más';
  assert.equal(cleanStoredNoteBody(quoted), quoted);
});

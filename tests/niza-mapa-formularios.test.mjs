import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIELD_NAMES, FormOutlineGate, NIZA_FORMS, formGuideForOrder, otherFieldNames, pickByFieldName } from "../lib/niza-form-map.ts";
import { formProgress, newGuide, pickBox, planForm, splitByBoxNames } from "../lib/live-form.ts";
import { fieldProblem, fieldValue } from "../lib/live-ui.ts";
import { liveScreenState } from "../lib/live-screen.ts";
import { orderGuide } from "../lib/niza-order-guide.ts";
import { rutCue } from "../lib/live-rut-field.ts";
import { inEngine } from "../lib/niza-engines.ts";

const box = (label, value = "", extra = {}) => ({ label, value, kind: "texto", ...extra });
const editar = () => NIZA_FORMS.find(form => form.id === "editar_datos").fields.map(label => box(label));

test("mapa: los nombres de cajas, botones y ventanas existen tal cual en el código", () => {
  for (const form of NIZA_FORMS) {
    const code = [...form.files, "app/page.tsx"].map(file => readFileSync(new URL("../" + file, import.meta.url), "utf8")).join("\n");
    for (const text of [form.title, form.save, form.button, ...(form.via ? [form.via.title, form.via.button] : []), ...form.fields]) assert.ok(code.includes(text), `${form.id}: «${text}» ya no está en ${form.files.join(", ")}`);
  }
});

test("mapa: la caja se encuentra como la nombra el profesional", () => {
  for (const [said, label] of [["celular", "Número de teléfono"], ["teléfono celular", "Número de teléfono"], ["WhatsApp", "Número de teléfono"], ["dirección", "Calle y número"], ["su domicilio", "Calle y número"], ["mail", "Correo electrónico"], ["e-mail", "Correo electrónico"], ["sexo", "Género"], ["estudios", "Nivel educacional"], ["isapre", "Previsión"], ["seguro", "Aseguradora"], ["depto", "Block, departamento u oficina"], ["país", "País"], ["comuna", "Comuna"]])
    assert.equal(pickBox(said, editar()).match?.label, label, said);
  assert.equal(pickBox("motivo", editar()).match, undefined, "lo que no existe no se adivina");
  assert.deepEqual(pickByFieldName("teléfono", [{ label: "Teléfono" }, { label: "Celular (opcional)" }]).ambiguous, ["Teléfono", "Celular (opcional)"]);
});

test("mapa: un dictado largo va a cada caja y no se pega en la anterior", () => {
  const { parts, rest } = splitByBoxNames("teléfono 9 1234 5678, dirección Los Leones 200, departamento 41, comuna Providencia, fecha de nacimiento 5 de mayo de 1970, sexo femenino, profesión contadora", editar());
  assert.equal(rest, "");
  assert.deepEqual(parts.map(part => [part.label, part.text]), [["Número de teléfono", "9 1234 5678"], ["Calle y número", "Los Leones 200"], ["Block, departamento u oficina", "41"], ["Comuna", "Providencia"], ["Fecha de nacimiento", "5 de mayo de 1970"], ["Género", "femenino"], ["Profesión u ocupación", "contadora"]]);
  // Una palabra del relato que coincide con otro nombre no corta la frase.
  assert.deepEqual(splitByBoxNames("vive en la dirección de su hija", [box("Observaciones"), box("Calle y número")]).parts, []);
  // Si el formulario ya tiene una caja con ese nombre, el nombre alternativo no la pisa.
  assert.ok(!otherFieldNames("Fecha de nacimiento", ["Fecha de nacimiento", "Nacimiento"]).includes("nacimiento"));
  const plan = planForm(editar(), { fields: [{ label: "celular", text: "9 1234 5678" }] }, newGuide("x"));
  assert.deepEqual(plan.writes, [{ label: "Número de teléfono", text: "9 1234 5678" }]);
  assert.equal(formProgress(editar(), plan.guide, true).done, true);
});

test("mapa: ningún nombre alternativo salta la verificación del RUT", () => {
  for (const { said } of FIELD_NAMES) for (const name of said) assert.doesNotMatch(name, /carnet|cedula|documento/), assert.doesNotMatch(name, rutCue);
});

test("teléfono dictado en palabras queda en cifras; en cifras no se toca", () => {
  const tel = { type: "tel" };
  assert.equal(fieldValue(tel, "Número de teléfono", "nueve ocho siete seis cinco cuatro tres dos uno"), "9 8765 4321");
  assert.equal(fieldValue(tel, "Número de teléfono", "9 1234 5678"), "9 1234 5678");
  assert.equal(fieldValue(tel, "Número de teléfono", "nueve ocho siete"), null);
  assert.match(fieldProblem(tel, "Número de teléfono", "nueve ocho siete"), /teléfono/);
});

test("la orden trae la estructura del formulario antes de abrirlo", () => {
  const guide = orderGuide("Edita los datos de la ficha y cambia la comuna a Ñuñoa", "Ficha clínica", "gestion");
  assert.match(guide, /form=editar_datos/);
  assert.match(guide, /Calle y número; Block, departamento u oficina; Comuna/);
  assert.match(formGuideForOrder("abre la anamnesis"), /form=anamnesis/);
  assert.equal(formGuideForOrder("agenda a Ana mañana a las diez"), "");
  assert.doesNotMatch(orderGuide("Ingresa un paciente nuevo, dirección Los Leones 100"), /form=editar_datos/);
});

test("state.form llega una vez por formulario; al reabrirlo solo dice qué falta", () => {
  const gate = new FormOutlineGate();
  const outline = { title: "Editar datos del paciente", boxes: ["Comuna (vacía)"], buttons: ["Guardar"], empty: ["Comuna"], key: "k" };
  const first = gate.next(outline);
  assert.equal(first.id, "editar_datos");
  assert.deepEqual(first.boxes, outline.boxes);
  assert.equal(gate.next(outline), undefined, "no se repite en cada paso");
  assert.deepEqual(gate.next(outline, true).boxes, outline.boxes, "get_screen_state sí la trae completa");
  gate.next(null);
  assert.deepEqual(gate.next(outline), { title: outline.title, known: true, empty: ["Comuna"] });
  gate.clear();
  assert.ok(gate.next(outline).boxes, "una llamada nueva empieza de cero");
  assert.equal("form" in liveScreenState({ section: "Inicio" }, { pendingFields: [], alerts: [] }), false);
});

test("fill_form está cargada desde el inicio: el motor directo no la traía y Niza llenaba caja por caja", () => {
  for (const engine of ["directo", "clinico", "gestion"]) assert.ok(inEngine("fill_form", engine), engine);
});

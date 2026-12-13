import test from "node:test";
import assert from "node:assert/strict";
import { isSaveButton, saveOutcome } from "../lib/live-save-outcome.ts";

test("reconoce los botones que guardan un formulario y no los destructivos", () => {
  for (const label of ["Guardar", "Guardar cambios", "Crear ficha", "Agendar cita", "Registrar", "Guardar."]) assert.equal(isSaveButton(label), true, label);
  for (const label of ["Eliminar", "Anular cita", "Cerrar", "Guardar y enviar PDF", "Cancelar", "Emitir"]) assert.equal(isSaveButton(label), false, label);
});

test("ventana cerrada sin avisos: la pantalla lo aceptó, pero no se da por guardado sin releer", () => {
  const out = saveOutcome({ hadDialog: true, stillOpen: false, alerts: [], pendingFields: [] });
  assert.equal(out.accepted, true);
  assert.equal(out.closed, true);
  assert.equal(out.done, false);
  assert.equal("verified" in out && out.verified, false);
  assert.match(out.message, /aún NO prueba/);
  assert.match(out.message, /relee el dato/);
});

test("ventana abierta con aviso o campos pendientes: no guardó", () => {
  const warn = saveOutcome({ hadDialog: true, stillOpen: true, alerts: ["Falta el nombre."], pendingFields: [] });
  assert.equal(warn.done, false);
  assert.match(warn.message, /Falta el nombre/);
  const pending = saveOutcome({ hadDialog: true, stillOpen: true, alerts: [], pendingFields: ["RUT"] });
  assert.equal(pending.done, false);
  assert.deepEqual(pending.pendingFields, ["RUT"]);
});

test("ventana abierta sin aviso, o sin ventana: no se confirma", () => {
  assert.equal(saveOutcome({ hadDialog: true, stillOpen: true, alerts: [], pendingFields: [] }).done, false);
  const page = saveOutcome({ hadDialog: false, stillOpen: false, alerts: [], pendingFields: [] });
  assert.equal(page.done, false);
  assert.match(page.message, /relee el dato/);
});

test("se cierra pero quedó un aviso visible: no se da por guardado", () => {
  assert.equal(saveOutcome({ hadDialog: true, stillOpen: false, alerts: ["No se pudo guardar."], pendingFields: [] }).done, false);
});

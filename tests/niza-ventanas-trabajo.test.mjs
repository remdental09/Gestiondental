import test from "node:test";
import assert from "node:assert/strict";
import { toothFromLabel } from "../lib/live-tooth-target.ts";
import { chosenTooth, focusSuperseded, rememberTooth, toothPick } from "../lib/tooth-selection.ts";
import { ClinicalContext } from "../lib/live-clinical-context.ts";
import { isCloseLabel } from "../lib/live-cleanup.ts";
import { liveScreenState } from "../lib/live-screen.ts";
import { FormOutlineGate } from "../lib/niza-form-map.ts";

// 22-dic-2026, segunda lista de Luis. El comportamiento en un navegador real se prueba en
// scripts/test-niza-screen-control-browser.mjs y scripts/test-niza-showcase-browser.mjs.

test("pieza dicha: con punto es FDI, sola es chilena, y un número sin «pieza» no es una pieza", () => {
  for (const [said, tooth] of [["pieza 2.5", 25], ["la 2.5", 25], ["2,5", 25], ["Seleccionar pieza FDI 2.5, Chile 13", 25], ["pieza 13", 25], ["pieza FDI 25", 25], ["la pieza 25", 31], ["pieza 36", 36], ["muela 3 punto 6", 36], ["pieza C", 53]])
    assert.equal(toothFromLabel(said), tooth, said);
  for (const said of ["25", "Guardar", "pieza 2.9", "pieza 2.5 mesial", "Cuadrante 2", "la a", "pieza 99", undefined]) assert.equal(toothFromLabel(said), null, String(said));
});

test("la pieza elegida se conserva al volver al odontograma, solo en su ficha", () => {
  rememberTooth(1, 25);
  assert.equal(chosenTooth(1), 25);
  assert.equal(chosenTooth(2), null);
  assert.equal(focusSuperseded(1, 36, 7), false, "una navegación nueva manda");
  assert.equal(focusSuperseded(1, 36, 7), true, "la misma, ya atendida, no pisa la pieza elegida después");
  assert.equal(focusSuperseded(1, 36, 8), false);
  const pick = toothPick();
  rememberTooth(1, 25);
  assert.notEqual(toothPick(), pick, "elegir otra vez la misma también cuenta");
  rememberTooth(1, null);
  assert.equal(chosenTooth(1), null);
});

test("«márcala» usa la pieza elegida en pantalla y no pisa una dictada después", async () => {
  const context = new ClinicalContext();
  const source = { today: "2026-12-22", current: () => true, read: async () => null, budgets: async () => ({}) };
  const same = async () => (await context.resolve({ patientId: 1, intent: "misma_pieza" }, source)).toothFDI;
  context.focus(1);
  context.screenTooth(1, null, 0);
  assert.equal(await same(), undefined);
  context.screenTooth(1, 25, 1);
  assert.equal(await same(), 25);
  context.remember(1, [{ toothFDI: 14 }], "dictada");
  context.screenTooth(1, 25, 1);
  assert.equal(await same(), 14);
  context.screenTooth(1, 25, 2);
  assert.equal(await same(), 25, "volver a elegir la misma pieza la recupera (Codex, PR 1145)");
  context.screenTooth(1, 26, 3);
  assert.equal(await same(), 26);
  context.screenTooth(2, 11, 4);
  assert.equal(await same(), 26, "otra ficha no cuenta");
  context.focus(2);
  assert.equal((await context.resolve({ patientId: 2, intent: "misma_pieza" }, source)).found, false);
});

test("cerrar: reconoce las X de paneles y nunca «Cerrar sesión» ni «Cerrar caja»", () => {
  for (const label of ["Cerrar", "Cerrar alertas", "Cerrar ventana de la pieza", "Cerrar la pieza", "Cerrar imagen", "Cancelar"]) assert.ok(isCloseLabel(label), label);
  for (const label of ["Cerrar sesión", "Cerrar caja", "Cerrar sesión para entrar con otra cuenta", "Cancelar cita"]) assert.ok(!isCloseLabel(label), label);
});

test("el estado de la pantalla dice qué panel está encima y qué pieza está elegida", () => {
  const state = liveScreenState({ section: "Ficha clínica" }, { panel: "Alertas del paciente", tooth: { fdi: "2.5", chile: "13" }, pendingFields: [], alerts: [] });
  assert.equal(state.panel, "Alertas del paciente");
  assert.deepEqual(state.tooth, { fdi: "2.5", chile: "13" });
});

test("una ventana sin cajas también entrega sus botones", () => {
  const news = new FormOutlineGate().next({ title: "Revisar antes de guardar", boxes: [], buttons: ["Volver y corregir", "Confirmar y guardar"], empty: [], key: "revisar" });
  assert.deepEqual(news.buttons, ["Volver y corregir", "Confirmar y guardar"]);
  assert.match(news.how, /no tiene cajas/);
});

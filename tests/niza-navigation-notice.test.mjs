import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { LiveOrchestrator } from "../lib/live-orchestrator.ts";
import { currentNavigationNotice, destinationNotice } from "../lib/niza-navigation-notice.ts";

const record = { section: "Ficha clínica", patientId: 101, tab: "Evoluciones" };

test("El resultado de navegación se retira al cambiar de ficha, pestaña o sección y no revive al volver", () => {
  const session = new LiveOrchestrator();
  const epoch = session.beginSession();
  const notice = destinationNotice("Destino A", { ...record, patientSafety: {} }, epoch);
  assert.equal("patientSafety" in notice, false);
  assert.equal(currentNavigationNotice(notice, { ...record }, session), notice);
  for (const next of [
    { ...record, patientId: 102 }, { ...record, tab: "Presupuestos" },
    { section: "Inicio" }, { ...record, section: "Otra sección" }, undefined,
  ]) {
    const after = currentNavigationNotice(notice, next, session);
    assert.equal(after, "");
    assert.equal(currentNavigationNotice(after, record, session), "");
  }
});

test("Una respuesta tardía de navegación no es válida para otra ficha ni para otra sesión en la misma ficha", async () => {
  const session = new LiveOrchestrator();
  const epoch = session.beginSession();
  const delayed = Promise.resolve().then(() => destinationNotice("Vista anterior", record, epoch));
  const next = { ...record, patientId: 102, tab: "Presupuestos" };
  assert.equal(currentNavigationNotice(await delayed, next, session), "");
  session.endSession();
  assert.equal(currentNavigationNotice(await delayed, record, session), "");
  const newEpoch = session.beginSession();
  assert.equal(currentNavigationNotice(await delayed, record, session), "");
  assert.equal(currentNavigationNotice(destinationNotice("Vista nueva", record, newEpoch), record, session).message, "Vista nueva");
});

test("Los avisos generales, errores y preguntas se conservan sin interpretar su texto", () => {
  const session = new LiveOrchestrator();
  for (const text of ["¿Desea continuar?", "No se pudo verificar", "Mostrando ayuda", ""]) {
    assert.equal(currentNavigationNotice(text, record, session), text);
    assert.equal(currentNavigationNotice(text, undefined, session), text);
  }
});

test("El panel vincula el resultado a la sesión de origen y el visor respeta los avisos posteriores", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /destinationNotice\(result\.message,\s*destination,\s*operationEpoch\)/);
  assert.match(panel, /currentNavigationNotice\(navigationNotice,\s*screen,\s*orchestratorRef\.current\)/);
  assert.match(panel, /previous===notice\?\{\.\.\.notice,message:exactImage\.message\}:previous/);
  assert.match(panel, /currentNotice !== navigationNotice/);
});

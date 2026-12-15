import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync(new URL("../components/configuracion-panel.tsx", import.meta.url), "utf8");
const patients = readFileSync(new URL("../components/patient-import-panel.tsx", import.meta.url), "utf8");

test("la guía de migración dirige a los dos importadores existentes y explica las limitaciones", () => {
  assert.match(config, /href="#importar-pacientes-titulo"/);
  assert.match(patients, /id="importar-pacientes-titulo"/);
  assert.match(config, /href="#importar-titulo"/);
  assert.match(config, /id="importar-titulo"/);
  assert.match(config, /no se transfieren automáticamente/);
});

test("seleccionar un nuevo archivo invalida la vista previa anterior antes de leer", () => {
  assert.match(config, /setReading\(true\); setTables\(\{\}\); setIgnored\(\[\]\);/);
  assert.match(config, /const busy = reading \|\| progress !== null/);
  assert.match(config, /if \(!result \|\| busy\) return/);
  assert.match(patients, /setReading\(true\); setSheets\(\[\]\);/);
  assert.match(patients, /if \(reading \|\| progress !== null \|\| existing === null\) return/);
});

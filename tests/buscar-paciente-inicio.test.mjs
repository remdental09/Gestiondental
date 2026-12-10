import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Inicio: «Buscar paciente» va justo debajo de «Dictar», antes de Recordatorios, en nácar", () => {
  const page = source("app/page.tsx");
  const dictar = page.indexOf("<GlobalDictation patients=");
  const buscar = page.indexOf("<PatientSearch home ");
  const recordatorios = page.indexOf("<RemindersPanel ");
  assert.ok(dictar > 0 && dictar < buscar && buscar < recordatorios, "orden: Dictar, Buscar paciente, Recordatorios");
  const search = source("components/patient-search.tsx");
  // Mismo nácar que el botón de Niza.
  assert.match(search, /from-\[#fbf7f2\] via-\[#f3eae0\] to-\[#e9dccd\]/);
  assert.match(search, /Buscar paciente<\/p>/);
  // El atajo de teclado lo sigue teniendo solo el buscador de la cabecera.
  assert.match(search, /if \(home\) return;/);
});

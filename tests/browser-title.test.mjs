import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPEAKDENT_TITLE, speakDentTabTitle } from "../lib/browser-title.ts";

test("la pestaña conserva SpeakDent al cargar, navegar y salir de una ficha", () => {
  assert.equal(SPEAKDENT_TITLE, "SpeakDent");
  assert.equal(speakDentTabTitle("Inicio", null, 0), "SpeakDent");
  assert.equal(speakDentTabTitle("Agenda", "Paciente de prueba", 0), "SpeakDent");
  assert.equal(speakDentTabTitle("Ficha clínica", "Paciente de prueba", 0), "Paciente de prueba · SpeakDent");
  assert.equal(speakDentTabTitle("Inicio", null, 2), "(2) Preingreso · SpeakDent");
});

test("el título inicial y el título al montar la interfaz usan el mismo nombre", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(layout, /title: SPEAKDENT_TITLE/);
  assert.match(page, /document\.title=speakDentTabTitle\(section,tabPatientName,intakeAlerts\.length\)/);
  assert.match(page, /document\.title=SPEAKDENT_TITLE/);
});

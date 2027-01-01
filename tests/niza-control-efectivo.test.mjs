import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { similarLabels } from "../lib/live-computer.ts";
import { liveComputerFunctions } from "../lib/live-computer-tools.ts";
import { openNewTab, trackNewTabs } from "../lib/live-popup.ts";

// 22-dic-2026, Luis: «tenemos que darle a Niza capacidad efectiva de manipular la interfaz». El comportamiento en un navegador
// real se prueba en scripts/test-niza-screen-control-browser.mjs y scripts/test-niza-showcase-browser.mjs.
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function fakeWindow(result) {
  const calls = [], listeners = new Map();
  return { calls, listeners, open(...args) { calls.push(args); return result; }, addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: type => listeners.delete(type) };
}
async function withWindow(win, run) {
  const before = globalThis.window;
  globalThis.window = win;
  try { return await run(); } finally { globalThis.window = before; }
}

test("pestaña nueva: se sabe si el navegador la abrió o la bloqueó, y no queda con acceso a SpeakDent", async () => {
  const tab = { opener: "SpeakDent" };
  await withWindow(fakeWindow(tab), () => { assert.equal(openNewTab("https://example.test"), true); assert.equal(tab.opener, null); });
  await withWindow(fakeWindow(null), () => assert.equal(openNewTab("https://example.test"), false));
});

test("pestañas que abre la app: noopener ya no oculta el bloqueo, la app recibe lo mismo y al terminar queda como estaba", async () => {
  const tab = { opener: "SpeakDent" }, win = fakeWindow(tab), original = win.open;
  await withWindow(win, () => {
    const tabs = trackNewTabs();
    assert.equal(win.open("https://example.test", "_blank", "noopener,width=900"), null);
    assert.deepEqual(win.calls[0], ["https://example.test", "_blank", "width=900"]);
    assert.equal(tab.opener, null);
    assert.equal(win.open("", "_blank"), tab);
    assert.deepEqual([tabs.opened, tabs.blocked], [2, 0]);
    tabs.stop();
    assert.equal(win.open, original);
    assert.equal(win.listeners.size, 0);
  });
  await withWindow(fakeWindow(null), () => { const tabs = trackNewTabs(); window.open("https://example.test", "_blank", "noopener"); tabs.stop(); assert.equal(tabs.blocked, 1); });
});

test("si no encuentra el botón, propone los nombres parecidos", () => {
  assert.deepEqual(similarLabels("guardar evolución", ["Cancelar", "Nueva evolución", "Guardar evolución clínica"]), ["Guardar evolución clínica", "Nueva evolución"]);
  assert.deepEqual(similarLabels("de la", ["Dictar"]), []);
});

test("click y look_at_screen comprueban lo esperado", () => {
  for (const name of ["click", "look_at_screen"]) assert.ok(liveComputerFunctions.find(tool => tool.name === name).parameters.properties.expect, name);
});

test("odontograma: la hoja que bloquea la página es solo del teléfono", () => {
  const src = read("components/odontogram.tsx");
  assert.doesNotMatch(src, /if\(compact\)setSheetOpen\(true\)/);
  assert.match(src, /PHONE_WIDTH="\(max-width: 639\.98px\)"/);
  assert.match(src, /data-live-double="la abre en grande"/);
});

test("el «sí» a salir de la pantalla conserva el permiso de vista con que se preguntó (teléfono)", () => {
  const panel = read("components/gpt-live-panel.tsx");
  assert.match(panel, /const displayAllowed = displayGateOpen \|\| viewAnswered \|\| !!exitQuestionRef\.current && callArgs\.confirmationId === exitQuestionRef\.current;/);
  assert.match(panel, /exitQuestionRef\.current=question\.confirmationId;/);
});

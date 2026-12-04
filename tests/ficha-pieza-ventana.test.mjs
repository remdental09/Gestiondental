import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("la ventana de la pieza edita con los mismos controles del panel de abajo", async () => {
  const source = await read("components/odontogram.tsx");
  const quick = source.split("\n").find(line => line.includes("const quickControls="));
  assert.ok(quick);
  for (const control of ["statusSelect", "crownBlock", "missingBlock", "extrasBlock", "surfaceGrid", 'endoBlock("ventana")', "planBlock", "<ToothDictation "]) assert.ok(quick.includes(control), control);
  // Una sola definición de cada control: panel y ventana no pueden desincronizarse.
  assert.equal(source.split(">Estado general<select").length, 2);
  assert.equal(source.split(">Estado de superficie<select").length, 2);
  assert.match(source, /<Tooth3DModal editor=\{pastDate\?.*:quickControls\}/);
});

test("con otra ventana encima, Escape no cierra la ventana de la pieza", async () => {
  const modal = await read("components/tooth-3d-modal.tsx");
  assert.match(modal, /!escapeTaken\(event, dialogRef\.current\)/);
  assert.match(modal, /\{editor\}/);
});

test("mirando una fecha pasada no se edita; dictado y tabulador no se escapan", async () => {
  const page = await read("app/page.tsx");
  for (const wiring of ["onSetPriorEndo={endoData&&!chartDate?", "onSetPlannedDone={chartDate?undefined:", "onDeletePlanned={chartDate?undefined:", "pastDate={chartDate??undefined}"]) assert.ok(page.includes(wiring), wiring);
  assert.match(await read("components/odontogram.tsx"), /editor=\{pastDate\?/);
  const dictation = await read("components/tooth-dictation.tsx");
  assert.match(dictation, /onInteractOutside=\{event => event\.preventDefault\(\)\}/);
  assert.match(dictation, /onEscapeKeyDown=/);
  assert.match(await read("components/tooth-3d-modal.tsx"), /!dialogRef\.current\?\.contains\(document\.activeElement\)/);
});

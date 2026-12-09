import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveDraftRevisionError } from "../lib/live-draft.ts";

test("permite actuar sobre la revisión leída, pero rechaza otra, incluida una edición manual posterior", () => {
  assert.equal(liveDraftRevisionError(true, false, 3, 3), null);
  for (const version of [2, 4, "3", undefined]) assert.match(liveDraftRevisionError(true, false, 3, version), /cambió/);
});

test("no permite corregir o guardar si el borrador desapareció o está guardándose", () => {
  assert.match(liveDraftRevisionError(false, false, 3, 3), /No hay/);
  assert.match(liveDraftRevisionError(true, true, 3, 3), /guardando/);
});

test("el flujo de voz lee el borrador y aplica el control de versión al corregir y guardar", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const clinical = readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  assert.match(panel, /revision: draftRevision.current/);
  assert.match(panel, /draftRevision.current \+= 1/);
  assert.equal((panel.match(/liveDraftRevisionError\(/g) || []).length, 2);
  assert.match(clinical, /name: "get_current_evolution_draft"/);
  assert.match(clinical, /required: \["expectedRevision"\]/);
});

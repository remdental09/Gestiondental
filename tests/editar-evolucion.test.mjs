import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
const history = readFileSync(new URL("../components/evolution-history.tsx", import.meta.url), "utf8");
const block = route.slice(route.indexOf('action === "updateEvolution"'), route.indexOf('action === "annulEvolution"'));

test("editar evolución: solo vigentes, de esa ficha y del dueño, y guarda el texto anterior", () => {
  assert.ok(block.includes("evolutions.patientId, patientId") && block.includes("evolutions.ownerId, ownerId"));
  assert.ok(block.includes('status === "anulada"') && block.includes("409"));
  assert.ok(block.includes("evolution_edits") && block.includes("previous_body"));
  assert.ok(block.includes("La evolución no puede quedar vacía"));
  assert.ok(block.includes('eq(evolutions.status, "vigente")'));
});
test("editar evolución: no borra ni anula nada", () => {
  assert.ok(!block.includes(".delete(") && !block.includes('status: "anulada"'));
});
test("la historia ofrece Editar solo en evoluciones vigentes", () => {
  assert.ok(history.includes('data-testid="note-edit"') && history.includes("onEdit &&"));
  const buttons = history.slice(history.indexOf("startEdit(note)") - 400);
  assert.ok(buttons.indexOf("note-edit") < buttons.indexOf("note-annul"));
  assert.ok(history.includes("annulled ?") );
});

test("Niza corrige el mismo ID y rechaza texto obsoleto antes de escribir", () => {
  const live = readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const session = (readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8"));
  assert.match(live, /name: "revise_existing_evolution"/);
  assert.match(live, /name: "revise_current_draft"/);
  assert.match(panel, /action:"updateEvolution",patientId,evolutionId,title,body:args.body,expectedBody:args.expectedBody/);
  assert.match(panel, /verified.evolution\?\.body !== args.body/);
  assert.match(block, /input.expectedBody !== note.body/);
  assert.match(block, /eq\(evolutions.body, note.body\)/);
  assert.match(session, /Nunca uses append_clinical_evolution para corregir una evolución existente/);
});

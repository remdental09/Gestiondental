import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editingRecord } from "../lib/live-context-route.ts";
import { needsSpokenYes } from "../lib/live-ui.ts";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("un registro se protege solo si se edita a la vista", () => {
  const place = (record, { editing = false, shown = true } = {}) => ({ record, getClientRects: () => shown ? [1] : [], hasAttribute: name => name === "data-live-editing" && editing, querySelectorAll: () => [] });
  const root = (...places) => ({ querySelectorAll: selector => places.filter(p => selector.includes('"' + p.record + '"')) });
  assert.equal(editingRecord(root(place("ortodoncia", { editing: true })), ["cadcam"]), false);
  assert.equal(editingRecord(root(place("ortodoncia", { editing: true })), ["ortodoncia"]), true);
  assert.equal(editingRecord(root(place("ortodoncia")), ["ortodoncia"]), false);
  assert.equal(editingRecord(root(place("ortodoncia", { editing: true, shown: false })), ["ortodoncia"]), false);
});

test("abrir no pide el sí; ejecutar sí, aunque el texto no diga «eliminar»", () => {
  const inside = attribute => ({ closest: selector => selector === "[" + attribute + "]" ? {} : null });
  for (const label of ["Cobrar", "Firmar ahora en pantalla", "Eliminar evolución"]) assert.equal(needsSpokenYes(inside("data-live-opens"), label), false, label);
  for (const label of ["Sí, quitar de la ficha", "Quitar de la ficha"]) assert.equal(needsSpokenYes(inside("data-live-confirm"), label), true, label);
  assert.match(read("components/evolution-history.tsx"), /data-live-opens data-testid="note-annul"/);
  assert.match(read("components/evolution-annul.tsx"), /data-live-confirm data-testid="annul-confirm"/);
  assert.match(read("components/budget-tree.tsx"), /data-live-opens[^>]*onClick=\{\(\) => onCharge/);
  assert.match(read("components/budget-payment-dialog.tsx"), /<form onSubmit=\{submit\} data-live-confirm/);
});

test("cada especialidad se vuelve a leer por separado y marca lo que está sin guardar", () => {
  const page = read("app/page.tsx");
  for (const [file, record] of [["orthodontics", "ortodoncia"], ["endodontics", "endodoncia"], ["cadcam-panel", "cadcam"], ["biomedical-products", "productos"],
    ["profile-dialog", "perfil"], ["clinic-dialog", "clinica"], ["professionals-panel", "profesionales"], ["box-panel", "boxes horarios"]])
    assert.ok(read("components/" + file + ".tsx").includes('data-live-record="' + record + '" data-live-editing'), file);
  for (const record of ["ortodoncia", "cadcam", "productos"]) assert.ok(page.includes("specialtyRevision." + record), record);
});

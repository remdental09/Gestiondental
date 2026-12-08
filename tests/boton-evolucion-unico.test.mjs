import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Dos hermanos con la misma clave (la pieza) hacían que React dejara pegado el botón de la pieza anterior.
test("el botón de evolución y el de dictado no comparten clave al cambiar de pieza", () => {
  const source = readFileSync(new URL("../components/odontogram.tsx", import.meta.url), "utf8");
  assert.equal((source.match(/key=\{selected\}/g) ?? []).length, 0, "ningún elemento usa solo la pieza como clave");
  assert.equal((source.match(/<ToothEvolve key=\{`evolve-\$\{selected\}`\}/g) ?? []).length, 2);
  assert.equal((source.match(/<ToothDictation key=\{`dictation-\$\{selected\}`\}/g) ?? []).length, 2);
});

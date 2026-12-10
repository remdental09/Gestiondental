import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("cambiar hora: botón visible en la agenda y en las citas de la ficha", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /data-testid="agenda-cambiar-hora"/);
  assert.match(page, /data-testid="ficha-cambiar-hora"/);
  assert.match(page, /Cambiar la hora de \$\{event\.title\}/);
});

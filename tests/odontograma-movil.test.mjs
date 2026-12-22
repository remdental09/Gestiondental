import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../components/odontogram.tsx", import.meta.url), "utf8");

test("en el celular el odontograma se ve por cuadrante, sin scroll lateral", () => {
  assert.match(src, /data-testid="odontogram-mobile"/);
  assert.match(src, /space-y-3 2xl:hidden" data-testid="odontogram-mobile"/);
  assert.match(src, /hidden space-y-3 2xl:block/);
  assert.match(src, /quadrantRows\(dentition,mobileQuad\)\.map/);
  assert.match(src, /grid-cols-8/);
});

test("la cuadrícula del celular muestra el esquema de caras en solo lectura; se edita en la ficha de la pieza", () => {
  assert.match(src, /<OcclusalToothView compact=\{compact\}/);
  assert.match(src, /compact\?"pointer-events-none aspect-square/);
  assert.match(src, /onClick=\{\(\)=>\{setMessage\(""\);setSelectedTooth\(tooth\);if\(compact&&isPhoneWidth\(\)\)setSheetOpen\(true\)\}\} onDoubleClick=\{e=>\{setMessage\(""\);setSelectedTooth\(tooth\);if\(compact&&isPhoneWidth\(\)\)setSheetOpen\(true\);else openTooth3D/);
});

test("la ficha de la pieza se abre como hoja inferior en el celular y se cierra", () => {
  assert.match(src, /data-testid="tooth-panel"/);
  assert.match(src, /max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0/);
  assert.match(src, /"max-sm:hidden"/);
  assert.match(src, /Cerrar ficha de la pieza/);
  assert.match(src, /e\.key==="Escape"&&!escapeTaken\([^;]*\)setSheetOpen\(false\)/);
});

test("cada pieza muestra ambas nomenclaturas según la preferencia", () => {
  assert.match(src, /dentalLabels\(tooth,preferredNumbering\)\.primary/);
  assert.match(src, /dentalLabels\(tooth,preferredNumbering\)\.secondary/);
  assert.match(src, /Número gris = equivalencia/);
});

test("la tira de piezas va limpia: sin marco ni fondo cuando no hay hallazgos", () => {
  assert.match(src, /"border-transparent bg-transparent text-\[#42565c\]"/);
  assert.doesNotMatch(src, /hover:border-\[#72b9b5\]/);
  assert.match(src, /Corona = borde azul/);
});

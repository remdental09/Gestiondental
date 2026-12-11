import test from "node:test";
import assert from "node:assert/strict";
import { classifyEvolution } from "../lib/dictation/evolution-type.ts";

// Datos ficticios.
test("«arco completo/parcial» de una rehabilitación no es control de ortodoncia", () => {
  const text = "Consulta por desdentamiento de las piezas 8 y 9. Se plantea rehabilitar las piezas 8 y 9 y evaluar la generación gradual de un arco completo en el mediano plazo, sin pasar inmediatamente de un arco parcial a un arco completo. Se planifica solicitar tomografía bimaxilar.";
  const kind = classifyEvolution(text, "FDI 1.1");
  assert.notEqual(kind.type, "ortodoncia");
  assert.doesNotMatch(kind.title, /ortodoncia/i);
});

test("el arco de ortodoncia sigue siendo ortodoncia", () => {
  assert.equal(classifyEvolution("Control de ortodoncia, se cambia arco a niti 0.016").type, "ortodoncia");
  assert.equal(classifyEvolution("cambio de arco superior").title, "Ortodoncia: cambio de arco");
  assert.equal(classifyEvolution("se instala arco de acero 0.018 superior").type, "ortodoncia");
  assert.equal(classifyEvolution("control de brackets, elásticos clase II").type, "ortodoncia");
});

test("derivar a ortodoncia no convierte la sesión en ortodoncia", () => {
  assert.notEqual(classifyEvolution("Examen inicial. Se deriva a ortodoncia por apiñamiento.").type, "ortodoncia");
});

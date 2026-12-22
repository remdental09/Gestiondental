import test from "node:test";
import assert from "node:assert/strict";
import { MIXED_ROWS } from "../lib/dentition.ts";
import { grammar, nativeEngine } from "../lib/niza-native.ts";
import {
  CONTINUITY_MS,
  relativeToothOrder,
  toothContext,
} from "../lib/niza-tooth-context.ts";

test("la gramática incluye la continuación y solo admite una corrección inequívoca", () => {
  const phrases = JSON.parse(grammar());
  for (const command of [
    "ahora la de la derecha",
    "ahora la de la izquierda",
    "la siguiente",
    "la anterior",
    "no vuelve a la anterior",
    "señala la siguiente",
  ]) {
    assert.ok(phrases.includes(command));
    assert.ok(phrases.includes("niza " + command));
    assert.ok(relativeToothOrder(command));
  }
  assert.deepEqual(relativeToothOrder("No, vuelve a la anterior."), {
    direction: "previous",
    point: false,
  });
  for (const command of [
    "no la siguiente",
    "no, pulsa la anterior",
    "la siguiente y guarda",
    "el botón de la derecha",
    "la anterior ficha",
    "esa casilla",
  ])
    assert.equal(relativeToothOrder(command), null);
});

const view = "ficha|odontograma|2|0";
function fixture(selected, teeth = [11, 21, 22, 23]) {
  const context = toothContext();
  const cells = teeth.map((tooth, x) => ({
    tooth,
    el: {},
    selected: tooth === selected,
    x,
  }));
  context.remember(
    view,
    selected,
    cells.find((c) => c.selected).el,
    undefined,
    0,
  );
  return { context, cells };
}
const next = relativeToothOrder("la siguiente");
const left = relativeToothOrder("ahora la de la izquierda");

test("la vecina depende de la posición de pantalla y nunca salta de arcada o dentición", () => {
  for (const row of MIXED_ROWS) {
    for (const [i, tooth] of row.teeth.entries()) {
      const { context, cells } = fixture(
        tooth,
        MIXED_ROWS.flatMap((r) => r.teeth),
      );
      assert.equal(
        context.target(next, view, cells, 1)?.tooth,
        row.teeth[i + 1],
      );
      assert.equal(
        context.target(left, view, cells, 1)?.tooth,
        row.teeth[i - 1],
      );
    }
  }
  const { context, cells } = fixture(21, [22, 21, 11]);
  assert.equal(context.target(next, view, cells, 1).tooth, 11);
  assert.equal(context.target(left, view, cells, 1).tooth, 22);
});

test("una pieza oculta, duplicada, superpuesta o sin antecedente no se adivina", () => {
  const { context, cells } = fixture(21);
  assert.equal(
    context.target(relativeToothOrder("la anterior"), view, cells, 1),
    undefined,
  );
  assert.equal(
    context.target(
      next,
      view,
      cells.filter((c) => c.tooth !== 22),
      1,
    ),
    undefined,
  );
  assert.equal(
    context.target(next, view, [...cells, { ...cells[2] }], 1),
    undefined,
  );
  cells[2].x = cells[1].x;
  assert.equal(context.target(next, view, cells, 1), undefined);
});

test("el historial caduca y se invalida al sustituir el elemento, cambiar selección o cambiar de ficha", () => {
  const { context, cells } = fixture(21);
  assert.equal(context.target(next, view, cells, CONTINUITY_MS - 1).tooth, 22);
  assert.equal(context.target(next, view, cells, CONTINUITY_MS), undefined);
  for (const invalidate of [
    (c, row) => c.target(next, view + "distinta", row, 1),
    (c, row) =>
      c.target(
        next,
        view,
        row.map((cell) => ({ ...cell, el: {} })),
        1,
      ),
    (c, row) =>
      c.target(
        next,
        view,
        row.map((cell) => ({ ...cell, selected: false })),
        1,
      ),
    (c, row) =>
      c.target(
        next,
        view,
        row.map((cell) => ({ ...cell, selected: true })),
        1,
      ),
    (c) => c.clear(),
  ]) {
    const trial = fixture(21);
    assert.equal(invalidate(trial.context, trial.cells), undefined);
    assert.equal(trial.context.target(next, view, trial.cells, 2), undefined);
  }
});

test("el motor navega 2.1 → 2.2 → 2.1, señalar no selecciona y detener borra la continuidad", async (t) => {
  let selected = 36;
  const points = [],
    visits = [];
  const buttons = [11, 21, 22, 23, 36].map((tooth, x) => ({
    tooth,
    parentElement: { dataset: { toothCell: String(tooth) } },
    closest: () => null,
    getAttribute: (name) =>
      name === "aria-pressed" ? String(selected === tooth) : null,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: x * 40, width: 30 }),
    scrollIntoView: () => points.push(tooth),
  }));
  const doc = {
    hidden: false,
    createElement: () => ({
      style: {},
      dataset: {},
      setAttribute() {},
      remove() {},
    }),
    querySelectorAll(selector) {
      if (!selector.includes("data-tooth-cell")) return [];
      const id = selector.match(/data-tooth-cell="(\d+)"/)?.[1];
      return id ? buttons.filter((b) => b.tooth === Number(id)) : buttons;
    },
  };
  for (const [key, value] of Object.entries({
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    getComputedStyle: () => ({ visibility: "visible" }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const screen = { section: "Ficha clínica", patientId: 2, tab: "evoluciones" };
  const engine = nativeEngine({
    screen: () => screen,
    blocked: () => false,
    notice() {},
    live: () => assert.fail("Live bloqueado"),
    navigate(destination) {
      visits.push(destination);
      screen.tab = destination.tab;
      selected = destination.tooth;
      return true;
    },
  });
  const hear = (s) => engine.hear("niza " + s, 1);
  assert.equal(await hear("la siguiente"), false);
  assert.equal(await hear("anda a la pieza dos punto uno"), true);
  assert.equal(await hear("señala la siguiente"), true);
  assert.equal(selected, 21);
  assert.equal(points.at(-1), 22);
  assert.equal(await hear("ahora la de la derecha"), true);
  assert.equal(selected, 22);
  assert.equal(await hear("no, vuelve a la anterior"), true);
  assert.equal(selected, 21);
  engine.stop();
  assert.equal(await hear("ahora la de la izquierda"), false);
  assert.deepEqual(
    visits.map((n) => n.tooth),
    [21, 22, 21],
  );
  assert.ok(visits.every((n) => n.patientId === 2 && n.tab === "odontograma"));
  engine.dispose();
});

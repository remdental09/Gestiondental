import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createBackController, topTarget } from "../lib/android-back.ts";
import { keepAwake } from "../lib/keep-awake.ts";

const element = (attributes = {}, { visible = true, inside = null } = {}) => ({
  getAttribute: name => attributes[name] ?? null,
  getClientRects: () => ({ length: visible ? 1 : 0 }),
  querySelector: () => inside,
});

function setup() {
  const stack = [], made = [], queue = [];
  let escapes = 0;
  const controller = createBackController({
    top: () => topTarget(stack),
    watcher: () => { const watcher = { onclose: null, destroyed: false, destroy() { this.destroyed = true; } }; made.push(watcher); return watcher; },
    escape: () => { escapes++; stack.pop(); },
    later: run => queue.push(run),
  });
  const back = () => { made.at(-1).onclose(); while (queue.length) queue.shift()(); };
  return { stack, made, controller, back, escapes: () => escapes };
}

test("«atrás» cierra de a una ventana y deja de intervenir cuando no quedan", () => {
  const { stack, made, controller, back, escapes } = setup();
  controller.sync();
  assert.equal(made.length, 0);
  stack.push(element(), element());
  controller.sync(); controller.sync();
  assert.equal(made.length, 1);
  back();
  assert.equal(stack.length, 1);
  back();
  assert.equal(stack.length, 0);
  assert.equal(escapes(), 2);
  assert.equal(made.length, 2);
});

test("grabando, «atrás» no cierra; en un paso obligatorio no se intercepta", () => {
  for (const held of [element({ "data-back": "retener" }), element({}, { inside: {} })]) {
    const { stack, made, controller, back, escapes } = setup();
    stack.push(held);
    controller.sync();
    back();
    assert.equal(escapes(), 0);
    assert.equal(made.length, 2);
  }
  const gate = setup();
  gate.stack.push(element({ "data-back": "ignorar" }));
  gate.controller.sync();
  assert.equal(gate.made.length, 0);
});

test("las ventanas ocultas o cerrándose no cuentan, y al cerrarse a mano se suelta el observador", () => {
  assert.equal(topTarget([element({ "data-state": "closed" }), element({}, { visible: false })]), null);
  const { stack, made, controller } = setup();
  stack.push(element());
  controller.sync();
  stack.pop();
  controller.sync();
  assert.equal(made[0].destroyed, true);
});

test("la pantalla se mantiene encendida, se recupera al volver y se libera al terminar", async () => {
  let requests = 0, releases = 0, visible = true, listener;
  const stop = keepAwake({
    request: async () => { requests++; return { release: async () => { releases++; } }; },
    visible: () => visible,
    onVisibility: value => { listener = value; return () => { listener = undefined; }; },
  });
  await new Promise(resolve => setImmediate(resolve));
  visible = false; listener();
  visible = true; listener();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 2);
  stop();
  assert.equal(releases, 2);
  assert.equal(listener, undefined);
  assert.doesNotThrow(keepAwake({ visible: () => true, onVisibility: () => () => {} }));
});

test("Android: el periodontograma no graba en paralelo y las fotos ofrecen la cámara", async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(await read("components/perio-guide.tsx"), /if \(isIOS\(\) \|\| isAndroid\(\) \|\|/);
  assert.match(await read("components/camera-button.tsx"), /capture="environment"/);
  for (const path of ["components/orthodontics.tsx", "components/implant-sheet.tsx", "components/implantology.tsx"]) assert.match(await read(path), /<CameraButton /);
  assert.match(await read("app/layout.tsx"), /<AndroidBack \/>/);
});

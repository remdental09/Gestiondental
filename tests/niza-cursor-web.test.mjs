import assert from "node:assert/strict";
import test from "node:test";
import { cancelPendingAct, cursorTravelMs, setShowcase, showAct, showScroll, SHOWCASE_TRAVEL_MS } from "../lib/live-showcase.ts";

test("La distancia limita la espera del puntero y se respeta la preferencia de movimiento reducido", () => {
  assert.equal(cursorTravelMs(1200, true), 0);
  assert.equal(cursorTravelMs(1, false), 0);
  assert.ok(cursorTravelMs(50, false) < cursorTravelMs(500, false));
  assert.equal(cursorTravelMs(6000, false), SHOWCASE_TRAVEL_MS);
});

test("396e2857 · al detener o cambiar de pestaña la acción pendiente no se reactiva al continuar", async t => {
  let frame, layer, reduce = false;
  const element = () => ({
    style: {}, dataset: {}, children: [], isConnected: true,
    setAttribute(key, value) { this[key] = value; },
    appendChild(child) { this.children.push(child); }, replaceChildren(child) { this.children = [child]; },
    remove() { this.isConnected = false; },
    getBoundingClientRect: () => ({ left: 0, right: 200, top: 0, bottom: 100, width: 200, height: 100 }),
    contains(other) { return this === other; },
  });
  const button = element();
  const page = Object.assign(new EventTarget(), {
    hidden: false, createElement: element, elementFromPoint: () => button,
    body: { appendChild(child) { layer = child; } },
  });
  const browser = {
    document: page, window: { innerWidth: 1200, innerHeight: 900, matchMedia: () => ({ matches: reduce }) },
    requestAnimationFrame(callback) { frame = callback; return 1; }, cancelAnimationFrame() { frame = null; },
  };
  for (const [key, value] of Object.entries(browser)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  setShowcase(true);
  try {
    const click = showAct(button, "click");
    assert.equal(layer["aria-hidden"], "true");
    assert.equal(layer.inert, true);
    assert.equal(layer.children[0].dataset.action, "click");
    cancelPendingAct();
    assert.equal(await click, false);
    assert.equal(frame, null);
    const close = showAct(button, "close");
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    page.hidden = false;
    assert.equal(await close, false);
    assert.equal(layer.isConnected, false);
    button.scrollTop = 10;
    showScroll(button, "y", 100);
    const pointer = layer.children[0];
    assert.equal(pointer.dataset.scroll, "down");
    assert.equal(pointer.style.transform, "translate(160px, 50px)");
    button.scrollTop += 50;
    frame();
    assert.equal(pointer.style.transform, "translate(160px, 65px)");
    reduce = true;
    assert.equal(await showAct(button, "point"), true);
    assert.equal(pointer.style.transition, "none");
    assert.equal(pointer.dataset.scroll, undefined);
  } finally { setShowcase(false); }
});

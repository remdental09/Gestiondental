import test from "node:test";
import assert from "node:assert/strict";
import { clipRect, hasVisibleArea, isStopUiOrder, moveUiScroll, revealUiElement, stopUiActions, uiElementInView } from "../lib/live-scroll-control.ts";
import { liveComputerFunctions, liveComputerNames } from "../lib/live-computer-tools.ts";
import { liveUiFunctions, liveUiNames } from "../lib/live-ui.ts";
import { runLiveComputer } from "../lib/live-computer.ts";
import { toolKind } from "../lib/live-adaptive-reasoning.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";

test("las herramientas de pantalla están conectadas a ambos modos y al ejecutor común", async () => {
  for (const name of ["find_ui_element", "scroll_to_element", "stop_ui_actions"]) {
    assert.ok(liveComputerNames.has(name) && liveUiNames.has(name));
    assert.ok(liveComputerFunctions.some(f => f.name === name) && liveUiFunctions.some(f => f.name === name));
    for (const mode of ["manos", "pantalla"]) {
      const prompt = nizaInstructions("todos", { vademecum: false, engines: false, mode }, "");
      assert.ok(prompt.includes("scroll_to_element") && prompt.includes("stop_ui_actions"));
    }
  }
  assert.equal(toolKind("find_ui_element"), "read");
  assert.equal(toolKind("scroll_to_element"), "navigate");
  assert.equal((await runLiveComputer("scroll_to_element", {})).done, false);
});

test("solo órdenes completas detienen la pantalla", () => {
  for (const text of ["Niza, detente", "Pausa el scroll", "Yo lo hago", "Para, por favor"]) assert.equal(isStopUiOrder(text), true, text);
  for (const text of ["Pausa la medicación", "Guarda la evolución", "No te detengas", "El paciente dijo detente"]) assert.equal(isStopUiOrder(text), false, text);
});

test("el recorte contempla los límites de todos los contenedores", () => {
  const rect = { top: 20, bottom: 80, left: 10, right: 90 };
  const clipped = clipRect(rect, [{ top: 40, bottom: 100, left: 30, right: 100 }]);
  assert.deepEqual(clipped, { top: 40, bottom: 80, left: 30, right: 90 });
  assert.equal(hasVisibleArea(clipRect(rect, [{ top: 100, bottom: 200, left: 0, right: 100 }])), false);
});

function fixture() {
  const keys = ["window", "document", "getComputedStyle"];
  const saved = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const windowMock = new EventTarget();
  Object.assign(windowMock, { innerHeight: 800, innerWidth: 1000, matchMedia: () => ({ matches: true }) });
  class Box {
    constructor(parent, top, height, scrollHeight = height, overflowY = "visible") {
      Object.assign(this, { parentElement: parent, top, clientHeight: height, clientWidth: 500, clientTop: 0, clientLeft: 0,
        scrollHeight, scrollWidth: 500, scrollTop: 0, scrollLeft: 0, overflowY, isConnected: true, timer: null });
    }
    contains(el) { for (let p = el; p; p = p.parentElement) if (p === this) return true; return false; }
    getBoundingClientRect() {
      let top = this.top;
      for (let p = this.parentElement; p; p = p.parentElement) top -= p.scrollTop;
      return { top, bottom: top + this.clientHeight, left: 0, right: 500, height: this.clientHeight, width: 500 };
    }
    scrollTo({ top, left, behavior }) {
      if (this.timer) clearTimeout(this.timer);
      const set = () => {
        if (top !== undefined) this.scrollTop = Math.max(0, Math.min(this.scrollHeight - this.clientHeight, top));
        if (left !== undefined) this.scrollLeft = Math.max(0, Math.min(this.scrollWidth - this.clientWidth, left));
      };
      if (behavior === "smooth") this.timer = setTimeout(set, 200); else set();
    }
  }
  const page = new Box(null, 0, 800, 2200, "auto");
  const modal = new Box(page, 100, 220, 1000, "auto");
  const inner = new Box(modal, 180, 120, 650, "auto");
  const target = new Box(inner, 580, 30);
  Object.assign(globalThis, { window: windowMock, document: { scrollingElement: page, documentElement: page, querySelectorAll: () => [] },
    getComputedStyle: el => ({ overflowY: el.overflowY, overflowX: "visible", position: "static" }) });
  return { page, modal, inner, target, windowMock, restore() {
    stopUiActions();
    for (const [key, descriptor] of Object.entries(saved)) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  } };
}

test("revela un elemento dentro de contenedores anidados sin desplazar el fondo del diálogo", async () => {
  const f = fixture();
  try {
    assert.equal(uiElementInView(f.target, f.modal), false);
    const result = await revealUiElement(f.target, f.modal);
    assert.equal(result.inView, true);
    assert.equal(result.moved, true);
    assert.ok(f.inner.scrollTop > 0);
    assert.equal(f.page.scrollTop, 0);
    assert.equal(uiElementInView(f.target, f.modal), true);
    assert.equal((await revealUiElement(f.target, f.modal)).moved, false);
  } finally { f.restore(); }
});

test("referencias desconectadas o ajenas al diálogo no desplazan nada", async () => {
  const f = fixture();
  try {
    assert.equal((await revealUiElement(f.page, f.modal)).done, false);
    f.target.isConnected = false;
    assert.equal((await revealUiElement(f.target, f.modal)).done, false);
    assert.equal(f.page.scrollTop, 0);
  } finally { f.restore(); }
});

test("un destino retirado durante el movimiento se registra como obsoleto",async()=>{
  const f=fixture();
  try{
    const scroll=f.inner.scrollTo.bind(f.inner);
    f.inner.scrollTo=options=>{scroll(options);f.target.isConnected=false;};
    const result=await revealUiElement(f.target,f.modal);
    assert.equal(result.done,false);
    assert.equal(result.uiIssue,"ui_stale");
    assert.equal(result.moved,true);
    assert.equal(f.page.scrollTop,0);
  }finally{f.restore();}
});

test("el desplazamiento informa el extremo y admite interrupción", async () => {
  const f = fixture();
  try {
    assert.equal((await moveUiScroll(f.page, "bottom")).moved, true);
    assert.equal((await moveUiScroll(f.page, "bottom")).done, false);
    f.windowMock.matchMedia = () => ({ matches: false });
    const moving = moveUiScroll(f.page, "top");
    setTimeout(() => f.windowMock.dispatchEvent(new Event("wheel")), 10);
    assert.equal((await moving).cancelled, true);
    assert.equal(f.page.scrollTop, 1400);
    assert.equal(stopUiActions().stopped, false);
  } finally { f.restore(); }
});

test("el desplazamiento horizontal conserva la posición vertical", async () => {
  const f = fixture();
  try {
    f.page.scrollWidth = 1300;
    f.page.scrollTop = 200;
    assert.equal((await moveUiScroll(f.page, "right")).moved, true);
    assert.equal(f.page.scrollLeft, 400);
    assert.equal(f.page.scrollTop, 200);
    assert.equal((await moveUiScroll(f.page, "left")).moved, true);
    assert.equal(f.page.scrollLeft, 0);
  } finally { f.restore(); }
});

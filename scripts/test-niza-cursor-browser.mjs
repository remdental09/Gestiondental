// Desde la raíz. Mismos módulos aislados que test-niza-screen-control-browser, sin red ni pacientes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const modules = path => createRequire(path ? resolve(path, "package.json") : import.meta.url);
const { build } = modules(process.env.NIZA_BUILD_MODULES ?? process.env.NIZA_BROWSER_MODULES)("esbuild");
const { chromium, devices } = modules(process.env.NIZA_BROWSER_MODULES)("playwright");
const { outputFiles: [code] } = await build({
  stdin: { contents: `
    import { setShowcase, cancelPendingAct } from './lib/live-showcase';
    import { pointAt, runLiveUi } from './lib/live-ui';
    import { revealUiElement, stopUiActions } from './lib/live-scroll-control';
    Object.assign(window, {setShowcase, cancelPendingAct, pointAt, runLiveUi, revealUiElement, stopUiActions});
  `, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, write: false, platform: "browser", format: "iife",
});
const style = readFileSync("app/globals.css", "utf8").split("\n").filter(line => /\.niza-(pointer|ring|showcase)/.test(line)).join("\n");
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
try {
  for (const [name, profile] of [["PC", {viewport:{width:1440,height:860}}], ["Android", devices["Pixel 7"]], ["iPhone", devices["iPhone 13"]]]) {
    const page = await browser.newPage({ ...profile, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => route.abort());
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <style>${style} body{margin:0} #panel{height:235px;overflow:auto;width:95%;padding:5px} button{padding:15px}</style>
      <div id="panel"><button id="first">Inicio</button><div style="height:1700px"></div><button id="last">Presupuestos</button></div>`);
    await page.addScriptTag({content:code.text});
    const initial = await page.evaluate(async () => {
      window.pointAt(document.querySelector("#first"), false);
      const disabled = !document.querySelector(".niza-pointer");
      window.setShowcase(true);
      document.querySelector("#first").focus();
      const movement = await window.runLiveUi("scroll_screen", { direction: "down" });
      const cursor = document.querySelector(".niza-pointer");
      return { disabled, moved: movement.moved, arrow: cursor?.dataset.scroll ?? null,
        focus: document.activeElement.id, pageY: scrollY };
    });
    assert.deepEqual(initial, {disabled:true, moved:true, arrow:name==="PC"?"down":null, focus:"first", pageY:0});
    const pointed = await page.evaluate(async () => {
      const last = document.querySelector("#last");
      const result = await window.revealUiElement(last);
      window.pointAt(last,false);
      const pointer = document.querySelector(".niza-pointer");
      if (!pointer) return { inView:result.inView };
      const p = pointer.getBoundingClientRect();
      return { inView:result.inView, noHit:document.elementFromPoint(p.left,p.top)===last,
        visible:!pointer.hidden && pointer.style.opacity==="1",
        reduced:getComputedStyle(pointer).transitionDuration, hidden:pointer.parentNode.getAttribute("aria-hidden"),
        direction:pointer.dataset.scroll ?? null };
    });
    if (name === "PC") {
      assert.deepEqual(pointed, { inView:true, noHit:true, visible:true, reduced:"0s", hidden:"true", direction:null });
      await page.evaluate(() => {
        document.body.insertAdjacentHTML("beforeend", '<div role="dialog" data-slot="dialog-content" data-state="open" style="position:fixed;inset:0;background:white"><button data-slot="dialog-close">Cerrar</button></div>');
        document.querySelector("[data-slot=dialog-close]").onclick = event => event.target.parentElement.remove();
      });
      await page.waitForFunction(() => document.querySelector(".niza-pointer").style.opacity==="0");
      await page.emulateMedia({reducedMotion:"no-preference"});
      const stopped = await page.evaluate(async () => {
        const action = window.runLiveUi("close_window",{});
        window.cancelPendingAct();
        const result = await action;
        return [result.cancelled, !!document.querySelector("[role=dialog]"), !!document.querySelector(".niza-showcase")];
      });
      assert.deepEqual(stopped,[true,true,false]);
      const closed = await page.evaluate(() => window.runLiveUi("close_window",{}));
      assert.equal(closed.visualVerified, true);
      await page.waitForFunction(() => document.querySelector(".niza-pointer").hidden);
      const paused = await page.evaluate(async () => {
        const action = window.runLiveUi("scroll_screen",{direction:"top"});
        const before = document.querySelector(".niza-pointer").dataset.scroll;
        window.stopUiActions();
        return [before, (await action).cancelled, document.querySelector(".niza-pointer").hidden];
      });
      assert.deepEqual(paused,["up",true,true]);
      const remaining = await page.evaluate(async () => {
        for (let i = 0; i < 2; i++) {
          const modal = document.createElement("div");
          modal.setAttribute("role","dialog");
          modal.dataset.slot = "dialog-content";
          modal.dataset.state = "open";
          modal.style.cssText = "position:fixed;inset:0;background:white";
          modal.innerHTML = '<button data-slot="dialog-close">Cerrar</button>';
          modal.firstChild.onclick = () => {
            modal.remove();
            window.cancelPendingAct();
          };
          document.body.appendChild(modal);
        }
        const result = await window.runLiveUi("close_window",{ all:true });
        return [result.cancelled, document.querySelectorAll("[role=dialog]").length];
      });
      assert.deepEqual(remaining,[true,1]);
    } else {
      assert.deepEqual(pointed, { inView:true });
      assert.equal(await page.locator(".niza-showcase").count(),0);
    }
    await page.evaluate(() => window.setShowcase(false));
    assert.equal(await page.locator(".niza-showcase").count(),0);
    assert.deepEqual(errors,[]);
    console.log(name, "OK");
    await page.close();
  }
} finally { await browser.close(); }

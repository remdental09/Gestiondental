// Pruebas de pantalla con datos ficticios, sin servicios clínicos ni claves.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(process.env.NIZA_BROWSER_MODULES ? resolve(process.env.NIZA_BROWSER_MODULES, "package.json") : import.meta.url);
const { build } = require("esbuild");
const { chromium } = require("playwright");
const bundle = await build({
  stdin: { contents: `
    import { runLiveComputer } from './lib/live-computer';
    import { runLiveUi } from './lib/live-ui';
    import { stopUiActions } from './lib/live-scroll-control';
    import { navigationBlocked, watchLiveEdits } from './lib/live-context-route';
    Object.assign(window, { runLiveComputer, runLiveUi, stopUiActions, navigationBlocked, watchLiveEdits });
  `, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, write: false, platform: "browser", format: "iife",
});
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ["--no-sandbox"] });
async function fixture(width, html) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>body{margin:0} .spacer{height:1200px} .modal{position:fixed;top:90px;left:10px;width:80%;height:260px;overflow:auto;background:white}
    .inner{height:140px;overflow:auto} h2{margin:0;min-height:30px}</style><main>${html}</main>`);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return page;
}
try {
  for (const width of [390, 1280]) {
    let page = await fixture(width, `<div class="spacer"></div><section aria-label="Ficha">
      <h2>Pagos pendientes</h2><form aria-label="Primero"><button type="button">Editar</button></form>
      <form aria-label="Segundo"><button type="button">Editar</button><label>Detalle<input></label>
      <label>Material<select><option>Resina</option><option>Zirconio</option></select></label></form></section>`);
    const result = await page.evaluate(async () => {
      const run = window.runLiveComputer;
      const heading = await run("find_ui_element", { query: "Pagos pendientes", kind: "heading" });
      const scroll = await run("scroll_to_element", { ref: heading.matches[0].ref });
      const ambiguous = await run("scroll_to_element", { query: "Editar" });
      const field = await run("type_text", { label: "Detalle", context: "Segundo", text: "Prueba" });
      const option = await run("choose_option", { label: "Material", context: "Segundo", option: "Zirconio" });
      return { initially: heading.matches[0].inView, visible: scroll.inView, scrollY: window.scrollY > 0,
        ambiguous: ambiguous.total, field: field.done, option: option.done,
        value: document.querySelector("input").value, material: document.querySelector("select").value };
    });
    assert.deepEqual(result, { initially: false, visible: true, scrollY: true, ambiguous: 2, field: true, option: true, value: "Prueba", material: "Zirconio" });
    await page.close();

    // Tras actuar en la misma pantalla, la vista trae solo lo que cambió (no repite el menú entero en cada clic).
    page = await fixture(width, `<nav>${Array.from({ length: 30 }, (_, i) => `<button type="button">Menú ${i + 1}</button>`).join("")}</nav>
      <main><button type="button" id="t" aria-pressed="false" onclick="this.setAttribute('aria-pressed', this.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')">Activar aviso</button></main>`);
    const delta = await page.evaluate(async () => {
      const run = window.runLiveComputer;
      const noBase = await run("click", { label: "Activar aviso" });
      const look = await run("look_at_screen", {});
      // Algo cargó solo entre la lectura y la acción: Niza nunca lo recibió, así que debe llegar aunque no lo provocara el clic.
      const late = document.createElement("p"); late.textContent = "Historia cargada tarde"; document.querySelector("main").append(late);
      const first = await run("click", { label: "Activar aviso" });
      const next = await run("click", { label: "Activar aviso" });
      return { noBaseFull: noBase.view.length > 30, lateShown: first.view.some(line => line.includes("Historia cargada tarde")), lateNotRepeated: !next.view.some(line => line.includes("Historia cargada tarde")), shown: first.view.length, all: look.view.length, hasMenu: first.view.some(line => line.includes("Menú 7")), hasNote: first.view.some(line => line.startsWith("(solo lo que cambió")), changed: first.view.some(line => line.includes("Activar aviso")) };
    });
    assert.ok(delta.shown < delta.all / 2, "vista corta: " + JSON.stringify(delta));
    assert.equal(delta.noBaseFull, true, "sin base entregada, la primera vista es completa");
    assert.equal(delta.lateShown, true, "lo que cargó entre lecturas sí llega");
    assert.equal(delta.lateNotRepeated, true);
    assert.equal(delta.hasMenu, false);
    assert.equal(delta.hasNote, true);
    assert.equal(delta.changed, true);
    await page.close();

    page = await fixture(width, `<div class="spacer"></div><div role="dialog" aria-modal="true" class="modal">
      <div style="height:360px"></div><div class="inner"><div style="height:350px"></div><h2>Detalle clínico</h2></div>
      <div style="height:300px"></div></div>`);
    const modal = await page.evaluate(async () => {
      const run = window.runLiveComputer;
      const target = await run("find_ui_element", { query: "Detalle clínico", kind: "heading" });
      const result = await run("scroll_to_element", { ref: target.matches[0].ref });
      const missing = await run("find_ui_element", { query: "fondo inexistente" });
      return { visible: result.inView, background: window.scrollY, inner: document.querySelector(".inner").scrollTop > 0,
        modal: document.querySelector(".modal").scrollTop > 0, missing: missing.total };
    });
    assert.deepEqual(modal, { visible: true, background: 0, inner: true, modal: true, missing: 0 });
    await page.close();

    page = await fixture(width, '<div class="spacer"></div><h2>Final</h2>');
    const stopped = await page.evaluate(async () => {
      window.matchMedia = () => ({ matches: false });
      const movement = window.runLiveUi("scroll_screen", { direction: "bottom" });
      setTimeout(() => window.stopUiActions(), 30);
      return movement;
    });
    assert.equal(stopped.cancelled, true);
    await page.close();

    // Control efectivo (22-dic-2026): plegado, dibujos, doble clic, sin efecto, resultado comprobado y pestañas nuevas.
    page = await fixture(width, `<div class="spacer"></div><div id="cell" data-live-double="la abre en grande"><button type="button" aria-label="Pieza 3.6"><b>30</b></button></div>
      <button type="button" id="nada">Sin efecto</button><button type="button" id="marca" aria-pressed="false" onclick="this.setAttribute('aria-pressed','true')">Aviso</button>
      <details id="fuera"><summary>Más datos</summary><details><summary>Contacto</summary><label>Apodo<input id="apodo"></label></details></details>
      <svg role="group" aria-label="Esquema oclusal FDI 3.6" width="40" height="40"><path id="cara" role="button" aria-label="Oclusal: Sin examinar" d="M0 0H40V40H0Z"/></svg>
      <svg role="group" aria-label="Esquema oclusal FDI 3.7" width="40" height="40" style="pointer-events:none"><path role="button" aria-label="Oclusal: Sin examinar" d="M0 0H40V40H0Z"/></svg>
      <button type="button" id="abre">Abrir pestaña</button><a id="enlace" href="https://example.test/guia" target="_blank" rel="noopener">Guía</a><p id="estado"></p>
      <button type="button" id="tarde">Cargar informe</button>`);
    const effective = await page.evaluate(async () => {
      const run = window.runLiveComputer, $ = id => document.getElementById(id), out = {};
      // El primer clic redibuja lo de adentro del botón, como hace React.
      $("cell").addEventListener("click", () => { $("cell").querySelector("button").innerHTML = "<b>30</b>"; });
      $("cell").addEventListener("dblclick", () => { $("estado").textContent = "Vista en grande"; });
      out.hint = (await run("look_at_screen", { all: true })).view.some(line => line.includes("[doble clic: la abre en grande]"));
      const double = await run("click", { label: "Pieza 3.6", double: true, expect: "Vista en grande" });
      out.double = [double.done, double.verified];
      const nothing = await run("click", { label: "el botón Sin efecto" });
      out.nothing = [nothing.pressed, nothing.verified];
      out.toggled = (await run("click", { label: "Aviso" })).changed[0].includes("activado");
      const view = (await run("look_at_screen", { all: true })).view;
      out.foldedHidden = !view.some(line => line.includes("Apodo")) && view.some(line => line.includes("desplegable «Más datos» (plegado)"));
      out.typed = [(await run("type_text", { label: "Apodo", text: "Lucho" })).done, $("apodo").value, $("fuera").open];
      let face = 0; $("cara").addEventListener("click", () => { face++; $("estado").textContent = "Cara elegida"; });
      const zones = await run("find_ui_element", { query: "Oclusal" });
      out.zones = zones.total;
      out.face = [(await run("click", { label: "Oclusal", context: "3.6" })).pressed, face];
      $("tarde").onclick = () => setTimeout(() => { $("estado").textContent = "Informe listo"; }, 2200);
      const late = await run("click", { label: "Cargar informe", expect: "Informe listo" });
      out.late = [late.verified, late.view.some(line => line.includes("Informe listo"))];
      const cover = document.createElement("div"); cover.style.cssText = "position:fixed;inset:0;background:white"; document.body.append(cover);
      out.covered = (await run("look_at_screen", { expect: "Informe listo" })).verified;
      cover.remove();
      const real = window.open; let allow = false; const urls = [];
      const fake = url => { urls.push(url); return allow ? { opener: window } : null; };
      window.open = fake;
      $("abre").onclick = () => window.open("https://example.test/pdf", "_blank", "noopener");
      const blocked = await run("click", { label: "Abrir pestaña" });
      const blockedLink = await window.runLiveUi("press_button", { label: "Guía" });
      allow = true;
      const opened = await run("click", { label: "Guía" });
      out.tabs = [blocked.done, blocked.popupBlocked, blockedLink.done, blockedLink.popupBlocked, opened.done, urls.length, window.open === fake];
      window.open = real;
      out.similar = (await run("click", { label: "abrir pestañita" })).candidates;
      return out;
    });
    assert.deepEqual(effective, { hint: true, double: [true, true], nothing: [true, false], toggled: true, foldedHidden: true, typed: [true, "Lucho", true],
      zones: 1, face: [true, 1], late: [true, true], covered: false, tabs: [false, true, false, true, true, 3, true], similar: ["Abrir pestaña"] });
    await page.close();

    // Listas que nacen con un valor no son «campos editados»; las que alguien cambia, sí; los filtros, nunca.
    page = await fixture(width, `<form><select id="m"><option>Enero</option><option>Diciembre</option></select></form><form data-live-filter><select id="f"><option>2025</option><option>2026</option></select></form>`);
    const edits = await page.evaluate(() => {
      window.watchLiveEdits(document);
      const m = document.getElementById("m"), f = document.getElementById("f"), change = el => el.dispatchEvent(new Event("change", { bubbles: true }));
      m.selectedIndex = 1; f.selectedIndex = 1;
      const born = window.navigationBlocked(document);
      change(f); const filter = window.navigationBlocked(document);
      m.dispatchEvent(new Event("focusin", { bubbles: true })); m.selectedIndex = 0; change(m); const edited = window.navigationBlocked(document);
      m.selectedIndex = 1; change(m);
      return [born, filter, edited, window.navigationBlocked(document)];
    });
    assert.deepEqual(edits, [false, false, true, false]);
    await page.close();
    console.log("OK pantalla", width);
  }
} finally { await browser.close(); }

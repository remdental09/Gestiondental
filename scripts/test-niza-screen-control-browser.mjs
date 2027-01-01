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

    // Desplegable dentro de una ventana que se cierra con cualquier toque en su fondo: se abre de verdad, el profesional puede
    // tocar una opción y ni elegir ni Escape cierran la ventana de atrás.
    page = await fixture(width, `<div class="spacer"></div><div role="dialog" aria-modal="true" aria-label="Pieza" class="modal" onclick="this.remove()" onkeydown="event.key==='Escape'&&this.remove()">
      <label>Estado<select id="s"><option>Sana</option><option disabled>Reservada</option><optgroup label="Lesiones"><option>Caries</option></optgroup></select></label></div>`);
    const opened = await page.evaluate(() => window.runLiveComputer("click", { label: "Estado" }));
    assert.deepEqual([opened.done, opened.options], [true, ["Sana", "Reservada", "Caries"]]);
    assert.equal((await page.evaluate(() => window.runLiveComputer("click", { label: "Reservada" }))).done, false);
    await page.getByRole("option", { name: "Caries" }).last().click();
    assert.deepEqual(await page.evaluate(() => [document.querySelector("#s").value, document.querySelectorAll("[data-niza-list]").length, document.querySelectorAll("[role=dialog]").length]), ["Caries", 0, 1]);
    const pressed = await page.evaluate(() => window.runLiveUi("press_button", { label: "Estado" }));
    assert.equal(await page.locator("[data-niza-list]").count(), 1, JSON.stringify(pressed));
    assert.equal((await page.evaluate(() => window.runLiveUi("close_window", {}))).closed, true);
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll("[data-niza-list]").length, document.querySelectorAll("[role=dialog]").length]), [0, 1]);
    await page.close();

    // Anamnesis precargada. El campo con foco no debe capturar la orden de desplazar la ventana.
    page = await fixture(width, `<button onclick="window.hit=true">Fondo</button><div class="spacer"></div>
      <section role="dialog" class="modal" data-live-dirty="false" aria-label="Formulario">
        <button data-slot="dialog-close" onclick="this.parentElement.remove()">Cerrar</button>
        <textarea rows="1">uno&#10;dos&#10;tres</textarea><div class="spacer"></div>
      </section>`);
    const windowResult = await page.evaluate(async () => {
      const box=document.querySelector("textarea"), modal=document.querySelector("section");
      box.focus();
      await window.runLiveUi("scroll_screen",{direction:"down"});
      const moved=modal.scrollTop>0 && box.scrollTop===0 && window.scrollY===0;
      await window.runLiveUi("press_button",{label:"Fondo"});
      modal.dataset.liveDirty="true";
      const first=await window.runLiveUi("close_window",{});
      const second=await window.runLiveUi("close_window",{});
      const pending=modal.isConnected && second.alreadyAsked && first.confirmationId===second.confirmationId;
      modal.dataset.liveDirty="false";
      const done=await window.runLiveUi("close_window",{});
      return [moved,!window.hit,pending,done.closed,!modal.isConnected];
    });
    assert.deepEqual(windowResult,[true,true,true,true,true]);
    await page.close();

    // Panel de la propia página: primero se busca en él, y con algo escrito pregunta antes de cerrarlo.
    page = await fixture(width, `<button type="button">Agregar</button><div role="dialog" aria-label="Alertas" style="position:absolute;top:60px;left:0;background:white">
      <button type="button" aria-label="Cerrar alertas" onclick="this.parentElement.remove()">X</button><label>Nueva alerta<input></label><button type="button" onclick="window.added=1">Agregar</button></div>`);
    const panel = await page.evaluate(async () => {
      const press = await window.runLiveUi("press_button", { label: "Agregar" });
      await window.runLiveUi("fill_field", { label: "Nueva alerta", text: "Prueba" });
      const ask = await window.runLiveUi("close_window", {});
      const still = document.querySelectorAll("[role=dialog]").length;
      const closed = await window.runLiveUi("close_window", {}, true);
      return [press.pressed, window.added, ask.needsVoiceConfirmation, still, closed.closed, document.querySelectorAll("[role=dialog]").length];
    });
    assert.deepEqual(panel, [true, 1, true, 1, true, 0]);
    await page.close();

    // «Cierra todo» también pliega la sección que quedó desplegada debajo de la ventana (Codex, PR 1145).
    page = await fixture(width, `<button type="button" aria-expanded="false" onclick="this.setAttribute('aria-expanded', String(this.getAttribute('aria-expanded') !== 'true'))">Documentación</button>
      <button type="button" onclick="document.querySelector('.modal').hidden=false">Receta</button><div role="dialog" aria-modal="true" aria-label="Receta" class="modal" hidden><button type="button" onclick="this.parentElement.hidden=true">Cerrar</button></div>`);
    const tidy = await page.evaluate(async () => {
      await window.runLiveComputer("click", { label: "Documentación" });
      await window.runLiveComputer("click", { label: "Receta" });
      const all = await window.runLiveUi("close_window", { all: true });
      return [all.closed, all.message, document.querySelector("[aria-expanded]").getAttribute("aria-expanded")];
    });
    assert.deepEqual(tidy, [true, "Cerré «Receta», «Documentación». La pantalla quedó despejada.", "false"]);
    await page.close();

    // Pantalla redibujada: se reencuentra el mismo control; si hay dos iguales, si es delicado o si cambió la ficha, no.
    page = await fixture(width, `<div id="z"></div>`);
    const again = await page.evaluate(async () => {
      const zone = document.querySelector("#z"), hits = window.hits = [];
      const draw = html => { zone.innerHTML = html; };
      const ref = async (query) => (await window.runLiveComputer("look_at_screen", { query })).view.find(line => /^e\d+ /.test(line)).split(" ")[0];
      const button = label => `<button type="button" onclick="window.hits.push('${label}')">${label}</button>`;
      const out = [];
      document.title = "Ficha uno";
      draw(button("Editar")); let r = await ref("Editar"); draw(button("Editar")); out.push((await window.runLiveComputer("click", { ref: r })).pressed === true);
      r = await ref("Editar"); draw(button("Editar") + button("Editar")); out.push((await window.runLiveComputer("click", { ref: r })).done);
      draw(button("Eliminar nota")); r = await ref("Eliminar"); draw(button("Eliminar nota")); out.push((await window.runLiveComputer("click", { ref: r }, true)).done);
      draw(button("Editar")); r = await ref("Editar"); document.title = "Ficha dos"; draw(button("Editar")); const other = await window.runLiveComputer("click", { ref: r }); out.push(other.done, other.view.length > 1);
      return [...out, hits.length];
    });
    assert.deepEqual(again, [true, false, false, false, true, 1]);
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

const {testVoiceStartup} = await import("./test-niza-live-startup-browser.mjs");
await testVoiceStartup(build,chromium);

// El mismo contrato del coordinador en los tres perfiles. Sin servidor ni micrófono real.
const turns = await build({
  stdin:{contents:`
    import {checkTurnAudio} from "./scripts/check-niza-turn-audio.mjs";
    window.checkAudio=checkTurnAudio;
    import {checkCoordinator} from "./scripts/check-niza-c814054a.mjs";
    window.checkCoordinator=checkCoordinator;
    import {checkBudgetFlow} from "./tests/niza-0f07084b-cases.mjs";
    window.checkBudgetFlow=checkBudgetFlow;
    import {checkDraftWindows} from "./scripts/check-niza-dbc24fe8.mjs";
    window.checkDraftWindows=checkDraftWindows;
    import {checkAdaptiveVision} from "./scripts/check-niza-adaptive-vision.mjs";
    import {checkPausedTask} from "./scripts/check-niza-paused-task.mjs";
    window.checkPausedTask=checkPausedTask;
    window.checkAdaptiveVision=checkAdaptiveVision;
    import {checkTurnContinuity} from "./tests/niza-turno-continuo-casos.mjs";
    import {device,tools} from "./lib/niza-operations.ts";
    window.runTurns=async()=>{
      const cases=[];
      checkTurnContinuity((name,check)=>cases.push({name,check}),{
        equal(a,b,why){if(!Object.is(a,b))throw Error(why||"Valores distintos");},
        ok(value,why){if(!value)throw Error(why||"Condición incumplida");}
      });
      for(const {name,check} of cases){
        try{await check()}catch(error){throw Error(name+" · "+error.message)}
      }
      return {platform:device(navigator.userAgent,navigator.maxTouchPoints).platform,
        operations:Object.keys(tools).length,cases:cases.length};
    };
  `,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"browser",format:"iife",
});
const profiles = require("playwright").devices;
const turnBrowser = await chromium.launch({ headless:true, ...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:["--no-sandbox"] });
try{
  for(const [platform,profile] of [["pc","Desktop Chrome"],["android","Pixel 7"],["ios","iPhone 13"]]){
    const page=await turnBrowser.newPage(profiles[profile]);
    await page.route("**/*",route=>route.abort());
    await page.route("https://turnos.invalid/",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><title>Turnos</title>"}));
    await page.goto("https://turnos.invalid/");
    await page.addScriptTag({content:turns.outputFiles[0].text});
    assert.equal(await page.evaluate(()=>window.checkAdaptiveVision()),true);
    assert.ok(await page.evaluate(()=>window.checkPausedTask())>=162);
    console.log("OK inspección y prueba visual",profile);
    assert.equal(await page.evaluate(()=>window.checkDraftWindows()),true);
    console.log("OK dbc24fe8",profile,"editor visible, cubierto, cierre animado, PDF persistente y remontado");
    assert.equal(await page.evaluate(p=>window.checkBudgetFlow(p),platform),true);
    console.log("OK 0f07084b",profile,"vista, arancel, precio, correo, motor y audio");
    assert.equal(await page.evaluate(()=>window.checkCoordinator()),true);
    console.log("OK c814054a",profile,"valor, reintento, cierre y conservación");
    const saved=await page.evaluate(p=>window.checkAudio(p),platform);
    assert.equal(saved,3);
    console.log("OK 0d966498",profile,"tres turnos y pistas separadas");
    const result=await page.evaluate(()=>window.runTurns());
    assert.equal(result.platform,platform);
    assert.ok(result.operations>=162&&result.cases>=5);
    console.log("OK continuidad",profile,result);
    await page.close();
  }
}finally{await turnBrowser.close()}

// Prueba local del rescate de botones y campos con la misma instalación de Chromium.
await import("./test-niza-visual-pc.mjs");
await import("./test-niza-cursor-browser.mjs");
await import("./test-niza-dom-rescue.mjs");

// Mapa de formularios de Niza en la app real, con datos ficticios y todo el tráfico interceptado.
// Requiere `npm run build` y playwright-core/esbuild resolubles (NODE_PATH). Sin voz real: simula las llamadas de GPT-Live.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const { build } = require("esbuild");
const { NIZA_FORMS } = await import("../lib/niza-form-map.ts");
const { emptyAnamnesis } = await import("../lib/anamnesis.ts");
const { outputFiles: [app] } = await build({ stdin: { contents: `
  import Home from './app/page'; import {createRoot} from 'react-dom/client'; import {readFormOutline} from './lib/live-ui';
  Object.assign(window,{readFormOutline}); createRoot(document.querySelector('#app')).render(<Home/>);`, loader: "tsx", resolveDir: process.cwd() },
  plugins: [{ name: "wasm", setup(b) { b.onResolve({ filter: /wasm\?url$/ }, () => ({ path: "t", namespace: "w" })); b.onLoad({ filter: /.*/, namespace: "w" }, () => ({ contents: 'export default ""' })); } }],
  write: false, bundle: true, jsx: "automatic", define: { "process.env": "{}", "process.env.NODE_ENV": '"production"', __BUILD_TIME__: '"2026-12-21T12:00:00Z"' } });
const css = "dist/client/_next/static/css/", style = readFileSync(css + readdirSync(css).find(name => name.endsWith(".css")), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
try {
  await Promise.all([390, 1366].map(async width => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, deviceScaleFactor: 2, hasTouch: width < 600, isMobile: width < 600 });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let saved = null, anamnesisSaved = width < 600 ? null : { ...emptyAnamnesis(), allergies: "penicilina", updatedAt: "2026-12-01T12:00:00Z" };
    const patient = { id: 1, name: "Ficha de prueba 1", phone: "", birthDate: "", status: "", allergies: "", history: "", reason: "", rut: "", email: "test@example.test" };
    const data = { viewer: { registered: true, spaceRole: "titular", name: "Prueba", budgetCreationScope: "a".repeat(64) }, patients: [patient], trash: [], notes: [], appointments: [], clinicalImages: [], periodontalExams: {}, toothStatuses: {}, payments: [], budgets: [] };
    await page.route("**/*", async route => {
      const request = route.request(), path = new URL(request.url()).pathname, send = json => route.fulfill({ json });
      const body = request.postData()?.startsWith("{") ? request.postDataJSON() : {};
      if (path === "/") return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width"><div id="app"></div>' });
      if (path === "/api/clinical") { if (body.action === "updatePatient") saved = body; return send(body.action ? { ok: true } : data); }
      if (path === "/api/anamnesis") return send({ anamnesis: anamnesisSaved });
      if (path === "/api/auditoria") return send({ findings: [] });
      if (path === "/api/live/session") return send({ sessionId: "simulada", sdp: "v=0", startupSeeded: true, engines: { tools: ["fill_form", "fill_field", "open_section", "get_screen_state", "open_patient_record", "press_button", "close_window"].map(name => ({ name })) } });
      if (path === "/api/live/usage") return send({ appEstimate: { sessions: 0, finalized: 0, seconds: 0, activeSeconds: 0, standbySeconds: 0, amountUsd: 0 } });
      return route.fulfill({ status: 404, json: { error: "Sin datos simulados" } });
    });
    await page.goto("http://localhost/");
    await page.addStyleTag({ content: style });
    await page.evaluate(() => {
      window.RTCPeerConnection = class extends EventTarget {
        iceGatheringState = "complete"; addTransceiver() { return { sender: { track: null, async replaceTrack(track) { this.track = track; } } }; } close() {}
        createOffer() { return { sdp: "v=0" }; } setLocalDescription(d) { this.localDescription = d; }
        createDataChannel() { const c = window.mock = new EventTarget(); c.readyState = "open"; c.close = () => {}; c.emit = m => c.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
          c.send = s => { const e = JSON.parse(s); if (e.type === "session.update") setTimeout(() => c.emit({ type: "session.updated", client_event_id: e.event_id }), 20); if (e.item?.type === "function_call_output") window.receipt = JSON.parse(e.item.output); }; return c; }
        setRemoteDescription() { mock.dispatchEvent(new Event("open")); mock.emit({ type: "session.started" }); window.live = true; }
      };
    });
    await page.addScriptTag({ content: app.text });
    await page.locator('[data-testid="niza-desktop-expand"]:visible, [data-testid="niza-launcher"]:visible, [data-testid="niza-phone-hands-free"]:visible').first().waitFor();
    if(await page.getByTestId("niza-desktop-expand").isVisible()) await page.getByTestId("niza-desktop-expand").click();
    await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
    await page.waitForFunction(() => window.live);
    let seq = 0;
    const run = async (text, name, args = {}) => {
      const item = { type: "function_call", name, arguments: JSON.stringify(args), call_id: "mapa" + (++seq) };
      const start = Date.now();
      await page.evaluate(({ item, text }) => { window.receipt = null; mock.emit({ type: "input_audio_buffer.speech_started" }); mock.emit({ type: "session.input_transcript.done", transcript: text }); mock.emit({ type: "response.event", event: { type: "response.output_item.done", item } }); }, { item, text });
      await page.waitForFunction(() => window.receipt);
      return { ...await page.evaluate(() => window.receipt), ms: Date.now() - start };
    };
    const matchesMap = async id => {
      const outline = await page.evaluate(() => window.readFormOutline());
      const names = outline.boxes.map(line => line.replace(/ \((?:fecha, |hora, |lista, |numero, )?(?:obligatoria, )?(?:llena|vacía)\).*$/, ""));
      assert.deepEqual(names, NIZA_FORMS.find(form => form.id === id).fields, "el mapa calza con la pantalla: " + id);
      return outline;
    };
    // Sin la ficha abierta no escribe en ninguna parte y dice dónde está el botón.
    const nowhere = await run("Cambia la comuna a Providencia", "fill_form", { form: "editar_datos", fields: [{ label: "comuna", text: "Providencia" }] });
    assert.equal(nowhere.done, false); assert.match(nowhere.message, /arriba de la ficha/);
    await run("Abre la ficha de prueba 1", "open_patient_record", { patientId: 1 });
    // Una sola orden: abre «Editar datos» y escribe nueve datos con los nombres que usa el profesional.
    const said = "teléfono nueve uno dos tres cuatro cinco seis siete ocho, dirección Los Leones 200, departamento 41, comuna Providencia, fecha de nacimiento 5 de mayo de 1970, sexo femenino, estado civil viuda, profesión contadora, mail ana punto prueba arroba gmail punto com";
    const filled = await run("Edita los datos: " + said, "fill_form", { form: "editar_datos", dictado: said, finish: true });
    assert.equal(filled.done, true, JSON.stringify(filled)); assert.equal(filled.verified, true); assert.equal(filled.written.length, 9, JSON.stringify(filled));
    assert.equal(filled.state.form.id, "editar_datos"); assert.ok(filled.state.form.buttons.includes("Guardar"));
    await matchesMap("editar_datos");
    const value = id => page.getByTestId(id).inputValue();
    assert.deepEqual([await value("patient-phone-edit"), await value("patient-street"), await value("patient-unit"), await value("patient-commune"), await value("patient-birth-edit"), await value("patient-gender"), await value("patient-marital-status")],
      ["9 1234 5678", "Los Leones 200", "41", "Providencia", "1970-05-05", "Femenino", "Viudo/a"]);
    await page.waitForTimeout(400);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/editar-datos-${width}.png` });
    // Caja suelta: lista o texto, con el nombre hablado; la estructura no se repite.
    for (const [label, text] of [["celular", "9 8765 4321"], ["sexo", "mujer"], ["isapre", "Fonasa"]]) {
      const one = await run(label + " " + text, "fill_field", { label, text });
      assert.equal(one.done, true, JSON.stringify(one)); assert.equal(one.state.form, undefined);
    }
    // Otra ventana encima: no escribe en el formulario equivocado.
    const wrong = await run("Abre la anamnesis", "fill_form", { form: "anamnesis", fields: [{ label: "alergias", text: "penicilina" }] });
    assert.equal(wrong.done, false); assert.match(wrong.message, /Editar datos del paciente/);
    const save = await run("Sí, guarda", "press_button", { label: "Guardar" });
    assert.equal(save.closed, true, JSON.stringify(save)); assert.ok(saved, "se envió el guardado");
    // En el PC el botón lleva el número de avisos; en el celular (sin mouse) abre antes un resumen. Igual llega al formulario.
    const trigger = await page.getByRole("button", { name: /^Anamnesis/ }).first().innerText();
    const touch = await page.evaluate(() => matchMedia("(hover: none)").matches);
    assert.equal(touch, width < 600); if (!touch) assert.match(trigger, /\d/, "el botón trae avisos: " + trigger);
    const anamnesis = await run("Anamnesis: alergias penicilina, remedios losartán", "fill_form", { form: "anamnesis", dictado: "alergias penicilina, remedios losartán", finish: true });
    assert.deepEqual(anamnesis.written, ["Alergias", "Medicamentos de uso habitual"], JSON.stringify(anamnesis));
    const outline = await page.evaluate(() => window.readFormOutline());
    for (const field of NIZA_FORMS.find(form => form.id === "anamnesis").fields) assert.ok(outline.boxes.some(line => line.startsWith(field + " (")), field);
    assert.doesNotMatch(outline.boxes.join(" "), /penicilina|losart/, "las cajas no llevan lo escrito");
    assert.deepEqual(errors, []);
    console.log("OK mapa de formularios", width, `· abrir y escribir 9 datos: ${filled.ms} ms · estructura: ${JSON.stringify(filled.state.form).length} caracteres`);
    await page.close();
  }));
} finally { await browser.close(); }

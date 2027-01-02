// Prueba de componentes sin servidor. Las rutas interceptadas no salen del proceso de Chromium.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const browserRequire = process.env.NIZA_BROWSER_MODULES ? createRequire(resolve(process.env.NIZA_BROWSER_MODULES, "package.json")) : require;
const { chromium, devices } = browserRequire("playwright");
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
const tailwind = require("@tailwindcss/postcss");
const { build } = browserRequire("esbuild");
const from = resolve("app/globals.css");
const { css } = await postcss([tailwind()]).process(readFileSync(from, "utf8"), { from });
const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { createRoot } from "react-dom/client";
    import { PatientSearch } from "./components/patient-search";
    import { ClinicalModuleMenu } from "./components/clinical-module-menu";
    import Import from "./app/importar/page";
    import Calendar from "./app/importar-calendario/page";
    const root = createRoot(document.getElementById("root"));
    window.show = (page, patients) => {
      const open = id => { window.opened = id; };
      const search = { activeId: 0, patients, onOpen: open };
      root.render(page === "calendar" ? <Calendar/> : page === "drive" ? <Import/> : <>
        <header className="relative"><ClinicalModuleMenu tabs={[{value:"evoluciones",label:"Evoluciones",style:"bg-white"}]}
          activeTab="evoluciones" onSelect={open}/></header>
        <PatientSearch {...search}/>
        <PatientSearch {...search} home/>
      </>);
    };
  ` },
  bundle: true, write: false, platform: "browser", jsx: "automatic",
  define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
});
const corpus = readFileSync("tests/fixtures/patient-identify-corpus.json");
const { patients } = JSON.parse(corpus);
const upload = buffer => ({ name: "patient-identify-corpus.json", mimeType: "application/json", buffer });
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  for (const [name, options] of [
    ["PC", { viewport: { width: 1440, height: 900 } }],
    ["Android", devices["Pixel 7"]], ["iPhone", devices["iPhone 13"]],
    ["320 px · movimiento reducido", { viewport: { width: 320, height: 568 }, reducedMotion: "reduce" }],
  ]) {
    const page = await browser.newPage({ ...options, defaultBrowserType: "chromium", offline: true });
    const errors = [], requests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.route("**/*", route => {
      if (route.request().isNavigationRequest() && route.request().url() === "http://127.0.0.1/") {
        return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' });
      }
      requests.push(route.request().url());
      return route.abort();
    });
    await page.goto("http://127.0.0.1/");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: outputFiles[0].text });
    assert.deepEqual(errors, []);
    const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
    await page.evaluate(patients => window.show("search", patients), patients);
    const home = page.getByTestId("patient-search-home").getByRole("combobox");
    await home.fill(patients[1].name.split(" ")[0]);
    const optionsList = page.getByRole("option");
    await optionsList.first().waitFor();
    assert.equal(await optionsList.count(), 2);
    await home.press("ArrowDown");
    await page.waitForFunction(() => document.activeElement.getAttribute("aria-activedescendant") === document.querySelectorAll("[role=option]")[1].id);
    const selected = await optionsList.nth(1).innerText();
    await home.press("Enter");
    await page.waitForFunction(() => !!window.opened);
    const opened = await page.evaluate(() => window.opened);
    assert.ok(selected.includes(patients.find(p => p.id === opened).name));
    await fits();
    await page.getByTestId("clinical-module-trigger").click();
    const menu = page.getByTestId("clinical-module-menu");
    if (options.reducedMotion === "reduce") {
      await menu.waitFor();
      assert.equal(await menu.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    }
    await menu.getByText("Evoluciones").click();
    await page.getByTestId("clinical-module-menu").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.opened), "evoluciones");

    for (const [view, selector] of [["drive", "#import-file"], ["calendar", "#calendar-file"]]) {
      await page.evaluate(view => window.show(view), view);
      const file = page.locator(selector);
      await file.setInputFiles(upload(corpus.subarray(0, 1)));
      await page.getByRole("alert").filter({ hasText: /JSON válido/ }).waitFor();
      await file.setInputFiles(upload(corpus));
      await page.getByRole("alert").filter({ hasText: view === "calendar" ? /250 citas/ : /lote de fichas/ }).waitFor();
      await fits();
    }
    // Mismo ejemplo de citas-en-agenda, con un inicio ausente y luego la fecha original.
    const event = { eventId: "5", title: "Cita", startAt: "2026-11-12T18:00:00.000Z", endAt: "2026-11-12T18:30:00.000Z" };
    const calendar = page.locator("#calendar-file");
    const schedule = entry => ({ name: "calendar.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ calendarId: "cal", events: [entry] })) });
    await calendar.setInputFiles(schedule({ ...event, startAt: "" }));
    await page.getByRole("alert").filter({ hasText: /cita 1/ }).waitFor();
    await calendar.setInputFiles(schedule(event));
    await page.getByRole("button", { name: "Guardar citas" }).waitFor();
    assert.equal(await page.locator("time").getAttribute("datetime"), event.startAt);
    assert.equal(await page.getByRole("alert").count(), 0);
    await fits();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    await page.close();
    console.log("OK", name);
  }
} finally { await browser.close(); }

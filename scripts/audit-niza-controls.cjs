// Sólo en el bundle temporal de pruebas se instrumenta la fuente y el navegador interno.
const fs = require("node:fs"),
  load = require("node:module").createRequire(
    require("node:path").resolve(
      process.env.NIZA_BROWSER_MODULES || ".",
      "package.json",
    ),
  );
const { fixture, buildHome } = require("./niza-trial-config.cjs");
const { inventory } = require("./niza-control-source.cjs");
const out = ".niza-audit";
fs.mkdirSync(out, { recursive: true });
const catalog = inventory();
fs.writeFileSync(out + "/source.json", JSON.stringify(catalog));
const css = "dist/client/_next/static/css/";
(async () => {
  const bundle = (await buildHome(load("esbuild"), true, true)).outputFiles[0]
    .text;
  const browser = await load("playwright").chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    headless: true,
  });
  const observations = [],
    screens = [],
    errors = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 950 },
      reducedMotion: "reduce",
    });
    let view = "Inicio";
    page.on("pageerror", (e) => {
      errors.push([view, e.message.slice(0, 140)]);
      console.warn(view, e.message.slice(0, 150));
    });
    await page.route("**/*", (route) => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== "http://127.0.0.1" || route.request().method() !== "GET")
        return route.abort();
      if (pathname === "/bundle.js")
        return route.fulfill({
          contentType: "application/javascript; charset=utf-8",
          body: bundle,
        });
      if (pathname.startsWith("/api/"))
        return route.fulfill(
          fixture(pathname)
            ? { json: fixture(pathname) }
            : { status: 404, json: { error: "Sin datos de ensayo" } },
        );
      if (/^\/_next\/static\/media\/[\w.-]+\.woff2?$/.test(pathname))
        return route.fulfill({ path: "dist/client" + pathname });
      if (pathname === "/")
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<!doctype html><body><div id="app"></div>',
        });
      return route.abort();
    });
    async function open() {
      await page.goto("http://127.0.0.1/");
      await page.addStyleTag({
        content: fs.readFileSync(
          css + fs.readdirSync(css).find((f) => f.endsWith(".css")),
          "utf8",
        ),
      });
      await page.addScriptTag({ url: "/bundle.js" });
      await page
        .getByTestId("gpt-live-trial")
        .first()
        .waitFor({ timeout: 10000 });
    }
    async function collect(label) {
      await page.waitForTimeout(450);
      const result = await page.evaluate(async () => {
        const known = new Set(screenControls());
        const dialog = activeDialog();
        const normalize = (s) =>
          s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
        const engine = nativeEngine({
          screen: () => window.auditScreen,
          blocked: () => false,
          navigate: () => false,
          notice: () => {},
          live() {
            throw Error("Live");
          },
        });
        await engine.hear("niza muestra los números", 1);
        let index = 0;
        const original = HTMLElement.prototype.scrollIntoView;
        // Mantenemos la misma geometría durante la prueba de correspondencia.
        HTMLElement.prototype.scrollIntoView = function () {};
        const all = [
          ...new Set([
            ...known,
            ...document.querySelectorAll(
              INTERACTIVE + ",input,[data-niza-source]",
            ),
          ]),
        ];
        const rows = [];
        for (const el of all) {
          if (
            !(el instanceof HTMLElement) ||
            !visible(el) ||
            el.matches("label,option") ||
            !el.checkVisibility({ opacityProperty: true })
          )
            continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const isField = el.matches(
            "input,textarea,select,[contenteditable=true],[role=textbox],[role=combobox]",
          );
          const blocked = !!el.closest(":disabled,[aria-disabled=true]");
          const excluded =
            own(el) ||
            el.matches(
              "input[type=file],input[type=password],input[type=hidden]",
            );
          const name = elementLabel(el);
          const inView = el.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          );
          let tested = "";
          if (known.has(el) && !blocked && inView) {
            const ok = await engine.hear("niza señala el número " + ++index, 1);
            tested =
              ok && el.hasAttribute("data-niza-pointed")
                ? "Señalado"
                : "Revisar número";
          }
          rows.push({
            tested,
            role: el.getAttribute("role") || "",
            id: el.dataset.nizaSource || "",
            tag: el.tagName.toLowerCase(),
            kind: kindOf(el),
            field: isField,
            name,
            scope: contextLabel(el),
            state: excluded
              ? "Reservado"
              : blocked
                ? "Deshabilitado"
                : !known.has(el)
                  ? dialog && !dialog.contains(el)
                    ? "Tras diálogo"
                    : el.matches("[role=tabpanel],[role=tablist]")
                      ? "Contenedor"
                      : "Fuera del motor"
                  : !name
                    ? "Sin nombre"
                    : "Identificado",
            inView,
          });
        }
        HTMLElement.prototype.scrollIntoView = original;
        engine.dispose();
        const counts = new Map();
        for (const r of rows)
          if (r.state === "Identificado")
            counts.set(
              normalize(r.name),
              (counts.get(normalize(r.name)) || 0) + 1,
            );
        for (const r of rows)
          if (r.state === "Identificado" && counts.get(normalize(r.name)) > 1)
            r.state = "Nombre repetido";
        return {
          rows,
          title: document.querySelector("h1")?.innerText || "",
          section: window.auditScreen?.section,
          tab: window.auditScreen?.tab,
        };
      });
      for (const r of result.rows) observations.push({ ...r, view: label });
      screens.push({
        view: label,
        section: result.section,
        tab: result.tab,
        title: result.title,
        total: result.rows.length,
      });
      console.log(label, result.section, result.tab || "", result.rows.length);
    }
    await open();
    const targets = await page.evaluate(() => [
      ...sections.map((s) => ({ kind: "section", section: s.id })),
      ...tabs.map((t) => ({ kind: "patient", patientId: 1, tab: t.id })),
    ]);
    for (const target of targets) {
      view = target.section || "Ficha · " + target.tab;
      try {
        if (!(await page.locator("#app > *").count())) await open();
        const nav = await page.evaluate((t) => window.auditNavigate(t), target);
        if (!nav.shown) {
          errors.push([view, "Ruta no disponible"]);
          continue;
        }
        await page
          .waitForFunction(
            (t) =>
              t.kind === "section"
                ? window.auditScreen?.section === t.section
                : window.auditScreen?.patientId === t.patientId &&
                  window.auditScreen.tab ===
                    window.tabs.find((tab) => tab.id === t.tab).label,
            target,
            { timeout: 2500 },
          )
          .catch(() => errors.push([view, "Sin verificación de ruta"]));
        await collect(view);
      } catch (e) {
        errors.push([view, e.message.slice(0, 120)]);
      }
    }
    for (const [target, label] of [
      [{ kind: "section", section: "Pacientes" }, "Nuevo paciente"],
      [{ kind: "section", section: "Pacientes" }, "Preingreso"],
      [{ kind: "patient", patientId: 1, tab: "evoluciones" }, "Anamnesis"],
      [{ kind: "section", section: "Agenda" }, "Nueva cita"],
      [
        { kind: "patient", patientId: 1, tab: "presupuestos" },
        "Presupuesto rápido",
      ],
      [{ kind: "section", section: "Configuración" }, "Agregar profesional"],
      [{ kind: "patient", patientId: 1, tab: "endodoncia" }, "Abrir ficha FDI"],
      ...["Fotos", "Diagnóstico", "Plan técnico", "Controles", "RX y CF"].map(
        (label) => [
          { kind: "patient", patientId: 1, tab: "ortodoncia" },
          label,
        ],
      ),
      [{ kind: "section", section: "Inventario" }, "Nuevo material"],
      [{ kind: "section", section: "Aranceles" }, "Crear prestación"],
      [{ kind: "section", section: "Pacientes" }, "Exportar / Importar"],
      [
        { kind: "patient", patientId: 1, tab: "productos" },
        "Registrar sin foto",
      ],
      [
        { kind: "patient", patientId: 1, tab: "implantologia" },
        "Registrar implante en",
      ],
      [
        { kind: "patient", patientId: 1, tab: "odontograma" },
        "Seleccionar pieza FDI",
      ],
      [
        { kind: "patient", patientId: 1, tab: "periodontograma" },
        "Nuevo examen",
      ],
      ...["Agregar box", "Colores propios", "Pantalla completa"].map(
        (label) => [{ kind: "section", section: "Configuración" }, label],
      ),
      ...["Lista de espera", "Colores", "Semana"].map((label) => [
        { kind: "section", section: "Agenda" },
        label,
      ]),
      ...[
        "Añadir registro",
        "Editar datos",
        "Programar próxima cita",
        "Documentación",
      ].map((label) => [
        { kind: "patient", patientId: 1, tab: "evoluciones" },
        label,
      ]),
      [{ kind: "patient", patientId: 1, tab: "presupuestos" }, "Añadir plan"],
    ]) {
      view = "Abrir · " + label;
      try {
        await open();
        await page.evaluate((t) => window.auditNavigate(t), target);
        const button = page
          .getByRole(target.tab === "ortodoncia" ? "tab" : "button", {
            name: new RegExp("^" + label, "i"),
          })
          .first();
        await button.click({ timeout: 3500 });
        await collect(view);
      } catch {
        errors.push([view, "Apertura no verificada"]);
      }
    }
  } finally {
    fs.writeFileSync(
      out + "/runtime.json",
      JSON.stringify({ observations, screens, errors }),
    );
    await browser.close();
    require("./niza-control-report.cjs");
    if (
      errors.length ||
      observations.some(
        (x) => x.tested === "Revisar número" || x.state === "Sin nombre",
      )
    )
      process.exitCode = 1;
  }
})();

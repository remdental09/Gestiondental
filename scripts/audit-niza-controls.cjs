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
const subset = process.env.NIZA_VIEWS || "";
const suffix = subset ? "-" + subset.replace(/[^a-z0-9]/gi, "") : "";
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
      serviceWorkers: "block",
    });
    await page.addInitScript(() => {
      // Ninguna vista auditada debe iniciar audio, ni siquiera con el reconocimiento del navegador.
      window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
      window.RTCPeerConnection = class {
        constructor() {
          throw Error("Comunicación de voz desactivada en ensayo");
        }
      };
      window.WebSocket = class {
        constructor() {
          throw Error("Conexión bloqueada en ensayo");
        }
      };
      if (window.speechSynthesis) window.speechSynthesis.speak = () => {};
      if (navigator.mediaDevices)
        navigator.mediaDevices.getUserMedia = async () => {
          throw new Error("Audio desactivado en la auditoría");
        };
    });
    let view = "Inicio";
    page.on("pageerror", (e) => {
      errors.push([view, e.message.slice(0, 140)]);
      console.warn(view, e.message.slice(0, 150));
    });
    await page.route("**/*", (route) => {
      const { origin, pathname } = new URL(route.request().url());
      if (/^\/api\/live\/session(?:\/|$)/.test(pathname))
        errors.push([view, "Solicitud de sesión bloqueada"]);
      // Las dos páginas públicas habilitan su botón sólo al preparar opciones.
      // Respuesta local ficticia, sin leer credenciales ni iniciar un acceso.
      if (
        origin === "http://127.0.0.1" &&
        route.request().method() === "POST" &&
        /^\/auth\/llave\/(activar\/)?opciones$/.test(pathname)
      )
        return route.fulfill({ json: { challenge: "ensayo" } });
      if (origin !== "http://127.0.0.1" || route.request().method() !== "GET")
        return route.abort();
      if (pathname === "/portada/llave.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: fs.readFileSync("public/portada/llave.js", "utf8"),
        });
      if (pathname === "/bundle.js")
        return route.fulfill({
          contentType: "application/javascript; charset=utf-8",
          body: bundle,
        });
      if (/^\/api\/(live|niza|openai)(\/|$)/.test(pathname))
        return route.abort();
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
      if (await page.evaluate(() => !!window.resetHome)) {
        await page.evaluate(() => {
          window.auditScreen = null;
          history.replaceState(null, "", "/");
          window.resetHome();
        });
        await page.waitForFunction(() => window.auditReady, null, {
          timeout: 9000,
        });
        await page.waitForTimeout(150);
        return;
      }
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
        .waitFor({ timeout: 60000 });
      await page.waitForFunction(() => window.auditReady, null, {
        timeout: 9000,
      });
      await page.waitForTimeout(150);
    }
    // Una declaración compartida puede tener un nombre o número distinto en cada vista.
    async function collect(label) {
      await page.waitForTimeout(350);
      const result = await page.evaluate(async () => {
        const known = new Set(targetList());
        const phrases = new Map(
          namedTargets([...known].map(describeTarget)).map((entry) => [
            entry.item.el,
            entry,
          ]),
        );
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
        const indices = new Map([...known].map((el, i) => [el, i + 1]));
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
            !(el instanceof HTMLElement || el instanceof SVGElement) ||
            (!visible(el) && !known.has(el)) ||
            (el.matches("label,option") && !pointingLabelInput(el)) ||
            !el.checkVisibility({ opacityProperty: true })
          )
            continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const proxy = pointingLabelInput(el);
          const field = isField(el);
          const blocked = !!el.closest(":disabled,[aria-disabled=true]");
          const excluded =
            !!proxy ||
            own(el) ||
            el.matches(
              "input[type=file],input[type=password],input[type=hidden]",
            );
          const name = targetName(el);
          const inView = el.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          );
          let tested = "",
            byName = "",
            command = "";
          const reset = () => el.removeAttribute("data-niza-pointed");
          if (known.has(el)) {
            reset();
            const ok = await engine.hear(
              "niza señala el número " + indices.get(el),
              1,
            );
            tested =
              ok && el.hasAttribute("data-niza-pointed")
                ? "Señalado"
                : "Revisar número";
            reset();
            const spoken = phrases.get(el);
            command = spoken?.command;
            byName =
              command &&
              (await engine.hear("niza " + command, 1)) &&
              el.hasAttribute("data-niza-pointed")
                ? spoken.method
                : "Revisar nombre";
          }
          if (el instanceof HTMLSelectElement) {
            for (const option of el.options) {
              if (!option.dataset.nizaSource || option.hidden) continue;
              rows.push({
                id: option.dataset.nizaSource,
                tag: "option",
                kind: "opción",
                name: option.label,
                scope: name,
                state: "En lista",
                tested: tested === "Señalado" ? "Lista señalada" : "",
                inView: false,
              });
            }
          }
          // React DOM de ensayo: vincular también componentes que no propagan sus propiedades al nodo.
          const sources = new Set(
            [
              proxy?.dataset.nizaSource,
              el.dataset.nizaSource,
              el.dataset.nizaInner,
              el.dataset.nizaCall,
            ].filter(Boolean),
          );
          const key = Object.keys(el).find((k) =>
            k.startsWith("__reactFiber$"),
          );
          if (key)
            for (
              let node = el[key]?.return;
              node && typeof node.type !== "string";
              node = node.return
            ) {
              const p = node.memoizedProps;
              for (const attr of [
                "data-niza-call",
                "data-niza-inner",
                "data-niza-source",
              ])
                if (p?.[attr]) sources.add(p[attr]);
            }
          // Solo el control principal puede acreditar estas llamadas con envoltorio.
          const primary = el.matches('button[data-testid="document-dictate"]')
            ? ["DictateDocumentButton"]
            : el.matches('button[data-testid="document-rewrite-button"]')
              ? ["RewriteDocumentButton"]
              : el.matches(
                    '[data-testid="edit-priority"] > button[aria-pressed], [data-testid="appt-priority"] > button[aria-pressed]',
                  )
                ? ["PrioritySwitch", "PriorityEditField"]
                : el.matches('input[type=file][capture="environment"]')
                  ? ["CameraButton"]
                  : [];
          if (key && primary.length)
            for (let owner = el[key]?.return; owner; owner = owner.return) {
              const id = owner.memoizedProps?.["data-niza-call"];
              if (id && primary.includes(owner.type?.name)) sources.add(id);
            }
          // Estos componentes de campo envuelven el input en una etiqueta o un div.
          // Atribuir únicamente el input principal al primer componente de campo.
          if (key && field && el.matches("input:not([type=hidden]),textarea")) {
            for (let owner = el[key]?.return; owner; owner = owner.return) {
              const id = owner.memoizedProps?.["data-niza-field-call"];
              if (id) {
                sources.add(id);
                break;
              }
            }
          }
          rows.push({
            sources: [...sources],
            tested,
            byName,
            command,
            role: el.getAttribute("role") || "",
            id: proxy?.dataset.nizaSource || el.dataset.nizaSource || "",
            tag: el.tagName.toLowerCase(),
            kind: kindOf(el),
            field,
            number: indices.get(el),
            name,
            scope: contextLabel(el),
            // Una restricción de acción no justifica omitir una prueba de señalamiento.
            state: excluded && known.has(el)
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

        engine.dispose();
        if (rows.filter((r) => r.number).length !== known.size)
          throw Error("Faltan controles numerados por comprobar en la vista");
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
        pares: result.rows.filter(
          (r) => r.tested === "Señalado" && r.byName?.startsWith("Nombre"),
        ).length,
      });
      console.log(
        label,
        result.section,
        result.rows.length,
        result.rows
          .filter(
            (x) =>
              x.byName === "Revisar nombre" || x.tested === "Revisar número",
          )
          .map((x) => [x.id, x.command?.slice(0, 60)])
          .slice(0, 3),
      );
      if (subset || screens.length % 10 === 0)
        fs.writeFileSync(
          out + "/progress" + suffix + ".json",
          JSON.stringify({ observations, screens, errors }),
        );
    }
    await open();
    const targets = await page.evaluate(() => [
      ...sections.map((s) => ({ kind: "section", section: s.id })),
      ...tabs.map((t) => ({ kind: "patient", patientId: 1, tab: t.id })),
    ]);
    if (!subset || subset === "routes")
      for (const target of targets) {
        view = target.section || "Ficha · " + target.tab;
        try {
          if (!(await page.locator("#app > *").count())) await open();
          const nav = await page.evaluate(
            (t) => window.auditNavigate(t),
            target,
          );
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
    if (!subset || subset === "dialogs")
      for (const [target, label, extra] of [
        [{ kind: "section", section: "Pacientes" }, "Nuevo paciente"],
        [{ kind: "section", section: "Pacientes" }, "Preingreso"],
        [{ kind: "patient", patientId: 1, tab: "evoluciones" }, "Anamnesis"],
        [{ kind: "section", section: "Agenda" }, "Nueva cita"],
        [
          { kind: "patient", patientId: 1, tab: "presupuestos" },
          "Presupuesto rápido",
        ],
        [{ kind: "section", section: "Configuración" }, "Agregar profesional"],
        [
          { kind: "patient", patientId: 1, tab: "endodoncia" },
          "Abrir ficha FDI",
        ],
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
        ...[
          "Receta médica",
          "Receta magistral",
          "Orden médica",
          "Certificado médico",
          "Consentimiento informado",
        ].map((section) => [
          { kind: "patient", patientId: 1, tab: "evoluciones" },
          "Documentación",
          section,
        ]),
        ...[
          "Escribir a mano",
          "Evolucionar por prestaciones preconfiguradas",
          "Ver historial de la pieza",
        ].map((section) => [
          { kind: "patient", patientId: 1, tab: "odontograma" },
          "Seleccionar pieza FDI",
          section,
        ]),
      ]) {
        view = "Abrir · " + label + (extra ? " · " + extra : "");
        if (
          subset === "dialogs" &&
          process.env.NIZA_DIALOG &&
          process.env.NIZA_DIALOG !== view
        )
          continue;
        try {
          await open();
          await page.evaluate((t) => window.auditNavigate(t), target);
          const button = page
            .getByRole(target.tab === "ortodoncia" ? "tab" : "button", {
              name: new RegExp("^" + label, "i"),
            })
            .first();
          await button.click({ timeout: 10000 });
          if (extra)
            await page
              .getByRole("button", { name: new RegExp("^" + extra, "i") })
              .first()
              .click({ timeout: 10000 });
          await collect(view);
          if (label === "Abrir ficha FDI") {
            for (const name of [
              "Conductos",
              "Sesiones",
              "Obturación",
              "RX",
              "Controles",
              "Informe",
            ]) {
              view = "Endodoncia · " + name;
              await page
                .getByRole("tab", { name, exact: true })
                .last()
                .click({ timeout: 10000 });
              await collect(view);
            }
          }
        } catch (e) {
          console.warn("Falló", view, e.message.slice(0, 160));
          errors.push([view, "Apertura no verificada"]);
        }
      }
    if (!subset || !["routes", "dialogs"].includes(subset)) {
      await require("./niza-audit-views.cjs").run({
        page,
        open,
        collect,
        subset,
        errors,
        setView: (label) => {
          view = label;
        },
      });
    }
    // Los límites de error sustituyen la aplicación. El motor sólo se carga en el ensayo.
    if (!subset || subset === "errors") {
      for (const [file, label] of [
        ["error", "pantalla"],
        ["global-error", "aplicación"],
      ]) {
        view = "Recuperación · Error de " + label;
        const script = (
          await load("esbuild").build({
            stdin: {
              contents:
                require("./niza-trial-config.cjs").auditHelpers +
                'import Page from "./app/' +
                file +
                '";import {createRoot} from "react-dom/client";window.auditScreen={section:"Recuperación"};createRoot(' +
                (file === "global-error"
                  ? "document"
                  : 'document.getElementById("app")') +
                ').render(<Page error={new Error("Ensayo")} reset={()=>{}}/>);',
              loader: "tsx",
              resolveDir: process.cwd(),
            },
            bundle: true,
            write: false,
            jsx: "automatic",
            define: { __NIZA_TRIAL__: "true", __NIZA_PROFESSIONALS__: "[]" },
            plugins: [require("./niza-control-source.cjs").plugin],
          })
        ).outputFiles[0].text;
        await page.goto("http://127.0.0.1/");
        await page.addScriptTag({ content: script });
        await page.getByRole("button", { name: "Reintentar" }).waitFor();
        await collect(view);
      }
    }
    if (!subset || subset === "public") {
      const helper = load("esbuild").buildSync({
        stdin: {
          contents: require("./niza-trial-config.cjs").auditHelpers,
          resolveDir: process.cwd(),
        },
        bundle: true,
        write: false,
        define: { __NIZA_TRIAL__: "true", __NIZA_PROFESSIONALS__: "[]" },
      }).outputFiles[0].text;
      for (const [
        label,
        body,
      ] of await require("./niza-public-views.cjs").pages()) {
        view = "Página pública · " + label;
        const url = "http://127.0.0.1/ensayo";
        await page.route(
          url,
          (r) => r.fulfill({ body, contentType: "text/html; charset=utf-8" }),
          { times: 1 },
        );
        await page.goto(url);
        await page.addScriptTag({ content: helper });
        await page.evaluate((section) => {
          window.auditScreen = { section };
        }, view);
        if (
          label === "Acceso por dispositivo" ||
          label === "Activación en dispositivo"
        )
          await page.locator("#accion:enabled").waitFor({ timeout: 5000 });
        await collect(view);
        if (label === "Firma de documento") {
          await page.locator("input[value=representante]").check();
          await collect(view + " · representante");
        }
        if (label === "Ingreso de paciente") {
          await page.locator("fieldset.hq input[type=radio]").first().check();
          await collect(view + " · detalle");
        }
      }
    }
  } finally {
    fs.writeFileSync(
      out + "/runtime" + suffix + ".json",
      JSON.stringify({ observations, screens, errors }),
    );
    await browser.close();
    if (!subset && !process.env.NIZA_SKIP_REPORT) {
      require("./niza-control-report.cjs");
    }
    if (
      !screens.length ||
      screens.some((screen) => !screen.pares) ||
      errors.length ||
      observations.some(
        (x) =>
          x.tested === "Revisar número" ||
          x.byName === "Revisar nombre" ||
          x.state === "Sin nombre",
      )
    )
      process.exitCode = 1;
  }
})();

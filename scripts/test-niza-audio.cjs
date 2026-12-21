const { createRequire } = require("node:module");
const load = createRequire(
  require("node:path").resolve(
    process.env.NIZA_BROWSER_MODULES || ".",
    "package.json",
  ),
);
const { chromium } = load("playwright");
const assert = require("node:assert/strict");
const bundle = load("esbuild").buildSync({
  stdin: {
    contents:
      'import {listenLocal} from "./lib/niza-audio"; window.listenLocal=listenLocal',
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
}).outputFiles[0].text;
(async () => {
  const browser = await chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const server = require("node:http").createServer((req, res) => {
    if (req.url !== "/niza-pcm.js") {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader("content-type", "application/javascript");
    require("fs").createReadStream("public/niza-pcm.js").pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = "http://127.0.0.1:" + server.address().port;
  try {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const external = [],
      app = process.env.NIZA_APP === "1";
    const calls = [];
    if (app) {
      await p.route(root + "/api/**", (r) => {
        const path = new URL(r.request().url()).pathname;
        calls.push([path, r.request().method()]);
        const data = {
          viewer: {
            registered: true,
            spaceRole: "titular",
            name: "Prueba",
            budgetCreationScope: "a".repeat(64),
          },
          patients: [1, 2].map((id) => ({
            id,
            name: "Ficha de prueba " + id,
            phone: "",
            birthDate: "",
            status: "",
            allergies: "",
            history: "",
            reason: "",
            rut: "",
            email: "test@example.test",
          })),
          trash: [],
          notes: [],
          appointments: [],
          clinicalImages: [],
          periodontalExams: {
            1: [
              {
                id: 20,
                recordedAt: "2026-01-01T12:00:00.000Z",
                teeth: { 36: { mobility: "I" } },
              },
            ],
            2: [],
          },
          toothStatuses: {},
          payments: [],
          budgets: [],
        };
        return r.fulfill({
          json:
            path === "/api/agenda-box"
              ? {
                  schedules: [],
                  appointments: [],
                  professionals: [],
                  boxes: [],
                  blocks: [],
                }
              : path === "/api/clinical"
                ? data
                : path === "/api/mejora"
                  ? { clinicians: [], overall: [], dictados: 0, casos: [] }
                  : path === "/api/auditoria"
                    ? { findings: [] }
                    : path === "/api/dental-numbering"
                      ? { numbering: "chile" }
                      : path === "/api/live/usage"
                        ? {
                            appEstimate: {
                              sessions: 0,
                              finalized: 0,
                              seconds: 0,
                              activeSeconds: 0,
                              standbySeconds: 0,
                              amountUsd: 0,
                            },
                          }
                        : {},
        });
      });
    }
    p.on("pageerror", (e) => console.log(e.stack.slice(0, 700), calls));
    p.on("console", (m) => {
      if (m.text().startsWith("TEST")) console.log(m.text());
    });
    await p.context().route("**/*", (r) => {
      const { origin, pathname } = new URL(r.request().url());
      if (
        origin === root &&
        /^\/_next\/static\/media\/[\w.-]+\.woff2?$/.test(pathname)
      )
        return r.fulfill({ path: "dist/client" + pathname });
      if (
        origin !== root ||
        !/^\/(niza-local\/(es-042.tar.gz|vosk.js)|niza-pcm.js|\d.wav)?$/.test(
          pathname,
        )
      ) {
        external.push(origin + pathname);
        return r.abort();
      }
      return pathname === "/"
        ? r.fulfill({
            contentType: "text/html",
            body: '<!doctype html><body style="height:15000px"><button style="position:fixed;left:650px;top:380px;width:90px;height:40px" onclick="window.hits++;this.textContent=\'Listo\'">Ver</button></body>',
          })
        : r.fulfill({
            path:
              (pathname.endsWith(".wav") ? process.argv[2] : "public") +
              pathname,
          });
    });
    await p.goto(root + "/");
    if (app) {
      const fs = require("node:fs"),
        css = "dist/client/_next/static/css/";
      const build = await load("esbuild").build({
        stdin: {
          contents:
            'import Home from "./app/page";import {createRoot} from "react-dom/client";createRoot(document.querySelector("#app")).render(<Home/>);',
          loader: "tsx",
          resolveDir: process.cwd(),
        },
        plugins: [
          {
            name: "wasm",
            setup(b) {
              b.onResolve({ filter: /wasm\?url$/ }, () => ({
                path: "test",
                namespace: "wasm",
              }));
              b.onLoad({ filter: /.*/, namespace: "wasm" }, () => ({
                contents: 'export default ""',
              }));
            },
          },
        ],
        write: false,
        bundle: true,
        jsx: "automatic",
        define: {
          "process.env": "{}",
          "process.env.NODE_ENV": '"production"',
          __BUILD_TIME__: '"2026-12-21T12:00:00Z"',
        },
      });
      await p.addStyleTag({
        content: fs.readFileSync(
          css + fs.readdirSync(css).find((n) => n.endsWith(".css")),
          "utf8",
        ),
      });
      await p.evaluate(() => {
        document.body.innerHTML = '<div id="app"></div>';
        document.body.removeAttribute("style");
        localStorage.setItem("niza.native", "1");
        const ctx = new AudioContext(),
          dest = ctx.createMediaStreamDestination();
        navigator.mediaDevices.getUserMedia = async () => dest.stream;
        window.play = async (i) => {
          const src = ctx.createBufferSource();
          src.buffer = await ctx.decodeAudioData(
            await (await fetch("/" + i + ".wav")).arrayBuffer(),
          );
          src.connect(dest);
          src.start();
        };
      });
      await p.evaluate(() => {
        window.speechCount = 0;
        window.speechSynthesis.speak = () => window.speechCount++;
      });
      await p.addScriptTag({ content: build.outputFiles[0].text });
      const panel = p.getByTestId("gpt-live-native").first();
      await panel.locator("button").first().click({ timeout: 12000 });
      await panel
        .getByText("Escucha local", { exact: true })
        .waitFor({ timeout: 30000 });
      for (const i of [4, 5, 8, 9]) {
        await p.evaluate((i) => window.play(i), i);
        await p.waitForTimeout(4300);
        console.log(
          i,
          p.url(),
          await panel.innerText({ timeout: 2500 }),
          await p.locator("h1").allTextContents(),
          calls,
        );
        if (i === 4 || i === 5)
          assert.equal(
            await p.evaluate(() => document.documentElement.style.zoom),
            i === 4 ? "1.25" : "",
          );
        else if (i === 8) assert.match(p.url(), /seccion=agenda/);
        else assert.doesNotMatch(p.url(), /seccion=agenda/);
      }
      assert(!calls.some(([url]) => url.startsWith("/api/niza/chat")));
      assert(
        !calls.some(
          ([url, m]) =>
            url.startsWith("/api/live/") &&
            (url !== "/api/live/usage" || m !== "GET"),
        ),
      );
      assert.equal(await p.evaluate(() => window.speechCount), 0);
      assert.deepEqual(external, []);
      return;
    }
    await p.addScriptTag({ content: bundle });
    const result = await p.evaluate(async () => {
      window.hits = 0;
      let screen = { section: "Inicio" },
        live = 0,
        stops = 0;
      const ctx = new AudioContext(),
        dest = ctx.createMediaStreamDestination();
      navigator.mediaDevices.getUserMedia = async () => dest.stream;
      let session;
      await new Promise((resolve, reject) => {
        setTimeout(() => reject(Error("inicio")), 30000);
        session = listenLocal(
          {
            screen: () => screen,
            blocked: () => false,
            navigate: (n) => {
              screen = n;
              return true;
            },
            notice: (s) => {
              if (s === "Detenido") stops++;
              if (s === "Escucha local") resolve();
            },
            live() {
              live++;
            },
          },
          () => reject(Error("audio")),
        );
      });
      const rows = [];
      for (let i = 0; i < 10; i++) {
        const src = ctx.createBufferSource();
        src.buffer = await ctx.decodeAudioData(
          await (await fetch("/" + i + ".wav")).arrayBuffer(),
        );
        src.connect(dest);
        src.start();
        await new Promise((r) =>
          setTimeout(r, src.buffer.duration * 1000 + 1850),
        );
        const row = [
          i,
          scrollY,
          document.documentElement.style.zoom,
          screen.section,
          hits,
          stops,
          session.stats.executed,
          session.stats.rejected,
          session.stats.recognitionMs,
          session.stats.executionMs,
        ];
        rows.push(row);
        console.log("TEST " + JSON.stringify(row));
      }
      session.close();
      return { rows, live };
    });
    const a = result.rows;
    console.log("Live", result.live, "unexpected requests", external);
    assert.equal(result.live, 0);
    assert.deepEqual(external, []);
    assert(a[0][1] > 0 && a[1][1] === 0 && a[2][1] > 0 && a[3][5] === 1);
    assert(
      a[4][2] === "1.25" &&
        !a[5][2] &&
        a[7][4] === 1 &&
        a[8][3] === "Agenda" &&
        a[9][3] === "Inicio" &&
        a[9][6] === 9,
    );
  } finally {
    server.close();
    await browser.close();
  }
})();

const { fixture, buildHome } = require("./niza-trial-config.cjs");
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
        return r.fulfill({ json: fixture(path) });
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
        !/^\/(niza-local\/(es-042-r2.tar.gz|vosk.js)|niza-pcm.js|\d.wav)?$/.test(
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
      const build = await buildHome(load("esbuild"));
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
    const stress = process.env.NIZA_LOAD === "1";
    if (stress) {
      await (
        await p.context().newCDPSession(p)
      ).send("Emulation.setCPUThrottlingRate", { rate: 3 });
      console.log("CPU x3, bloqueo de 150 ms cada 400 ms");
    }
    const result = await p.evaluate(async (stress) => {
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
      const loadTimer = stress
        ? setInterval(() => {
            const until = performance.now() + 150;
            while (performance.now() < until) {}
          }, 400)
        : 0;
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
      clearInterval(loadTimer);
      if (stress) {
        console.log("TEST maxQueueMs " + session.stats.maxQueueMs);
        const play = async (i) => {
          const src = ctx.createBufferSource();
          src.buffer = await ctx.decodeAudioData(
            await (await fetch("/" + i + ".wav")).arrayBuffer(),
          );
          src.connect(dest);
          src.start();
        };
        const pause = (ms) => new Promise((r) => setTimeout(r, ms));
        await play(4);
        const until = performance.now() + 2700;
        while (performance.now() < until) {}
        await pause(1300);
        if (document.documentElement.style.zoom || !session.stats.overloads)
          throw Error("No descartó el audio atrasado");
        await play(8);
        await pause(3700);
        if (screen.section !== "Agenda")
          throw Error("No se recuperó la escucha");
        console.log("TEST descarte y recuperación correctos");
      }
      session.close();
      return { rows, live };
    }, stress);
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

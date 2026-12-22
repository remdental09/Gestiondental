// Voz SAPI de prueba. El modo por defecto intercepta toda petición de IA y simula las respuestas.
const { createRequire } = require("node:module");
const load = createRequire(
  require("node:path").resolve(
    process.env.NIZA_BROWSER_MODULES || ".",
    "package.json",
  ),
);
const { chromium } = load("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { silentResponse } = require("../lib/niza-silent-api.ts");
const real = process.env.NIZA_REAL === "1";
const root = "http://127.0.0.1:" + (real ? 41826 : 41825);
const tabs = process.env.NIZA_TABS === "1";
const plans = tabs
  ? [
      ["Niza, señala el botón odontograma.", "point_button", "Odontograma"],
      ["Niza, ingresa al odontograma.", "tab", "odontograma"],
    ]
  : [
      ["Niza, anda a la pieza dos punto uno.", "tooth", "2.1"],
      [
        "Niza, señala el campo estado general.",
        "point_field",
        "Estado general",
      ],
      ["Niza, muestra los números.", "show_numbers", ""],
      ["Niza, señala el número uno.", "point_number", "1"],
    ];
(async () => {
  const js = real
    ? null
    : (
        await require("./niza-trial-config.cjs").buildHome(
          load("esbuild"),
          true,
          false,
          true,
        )
      ).outputFiles[0].contents;
  const b = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1660, height: 940 } });
    const calls = [],
      unexpected = [];
    let step = 0;
    p.on("pageerror", (e) =>
      console.log("Error de página", e.message.slice(0, 95)),
    );
    await p.route("**/*", async (route) => {
      const r = route.request(),
        url = new URL(r.url());
      if (url.origin !== root || url.pathname.startsWith("/api/live")) {
        unexpected.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/app.js" && js)
        return route.fulfill({
          contentType: "application/javascript",
          body: Buffer.from(js),
        });
      if (url.pathname === "/api/niza/native") {
        calls.push(step);
        if (real) return route.continue();
        const req = new Request(url, {
          method: "POST",
          body: r.postDataBuffer(),
          headers: await r.allHeaders(),
        });
        const [text, action, value] = plans[step];
        const response = await silentResponse(req, {
          key: "dummy",
          fetcher: async (endpoint, init) => {
            if (endpoint.endsWith("/audio/transcriptions")) {
              const audio = init.body.get("file");
              assert.ok(audio.size > 15000 && audio.size <= 384044);
              console.log(
                "Audio de prueba",
                step,
                Math.round((audio.size - 44) / 32),
                "ms",
              );
              return Response.json({ text });
            }
            assert.equal(JSON.parse(init.body).model, "gpt-6-luna");
            return Response.json({
              status: "completed",
              output: [
                {
                  type: "message",
                  content: [
                    {
                      type: "output_text",
                      text: JSON.stringify({ action, value }),
                    },
                  ],
                },
              ],
            });
          },
        });
        return route.fulfill({
          status: response.status,
          body: await response.text(),
          contentType: "application/json",
        });
      }
      return route.continue();
    });
    await p.goto(root + "/?paciente=2");
    await p.evaluate(() => {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      navigator.mediaDevices.getUserMedia = async () => {
        await ctx.resume();
        return dest.stream;
      };
      window.playTestVoice = async (encoded) => {
        const src = ctx.createBufferSource();
        src.buffer = await ctx.decodeAudioData(
          Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer,
        );
        src.connect(dest);
        window.endOfClip = ctx.currentTime + src.buffer.duration;
        window.clipContext = ctx;
        src.start();
      };
    });
    const panel = p.getByTestId("gpt-live-trial");
    if (process.env.NIZA_MOBILE_CAPTURE && !real) {
      await p.setViewportSize({ width: 390, height: 844 });
      await panel
        .getByRole("button", { name: "Activar micrófono con IA" })
        .waitFor({ timeout: 12000 });
      await p.evaluate(() => document.fonts.ready);
      const rect = await panel.boundingBox();
      assert.ok(
        rect &&
          rect.x >= 0 &&
          rect.x + rect.width <= 390 &&
          rect.y >= 0 &&
          rect.y + rect.height <= 844,
      );
      await p.screenshot({ path: process.env.NIZA_MOBILE_CAPTURE });
      await p.setViewportSize({ width: 1660, height: 940 });
    }
    await panel
      .getByRole("button", { name: "Activar micrófono con IA" })
      .click({ timeout: 12000 });
    await panel
      .getByText("Escucha silenciosa", { exact: true })
      .waitFor({ timeout: 35000 });
    await p.waitForTimeout(450);
    assert.deepEqual(calls, []);
    const args = tabs ? [5, 7] : [0, 2, 3, 4];
    const selectors = tabs
      ? [
          '[role=tab][data-niza-pointed]:text-is("Odontograma")',
          '[role=tab][aria-selected=true]:text-is("Odontograma")',
        ]
      : [
          '[data-tooth-cell="21"] > button[aria-pressed=true]:visible',
          'label:has-text("Estado general") select[data-niza-pointed]',
          "[data-niza-numbers] b",
          '[aria-label="Ir a Inicio"][data-niza-pointed]',
        ];
    for (step = 0; step < args.length; step++) {
      assert.equal(await p.locator(selectors[step]).count(), 0);
      await p.evaluate(
        (wav) => window.playTestVoice(wav),
        fs.readFileSync(
          path.join(process.argv[2], args[step] + ".wav"),
          "base64",
        ),
      );
      try {
        await p.locator(selectors[step]).first().waitFor({ timeout: 21000 });
      } catch (err) {
        console.log(
          "Estado del ensayo",
          step,
          (await panel.innerText()).split("Uso")[0].slice(-260),
          calls,
        );
        throw err;
      }
      console.log(
        "Verificado",
        plans[step][1],
        calls.length,
        "fin de audio a verificación (ms aprox.)",
        await p.evaluate(() =>
          Math.round(
            (window.clipContext.currentTime - window.endOfClip) * 1000,
          ),
        ),
      );
      await p.waitForTimeout(900);
    }
    await panel
      .getByRole("button", { name: "IA · apagar", exact: true })
      .click();
    await panel.locator("summary").filter({ hasText: /^Uso$/ }).click();
    assert.match(await panel.innerText(), /solicitudes Live 0/);
    assert.deepEqual(
      calls,
      plans.map((_, i) => i),
    );
    assert.deepEqual(unexpected, []);
    console.log(
      "OK",
      real ? "API real" : "API simulada",
      "sin llamadas a GPT Live",
    );
  } finally {
    await b.close();
  }
})();

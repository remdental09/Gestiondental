const assert = require("node:assert/strict");
const load = require("node:module").createRequire(
  require("node:path").resolve(
    process.env.NIZA_BROWSER_MODULES || ".",
    "package.json",
  ),
);
const root = "http://127.0.0.1:41825";
(async () => {
  const browser = await load("playwright").chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage();
    const unexpected = [];
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 150));
    });
    page.on("pageerror", (e) => console.log(e.message));
    page.on("request", (r) => {
      if (
        r.url().startsWith("http") &&
        (!r.url().startsWith(root + "/") ||
          r.url().includes("/api/live/session"))
      )
        unexpected.push(r.url());
    });
    await page.goto(root);
    if (process.argv[2])
      await page.evaluate(() => {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        navigator.mediaDevices.getUserMedia = async () => {
          await ctx.resume();
          return dest.stream;
        };
        window.playOrder = async (wav) => {
          const src = ctx.createBufferSource();
          src.buffer = await ctx.decodeAudioData(
            Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer,
          );
          src.connect(dest);
          src.start();
        };
      });
    const panel = page.getByTestId("gpt-live-trial");
    const toggle = panel.getByRole("button", {
      name: "Activar micrófono local",
    });
    await toggle.click({ timeout: 12000 });
    await panel
      .getByText("Escucha local", { exact: true })
      .waitFor({ timeout: 35000 });
    console.log(await panel.innerText());
    if (process.argv[2]) {
      const play = (i) =>
        page.evaluate(
          (wav) => window.playOrder(wav),
          require("node:fs").readFileSync(
            require("node:path").join(process.argv[2], i + ".wav"),
            "base64",
          ),
        );
      await play(8);
      await page.waitForURL(/seccion=agenda/, { timeout: 9000 });
      await play(9);
      await page.waitForURL(root + "/", { timeout: 9000 });
      await play(10);
      await panel
        .getByText("GPT Live bloqueado en esta prueba", { exact: true })
        .waitFor({ timeout: 9000 });
      console.log("OK: Agenda → Inicio y solicitud de Live bloqueada por voz");
    }
    await page.keyboard.press("Escape");
    await panel
      .getByText("Detenido", { exact: true })
      .waitFor({ timeout: 3000 });
    await panel.getByText("Local · apagar", { exact: true }).click();
    await toggle.waitFor();
    assert.deepEqual(unexpected, []);
    for (const route of [
      "/api/live/session",
      "/api/niza/chat",
      "/api/clinical",
    ]) {
      assert.equal((await page.request.post(root + route)).status(), 403);
    }
    console.log(
      "OK: micrófono simulado, Escape, apagado y bloqueo de servicios",
    );
  } finally {
    await browser.close();
  }
})();

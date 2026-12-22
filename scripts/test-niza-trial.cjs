const assert = require("node:assert/strict");
const load = require("node:module").createRequire(
  require("node:path").resolve(
    process.env.NIZA_BROWSER_MODULES || ".",
    "package.json",
  ),
);
const root = "http://127.0.0.1:" + (process.env.NIZA_TRIAL_PORT || 41825);
(async () => {
  const browser = await load("playwright").chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage(
      process.env.NIZA_WIDE ? { viewport: { width: 1660, height: 940 } } : {},
    );
    const unexpected = [];
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 150));
    });
    const missing = new Set();
    page.on("response", (r) => {
      if (r.status() === 404 && r.url().startsWith(root + "/api/"))
        missing.add(new URL(r.url()).pathname);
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
    const panel = page.getByTestId("gpt-live-trial");
    await panel
      .locator("summary")
      .filter({ hasText: /^Señalar botones y campos$/ })
      .click();
    await panel
      .getByRole("searchbox", { name: "Buscar control" })
      .fill("agenda");
    await panel
      .getByRole("button", { name: /agenda/i })
      .first()
      .click();
    assert.equal(await page.locator("[data-niza-pointed]").count(), 1);
    assert.equal(new URL(page.url()).search, "");
    if (process.env.NIZA_PIEZAS) {
      await page.goto(root + "/?paciente=2");
      await panel
        .locator("summary")
        .filter({ hasText: /^Señalar botones y campos$/ })
        .click();
      const row = panel.locator('[data-niza-guide-result="Estado general"]');
      await page.getByRole("tab", { name: "Odontograma", exact: true }).click();
      await row.waitFor({ timeout: 9000 });
      await page.getByRole("tab", { name: "Evoluciones", exact: true }).click();
      await row.waitFor({ state: "detached", timeout: 9000 });
      await panel
        .locator("summary")
        .filter({ hasText: /^Señalar botones y campos$/ })
        .click();
      console.log(
        "Guía actualizada al entrar y salir sin pulsar Actualizar lista",
      );
    }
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
      if (process.env.NIZA_PIEZAS) {
        // Ensayo de la orden recibida, con la vista por cuadrantes o con ambas arcadas.
        const step = async (i, selector) => {
          await play(i);
          try {
            await page.locator(selector).first().waitFor({ timeout: 13000 });
          } catch (error) {
            console.log(
              "Prueba de pieza",
              i,
              (await panel.innerText()).split("Uso")[0],
            );
            throw error;
          }
          assert.equal(new URL(page.url()).searchParams.get("paciente"), "2");
          await page.waitForTimeout(1050);
        };
        const tooth = (n) =>
          `:is([data-tooth-cell="${n}"],[data-tooth-mobile="${n}"]) > button:visible`;
        const selected = (n) => tooth(n) + '[aria-pressed="true"]';
        const field = 'label:has-text("Estado general") > select:visible';
        await step(0, selected(21));
        assert.equal(
          await page
            .getByRole("tab", {
              name: "Odontograma",
              exact: true,
              selected: true,
            })
            .count(),
          1,
        );
        console.log("Desde la ficha, la pieza 2.1 queda seleccionada");
        await step(1, tooth(36) + "[data-niza-pointed]");
        assert.equal(await page.locator(selected(36)).count(), 0);
        assert.equal(
          await page
            .locator('[data-testid="tooth-panel"][aria-label="Pieza FDI 2.1"]')
            .count(),
          1,
        );
        const value = await page.locator(field).first().inputValue();
        await step(2, field + "[data-niza-pointed]");
        assert.equal(await page.locator(field).first().inputValue(), value);
        await step(3, "[data-niza-numbers] b");
        await step(4, '[aria-label="Ir a Inicio"][data-niza-pointed]');
        await step(5, "[role=tab][data-niza-pointed]");
        if (process.env.NIZA_WIDE) {
          // Etiquetas observadas con ambas arcadas en esta ficha de prueba (1660 × 940).
          await step(11, field + "[data-niza-pointed]");
          assert.equal(await page.locator(field).first().inputValue(), value);
          await step(12, "[role=tab][data-niza-pointed]");
          assert.equal(
            (
              await page
                .locator("[role=tab][data-niza-pointed]")
                .first()
                .innerText()
            ).trim(),
            "Odontograma",
          );
          console.log(
            "Campo Estado general y botón Odontograma señalados por sus números",
          );
        }
        await step(6, selected(36));
        await step(8, selected(21));
        await page
          .locator(tooth(21) + "[data-niza-pointed]")
          .waitFor({ state: "detached", timeout: 5500 });
        await step(9, tooth(21) + "[data-niza-pointed]");
        await play(10);
        await panel
          .getByRole("status")
          .filter({ hasText: /para numeración chilena/ })
          .waitFor({ timeout: 12000 });
        assert.equal(await page.locator(selected(21)).count(), 1);
        console.log(
          "Señalamiento, campo, números y selección chilena correctos. Pieza 33 rechazada.",
        );
      } else if (process.env.NIZA_DENTAL) {
        // WAV locales de niza-audio-fixtures.ps1 -Dental. Varias pestañas comparten URL.
        const checkTab = async (i, name) => {
          await play(i);
          await page
            .getByRole("tab", { name, exact: true, selected: true })
            .waitFor({ timeout: 12000 });
          assert.equal(new URL(page.url()).searchParams.get("paciente"), "1");
          console.log("Pestaña seleccionada", name);
          await page.waitForTimeout(1100);
        };
        for (const [i, name] of [
          "Odontograma",
          "Periodontograma",
          "Endodoncia",
          "Ortodoncia",
          "Implantología",
          "Imagenología",
          "Odontograma",
        ].entries())
          await checkTab(i, name);
        await play(7);
        await page
          .locator("[data-niza-numbers] b")
          .first()
          .waitFor({ timeout: 12000 });
        await page.waitForTimeout(1400);
        await play(8);
        await page
          .getByRole("tab", { name: "Odontograma", exact: true })
          .and(page.locator("[data-niza-pointed]"))
          .waitFor({ timeout: 12000 });
        await page.waitForTimeout(1100);
        await play(9);
        await page
          .locator('[aria-label="Ir a Inicio"][data-niza-pointed]')
          .first()
          .waitFor({ timeout: 12000 });
        await page.waitForTimeout(1100);
        await checkTab(10, "Pagos");
      } else if (process.env.NIZA_GUIDE_VOICE) {
        await panel
          .locator("summary")
          .filter({ hasText: /^Señalar botones y campos$/ })
          .click();
        const rows = panel.locator("[data-niza-guide-result]");
        await rows.first().waitFor();
        const size = await rows.count();
        await panel
          .getByRole("button", { name: "Actualizar lista", exact: true })
          .click();
        await page.waitForTimeout(500);
        assert.equal(await rows.count(), size);
        await play(0); // Niza, muestra los números
        await page
          .locator("[data-niza-numbers] b")
          .first()
          .waitFor({ timeout: 15000 });
        await page.waitForTimeout(1800);
        await play(9); // Niza, señala el botón resultado de guía buscar control
        await panel
          .locator(
            '[data-niza-guide-result="Buscar control"][data-niza-pointed]',
          )
          .waitFor({ timeout: 15000 });
        assert.equal(await rows.count(), size);
        console.log(
          "Respuesta local",
          (await panel.innerText()).split("Señalar botones")[0],
        );
        await page.waitForTimeout(1000);
        await play(10); // Niza, señala el número uno
        await page
          .locator('[aria-label="Ir a Inicio"][data-niza-pointed]')
          .first()
          .waitFor({ timeout: 15000 });
        console.log(
          "Guía sin recursión, fila por nombre y primer destino por número correctos",
        );
      } else if (process.env.NIZA_TARGETS) {
        // WAV de ensayo en español. El audio permanece dentro del MediaStream simulado.
        const badges = page.locator("[data-niza-numbers]");
        await play(6); // Niza, abre la agenda
        await page.waitForURL(/seccion=agenda/, { timeout: 12000 });
        const date = page.locator("input[type=date]:visible").first();
        await date.waitFor();
        const before = await date.inputValue();
        await page.waitForTimeout(900);
        // Los nombres de Agenda deben estar disponibles incluso antes de pedir números.
        await play(7);
        await page
          .locator("input[type=date][data-niza-pointed]")
          .first()
          .waitFor({ timeout: 12000 });
        assert.equal(await badges.count(), 0);
        console.log("Fecha por nombre sin numeración previa");
        await page.waitForTimeout(1050);
        await play(0); // Niza, muestra los números
        await badges.locator("b").first().waitFor({ timeout: 12000 });
        await page.waitForTimeout(1500);
        await play(7); // Niza, señala el campo fecha
        await page
          .locator("input[type=date][data-niza-pointed]")
          .first()
          .waitFor({ timeout: 12000 });
        assert.equal(
          await date.evaluate((el) => el === document.activeElement),
          false,
        );
        await page.waitForTimeout(950);
        await play(8); // Niza, enfoca el campo fecha
        await page
          .locator("input[type=date]:focus")
          .waitFor({ timeout: 12000 });
        assert.equal(await date.inputValue(), before);
        await page.waitForTimeout(950);
        await play(3); // Niza, oculta los números
        await badges.waitFor({ state: "detached", timeout: 12000 });
        console.log("Agenda, números, señalamiento y foco en fecha correctos");
      } else if (process.env.NIZA_PHRASES) {
        for (const i of [16, 19, 13, 11, 12, 14, 15, 17, 18]) {
          await play(i);
          await page.waitForTimeout(4600);
          const status = await panel.getByRole("status").innerText();
          console.log(i, page.url(), status);
          assert.equal(
            status,
            i === 17
              ? "Di qué ficha o sección quieres revisar"
              : "Escucha local",
          );
          const expected = {
            16: "seccion=agenda",
            19: "seccion=agenda",
            13: "seccion=agenda",
            11: "",
            12: "seccion=presupuestos",
            14: "paciente=1",
            15: "paciente=2",
            17: "paciente=2",
            18: "seccion=agenda",
          };
          assert.equal(new URL(page.url()).search.slice(1), expected[i]);
          if (i === 16 || i === 19)
            assert.equal(
              await page
                .getByLabel("Filtrar por profesional", { exact: true })
                .inputValue(),
              i === 16 ? "1" : "2",
            );
          if (i === 18)
            assert.match(await panel.innerText(), /agenda de mañana/);
        }
      } else {
        await play(8);
        await page.waitForURL(/seccion=agenda/, { timeout: 9000 });
        await play(9);
        await page.waitForURL(root + "/", { timeout: 9000 });
        await play(10);
        await panel
          .getByText("GPT Live bloqueado en esta prueba", { exact: true })
          .waitFor({ timeout: 9000 });
        console.log(
          "OK: Agenda → Inicio y solicitud de Live bloqueada por voz",
        );
      }
    }
    await page.keyboard.press("Escape");
    await panel
      .getByText("Detenido", { exact: true })
      .waitFor({ timeout: 3000 });
    await panel
      .getByRole("button", { name: "Local · apagar", exact: true })
      .click();
    await toggle.waitFor();
    if (process.env.NIZA_PIEZAS) {
      await panel.locator("summary").filter({ hasText: /^Uso$/ }).click();
      const report = await panel.innerText();
      assert.match(report, /pieza treinta y tres.*para numeración chilena/i);
      assert.match(report, /solicitudes Live 0/);
      console.log("Rechazo disponible en Uso tras apagar");
    }
    assert.deepEqual(unexpected, []);
    if (process.env.NIZA_TARGETS || process.env.NIZA_DENTAL)
      assert.deepEqual([...missing], []);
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

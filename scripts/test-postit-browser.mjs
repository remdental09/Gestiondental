import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";

const modulePath = process.env.POSTIT_PLAYWRIGHT_MODULE;
const { chromium } = modulePath ? await import(pathToFileURL(modulePath).href) : await import("playwright");
const server = await createServer({
  configFile: false,
  resolve: { alias: { "@": process.cwd() } },
  server: { host: "127.0.0.1", port: 5178, strictPort: true },
});
let browser;
const out = resolve("artifacts/postit-browser");
try {
  await server.listen();
  await mkdir(out, { recursive: true });
  browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [label, width, height, mobile] of [["desktop",1280,800,false],["mobile",390,844,true]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__glContexts = 0;
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        const context = original.call(this, kind, ...args);
        if (kind === "webgl2" && context) window.__glContexts++;
        return context;
      };
    });
    await page.goto("http://127.0.0.1:5178/tests/browser/postit.html");
    const cards = page.getByTestId("reminder-postit-card");
    await cards.first().waitFor();
    await page.waitForFunction(() => document.querySelector(".postit-card.postit-gl") !== null);
    await page.waitForFunction(() => document.querySelector(".postit-card.postit-static") !== null);
    assert.equal(await cards.count(), 1);
    await page.getByTestId("add").click();
    await page.waitForFunction(() => document.querySelectorAll(".postit-card").length === 2);
    await page.getByTestId("add").click();
    await page.waitForFunction(() => document.querySelectorAll(".postit-card").length === 3);
    await page.waitForFunction(() => document.querySelectorAll(".postit-card.postit-static").length === 3);
    const geometry = await cards.evaluateAll(nodes => nodes.map(n => ({ color: n.getAttribute("data-color"), left: n.getBoundingClientRect().left, right: n.getBoundingClientRect().right, top: n.getBoundingClientRect().top, visible: getComputedStyle(n.querySelector(".postit-fly")).opacity })));
    assert.equal(new Set(geometry.map(x => x.color)).size, 3);
    assert.ok(geometry.every(x => x.left >= 0 && x.right <= width + 1 && x.visible === "1"), JSON.stringify(geometry));
    assert.ok(Math.max(...geometry.map(x => x.top)) - Math.min(...geometry.map(x => x.top)) < 12, "horizontal");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll");
    assert.ok(await page.evaluate(() => window.__glContexts >= 3), "WebGL per card, including mobile");
    const message = cards.last().locator(".postit-card-preview");
    const fullText = await page.locator("#recordatorio-3").textContent();
    assert.ok(fullText.length > 110);
    assert.equal(await message.textContent(), fullText, "the entire reminder is shown, not an abbreviated preview");
    const metrics = await message.evaluate(el => ({ font: parseFloat(getComputedStyle(el).fontSize), height: el.clientHeight, scroll: el.scrollHeight }));
    assert.ok(metrics.font <= (mobile ? 10 : 11), JSON.stringify(metrics));
    assert.ok(metrics.scroll <= metrics.height + 1, "the full message is not vertically clipped");
    await page.screenshot({ path: resolve(out, label + ".png") });
    await cards.nth(1).getByTestId("reminder-postit-close").click();
    await page.waitForFunction(() => document.querySelectorAll(".postit-card").length === 2);
    assert.equal(await page.locator("#recordatorios-panel p").count(), 3);
    assert.ok(await page.locator("#recordatorio-2").count());
    await cards.last().getByRole("button", { name: /Ver recordatorio completo/ }).click();
    await page.waitForFunction(() => window.scrollY > 0);
    assert.deepEqual(errors, []);
    console.log(label + ": WebGL, colores, tres tarjetas horizontales, cierre individual, acceso al texto y sin scroll lateral OK");
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:5178/tests/browser/postit.html");
  await page.locator(".postit-card.postit-static").waitFor();
  assert.equal(await page.locator(".postit-card.postit-gl").count(), 0);
  await context.close();
  console.log("Movimiento reducido: OK");
} finally {
  await browser?.close();
  await server.close();
}

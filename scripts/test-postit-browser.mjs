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
      window.__glCopies = [];
      const contexts = new WeakMap();
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        const context = original.call(this, kind, ...args);
        if (kind === "webgl2" && context) { window.__glContexts++; contexts.set(this, context); }
        return context;
      };
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
        const result = draw.call(this, source, ...args);
        const gl = contexts.get(source);
        if (gl) {
          const {width, height} = this.canvas;
          const pixels = this.getImageData(0, 0, width, height).data;
          let opaque = 0, exact = false;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 3] === 255) {
              opaque++;
              if (!exact && opaque % 100 === 0) {
                const p = i / 4, raw = new Uint8Array(4);
                gl.readPixels(p % width, height - 1 - Math.floor(p / width), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, raw);
                exact = raw[3] === 255 && [0,1,2].every(k => Math.abs(raw[k] - pixels[i+k]) <= 3);
              }
            }
          }
          window.__glCopies.push({ opaque, exact });
        }
        return result;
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
    assert.ok(geometry.every(x => x.left >= 0 && x.right <= width + 1 && x.visible === "0"), JSON.stringify(geometry));
    assert.ok(Math.max(...geometry.map(x => x.top)) - Math.min(...geometry.map(x => x.top)) < 12, "horizontal");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll");
    assert.ok(await page.evaluate(() => window.__glContexts >= 3), "WebGL per card, including mobile");
    assert.equal(await page.locator(".postit-card.postit-frozen").count(), 3);
    const copies = await page.evaluate(() => window.__glCopies);
    assert.ok(copies.length >= 3 && copies.every(c => c.opaque > 100 && c.exact), JSON.stringify(copies));
    const frozen = page.getByTestId("postit-final-frame");
    const before = await frozen.evaluateAll(nodes => nodes.map(n => ({ image: n.toDataURL(), visibility: getComputedStyle(n).visibility })));
    assert.ok(before.every(n => n.visibility === "visible"));
    await page.waitForTimeout(250);
    assert.deepEqual(await frozen.evaluateAll(nodes => nodes.map(n => ({ image: n.toDataURL(), visibility: getComputedStyle(n).visibility }))), before, "the last WebGL frame remains pixel-identical after landing");
    assert.equal(await page.locator(".postit-card.postit-gl").count(), 0);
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
    // Muchos pendientes: rejilla de 5 (escritorio) o 3 (celular) columnas, hasta 10 / 6 papeles, sin taparse.
    await page.goto("http://127.0.0.1:5178/tests/browser/postit.html?n=12");
    await page.waitForFunction(max => document.querySelectorAll(".postit-card.postit-static").length === max, mobile ? 6 : 10, { timeout: 30000 });
    const boxes = await page.locator(".postit-card .postit-note").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a], B = boxes[b];
      const overlapX = Math.min(A.right, B.right) - Math.max(A.left, B.left), overlapY = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      assert.ok(overlapX <= 4 || overlapY <= 4, `papeles ${a} y ${b} se tapan: ${JSON.stringify([A, B])}`);
    }
    assert.equal(new Set(boxes.map(b => Math.round(b.top / 40))).size, 2, "dos filas");
    assert.equal(await page.locator(".postit-more").textContent(), mobile ? "+6 más · Ver todos" : "+2 más · Ver todos");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal scroll with many");
    await page.screenshot({ path: resolve(out, label + "-muchos.png") });
    console.log(label + ": WebGL, fotograma final intacto, colores, tres tarjetas horizontales, cierre individual, acceso al texto y sin scroll lateral OK");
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

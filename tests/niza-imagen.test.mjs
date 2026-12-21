import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { IMAGE_ZOOM_STEPS, nextImageZoom, LIVE_IMAGE_VIEW_INSTRUCTION } from "../lib/live-image-view.ts";
import { LIVE_ZOOM_INSTRUCTION } from "../lib/live-zoom.ts";
import { liveUiNames } from "../lib/live-ui.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";

test("el zoom de la imagen sube y baja por pasos y respeta los límites", () => {
  assert.deepEqual(IMAGE_ZOOM_STEPS, [100, 150, 200, 300, 400]);
  assert.equal(nextImageZoom(100, "in").percent, 150);
  assert.equal(nextImageZoom(400, "in").percent, 400);
  assert.equal(nextImageZoom(400, "in").atEdge, "max");
  assert.equal(nextImageZoom(150, "out").percent, 100);
  assert.equal(nextImageZoom(100, "out").atEdge, "min");
  assert.equal(nextImageZoom(300, "reset").percent, 100);
});

test("adjust_image está registrada y Niza sabe usarla", () => {
  assert.ok(liveUiNames.has("adjust_image"));
  assert.match(LIVE_IMAGE_VIEW_INSTRUCTION, /adjust_image/);
  assert.match(nizaInstructions("directo", {}, "2026-12-13"), /adjust_image/);
});

test("el visor y el desplazamiento conservan la animación salvo movimiento reducido o paso nativo directo", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.lz-frame/);
  const ui = readFileSync(new URL("../lib/live-ui.ts", import.meta.url), "utf8");
  assert.match(ui, /moveUiScroll\(target, direction, amount, args\.instant === true\)/);
  const scroll = readFileSync(new URL("../lib/live-scroll-control.ts", import.meta.url), "utf8");
  const native = readFileSync(new URL("../lib/niza-native.ts", import.meta.url), "utf8");
  assert.match(native, /instant: !repeat/);
  assert.match(scroll, /instant \|\| reducedMotion\(\) \? "instant" : "smooth"/);
  const lienzo = readFileSync(new URL("../components/image-lienzo.tsx", import.meta.url), "utf8");
  assert.match(lienzo, /data-testid="image-frame"/);
  assert.match(lienzo, /image-zoom-in/);
});

test("el zoom de pantalla también agranda la imagen abierta y el control es compacto en vertical", () => {
  const ui = readFileSync(new URL("../lib/live-ui.ts", import.meta.url), "utf8");
  assert.match(ui, /zoomScreenWithImage\(args\.action, args\.percent\)/);
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /flex flex-col items-center rounded-full[^"]*"[^>]*niza-zoom|aria-label="Tamaño de la pantalla y de la imagen abierta"/);
  assert.match(panel, /zoomScreenWithImage\("in"\)/);
  assert.match(LIVE_ZOOM_INSTRUCTION, /adjust_image/);
});

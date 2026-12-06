import test from "node:test";
import assert from "node:assert/strict";
import { portadaPage } from "../lib/portada-page.ts";
import { VENTAJAS_CSS, VENTAJAS_HTML } from "../lib/portada-ventajas.ts";

const page = portadaPage();

test("las ventajas aparecen después de la escena de la cirujana dentista y antes del acceso", () => {
  const free = page.indexOf('data-libre');
  const ventajas = page.indexOf('id="ventajas"');
  const acceso = page.indexOf('id="acceso"');
  assert.ok(free > 0 && ventajas > free && acceso > ventajas);
});

test("seis tarjetas con los títulos acordados y el periodontograma «sencillo de alimentar»", () => {
  assert.equal((VENTAJAS_HTML.match(/<article class="adv-card"/g) || []).length, 6);
  for (const title of ["Habla y la ficha se llena", "Cada pieza con su historia", "Periodontograma sencillo de alimentar", "Exámenes que llegan solos", "Implantes con trazabilidad", "Documentos sin papel"]) assert.ok(VENTAJAS_HTML.includes(title), title);
  assert.ok(!/cinematogr/i.test(VENTAJAS_HTML), "el periodontograma no se vende como «cinematográfico»");
});

test("textos sin superlativos no verificables ni «odontólogo», y con el cierre para cirujanos dentistas", () => {
  assert.ok(!/\b(único|única|el mejor|la mejor|sin competencia|odontólogo)/i.test(VENTAJAS_HTML));
  assert.ok(VENTAJAS_HTML.includes("La IA propone, tú confirmas siempre."));
  assert.ok(VENTAJAS_HTML.includes("cirujanos dentistas"));
  for (const chip of ["100 % gratis", "Entras con Face ID o huella", "Respaldo en tu Drive"]) assert.ok(VENTAJAS_HTML.includes(chip), chip);
});

test("ilustraciones propias: sin imágenes, scripts ni fuentes externas (la CSP de la portada no los permite)", () => {
  assert.ok(!/<img|<script|https?:\/\//i.test(VENTAJAS_HTML));
  assert.ok(!/url\(|@import/i.test(VENTAJAS_CSS));
});

test("las animaciones se apagan con «reducir movimiento»", () => {
  assert.match(VENTAJAS_CSS, /@media\(prefers-reduced-motion:no-preference\)\{[\s\S]*\.adv-bar\{/);
  assert.match(VENTAJAS_CSS, /@media\(prefers-reduced-motion:reduce\)/);
});

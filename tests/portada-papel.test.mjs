import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { portadaPage } from "../lib/portada-page.ts";
import { PAPEL, PAPEL_CSS } from "../lib/portada-papel.ts";

const html = portadaPage();
const cards = [...html.matchAll(/<article class="practice-card" data-papel="([a-z]+)">([\s\S]*?)<\/article>/g)];

test("cada herramienta de la portada pasa del papel a lo digital con su propio efecto y frase", () => {
  assert.deepEqual(cards.map((card) => card[1]), ["cubos", "arrugar", "llenar", "avisar"]);
  for (const [, , body] of cards) {
    assert.match(body, /<img src="\/portada\/[a-z-]+-editorial\.webp"[^>]*loading="lazy"/);
    assert.match(body, /<p class="papel-lema">[^<]+<br>[^<]+<\/p>/);
  }
  assert.match(PAPEL.certificados.lema, /Todo digital\. Gratis\./);
  assert.ok(existsSync(new URL("../public/portada/receta-hoja.webp", import.meta.url)));
  assert.match(cards[1][2], /data-hoja="\/portada\/receta-hoja\.webp"/);
});

test("los documentos dibujados dicen «Ejemplo», no muestran cifras ni datos y quedan fuera de la lectura de pantalla", () => {
  for (const [name, { capa }] of Object.entries(PAPEL)) {
    assert.match(capa, />Ejemplo</, name);
    assert.match(capa, /aria-hidden="true"/, name);
    const text = capa.replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(text, /\$|\d|@/, name);
  }
});

test("sin animación disponible se ven las fotos y el texto de siempre", () => {
  assert.match(PAPEL_CSS, /\.practice-card \.doc,\.practice-copy \.papel-lema\{display:none\}/);
  assert.match(PAPEL_CSS, /\.doc-svg\{display:none\}/);
  assert.doesNotMatch(html, /class="practice-card[^"]*(is-papel|con-lema)/);
});

test("las animaciones se repiten en bucle solo a la vista, sin detener la página", () => {
  const code = readFileSync(new URL("../public/portada/papel.js", import.meta.url), "utf8");
  assert.match(code, /it\.time = \(it\.time \+ dt\) % CYCLE/);
  assert.match(code, /new IntersectionObserver/);
  assert.match(code, /!entry\.isIntersecting\) \{ it\.on = false/);
  assert.match(code, /var watch = !still &&/);
  assert.doesNotMatch(code, /preventDefault|scrollTo\(|scrollIntoView|shadowBlur/);
  assert.match(PAPEL_CSS, /\.reinicia \.papel-canvas\{opacity:0\}/);
  assert.match(PAPEL_CSS, /\.con-lema\.visto \.practice-copy \.papel-lema\{opacity:1/);
  for (const kind of ["cubos", "arrugar", "llenar", "avisar"]) assert.match(code, new RegExp(`\\b${kind}: `));
});

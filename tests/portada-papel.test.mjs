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

test("el script sigue el desplazamiento sin detenerlo", () => {
  const code = readFileSync(new URL("../public/portada/papel.js", import.meta.url), "utf8");
  assert.match(code, /addEventListener\("scroll", follow, \{ passive: true \}\)/);
  assert.doesNotMatch(code, /preventDefault|scrollTo\(|scrollIntoView/);
  for (const kind of ["cubos", "arrugar", "llenar", "avisar"]) assert.match(code, new RegExp(`\\b${kind}: `));
});

test("con ratón la animación avanza por tiempo y no a saltos de la rueda; con el dedo sigue el desplazamiento", () => {
  const code = readFileSync(new URL("../public/portada/papel.js", import.meta.url), "utf8");
  assert.match(code, /matchMedia\("\(hover: hover\) and \(pointer: fine\)"\)/);
  assert.match(code, /it\.shown \+ dt \/ PLAY/);
  assert.match(code, /it\.target = progress\(it\.card\)/);
  assert.doesNotMatch(code, /shadowBlur/);
});

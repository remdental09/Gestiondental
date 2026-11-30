import test from "node:test";
import assert from "node:assert/strict";
import { portadaPage } from "../lib/portada-page.ts";

test("la portada ofrece un botón de WhatsApp con el número público y el mensaje listo", () => {
  const html = portadaPage();
  assert.equal(html.match(/class="wa"/g)?.length, 1);
  assert.match(html, /href="https:\/\/wa\.me\/56996963089\?text=Hola%2C%20tengo%20una%20consulta%20sobre%20SpeakDent\."/);
  assert.match(html, /target="_blank" rel="noopener noreferrer" aria-label="Preguntar por WhatsApp/);
  assert.match(html, /href="\/contacto"/, "el formulario Contáctanos se mantiene");
});

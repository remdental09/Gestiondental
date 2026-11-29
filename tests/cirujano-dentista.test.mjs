import assert from "node:assert/strict";
import test from "node:test";
import { portadaPage } from "../lib/portada-page.ts";
import { aboutPage, privacyPage, termsPage } from "../lib/public-pages.ts";

test("las páginas públicas dicen «cirujano dentista», no «odontólogo»", () => {
  for (const html of [portadaPage(), aboutPage(), privacyPage(), termsPage()]) {
    assert.doesNotMatch(html, /odont[oó]log[oa]s?(?![a-záéíóú])/i);
  }
  assert.match(portadaPage(), /Tecnología para cirujanos dentistas/);
  assert.match(aboutPage(), /para que cirujanos dentistas en Chile/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { aboutPage, privacyPage, termsPage, PUBLIC_CONTACT_EMAIL } from "../lib/public-pages.ts";
import { readFileSync } from "node:fs";
import { portadaPage } from "../lib/portada-page.ts";
import { COMPANY_NAME, COMPANY_RUT } from "../lib/company.ts";

test("política de privacidad cubre lo que Google exige", () => {
  const html = privacyPage();
  assert.match(html, /Política de privacidad/);
  assert.match(html, /drive\.file/);
  assert.match(html, /Política de Datos de Usuario de los Servicios de API de Google/);
  assert.match(html, /uso limitado/);
  assert.match(html, /OpenAI/);
  assert.match(html, new RegExp(PUBLIC_CONTACT_EMAIL));
  assert.match(html, /eliminación/);
});

test("página de descripción enlaza la política y no incluye datos de pacientes", () => {
  const html = aboutPage();
  assert.match(html, /href="\/privacidad"/);
  assert.doesNotMatch(html.replaceAll(COMPANY_RUT, ""), /\b\d{1,2}\.\d{3}\.\d{3}-[\dK]\b/);
});

test("el pie de cada página pública y la portada dicen cómo contactar y de qué empresa es el sitio", () => {
  assert.equal(PUBLIC_CONTACT_EMAIL, "contactanos@speakdent.cl");
  for (const html of [portadaPage(), aboutPage(), privacyPage(), termsPage()]) {
    const footer = html.match(/<footer[\s\S]*<\/footer>/)[0];
    assert.match(footer, /href="\/contacto"/);
    assert.ok(footer.includes(PUBLIC_CONTACT_EMAIL));
    assert.doesNotMatch(html, /mailto:/, "«Contáctanos» no abre el programa de correo");
    assert.ok(footer.includes(COMPANY_NAME) && footer.includes(COMPANY_RUT));
    assert.match(footer, /href="\/privacidad"/);
    assert.match(footer, /href="\/terminos"/);
    assert.doesNotMatch(html, /remdental09|gmail\.com/);
    assert.doesNotMatch(html, /Gestión Dental/, "hacia fuera la aplicación se llama SpeakDent, como en la ficha de Google");
  }
  for (const html of [privacyPage(), termsPage()]) assert.ok(html.includes(`Responsable del servicio: ${COMPANY_NAME}, RUT ${COMPANY_RUT}`));
  const app = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(app, /data-testid="abrir-contacto"/);
  assert.doesNotMatch(app, /mailto:/);
});

test("la política declara y justifica cada permiso de Google que pide la app", () => {
  const html = privacyPage();
  const oauth = readFileSync(new URL("../app/drive-oauth.ts", import.meta.url), "utf8");
  const scopes = new Set([...oauth.matchAll(/https:\/\/www\.googleapis\.com\/auth\/([a-z._]+)/g)].map((m) => m[1]));
  assert.ok(scopes.size >= 4, "se esperaban drive.file, calendar.readonly, calendar.events y gmail.send");
  for (const scope of scopes) assert.match(html, new RegExp("<em>" + scope.replace(".", "\\.") + "</em>"), "falta explicar " + scope);
  assert.match(html, /myaccount\.google\.com\/permissions/);
});

test("la política dice todo lo que la app hace con Calendar y Gmail", () => {
  const html = privacyPage();
  const item = (scope) => html.split("<li>").find((li) => li.includes("<em>" + scope + "</em>"));
  assert.match(item("calendar.events"), /crea, modifica y borra eventos/);
  for (const uso of [/confirmaciones de cita/, /presupuestos/, /documentos clínicos/, /consentimientos/, /agenda semanal/, /invitaciones/, /códigos de ingreso y de seguridad/]) assert.match(item("gmail.send"), uso);
  assert.match(item("calendar.readonly"), /celular o un correo/);
  assert.match(html, /asistente externo/);
});

test("términos de uso: públicos, enlazados y con responsabilidad clínica del profesional", () => {
  const html = termsPage();
  assert.match(html, /Términos de uso/);
  assert.match(html, /responsabilidad exclusiva del profesional/);
  assert.match(html, /href="\/privacidad"/);
  assert.match(privacyPage(), /href="\/terminos"/);
  const worker = readFileSync(new URL("../worker.ts", import.meta.url), "utf8");
  assert.match(worker, /path === "\/terminos"/);
  const portada = readFileSync(new URL("../lib/portada-page.ts", import.meta.url), "utf8");
  assert.match(portada, /href="\/terminos"/);
});

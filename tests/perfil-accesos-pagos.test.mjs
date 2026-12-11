import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const perfil = read("components/profile-dialog.tsx");
const panel = read("components/payment-link-panel.tsx");
const ajustes = read("components/payment-links-settings.tsx");

test("Mi perfil anuncia arriba lo que se configura, con un botón por bloque", () => {
  for (const id of ["perfil-datos", "perfil-firma", "perfil-timbre", "perfil-habilitacion", "perfil-pagos"]) {
    assert.ok(perfil.includes(`{ id: "${id}"`), `falta el atajo ${id}`);
    assert.ok(perfil.includes(`id="${id}"`), `falta el bloque ${id}`);
  }
  assert.ok(perfil.includes('data-testid="profile-shortcuts"'));
  assert.ok(perfil.indexOf("profile-shortcuts") < perfil.indexOf('id="perfil-datos"'), "los atajos van antes que el formulario");
  assert.match(perfil, /<button key=\{id\} type="button"/, "los atajos no deben enviar el formulario");
});

test("Mi perfil incluye los pagos de Mercado Pago y Transbank, con el mismo bloque que «Pagos»", () => {
  assert.ok(perfil.includes("<PaymentLinksSettings links={paymentLinks}"));
  assert.ok(panel.includes("<PaymentLinksSettings links={links}"));
  assert.match(ajustes, /Mercado Pago/);
  assert.match(ajustes, /Transbank · Webpay\.cl/);
  assert.ok(!panel.includes('fetch("/api/payment-link", { cache'), "la lectura de links vive solo en el bloque compartido");
});

test("en computador el perfil es ancho y los atajos quedan a la vista", () => {
  assert.match(perfil, /md:max-w-3xl lg:max-w-5xl/);
  assert.match(perfil, /md:sticky md:top-0/);
});

test("Mi perfil se desplaza por dentro: no se corta arriba ni queda atrapado", () => {
  // La ventana cabe en la pantalla y el contenido se desplaza dentro de ella, con la cabecera fija.
  assert.match(perfil, /<form[^>]*flex max-h-full[^>]*flex-col overflow-hidden/);
  assert.match(perfil, /min-h-0 flex-1 overflow-y-auto overscroll-contain/);
  // Un contenedor que se desplaza y además centra en vertical deja la parte de arriba fuera de alcance.
  const overlay = perfil.match(/data-testid="profile-dialog"/) && perfil.slice(perfil.indexOf('role="dialog"'), perfil.indexOf('data-testid="profile-dialog"'));
  assert.ok(!/overflow-y-auto/.test(overlay), "el fondo no debe ser el que se desplaza");
  // La página de atrás no se mueve mientras está abierto.
  assert.match(perfil, /html\.style\.overflow = "hidden"/);
});

test("Enter en un link de pago guarda ese link y no envía el perfil", () => {
  assert.match(ajustes, /event\.key === "Enter"[\s\S]{0,80}preventDefault\(\)[\s\S]{0,60}saveLink\(provider\.id\)/);
});

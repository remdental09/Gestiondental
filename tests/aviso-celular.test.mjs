import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { celularWarning } from "../lib/celular.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("avisa cuando el celular chileno no tiene sus 9 dígitos", () => {
  assert.match(celularWarning("+56 12345678"), /Faltan dígitos.*van 8/);
  assert.match(celularWarning("9 1234 567"), /Faltan dígitos.*van 8/);
  assert.match(celularWarning("+56 91234567890"), /Sobran dígitos.*van 11/);
  assert.match(celularWarning("212345678"), /empieza con 9/);
});

test("calla con un número usable, vacío o de otro país", () => {
  for (const value of ["", null, "+56", "912345678", "+56 9 1234 5678", "09 1234 5678", "56912345678", "+54 91123456", "0054 11 2345"]) {
    assert.equal(celularWarning(value), null, String(value));
  }
});

test("el aviso está en cada lugar donde se escribe un celular", () => {
  for (const file of ["components/country-phone-input.tsx", "app/page.tsx", "components/waiting-room.tsx", "components/agenda-box-day.tsx", "components/global-dictation.tsx", "components/agenda-digest-settings.tsx"]) {
    assert.match(source(file), /<CelularWarning value=/, file);
  }
});

test("el formulario que llena el paciente avisa con la misma regla", () => {
  const route = source("app/api/ingreso-paciente/route.ts");
  const body = route.slice(route.indexOf("function phoneWarning("), route.indexOf("function checkPhone("));
  const phoneWarning = new Function(`${body}; return phoneWarning;`)();
  for (const value of ["+56 12345678", "+56 91234567890", "+56 212345678", "+56 912345678", "+56 0912345678", "+54 9112345", ""]) {
    assert.equal(phoneWarning(value), celularWarning(value) ?? "", value);
  }
  assert.match(route, /id="phoneCheck" role="status"/);
});

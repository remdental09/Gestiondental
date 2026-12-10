import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const oauth = readFileSync(new URL("../app/drive-oauth.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const controls = readFileSync(new URL("../components/next-controls.tsx", import.meta.url), "utf8");
const sources = readFileSync(new URL("../components/calendar-sources.tsx", import.meta.url), "utf8");

test("el calendario conectado al registrarse pide y guarda el permiso de editar", () => {
  assert.match(oauth, /withCalendar \? " " \+ CALENDAR_SCOPE \+ " " \+ CALENDAR_WRITE_SCOPE/);
  const primary = oauth.slice(oauth.indexOf('=== "primary-calendar"'), oauth.indexOf('return redirectWithDriveStatus(request, returnTo, "connected", true)'));
  assert.match(primary, /saveCalendarConnection\([^;]*includes\(CALENDAR_WRITE_SCOPE\)\)/, "ya no se guarda siempre como solo lectura");
});

test("antes de decir «solo lectura» se pregunta a Google qué permiso tiene de verdad", () => {
  const helper = oauth.slice(oauth.indexOf("async function confirmCalendarWrite"), oauth.indexOf("async function firstWritableCalendar"));
  assert.match(helper, /grant_type: "refresh_token"/);
  assert.match(helper, /includes\(CALENDAR_WRITE_SCOPE\)/);
  assert.match(helper, /UPDATE google_calendar_connections SET can_write = 1/);
  assert.doesNotMatch(oauth, /results\.find\(r => r\.can_write\);\n\s*if \(!row\)/, "crear cita usa la comprobación");
  assert.doesNotMatch(oauth, /if \(!row\??\.can_write\) (return|throw)/, "ningún «solo lectura» se decide solo con la marca guardada");
});

test("si Google no dio permiso de editar al conectar, se avisa", () => {
  assert.match(oauth, /canWrite \? "calendar-connected" : "calendar-write-missing"/);
  assert.match(sources, /calendar-write-missing/);
});

test("al agendar con Calendar en solo lectura, la ventana ofrece reconectar con permiso de editar", () => {
  assert.match(controls, /export function ReconnectCalendarButton/);
  assert.match(controls, /data-testid="reconnect-calendar-write"/);
  assert.match(page, /\/solo lectura\|solo para lectura\/\.test\(agendaError\)&&<ReconnectCalendarButton role=\{spaceRole\}\/>/);
  assert.match(controls, /isStaffRole\(role \?\? fromContext\)/, "el personal ve «pídele al titular», no un enlace que lo rechaza");
});

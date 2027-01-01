import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disableCalendarCreationEmail } from "../lib/google-calendar-notifications.ts";

const entry = (notifications, etag = '"v1"') => ({ id: "calendar@example.com", etag, notificationSettings: { notifications } });
const json = value => Response.json(value);
const creation = { type: "eventCreation", method: "email" };
const other = [{ type: "eventChange", method: "email" }, { type: "agenda", method: "email" }];

test("quita solo el correo de creación y verifica la lectura posterior", async () => {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url, options });
    return calls.length === 1 ? json(entry([creation, ...other])) : calls.length === 2 ? json(entry(other, '"v2"')) : json(entry(other, '"v2"'));
  };
  assert.equal(await disableCalendarCreationEmail("test", fetcher), "disabled");
  assert.match(calls[0].url, /calendarList\/primary/);
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].options.headers["If-Match"], '"v1"');
  assert.deepEqual(JSON.parse(calls[1].options.body), { notificationSettings: { notifications: other } });
  assert.equal(calls.length, 3);
});

test("no escribe cuando el aviso ya está desactivado", async () => {
  let calls = 0;
  assert.equal(await disableCalendarCreationEmail("test", async () => { calls++; return json(entry(other)); }), "already-off");
  assert.equal(calls, 1);
});

test("relee y conserva ajustes si Google informa un cambio concurrente", async () => {
  const patches = [];
  let count = 0;
  const fetcher = async (_, options = {}) => {
    count++;
    if (count === 1) return json(entry([creation]));
    if (count === 2) { patches.push(JSON.parse(options.body)); return new Response(null, { status: 412 }); }
    if (count === 3) return json(entry([creation, ...other], '"v2"'));
    if (count === 4) { patches.push(JSON.parse(options.body)); return json({}); }
    return json(entry(other, '"v3"'));
  };
  assert.equal(await disableCalendarCreationEmail("test", fetcher), "disabled");
  assert.deepEqual(patches[1].notificationSettings.notifications, other);
});

test("no declara éxito si la lectura de verificación conserva el aviso", async () => {
  await assert.rejects(disableCalendarCreationEmail("test", async () => json(entry([creation]))), /no confirmó/);
});

test("la autorización está ligada al espacio y a la cuenta conectada", () => {
  const src = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const route = src("app/api/calendar-notifications/connect/route.ts");
  const oauth = src("app/drive-oauth.ts");
  assert.match(route, /managesSpace\(user\)/);
  assert.match(route, /headers\.get\("origin"\)/);
  assert.match(oauth, /notificationCalendarAccount\(user\.userId, targetId\)/);
  assert.match(oauth, /person\.sub !== target\.id/);
  assert.match(oauth, /CALENDAR_LIST_SCOPE/);
});

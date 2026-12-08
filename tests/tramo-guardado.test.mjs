import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("el tramo corregido llega a la app y a Google Calendar", () => {
  assert.match(source("app/api/calendar/route.ts"), /minutes: validMinutes\(body\.minutes\)/);
  assert.match(source("app/api/clinical/route.ts"), /rescheduleAppointmentInGoogle\(ownerId, a\.id, \{ day, time, minutes,/);
  const oauth = source("app/drive-oauth.ts");
  assert.match(oauth, /const duration = change\.minutes \? change\.minutes \* 60000 :/);
  assert.equal(oauth.match(/minutes = COALESCE\(\?, minutes\)/g).length, 2);
});

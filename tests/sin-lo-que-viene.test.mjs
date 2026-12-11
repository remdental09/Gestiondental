import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { liveReminderNames, liveReminderFunctions } from "../lib/live-reminders.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const exists = path => existsSync(new URL(`../${path}`, import.meta.url));

test("«Lo que viene» se eliminó: sin tarjeta, sin revisión de fichas ni autorrecordatorios", () => {
  for (const file of ["components/upcoming-prep.tsx", "lib/upcoming-prep.ts", "lib/upcoming-bridge.ts"]) assert.equal(exists(file), false, `${file} ya no existe`);
  const page = read("app/page.tsx");
  assert.doesNotMatch(page, /UpcomingPrep|upcoming-prep/);
  assert.doesNotMatch(read("lib/niza-manual.ts"), /list_upcoming_prep/);
  assert.doesNotMatch(read("lib/live-reminders.ts"), /list_upcoming_prep|readUpcoming|upcoming-prep/);
  assert.doesNotMatch(read("components/gpt-live-panel.tsx"), /list_upcoming_prep/);
});

test("Niza conserva crear, listar, cambiar y borrar recordatorios, pero no «qué preparar estos días»", () => {
  assert.deepEqual([...liveReminderNames].sort(), ["create_reminder", "delete_reminder", "list_reminders", "update_reminder"]);
  assert.ok(!liveReminderFunctions.some(tool => tool.name === "list_upcoming_prep"));
});

test("el post-it, el panel, la ventana amarilla y «Dictar el recordatorio» siguen", () => {
  const src = read("components/reminders.tsx");
  for (const piece of ["export function ReminderPostIt", "export function RemindersPanel", "export function ReminderAlert", "reminder-dictate"]) assert.ok(src.includes(piece), piece);
  const page = read("app/page.tsx");
  assert.match(page, /<ReminderPostIt /);
  assert.match(page, /<RemindersPanel /);
});

test("los avisos automáticos antiguos se borran una vez en cada equipo, solo los que esa función creó", () => {
  const src = read("components/reminders.tsx");
  const cleanup = src.slice(src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.match(cleanup, /gd-prep-auto-map/);
  assert.match(cleanup, /action: "remove"/);
  assert.match(cleanup, /removeItem\("gd-prep-auto-map"\)/);
  assert.match(read("app/page.tsx"), /<LegacyAutoRemindersCleanup /);
  assert.doesNotMatch(cleanup, /filter\(item => item\.text/, "no borra por el texto: solo por los ids que guardó esa función");
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CALENDAR_SYNC_STATE_SQL, agendaSyncedAt } from "../lib/calendar-freshness.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sqlite = await import("node:sqlite").catch(() => null);
const skip = !sqlite && "node:sqlite no disponible";
const account = (google_sub, last_sync_at, ok = 1) => ({ google_sub, last_sync_at, ok });
const event = (calendarId, importedAt) => ({ calendarId, importedAt });

test("un calendario conectado y sin citas cuenta como agenda conectada", () => {
  assert.equal(agendaSyncedAt([], [account("a", "2026-12-01T17:14:00.000Z")]), "2026-12-01T17:14:00.000Z");
});

test("sin cuentas ni citas, o con una lectura fallida y sin citas, la agenda no figura al día", () => {
  assert.equal(agendaSyncedAt([], []), null);
  assert.equal(agendaSyncedAt([], [account("a", "2026-12-01T17:14:00.000Z", 0)]), null);
});

test("las citas de una cuenta desconectada no la muestran como conectada", () => {
  assert.equal(agendaSyncedAt([event("g:vieja:principal", "2026-12-01T10:00:00.000Z")], []), null);
});

test("se conserva la fecha de las citas por dirección iCal y de la cuenta que falló hoy", () => {
  assert.equal(agendaSyncedAt([event("clinica@example.com", "2026-11-30T10:00:00.000Z")], []), "2026-11-30T10:00:00.000Z");
  assert.equal(agendaSyncedAt([event("g:a:principal", "2026-11-28T10:00:00.000Z")], [account("a", "2026-12-01T17:14:00.000Z", 0)]), "2026-11-28T10:00:00.000Z");
});

test("si no se pueden consultar las cuentas, el aviso se calcula con las citas", () => {
  assert.equal(agendaSyncedAt([event("g:a:principal", "2026-11-28T10:00:00.000Z")], null), "2026-11-28T10:00:00.000Z");
});

test("la consulta solo devuelve las cuentas del propio dueño", { skip }, () => {
  const db = new sqlite.DatabaseSync(":memory:");
  db.exec("CREATE TABLE google_calendar_connections (owner_id TEXT, google_sub TEXT, last_sync_at TEXT, ok INTEGER)");
  const insert = db.prepare("INSERT INTO google_calendar_connections VALUES (?, ?, ?, ?)");
  insert.run("uno", "a", "2026-12-01T10:00:00.000Z", 1);
  insert.run("otro", "b", "2026-12-01T11:00:00.000Z", 1);
  assert.deepEqual(db.prepare(CALENDAR_SYNC_STATE_SQL).all("uno").map(row => row.google_sub), ["a"]);
});

test("la carga de la ficha usa las cuentas conectadas para el aviso", () => {
  const route = source("app/api/clinical/route.ts");
  assert.match(route, /prepare\(CALENDAR_SYNC_STATE_SQL\)\.bind\(ownerId\)/);
  assert.match(route, /calendarSyncedAt: agendaSyncedAt\(ces, await calendarAccountsP\)/);
});

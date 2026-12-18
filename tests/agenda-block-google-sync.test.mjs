import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { webcrypto } from "node:crypto";
import * as rules from "../lib/agenda-box.ts";
import * as google from "../lib/agenda-block-google.ts";
import * as budget from "../lib/cron-budget.ts";

// Ejecuta la lógica del servidor con SQLite y un Calendar simulado, sin credenciales ni pacientes.
const source = readFileSync(new URL("../app/agenda-block-google.ts", import.meta.url), "utf8");
const compiled = stripTypeScriptTypes(source)
  .replace(/^import\s+([\s\S]*?)\s+from\s+["']([^"']+)["'];?/gm, (_, names, path) => "const " + names + " = require(" + JSON.stringify(path) + ");")
  .replace(/export (async )?function /g, "$1function ").replace(/export const /g, "const ")
  + "\nObject.assign(exports, { syncAgendaBlock, processAgendaBlockGoogleSync, applyBlockGoogleExceptions, retryAgendaBlockGoogleSync });";

function setup() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE agenda_blocks (id INTEGER PRIMARY KEY,owner_id TEXT,box_id INTEGER,professional_id INTEGER,day TEXT,start_time TEXT,end_time TEXT,repeat TEXT,until TEXT,reason TEXT,note TEXT,excluded_days TEXT NOT NULL DEFAULT '',removed_at TEXT); CREATE TABLE treatment_boxes (id INTEGER,owner_id TEXT,name TEXT); CREATE TABLE professionals (id INTEGER,owner_id TEXT,name TEXT);");
  const wrap = (query, args = []) => ({
    bind: (...values) => wrap(query, values),
    run: async () => sql.prepare(query).run(...args),
    first: async () => sql.prepare(query).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(query).all(...args) }),
  });
  const db = { prepare: query => wrap(query) };
  const events = new Map(), writes = [];
  let connected = true, fail = false, version = 0;
  const access = async (_owner, target) => !connected ? { status: "sin_conexion" } :
    target && (target.googleSub !== "sub" || target.calendarId !== "cal") ? { status: "sin_conexion" } :
    { status: "ok", accessToken: "test-token", googleSub: "sub", calendarId: "cal" };
  const fetchGoogle = async (url, init) => {
    if (fail) return new Response("", { status: 503 });
    assert.equal(init.headers.get("Authorization"), "Bearer test-token");
    const path = new URL(url).pathname.split("/");
    const id = path.at(-1) === "events" ? null : decodeURIComponent(path.at(-1));
    const method = init.method, body = init.body ? JSON.parse(init.body) : null;
    if (method === "GET") return events.has(id) ? Response.json(events.get(id)) : new Response("", { status: 404 });
    writes.push({ method, id, body });
    if (method === "DELETE") { events.delete(id); return new Response(null, { status: 204 }); }
    const key = id ?? body.id;
    const next = { ...(events.get(key) ?? {}), ...body, id: key, etag: '"' + (++version) + '"' };
    events.set(key, next);
    return Response.json(next);
  };
  const imports = {
    "@/app/professionals-db": { database: async () => db },
    "@/app/drive-oauth": { agendaBlockGoogleAccess: access },
    "@/lib/agenda-box": rules,
    "@/lib/agenda-block-google": google,
    "@/lib/cron-budget": budget,
  };
  const api = {};
  runInNewContext(compiled, { exports: api, require: name => { assert.ok(name in imports, name); return imports[name]; },
    crypto: webcrypto, TextEncoder, Headers, AbortSignal, fetch: fetchGoogle, Date, Intl, URL, console });
  const insert = (id, owner = "A", repeat = "none") => sql.prepare("INSERT INTO agenda_blocks (id,owner_id,box_id,professional_id,day,start_time,end_time,repeat,until,reason,note) VALUES (?,?,NULL,NULL,'2099-12-31','00:00','24:00',?,?, 'Vacaciones','Privado')")
    .run(id, owner, repeat, repeat === "none" ? null : "2100-01-03");
  return { api, sql, events, writes, insert, setConnected: v => { connected = v; }, setFailure: v => { fail = v; } };
}

test("crea, modifica y elimina bloqueos sin tocar eventos ajenos", async () => {
  const s = setup(); s.insert(1);
  assert.equal(await s.api.syncAgendaBlock("A", 1), "sincronizado");
  const id = await google.blockGoogleId("A", 1);
  assert.equal(s.events.get(id).start.date, "2099-12-31");
  assert.equal(s.events.get(id).end.date, "2100-01-01");
  assert.equal(await s.api.syncAgendaBlock("A", 1), "sincronizado");
  assert.equal(s.writes.filter(w => w.method === "POST").length, 1);
  s.sql.prepare("UPDATE agenda_blocks SET reason='Permiso' WHERE id=1").run();
  await s.api.processAgendaBlockGoogleSync("A");
  assert.equal(s.events.get(id).summary, "Bloqueo · Permiso");
  s.sql.prepare("UPDATE agenda_blocks SET removed_at='now' WHERE id=1").run();
  await s.api.processAgendaBlockGoogleSync("A");
  assert.equal(s.events.has(id), false);
  assert.deepEqual(s.writes.map(w => w.method), ["POST", "PATCH", "DELETE"]);
  s.sql.close();
});

test("reintenta fallos y recupera bloqueos anteriores sin cambiar de cuenta", async () => {
  const s = setup(); s.insert(2, "A"); s.insert(3, "B");
  s.setConnected(false);
  assert.equal(await s.api.syncAgendaBlock("A", 2), "sin_conexion");
  s.setConnected(true); s.setFailure(true);
  await s.api.retryAgendaBlockGoogleSync("A");
  await s.api.processAgendaBlockGoogleSync("A");
  assert.equal(s.sql.prepare("SELECT status FROM agenda_block_google_sync WHERE owner_id='A' AND block_id=2").get().status, "error");
  s.setFailure(false); await s.api.retryAgendaBlockGoogleSync("A");
  await s.api.processAgendaBlockGoogleSync("A");
  assert.ok(s.events.has(await google.blockGoogleId("A", 2)));
  assert.equal(s.events.has(await google.blockGoogleId("B", 3)), false);
  await s.api.processAgendaBlockGoogleSync("B");
  assert.ok(s.events.has(await google.blockGoogleId("B", 3)));
  s.sql.close();
});

test("un evento ajeno con el mismo ID nunca se modifica ni elimina", async () => {
  const s = setup(); s.insert(1);
  const id = await google.blockGoogleId("A", 1);
  s.events.set(id, { id, summary: "Ajeno", etag: '"foreign"' });
  assert.equal(await s.api.syncAgendaBlock("A", 1), "conflicto");
  s.sql.prepare("UPDATE agenda_blocks SET removed_at='now' WHERE id=1").run();
  assert.equal(await s.api.syncAgendaBlock("A", 1), "conflicto");
  assert.equal(s.events.get(id).summary, "Ajeno");
  assert.equal(s.writes.length, 0);
  s.sql.close();
});

test("una excepción de Google libera y restaura solo su fecha", async () => {
  const s = setup(); s.insert(1, "A", "daily");
  assert.equal(await s.api.syncAgendaBlock("A", 1), "sincronizado");
  const id = await google.blockGoogleId("A", 1);
  const exception = { id: id + "_21000101", recurringEventId: id, status: "cancelled", originalStartTime: { date: "2100-01-01" } };
  const item = event => [{ calendarKey: "g:sub:cal", event }];
  await s.api.applyBlockGoogleExceptions("A", "sub", item(exception));
  assert.equal(s.sql.prepare("SELECT excluded_days FROM agenda_blocks WHERE id=1").get().excluded_days, "2100-01-01");
  await s.api.processAgendaBlockGoogleSync("A");
  const restored = { ...exception, ...google.blockGoogleBody({ id: 1, boxId: null, day: "2100-01-01", start: "00:00", end: "24:00", repeat: "none", until: null, reason: "Vacaciones", note: "" }, id, ""), status: "confirmed" };
  await s.api.applyBlockGoogleExceptions("A", "sub", item(restored));
  assert.equal(s.sql.prepare("SELECT excluded_days FROM agenda_blocks WHERE id=1").get().excluded_days, "");
  s.sql.close();
});

test("un cambio representable de Google vuelve a SpeakDent", async () => {
  const s = setup(); s.insert(1);
  await s.api.syncAgendaBlock("A", 1);
  const id = await google.blockGoogleId("A", 1);
  const remote = { ...s.events.get(id), summary: "Bloqueo · Congreso", etag: '"remote"' };
  s.events.set(id, remote);
  await s.api.applyBlockGoogleExceptions("A", "sub", [{ calendarKey: "g:sub:cal", event: remote }]);
  await s.api.processAgendaBlockGoogleSync("A");
  assert.equal(s.sql.prepare("SELECT reason FROM agenda_blocks WHERE id=1").get().reason, "Congreso");
  await s.api.processAgendaBlockGoogleSync("A");
  assert.equal(s.sql.prepare("SELECT status FROM agenda_block_google_sync WHERE block_id=1").get().status, "sincronizado");
  s.sql.close();
});

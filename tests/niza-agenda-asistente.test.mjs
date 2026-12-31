import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { NizaClinicOperations } from "../lib/live-clinic-operations.ts";
import { digestSendDenied, teamRecipient } from "../lib/agenda-recipient.ts";

// 23-dic-2026: tras agendar un paciente a las 17:30, SpeakDent no dejó que Niza enviara el correo a la asistente del equipo.
const team = [
  { name: "Marta Prueba", email: "marta@example.com", role: "asistente", status: "activa" },
  { name: "Rosa Ficticia", email: "rosa@example.com", role: "recepcion", status: "activa" },
  { name: "Tito Ejemplo", email: "tito@example.com", role: "dentista", status: "revocada" },
];

test("«mi asistente» se resuelve con el equipo registrado; ante duda pregunta y nunca elige a un revocado", () => {
  for (const said of ["mi asistente", "la técnico dental", "al personal técnico", "asistente Marta", "Marta"])
    assert.equal(teamRecipient(said, team).email, "marta@example.com", said);
  assert.equal(teamRecipient("la recepcionista", team).email, "rosa@example.com");
  assert.equal(teamRecipient("Tito", team).ok, false);
  assert.equal(teamRecipient("Mar", team).ok, false, "no adivina con un trozo del nombre");
  const two = teamRecipient("mi asistente", [...team, { name: "Olga Prueba", email: "olga@example.com", role: "asistente", status: "activa" }]);
  assert.equal(two.reason, "varias");
  assert.match(two.error, /Marta Prueba, asistente; Olga Prueba, asistente/);
  assert.doesNotMatch(two.error, /@/);
});

test("permiso: el dentista envía dentro del equipo; a un correo ajeno, solo titular o administrador", () => {
  const base = { manages: false, role: "dentista", configured: "turno@example.com", members: team };
  assert.equal(digestSendDenied({ ...base, to: "MARTA@example.com" }), null);
  assert.equal(digestSendDenied({ ...base, to: "turno@example.com" }), null);
  assert.ok(digestSendDenied({ ...base, to: "ajeno@example.com" }));
  assert.ok(digestSendDenied({ ...base, to: "tito@example.com" }), "revocado");
  assert.ok(digestSendDenied({ ...base, role: "asistente", to: "marta@example.com" }));
  assert.equal(digestSendDenied({ ...base, manages: true, role: "titular", to: "ajeno@example.com" }), null);
});

const fake = (state) => async (url, options = {}) => {
  if (url === "/api/equipo") return Response.json({ space: { manage: state.manage ?? true }, team: { members: team } });
  if (url === "/api/agenda-digest" && options.method === "POST") {
    state.posts.push(JSON.parse(options.body));
    return state.reply?.() ?? Response.json({ ok: true, detail: "Enviada a marta@example.com" });
  }
  if (url === "/api/agenda-digest") return Response.json({ digest: { mailConnected: true, from: "clinica@example.com", toEmail: "", ...state.digest } });
  if (url === "/api/inventario") return options.method !== "GET" ? new Response("", { status: 500 }) : Response.json({ items: [{ id: 1, name: "x", quantity: 5 }], movements: [] });
  throw new Error("ruta inesperada " + url);
};
const prepare = (fields) => ({ action: "prepare", operation: "digest_send", fields });

test("Niza pregunta una vez, por nombre, y envía con el «sí» aunque la agenda se haya enviado sola entremedio", async () => {
  const state = { posts: [], digest: { lastResult: "a" } };
  const niza = new NizaClinicOperations(fake(state));
  const plan = await niza.run(prepare({ recipient: "mi asistente" }), () => true);
  assert.equal(plan.question, "¿Envío la agenda actualizada a Marta Prueba, asistente?");
  assert.doesNotMatch(JSON.stringify(plan), /@/, "el correo no llega al modelo");
  assert.equal((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true)).question, plan.question);
  assert.equal(state.posts.length, 0, "sin el «sí» no envía");
  state.digest = { lastResult: "b", lastSentAt: "2026-12-23T20:00:00Z" };
  const sent = await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true);
  assert.equal(sent.sent, true);
  assert.deepEqual(state.posts, [{ accion: "enviar", toEmail: "marta@example.com" }]);
});

test("sin destinatario dicho usa a quien ya la recibe o a la única asistente", async () => {
  const state = { posts: [] };
  assert.match((await new NizaClinicOperations(fake(state)).run(prepare({}), () => true)).question, /Marta Prueba/);
  state.digest = { toEmail: "turno@example.com" };
  assert.match((await new NizaClinicOperations(fake(state)).run(prepare({}), () => true)).question, /turno arroba example/);
});

test("el correo guardado reemplaza a «mi asistente» solo si no consta que sea otra persona", async () => {
  const ask = async (recipient, members, toEmail = "turno@example.com") => new NizaClinicOperations(async (url) => url === "/api/equipo"
    ? Response.json({ team: { members } }) : Response.json({ digest: { mailConnected: true, toEmail } })).run(prepare({ recipient }), () => true);
  const person = (role, status) => [{ name: "Turno Prueba", email: "turno@example.com", role, status }];
  assert.match((await ask("mi asistente", [])).question, /turno arroba example/);
  assert.match((await ask("mi asistente", person("asistente", "invitada"))).question, /turno arroba example/);
  assert.ok((await ask("mi asistente", person("asistente", "revocada"))).error, "revocada");
  assert.ok((await ask("mi asistente", person("recepcion", "activa"))).error, "es recepción");
  assert.ok((await ask("la recepcionista", [])).error, "no sustituye a recepción por la asistente");
  assert.ok((await ask("Camila", [])).error, "no sustituye un nombre");
});

test("un rechazo del servidor dice el motivo y permite volver a intentar; un resultado dudoso no se repite a ciegas", async () => {
  const state = { posts: [], reply: () => Response.json({ error: "Motivo exacto." }, { status: 403 }) };
  const niza = new NizaClinicOperations(fake(state));
  const go = async () => { const plan = await niza.run(prepare({ recipient: "asistente" }), () => true); return niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true); };
  const denied = await go();
  assert.equal(denied.uncertain, undefined);
  assert.match(denied.error, /Motivo exacto.*No se envió/);
  state.reply = null;
  assert.equal((await go()).sent, true, "se puede reintentar");
  state.reply = () => Response.json({ error: "Gmail" }, { status: 502 });
  assert.equal((await go()).uncertain, true);
  assert.match((await go()).error, /sin verificar/);
  assert.equal(state.posts.length, 3);
});

test("un cambio dudoso de inventario no detiene el correo, y el correo no borra esa duda", async () => {
  const state = { posts: [] };
  const niza = new NizaClinicOperations(fake(state));
  const move = { action: "prepare", operation: "inventory_movement", fields: { itemId: 1, type: "Consumo", quantity: 1, location: "Box" } };
  const apply = async (args) => niza.run({ action: "apply", reviewId: (await niza.run(args, () => true)).reviewId }, () => true, true);
  assert.equal((await apply(move)).uncertain, true);
  assert.equal((await apply(prepare({ recipient: "asistente" }))).sent, true);
  assert.match((await apply(move)).error, /sin verificar/);
});

test("un formulario abierto no detiene el envío; los demás cambios solo si es ese mismo registro", async () => {
  const niza = new NizaClinicOperations(fake({ posts: [] }));
  assert.equal(niza.leavesScreenAlone(prepare({})), true);
  assert.equal(niza.leavesScreenAlone({ action: "prepare", operation: "box_create" }), false);
  const plan = await niza.run(prepare({}), () => true);
  assert.equal(niza.leavesScreenAlone({ action: "apply", reviewId: plan.reviewId }), true);
  assert.equal(niza.leavesScreenAlone({ action: "apply", reviewId: "otra" }), false);
  assert.match(readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8"), /touched\?editingRecord\(document,touched\):navigationBlocked\(document\)/);
  assert.deepEqual(niza.touches({ action: "prepare", operation: "clinic_update" }), ["clinica"]);
  assert.deepEqual(niza.touches({ action: "apply", reviewId: plan.reviewId }), ["resumen_agenda"]);
  for (const operation of ["patient_delete", "numbering_update"]) assert.equal(niza.touches({ action: "prepare", operation }), null);
});

const canRun = typeof nodeModule.registerHooks === "function" && await import("node:sqlite").then(() => true, () => false);
test("con base real: agendada recién por voz, llega en el correo a la asistente y no dispara envíos repetidos", { skip: !canRun && "node:sqlite o registerHooks no disponibles" }, async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const root = path.resolve(new URL("..", import.meta.url).pathname);
  const mails = globalThis.__gdMails = [];
  const who = globalThis.__gdUser = { userId: "A", email: "titular@example.com", spaceRole: "titular" };
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      const inline = (code) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
      if (specifier === "cloudflare:workers") return inline("export const env = globalThis.__gdTestEnv;");
      if (specifier === "@/app/drive-oauth") return inline("export const sendMailWithSender = async (sender, raw) => { globalThis.__gdMails.push(raw); };");
      if (specifier === "@/app/chatgpt-auth") return inline("export const getChatGPTUser = async () => globalThis.__gdUser; export const spaceRoleOf = u => u.spaceRole; export const managesSpace = u => ['titular','admin'].includes(u.spaceRole); export const SPACE_ADMIN_ONLY = 'Solo un administrador';");
      if (specifier.startsWith("@/")) { const base = path.join(root, specifier.slice(2)); return next(pathToFileURL(existsSync(base + ".ts") ? base + ".ts" : base + ".tsx").href, context); }
      if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.startsWith("file:")) {
        const file = path.join(path.dirname(new URL(context.parentURL).pathname), specifier) + ".ts";
        if (existsSync(file)) return next(pathToFileURL(file).href, context);
      }
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(":memory:");
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: sql => statement(sql), batch: async list => Promise.all(list.map(item => item.run())) } };
  const { chileDay } = await import("../lib/chile-day.ts");
  const { nextDay } = await import("../lib/today-agenda.ts");
  const { chileLocalToIso } = await import("../lib/appointment-events.ts");
  const day = nextDay(chileDay(new Date().toISOString()));
  sqlite.exec(`CREATE TABLE appointments (id INTEGER PRIMARY KEY, owner_id TEXT, patient_id INTEGER, day TEXT, time TEXT, reason TEXT, minutes INTEGER, created_at TEXT);
    CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT, rut TEXT, phone TEXT, email TEXT);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, all_day INTEGER, patient_id INTEGER);
    INSERT INTO patients VALUES (1, 'A', 'Ana Prueba Uno', '', '', ''), (2, 'A', 'Berta Prueba Dos', '', '', ''), (3, 'B', 'Otro Espacio', '', '', '');`);
  const event = (id, time, patient, name) => { const at = chileLocalToIso(day, time); sqlite.prepare("INSERT INTO calendar_events VALUES (?, 'A', 'c', ?, ?, ?, ?, 'confirmed', 0, ?)").run(id, "g" + id, name, at, new Date(Date.parse(at) + 1800000).toISOString(), patient); };
  event(50, "10:00", 1, "Ana Prueba Uno · control");
  const mailDb = await import("../app/appointment-mail-db.ts");
  const teamDb = await import("../app/clinic-team-db.ts");
  const digest = await import("../app/agenda-digest.ts");
  const route = await import("../app/api/agenda-digest/route.ts");
  await mailDb.saveSender("A", "sub", "clinica@example.com", "x", "https://speakdent.cl");
  await teamDb.upsertInvite(globalThis.__gdTestEnv.DB, "A", "marta@example.com", "asistente", "A", "2026-12-01T00:00:00Z", "2999-01-01T00:00:00Z");
  await teamDb.acceptInvite(globalThis.__gdTestEnv.DB, "A", "marta@example.com", "M", "Marta Prueba", "2026-12-01T00:00:00Z");
  // La agenda de la mañana ya se envió sola a la asistente.
  await digest.saveDigest("A", { enabled: true, toEmail: "marta@example.com" });
  await digest.sendDigest("A", { now: new Date(Date.now() - 3600000) });
  assert.equal(mails.length, 1);

  // Se agenda por voz a las 17:30: queda en SpeakDent, en cola hacia Google.
  sqlite.prepare("INSERT INTO appointments VALUES (9, 'A', 2, ?, '17:30', 'urgencia', 30, ?)").run(day, new Date().toISOString());
  sqlite.prepare("INSERT INTO appointments VALUES (10, 'B', 3, ?, '18:00', 'x', 30, ?)").run(day, new Date().toISOString());
  const call = async (url, options = {}) => {
    if (url === "/api/equipo") return Response.json({ space: { manage: who.spaceRole !== "dentista" }, team: { members: await teamDb.listMembers(globalThis.__gdTestEnv.DB, "A") } });
    const request = new Request("https://speakdent.cl" + url, { method: options.method, body: options.body, headers: { ...options.headers, origin: "https://speakdent.cl" } });
    return options.method === "POST" ? route.POST(request) : route.GET(request);
  };
  const order = async (fields) => { const niza = new NizaClinicOperations(call); const plan = await niza.run(prepare(fields), () => true); return plan.error ? plan : niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true); };
  const body = (raw) => { const all = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); return [all, ...[...all.matchAll(/\r?\n\r?\n([A-Za-z0-9+/=\r\n]{40,})/g)].map(m => Buffer.from(m[1], "base64").toString("utf8"))].join("\n"); };

  const sent = await order({ recipient: "mi asistente" });
  assert.equal(sent.sent, true, JSON.stringify(sent));
  assert.equal(mails.length, 2);
  const text = body(mails[1]);
  assert.match(text, /To: .*marta@example\.com/);
  assert.match(text, /Berta Prueba Dos/);
  assert.match(text, /17:30/);
  assert.match(text, /NUEVA/i);
  assert.match(text, /Ana Prueba Uno/);
  assert.doesNotMatch(text, /Otro Espacio/);

  // La revisión de cada 15 minutos no manda el mismo aviso una y otra vez mientras la cita sigue en cola.
  const noon = new Date(chileLocalToIso(chileDay(new Date().toISOString()), "12:00"));
  assert.equal((await digest.runAgendaChangeAlerts(noon))[0].detail, "sin cambios");
  assert.equal(mails.length, 2);
  // Cuando llega a Google hay una sola tarjeta y nada aparece como cancelado.
  sqlite.exec("CREATE TABLE appointment_google_events (owner_id TEXT, appointment_id INTEGER, calendar_id TEXT, event_id TEXT)");
  event(51, "17:30", 2, "Berta Prueba Dos · urgencia");
  sqlite.exec("INSERT INTO appointment_google_events VALUES ('A', 9, 'c', 'g51')");
  await digest.runAgendaChangeAlerts(noon);
  assert.equal(mails.length, 3);
  assert.doesNotMatch(body(mails[2]), /CANCELADA:|Cancelada:/);

  // Dentista de la clínica: a la asistente sí; a un correo ajeno no, con el motivo.
  who.spaceRole = "dentista";
  assert.equal((await order({ recipient: "Marta" })).sent, true);
  const outside = await order({ toEmail: "ajeno@example.com" });
  assert.match(outside.error, /solo a integrantes activos/);
  assert.equal(mails.length, 4);
});

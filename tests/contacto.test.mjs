import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { cleanContact, saveContact, listContacts, pendingContacts, setContactResolved, CONTACT_DDL, CONTACT_PER_PERSON, CONTACT_WEB_PER_DAY, CONTACT_WINDOW_MS, CONTACT_MESSAGE_MAX } from "../lib/contact.ts";
import { contactRoute } from "../lib/contact-web.ts";
import { AUTH_RATE_DDL, AUTH_SESSIONS_DDL } from "../lib/session-store.ts";
import { apiDenied } from "../lib/role-policy.ts";
import { contactMail, contactReplyMail, notifyContact, sendContactReply } from "../lib/contact-mail.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sqlite = await import("node:sqlite").catch(() => null);
const skip = !sqlite && "node:sqlite no disponible";
function database() {
  const db = new sqlite.DatabaseSync(":memory:");
  // Ambas tablas: el control de envíos a veces limpia sesiones vencidas y, si faltara la tabla, dejaría pasar.
  db.exec(AUTH_RATE_DDL);
  db.exec(AUTH_SESSIONS_DDL);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
  });
  return { prepare: (sql) => statement(sql) };
}
const message = { name: "Persona de Prueba", email: "prueba@example.com", topic: "consulta", message: "Mensaje de ejemplo" };
const post = (fields, headers = {}) => new Request("https://speakdent.cl/contacto", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": "203.0.113.7", ...headers }, body: new URLSearchParams(fields).toString() });
const fields = { nombre: "Persona de Prueba", correo: "prueba@example.com", tema: "problema", mensaje: "Primera línea\r\nSegunda línea" };

test("se pide nombre, correo y mensaje; un motivo desconocido queda como consulta", () => {
  assert.equal(cleanContact(message).ok, true);
  assert.equal(cleanContact({ ...message, topic: "constructor" }).value.topic, "consulta");
  for (const bad of [{ name: "" }, { email: "sin-arroba" }, { email: "a@b" }, { message: "   " }, { message: "x".repeat(CONTACT_MESSAGE_MAX + 1) }]) assert.equal(cleanContact({ ...message, ...bad }).ok, false, JSON.stringify(bad).slice(0, 60));
  assert.equal(cleanContact({ ...message, message: "uno\r\n\r\n\r\n\r\ndos" }).value.message, "uno\n\ndos");
});

test("los mensajes se guardan, se listan con lo pendiente primero y se marcan respondidos", { skip }, async () => {
  const db = database(), now = Date.UTC(2026, 10, 29, 12);
  assert.equal(await saveContact(db, message, { source: "app", ownerId: "owner-prueba" }, now), "ok");
  assert.equal(await saveContact(db, { ...message, email: "otra@example.com" }, { source: "web" }, now + 1000), "ok");
  assert.equal(await pendingContacts(db), 2);
  const [newest, oldest] = await listContacts(db);
  assert.equal(newest.email, "otra@example.com");
  assert.equal(await setContactResolved(db, newest.id, true, now + 2000), true);
  assert.equal(await pendingContacts(db), 1);
  assert.deepEqual((await listContacts(db)).map((m) => m.id), [oldest.id, newest.id]);
  assert.equal(await setContactResolved(db, 999, true), false);
});

test("hay tope por persona y tope diario del formulario abierto", { skip }, async () => {
  const db = database(), now = Date.UTC(2026, 10, 29, 12);
  for (let i = 0; i < CONTACT_PER_PERSON; i++) assert.equal(await saveContact(db, message, { source: "app" }, now + i), "ok");
  assert.equal(await saveContact(db, message, { source: "app" }, now + 100), "limit");
  assert.equal(await saveContact(db, message, { source: "app" }, now + CONTACT_WINDOW_MS + 100), "ok");
  for (let i = 0; i < CONTACT_WEB_PER_DAY; i++) await saveContact(db, { ...message, email: `p${i}@example.com` }, { source: "web" }, now);
  assert.equal(await saveContact(db, { ...message, email: "una-mas@example.com" }, { source: "web" }, now), "limit");
  // El tope del formulario abierto no deja sin contacto a quien está dentro de la aplicación.
  assert.equal(await saveContact(db, { ...message, email: "dentro@example.com" }, { source: "app" }, now), "ok");
});

test("/contacto: muestra el formulario, guarda el envío y no abre el correo", { skip }, async () => {
  const db = database();
  const page = await contactRoute(new Request("https://speakdent.cl/contacto"), db);
  const html = await page.text();
  assert.match(html, /<form method="post" action="\/contacto"/);
  assert.match(html, /contactanos@speakdent\.cl/);
  assert.doesNotMatch(html, /mailto:|<script/);
  assert.match(page.headers.get("Content-Security-Policy"), /default-src 'none'.*form-action 'self'/);
  const done = await contactRoute(post(fields), db);
  assert.equal(done.status, 303);
  assert.equal(done.headers.get("Location"), "/contacto?enviado=1");
  const [saved] = await listContacts(db);
  assert.equal(saved.source, "web");
  assert.equal(saved.topic, "problema");
  assert.equal(saved.message, "Primera línea\nSegunda línea");
});

test("/contacto: rechaza otro sitio, ignora programas automáticos, escapa lo escrito y limita envíos", { skip }, async () => {
  const db = database(), now = Date.UTC(2026, 10, 29, 12);
  assert.equal((await contactRoute(post(fields, { "Sec-Fetch-Site": "cross-site" }), db, now)).status, 403);
  assert.equal((await contactRoute(post({ ...fields, sitio: "http://spam.example" }), db, now)).status, 303);
  assert.equal(await pendingContacts(db), 0);
  const bad = await contactRoute(post({ ...fields, correo: "x", nombre: '"><script>alert(1)</script>' }), db, now);
  assert.equal(bad.status, 400);
  assert.doesNotMatch(await bad.text(), /<script/);
  assert.equal((await contactRoute(post({ ...fields, mensaje: "x".repeat(50_000) }), db, now)).status, 413);
  for (let i = 0; i < CONTACT_PER_PERSON; i++) assert.equal((await contactRoute(post({ ...fields, correo: `n${i}@example.com` }), db, now + i)).status, 303);
  assert.equal((await contactRoute(post({ ...fields, correo: "n9@example.com" }), db, now + 100)).status, 429);
  assert.equal((await contactRoute(post(fields), null, now)).status, 503);
});

test("dentro de la aplicación todos los roles pueden escribir y solo el desarrollador lee", () => {
  for (const role of ["titular", "dentista", "recepcion", "asistente"]) assert.equal(apiDenied(role, "POST", "/api/contacto"), null, role);
  assert.ok(apiDenied("recepcion", "GET", "/api/desarrollador/mensajes"));
  const inbox = source("app/api/desarrollador/mensajes/route.ts");
  assert.match(inbox, /isDeveloperEmail\(user\.email/);
  assert.equal((inbox.match(/await denied\(\)/g) ?? []).length, 2);
  const send = source("app/api/contacto/route.ts");
  assert.match(send, /email: user\.email/);
  assert.match(source("worker.ts"), /path === "\/contacto"\) return contactRoute/);
  for (const file of ["components/contact-dialog.tsx", "components/contact-inbox.tsx"]) assert.doesNotMatch(source(file), /mailto:/, file);
});

test("«Actualizar» en el panel del desarrollador también trae los mensajes nuevos", () => {
  assert.match(source("app/desarrollador/page.tsx"), /setRefresh\(n => n \+ 1\); void load\(\);[\s\S]*<ContactInbox refresh=\{refresh\}\/>/);
  assert.match(source("components/contact-inbox.tsx"), /useEffect\(\(\) => \{ void load\(\); \}, \[refresh\]\);/);
});

test("el formulario de la aplicación no muestra el correo de la cuenta; el servidor lo adjunta desde la sesión", () => {
  const dialog = source("components/contact-dialog.tsx");
  assert.match(dialog, /export function ContactDialog\(\{ onClose \}: \{ onClose: \(\) => void \}\)/);
  assert.doesNotMatch(dialog, /\{email\}|viewerEmail|Te responderemos a/);
  assert.match(source("app/page.tsx"), /<ContactDialog onClose=/);
  assert.match(source("app/api/contacto/route.ts"), /Nombre y correo salen de la sesión/);
});

const buzon = (fail = false) => { const sent = []; return { sent, env: { DEVELOPER_EMAILS: "dev@example.com", EMAIL: { send: async (message) => { if (fail) throw new Error("caído"); sent.push(message); } } } }; };

test("cada mensaje llega al correo del desarrollador desde contactanos@, con la cuenta que escribe y respuesta directa", async () => {
  const { sent, env } = buzon();
  const input = { name: "Persona de Prueba", email: "prueba@example.com", topic: "problema", message: "<b>Hola</b>" };
  assert.equal(await notifyContact(env, input, "app", Date.UTC(2026, 10, 29, 22)), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "dev@example.com");
  assert.equal(sent[0].from.email, "contactanos@speakdent.cl");
  assert.equal(sent[0].replyTo, "prueba@example.com");
  assert.equal(sent[0].subject, "Contáctanos · Algo no funciona · Persona de Prueba");
  assert.match(sent[0].text, /^Cuenta que escribe: Persona de Prueba <prueba@example\.com>\n/);
  assert.match(sent[0].text, /<b>Hola<\/b>/);
  assert.equal("html" in sent[0], false);
  assert.match(contactMail(input, "web").text, /sin sesión.*correo sin verificar/);
});

test("sin correo configurado o con el envío caído no se rompe nada", async () => {
  const input = { name: "Persona de Prueba", email: "prueba@example.com", topic: "consulta", message: "Mensaje" };
  assert.equal(await notifyContact(undefined, input, "app"), false);
  assert.equal(await notifyContact({}, input, "app"), false);
  const log = console.error; console.error = () => {};
  try { assert.equal(await notifyContact(buzon(true).env, input, "app"), false); } finally { console.error = log; }
});

test("/contacto avisa por correo solo lo que se guarda; si el correo falla, el envío sigue siendo válido", { skip }, async () => {
  const db = database(), ok = buzon(), now = Date.UTC(2026, 10, 29, 12);
  assert.equal((await contactRoute(post({ ...fields, sitio: "x" }), db, now, ok.env)).status, 303);
  assert.equal(ok.sent.length, 0);
  assert.equal((await contactRoute(post(fields), db, now, ok.env)).status, 303);
  assert.equal(ok.sent.length, 1);
  for (let i = 1; i < CONTACT_PER_PERSON; i++) await contactRoute(post(fields), db, now + i, ok.env);
  assert.equal((await contactRoute(post(fields), db, now + 100, ok.env)).status, 429);
  assert.equal(ok.sent.length, CONTACT_PER_PERSON);
  const log = console.error; console.error = () => {};
  try { assert.equal((await contactRoute(post({ ...fields, correo: "otra@example.com" }), database(), now, buzon(true).env)).status, 303); } finally { console.error = log; }
  assert.match(source("app/api/contacto/route.ts"), /await notifyContact\(env as unknown as ContactMailEnv, checked\.value, "app"\)/);
  assert.match(source("worker.ts"), /return contactRoute\(request, .*DB, Date\.now\(\), env as unknown as ContactMailEnv\)/);
});

test("tabla aditiva: migración 0036 con el mismo contenido que la aplicación y entrada en el diario", () => {
  const sql = source("drizzle/0036_contact_messages.sql");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS `contact_messages`/);
  assert.doesNotMatch(sql, /DROP|DELETE|ALTER/i);
  for (const column of CONTACT_DDL[0].match(/\((.*)\)$/)[1].split(", ").map((c) => c.split(" ")[0])) assert.ok(sql.includes("`" + column + "`"), column);
  const journal = JSON.parse(source("drizzle/meta/_journal.json"));
  const at = journal.entries.findIndex((entry) => entry.tag === "0036_contact_messages");
  assert.equal(journal.entries[at].idx, 36);
  assert.ok(journal.entries[at].when > journal.entries[at - 1].when);
});

test("la respuesta sale de contactanos@speakdent.cl hacia quien escribió y deja copia al desarrollador", async () => {
  const sent = [];
  const env = { DEVELOPER_EMAILS: "dev@example.com", EMAIL: { send: async (mail) => { sent.push(mail); } } };
  const stored = { ...message, id: 1, source: "app", createdAt: "2026-11-29T12:00:00.000Z", resolvedAt: null };
  assert.equal(await sendContactReply(env, stored, "Gracias por escribir"), true);
  assert.deepEqual(sent.map((m) => [m.from.email, m.to]), [["contactanos@speakdent.cl", "prueba@example.com"], ["contactanos@speakdent.cl", "dev@example.com"]]);
  assert.equal(sent[0].replyTo, "contactanos@speakdent.cl");
  assert.match(sent[0].text, /Gracias por escribir[\s\S]*> Mensaje de ejemplo/);
  assert.doesNotMatch(contactReplyMail({ ...stored, source: "web" }, "Hola").text, /Mensaje de ejemplo/, "correo sin verificar: no se cita");
  const log = console.error; console.error = () => {};
  try { assert.equal(await sendContactReply({ EMAIL: { send: async () => { throw new Error("caído"); } } }, stored, "Hola"), false); } finally { console.error = log; }
  assert.equal(await sendContactReply({}, stored, "Hola"), false);
});

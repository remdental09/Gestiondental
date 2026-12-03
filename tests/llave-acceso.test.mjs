import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AUTH_RATE_DDL, AUTH_SESSIONS_DDL, createSession, forgetCachedSessions, readSession, sha256Hex } from "../lib/session-store.ts";
import { PASSKEYS_DDL, PASSKEY_CHALLENGES_DDL, consumeChallenge, countPasskeys, deletePasskeys, getPasskey, issueChallenge, savePasskey } from "../lib/passkey-store.ts";
import { PASSKEY_MAX_PER_EMAIL, fromBase64Url, isPhoneUserAgent, toBase64Url, unlockMethod, verifyAssertion, verifyRegistration } from "../lib/passkey.ts";

// «@/…» solo existe en la compilación del Worker: aquí se resuelve al repositorio para probar las rutas completas.
const root = pathToFileURL(fileURLToPath(new URL("..", import.meta.url))).href;
register("data:text/javascript," + encodeURIComponent(`let root;
export function initialize(data){ root = data.root; }
export async function resolve(specifier, context, next){
  if (specifier.startsWith("@/")) return next(new URL(specifier.slice(2) + ".ts", root).href, context);
  return next(specifier, context);
}`), { data: { root } });
const { handlePasskeyRoute } = await import("../app/passkey-routes.ts");

const ORIGIN = "https://speakdent.cl";
const RP_ID = "speakdent.cl";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const encoder = new TextEncoder();
const sha = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

function rawToDer(raw) {
  const trim = (part) => { let i = 0; while (i < part.length - 1 && part[i] === 0) i++; let out = part.subarray(i); if (out[0] & 0x80) out = Uint8Array.from([0, ...out]); return out; };
  const r = trim(raw.subarray(0, 32)), s = trim(raw.subarray(32));
  return Uint8Array.from([0x30, 4 + r.length + s.length, 0x02, r.length, ...r, 0x02, s.length, ...s]);
}

/** Un teléfono de mentira: genera la llave ES256 y arma lo que entregaría el autenticador. */
class FakePhone {
  async init() {
    this.pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    this.spki = new Uint8Array(await crypto.subtle.exportKey("spki", this.pair.publicKey));
    this.credId = crypto.getRandomValues(new Uint8Array(32));
    this.counter = 0;
    return this;
  }
  get id() { return toBase64Url(this.credId); }
  /** Clave pública en formato COSE (ES256), como la entrega el autenticador dentro de los datos del registro. */
  async cose() {
    const jwk = await crypto.subtle.exportKey("jwk", this.pair.publicKey);
    const x = fromBase64Url(jwk.x), y = fromBase64Url(jwk.y);
    return Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20, ...x, 0x22, 0x58, 0x20, ...y);
  }
  async authData({ rpId = RP_ID, flags = 0x05, counter = 0, withCredential = false }) {
    const parts = [await sha(encoder.encode(rpId)), Uint8Array.of(flags), Uint8Array.of(counter >>> 24, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255)];
    if (withCredential) parts.push(new Uint8Array(16), Uint8Array.of(this.credId.length >> 8, this.credId.length & 255), this.credId, await this.cose());
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  clientData(type, challenge, origin = ORIGIN) { return encoder.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false })); }
  /** attestationObject «none»: { fmt: "none", attStmt: {}, authData } en CBOR. */
  async attestation(authData) {
    const head = Uint8Array.of(0xa3, 0x63, ...encoder.encode("fmt"), 0x64, ...encoder.encode("none"), 0x67, ...encoder.encode("attStmt"), 0xa0, 0x68, ...encoder.encode("authData"), 0x59, authData.length >> 8, authData.length & 255);
    return Uint8Array.of(...head, ...authData);
  }
  async create(challenge, { origin = ORIGIN, flags = 0x45, rpId = RP_ID, withCredential = true } = {}) {
    return { id: this.id, clientDataJSON: toBase64Url(this.clientData("webauthn.create", challenge, origin)), attestationObject: toBase64Url(await this.attestation(await this.authData({ rpId, flags, withCredential }))) };
  }
  async get(challenge, { origin = ORIGIN, flags = 0x05, counter = 0, rpId = RP_ID, type = "webauthn.get" } = {}) {
    const clientData = this.clientData(type, challenge, origin);
    const authData = await this.authData({ rpId, flags, counter });
    const signed = new Uint8Array(authData.length + 32);
    signed.set(authData); signed.set(await sha(clientData), authData.length);
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.pair.privateKey, signed));
    return { id: this.id, clientDataJSON: toBase64Url(clientData), authenticatorData: toBase64Url(authData), signature: toBase64Url(rawToDer(raw)) };
  }
}

const sqliteDb = () => {
  const raw = new DatabaseSync(":memory:");
  for (const ddl of [AUTH_SESSIONS_DDL, AUTH_RATE_DDL, PASSKEYS_DDL, PASSKEY_CHALLENGES_DDL]) raw.exec(ddl);
  return { raw, prepare: (sql) => ({ bind: (...v) => ({ first: async () => raw.prepare(sql).get(...v) ?? null, run: async () => raw.prepare(sql).run(...v) }) }) };
};

test("solo un teléfono usa la llave: computador, tableta y Mac con iPad no", () => {
  assert.equal(isPhoneUserAgent(IPHONE), true);
  assert.equal(isPhoneUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36"), true);
  assert.equal(isPhoneUserAgent("Mozilla/5.0 (Linux; Android 14; SM-X900) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"), false, "tableta Android sin «Mobile»");
  assert.equal(isPhoneUserAgent(WINDOWS), false);
  assert.equal(isPhoneUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"), false);
  assert.equal(isPhoneUserAgent(null), false);
});

test("registro: acepta una llave válida y rechaza desafío, origen, sitio, verificación del usuario e identificador ajenos", async () => {
  const phone = await new FakePhone().init();
  const ok = await verifyRegistration(await phone.create("desafio-1"), "desafio-1", ORIGIN, RP_ID);
  assert.equal(ok?.id, phone.id);
  assert.equal(ok?.publicKey, toBase64Url(phone.spki));
  assert.equal(await verifyRegistration(await phone.create("desafio-1"), "otro", ORIGIN, RP_ID), null, "desafío distinto");
  assert.equal(await verifyRegistration(await phone.create("desafio-1", { origin: "https://evil.example" }), "desafio-1", ORIGIN, RP_ID), null, "origen distinto");
  assert.equal(await verifyRegistration(await phone.create("desafio-1", { rpId: "evil.example" }), "desafio-1", ORIGIN, RP_ID), null, "sitio distinto");
  assert.equal(await verifyRegistration(await phone.create("desafio-1", { flags: 0x41 }), "desafio-1", ORIGIN, RP_ID), null, "sin verificación del usuario (solo toque)");
  assert.equal(await verifyRegistration(await phone.create("desafio-1", { flags: 0x05 }), "desafio-1", ORIGIN, RP_ID), null, "sin datos de la credencial");
  assert.equal(await verifyRegistration(await phone.create("desafio-1", { withCredential: false }), "desafio-1", ORIGIN, RP_ID), null, "sin clave pública");
  const mismatched = { ...(await phone.create("desafio-1")), id: toBase64Url(crypto.getRandomValues(new Uint8Array(32))) };
  assert.equal(await verifyRegistration(mismatched, "desafio-1", ORIGIN, RP_ID), null, "el identificador no es el de los datos");
  const good = await phone.create("desafio-1");
  const truncated = toBase64Url(fromBase64Url(good.attestationObject).subarray(0, 40));
  assert.equal(await verifyRegistration({ ...good, attestationObject: truncated }, "desafio-1", ORIGIN, RP_ID), null, "registro cortado");
  assert.equal(await verifyRegistration({ ...good, attestationObject: "!!" }, "desafio-1", ORIGIN, RP_ID), null, "registro ilegible");
  const rs256 = fromBase64Url(good.attestationObject);
  const algAt = rs256.findIndex((byte, i) => byte === 0x03 && rs256[i + 1] === 0x26 && rs256[i + 2] === 0x20 && rs256[i + 3] === 0x01); // clave COSE «alg: -7» seguida de «crv: 1»
  assert.ok(algAt > 0);
  rs256[algAt + 1] = 0x27; // alg: -8 (EdDSA) en lugar de -7 (ES256), mismo largo
  assert.equal(await verifyRegistration({ ...good, attestationObject: toBase64Url(rs256) }, "desafio-1", ORIGIN, RP_ID), null, "solo ES256");
});

test("ingreso: la firma debe ser del teléfono registrado, del desafío, del sitio y con verificación del usuario", async () => {
  const phone = await new FakePhone().init();
  const stored = { publicKey: toBase64Url(phone.spki), counter: 0 };
  const good = await verifyAssertion(await phone.get("c1"), stored, "c1", ORIGIN, RP_ID);
  assert.deepEqual(good, { ok: true, counter: 0 });
  assert.equal((await verifyAssertion(await phone.get("c1"), stored, "c2", ORIGIN, RP_ID)).ok, false, "desafío distinto");
  assert.equal((await verifyAssertion(await phone.get("c1", { origin: "https://evil.example" }), stored, "c1", ORIGIN, RP_ID)).ok, false, "origen distinto");
  assert.equal((await verifyAssertion(await phone.get("c1", { rpId: "evil.example" }), stored, "c1", ORIGIN, RP_ID)).ok, false, "sitio distinto");
  assert.equal((await verifyAssertion(await phone.get("c1", { flags: 0x01 }), stored, "c1", ORIGIN, RP_ID)).ok, false, "sin Face ID ni huella");
  assert.equal((await verifyAssertion(await phone.get("c1", { type: "webauthn.create" }), stored, "c1", ORIGIN, RP_ID)).ok, false, "tipo equivocado");
  const other = await new FakePhone().init();
  assert.equal((await verifyAssertion(await other.get("c1"), stored, "c1", ORIGIN, RP_ID)).ok, false, "firma de otra llave");
  const tampered = await phone.get("c1");
  const sig = fromBase64Url(tampered.signature); sig[sig.length - 1] ^= 1;
  assert.equal((await verifyAssertion({ ...tampered, signature: toBase64Url(sig) }, stored, "c1", ORIGIN, RP_ID)).ok, false, "firma alterada");
  assert.equal((await verifyAssertion({ ...tampered, signature: "!!" }, stored, "c1", ORIGIN, RP_ID)).ok, false, "firma ilegible");
});

test("contador: si el autenticador lo usa debe avanzar; con 0 y 0 (iCloud, Google) se acepta", async () => {
  const phone = await new FakePhone().init();
  const key = toBase64Url(phone.spki);
  assert.deepEqual(await verifyAssertion(await phone.get("c", { counter: 5 }), { publicKey: key, counter: 4 }, "c", ORIGIN, RP_ID), { ok: true, counter: 5 });
  assert.deepEqual(await verifyAssertion(await phone.get("c", { counter: 4 }), { publicKey: key, counter: 4 }, "c", ORIGIN, RP_ID), { ok: false, reason: "replay" });
  assert.deepEqual(await verifyAssertion(await phone.get("c", { counter: 0 }), { publicKey: key, counter: 4 }, "c", ORIGIN, RP_ID), { ok: false, reason: "replay" });
  assert.equal((await verifyAssertion(await phone.get("c", { counter: 0 }), { publicKey: key, counter: 0 }, "c", ORIGIN, RP_ID)).ok, true);
});

test("desafíos: de un solo uso, de su sesión y propósito, y vencen a los 5 minutos", async () => {
  const db = sqliteDb();
  const t0 = Date.UTC(2026, 11, 2, 15);
  const challenge = await issueChallenge(db, "sesion-a", "ingreso", t0);
  assert.equal(await consumeChallenge(db, challenge, "sesion-b", "ingreso", t0 + 1000), false, "otra sesión");
  assert.equal(await consumeChallenge(db, challenge, "sesion-a", "registro", t0 + 1000), false, "otro propósito");
  assert.equal(await consumeChallenge(db, challenge, "sesion-a", "ingreso", t0 + 1000), true);
  assert.equal(await consumeChallenge(db, challenge, "sesion-a", "ingreso", t0 + 2000), false, "ya se gastó");
  const old = await issueChallenge(db, "sesion-a", "ingreso", t0);
  assert.equal(await consumeChallenge(db, old, "sesion-a", "ingreso", t0 + 5 * 60_000 + 1), false, "vencido");
  const first = await issueChallenge(db, "sesion-c", "ingreso", t0);
  const second = await issueChallenge(db, "sesion-c", "ingreso", t0 + 10);
  assert.equal(await consumeChallenge(db, first, "sesion-c", "ingreso", t0 + 20), false, "el anterior deja de servir");
  assert.equal(await consumeChallenge(db, second, "sesion-c", "ingreso", t0 + 20), true);
});

test("llaves guardadas: máximo por correo, sin duplicar y se retiran todas al cerrar sesión en todos los equipos", async () => {
  const db = sqliteDb();
  for (let i = 0; i < PASSKEY_MAX_PER_EMAIL; i++) assert.equal(await savePasskey(db, { id: "k" + i, email: "Doc@Example.test", publicKey: "pk", counter: 0, label: "iPhone" }), true);
  assert.equal(await savePasskey(db, { id: "extra", email: "doc@example.test", publicKey: "pk", counter: 0, label: "iPhone" }), false, "pasó el máximo");
  assert.equal(await savePasskey(db, { id: "k0", email: "otro@example.test", publicKey: "pk", counter: 0, label: "iPhone" }), false, "mismo identificador");
  assert.equal((await getPasskey(db, "k1"))?.email, "doc@example.test");
  assert.equal(await countPasskeys(db, "DOC@example.test"), PASSKEY_MAX_PER_EMAIL);
  await deletePasskeys(db, "doc@example.test");
  assert.equal(await countPasskeys(db, "doc@example.test"), 0);
});

// ---- Rutas completas con un teléfono simulado ----
const route = (path, { method = "POST", ua = IPHONE, body, db, token, pending, shared = false, email, afterLogin = async () => [] }) => {
  const request = new Request(ORIGIN + path, { method, headers: { "User-Agent": ua, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined });
  return handlePasskeyRoute(path, { request, db, token, email, pending, shared, ip: "203.0.113.9", afterLogin });
};
const json = async (response) => ({ status: response.status, body: await response.json(), cookies: response.headers.getSetCookie() });

async function openSession(db, email, { pending, shared = false }) {
  forgetCachedSessions();
  const token = await createSession(db, { email, name: "" }, Date.now(), shared, pending);
  return { token, email, pending, shared, db };
}

test("rutas: activar Face ID con la sesión abierta y luego entrar solo con la llave, sin código", async () => {
  const db = sqliteDb();
  const phone = await new FakePhone().init();
  const email = "doctor@example.test";

  // 1) Entró con el código (sesión abierta) y activa Face ID.
  const open = await openSession(db, email, { pending: false });
  const page = await route("/auth/llave/activar", { method: "GET", ...open });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Activar Face ID en este teléfono/);
  const options = await json(await route("/auth/llave/activar/opciones", open));
  assert.equal(options.status, 200);
  assert.equal(options.body.rpId, RP_ID);
  assert.equal(options.body.email, email);
  const saved = await json(await route("/auth/llave/activar/guardar", { ...open, body: await phone.create(options.body.challenge) }));
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.ok(saved.cookies.some((c) => /^gd_llave=1;/.test(c) && /HttpOnly/.test(c) && /Secure/.test(c)));
  assert.equal(await countPasskeys(db, email), 1);

  // 2) Nuevo ingreso (sesión pendiente): pantalla de la llave y entrada sin código.
  const pending = await openSession(db, email, { pending: true });
  const login = await route("/auth/llave", { method: "GET", ...pending });
  assert.equal(login.status, 200);
  assert.match(await login.text(), /Entra con Face ID/);
  const challenge = (await json(await route("/auth/llave/opciones", pending))).body.challenge;
  const entered = await json(await route("/auth/llave/entrar", { ...pending, body: await phone.get(challenge), afterLogin: async () => ["gd_espacio=clinica; Path=/"] }));
  assert.equal(entered.status, 200, JSON.stringify(entered.body));
  assert.deepEqual(entered.body, { ok: true, next: "/" });
  assert.ok(entered.cookies.includes("gd_espacio=clinica; Path=/"));
  forgetCachedSessions();
  assert.equal((await readSession(db, pending.token, Date.now()))?.pending, false, "la sesión quedó abierta");

  // 3) El mismo desafío no sirve dos veces.
  const again = await openSession(db, email, { pending: true });
  const reused = (await json(await route("/auth/llave/opciones", again))).body.challenge;
  const assertion = await phone.get(reused);
  assert.equal((await json(await route("/auth/llave/entrar", { ...again, body: assertion }))).status, 200);
  const replayed = await openSession(db, email, { pending: true });
  const replay = await json(await route("/auth/llave/entrar", { ...replayed, body: assertion }));
  assert.equal(replay.status, 400, "un ingreso grabado no se puede repetir");
  forgetCachedSessions();
  assert.equal((await readSession(db, replayed.token, Date.now()))?.pending, true, "sigue pendiente de código");
});

test("rutas: el computador, el equipo compartido y una llave de otra cuenta nunca saltan el código", async () => {
  const db = sqliteDb();
  const phone = await new FakePhone().init();
  const open = await openSession(db, "doctor@example.test", { pending: false });
  const options = await json(await route("/auth/llave/activar/opciones", open));
  assert.equal((await json(await route("/auth/llave/activar/guardar", { ...open, body: await phone.create(options.body.challenge) }))).status, 200);

  // Computador con Windows: la pantalla de la llave lleva al código y los pasos se niegan.
  const desktop = await openSession(db, "doctor@example.test", { pending: true });
  const toCode = await route("/auth/llave", { method: "GET", ua: WINDOWS, ...desktop });
  assert.equal(toCode.status, 303);
  assert.equal(toCode.headers.get("Location"), "/auth/codigo");
  assert.equal((await json(await route("/auth/llave/opciones", { ua: WINDOWS, ...desktop }))).status, 403);
  assert.equal((await json(await route("/auth/llave/entrar", { ua: WINDOWS, ...desktop, body: await phone.get("x") }))).status, 403);

  // Equipo compartido desde un teléfono: tampoco.
  const shared = await openSession(db, "doctor@example.test", { pending: true, shared: true });
  assert.equal((await json(await route("/auth/llave/opciones", shared))).status, 403);

  // Una llave de otra cuenta no abre esta sesión.
  const someoneElse = await openSession(db, "otra@example.test", { pending: true });
  const challenge = (await json(await route("/auth/llave/opciones", someoneElse))).body.challenge;
  const wrongAccount = await json(await route("/auth/llave/entrar", { ...someoneElse, body: await phone.get(challenge) }));
  assert.equal(wrongAccount.status, 400);
  assert.equal(wrongAccount.body.error, "otra-cuenta");
  forgetCachedSessions();
  assert.equal((await readSession(db, someoneElse.token, Date.now()))?.pending, true);

  // Un ingreso no se puede hacer con una sesión ya abierta ni activar con una pendiente.
  assert.equal((await json(await route("/auth/llave/opciones", open))).status, 403);
  const pendingActivation = await openSession(db, "doctor@example.test", { pending: true });
  assert.equal((await json(await route("/auth/llave/activar/opciones", pendingActivation))).status, 403);
  assert.equal((await route("/auth/llave/activar", { method: "GET", ...pendingActivation })).status, 303);
});

test("rutas: una solicitud de otro sitio se rechaza y «Ahora no» deja la preferencia 90 días", async () => {
  const db = sqliteDb();
  const open = await openSession(db, "doctor@example.test", { pending: false });
  const request = new Request(ORIGIN + "/auth/llave/activar/opciones", { method: "POST", headers: { "User-Agent": IPHONE, "Sec-Fetch-Site": "cross-site" }, body: "{}" });
  const blocked = await handlePasskeyRoute("/auth/llave/activar/opciones", { request, db, token: open.token, email: open.email, pending: false, shared: false, ip: "203.0.113.9", afterLogin: async () => [] });
  assert.equal(blocked.status, 303);
  const skipped = await route("/auth/llave/ahora-no", open);
  assert.equal(skipped.status, 303);
  assert.ok(skipped.headers.getSetCookie().some((c) => /^gd_llave=no;/.test(c) && /Max-Age=7776000/.test(c)));
});

// ---- Conexión en el Worker ----
const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("worker: con Face ID activado el teléfono omite el código; en computador siempre se envía", () => {
  const worker = source("worker.ts");
  assert.match(worker, /const wantsPasskey = \(request: Request, shared: boolean\) => passkeyAllowed\(request\.headers\.get\("User-Agent"\), shared\) && readCookie\(request\.headers\.get\("Cookie"\), PASSKEY_HINT_COOKIE\) === "1"/);
  assert.match(worker, /const usePasskey = wantsPasskey\(request, shared\);\s*let next = usePasskey \? PASSKEY_PATH : CODE_PATH;\s*if \(resolved\.ok && !usePasskey\)/, "ingreso con correo");
  assert.match(worker, /const delivery = usePasskey \? "passkey" as const : await deliverLoginCode\(env, db, token, profile\.email/, "ingreso con Google");
  assert.match(worker, /offer = passkeyAllowed\(request\.headers\.get\("User-Agent"\), found\.shared\) && hint !== "1" && hint !== "no"/, "ofrecer activar tras el código");
  assert.match(worker, /await deletePasskeys\(db, found\.session\.email\)/, "cerrar sesión en todos los equipos retira las llaves");
  assert.match(worker, /\(PASSKEY_PATHS as readonly string\[\]\)\.includes\(path\)\) return passkeyRoute/);
});

test("pantallas: la llave siempre ofrece el código como salida y el script es del mismo sitio", async () => {
  const { passkeyLoginPage, passkeyActivatePage } = await import("../lib/passkey-pages.ts");
  assert.match(passkeyLoginPage(), /action="\/auth\/codigo\/reenviar"[\s\S]*Mejor enviarme el código al correo/);
  assert.match(passkeyLoginPage(), /<script src="\/portada\/llave\.js" defer><\/script>/);
  assert.match(passkeyActivatePage(), /action="\/auth\/llave\/ahora-no"/);
  const script = source("public/portada/llave.js");
  assert.match(script, /userVerification: "required"/);
  assert.match(script, /authenticatorAttachment: "platform"/);
  assert.match(script, /alg: -7/);
  assert.equal(await sha256Hex("x") !== "", true);
});

// ---- Android: huella digital (o bloqueo de pantalla) ----
test("el método de desbloqueo se elige por teléfono: Face ID en iPhone y huella digital en Android", () => {
  assert.equal(unlockMethod(IPHONE), "face");
  assert.equal(unlockMethod(ANDROID), "huella");
  assert.equal(unlockMethod(WINDOWS), "face");
  assert.equal(unlockMethod(null), "face");
});

test("pantallas en Android hablan de huella y no de Face ID; en iPhone siguen igual", async () => {
  const { passkeyLoginPage, passkeyActivatePage } = await import("../lib/passkey-pages.ts");
  for (const html of [passkeyLoginPage("huella"), passkeyActivatePage("huella")]) {
    assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>/, ""), /Face ID/);
    assert.match(html, /data-metodo="huella"/);
    assert.match(html, /huella digital/);
  }
  assert.match(passkeyLoginPage("huella"), /Entrar con huella digital/);
  assert.match(passkeyLoginPage("huella"), /bloqueo de pantalla/);
  assert.match(passkeyActivatePage("huella"), /Activar huella en este teléfono/);
  assert.match(passkeyLoginPage("huella"), /Mejor enviarme el código al correo/, "el código sigue siendo la salida");
  assert.match(passkeyLoginPage(), /Entra con Face ID/, "por defecto (iPhone) no cambia");
  assert.match(passkeyActivatePage(), /Activar Face ID en este teléfono/);
});

test("rutas: un Android activa la huella con la sesión abierta y luego entra solo con la llave, sin código", async () => {
  const db = sqliteDb();
  const phone = await new FakePhone().init();
  const email = "doctor@example.test";
  const open = await openSession(db, email, { pending: false });
  const page = await route("/auth/llave/activar", { method: "GET", ua: ANDROID, ...open });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Activar huella en este teléfono/);
  const options = await json(await route("/auth/llave/activar/opciones", { ua: ANDROID, ...open }));
  assert.equal(options.status, 200);
  const saved = await json(await route("/auth/llave/activar/guardar", { ua: ANDROID, ...open, body: await phone.create(options.body.challenge) }));
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(await countPasskeys(db, email), 1);

  const pending = await openSession(db, email, { pending: true });
  const login = await route("/auth/llave", { method: "GET", ua: ANDROID, ...pending });
  assert.equal(login.status, 200);
  assert.match(await login.text(), /Entra con tu huella/);
  const challenge = (await json(await route("/auth/llave/opciones", { ua: ANDROID, ...pending }))).body.challenge;
  const entered = await json(await route("/auth/llave/entrar", { ua: ANDROID, ...pending, body: await phone.get(challenge) }));
  assert.equal(entered.status, 200, JSON.stringify(entered.body));
  forgetCachedSessions();
  assert.equal((await readSession(db, pending.token, Date.now()))?.pending, false, "la sesión quedó abierta");
  // Un intento sin verificación del usuario (huella o bloqueo) no entra, también en Android.
  const again = await openSession(db, email, { pending: true });
  const c2 = (await json(await route("/auth/llave/opciones", { ua: ANDROID, ...again }))).body.challenge;
  const weak = await json(await route("/auth/llave/entrar", { ua: ANDROID, ...again, body: await phone.get(c2, { flags: 0x01 }) }));
  assert.equal(weak.status, 400);
  assert.match(weak.body.message, /tu huella/);
});

test("rutas: los avisos de error en Android hablan de la huella y no de Face ID", async () => {
  const db = sqliteDb();
  const shared = await openSession(db, "doctor@example.test", { pending: true, shared: true });
  const blocked = await json(await route("/auth/llave/opciones", { ua: ANDROID, ...shared }));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.message, "La huella digital no está disponible aquí.");
  const iphone = await json(await route("/auth/llave/opciones", { ua: IPHONE, ...shared }));
  assert.equal(iphone.body.message, "Face ID no está disponible aquí.");
});

test("script: usa el nombre que dice la pantalla y explica el Android sin bloqueo de pantalla", () => {
  const script = source("public/portada/llave.js");
  assert.match(script, /getAttribute\("data-nombre"\)/);
  assert.match(script, /getAttribute\("data-propio"\)/);
  assert.match(script, /NotSupportedError/);
  assert.match(script, /bloqueo de pantalla \(huella, patrón o PIN\)/);
});

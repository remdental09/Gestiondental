// Ejecuta la ruta pública /api/firmar (página y firma) contra una base simulada en memoria: el flujo real del paciente.
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { signatureHash } from "../lib/consent-signature.ts";

import { setup, TOKEN, png, contentHash } from "./fixtures/consent-public-route.mjs";

const get = (route, token = TOKEN) => route.GET(new Request(`https://speakdent.cl/api/firmar?t=${token}`));
const post = (route, body, headers = {}) => route.POST(new Request("https://speakdent.cl/api/firmar", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://speakdent.cl", ...headers }, body: JSON.stringify({ t: TOKEN, accept: true, image: png, signerRole: "paciente", identity: "12.345.678-5", ...body }) }));

test("GET: muestra el consentimiento con nombre abreviado, sin RUT, con el texto escapado y una política CSP con nonce", async () => {
  const route = await setup();
  const response = await get(route);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Consentimiento informado/);
  assert.match(html, /Clínica Sonrisa/);
  assert.match(html, /Paciente: <strong>María S\.<\/strong>/);
  assert.doesNotMatch(html, /Pérez|123456785|6785/);
  assert.match(html, /RUT completo del paciente/);
  assert.match(html, /data-rut="1"/);
  assert.doesNotMatch(html, /últimos 4 caracteres/);
  assert.match(html, /Exodoncia &lt;b&gt;simple&lt;\/b&gt;/, "el contenido se escapa");
  assert.doesNotMatch(html, /<b>simple/);
  const csp = response.headers.get("Content-Security-Policy");
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce);
  assert.ok(html.includes(`<script nonce="${nonce}">`));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  // El script del paciente es sintácticamente válido.
  const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.doesNotThrow(() => new Function(script));
});

test("GET: enlace inexistente, vencido o de un documento no emitido responde 404 sin mostrar nada", async () => {
  for (const [label, route, token] of [["otro código", await setup(), "X".repeat(32)], ["código corto", await setup(), "abc"], ["vencido", await setup({ expired: true }), TOKEN], ["borrador", await setup({ docStatus: "borrador" }), TOKEN], ["anulado", await setup({ docStatus: "anulado" }), TOKEN]]) {
    const response = await get(route, token);
    assert.equal(response.status, 404, label);
    assert.doesNotMatch(await response.text(), /Exodoncia|María/, label);
  }
});

test("POST: firma válida registra la huella, invalida el enlace y no se puede usar dos veces", async () => {
  const route = await setup();
  const response = await post(route, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.match(data.code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(data.copySent, true, "la copia firmada se envía por correo");
  assert.deepEqual(route.copies, [["o1", 10, "https://speakdent.cl", data.code]]);
  const row = route.rows.consentSignatures[0];
  assert.equal(row.status, "firmado");
  assert.equal(row.tokenHash, null);
  assert.equal(row.signerName, "María José Pérez Soto");
  assert.equal(row.method, "enlace");
  assert.equal(row.image, png);
  assert.equal(row.signatureHash, await signatureHash({ documentHash: contentHash, image: png, signedAt: row.signedAt, signerName: row.signerName, signerRole: "paciente", signerRelation: "", method: "enlace" }));
  const again = await post(route, {});
  assert.equal(again.status, 404, "el enlace ya no existe");
  assert.equal((await get(route)).status, 404);
});

test("POST: identidad incorrecta, firma inválida o sin aceptar se rechazan y el enlace sigue vigente", async () => {
  const route = await setup();
  for (const [label, body, expected] of [["identidad", { identity: "0000" }, /no coincide/], ["solo sufijo", { identity: "6785" }, /no coincide/], ["mismo sufijo", { identity: "99.345.678-5" }, /no coincide/], ["sin identidad", { identity: "" }, /no coincide/], ["imagen", { image: "data:image/png;base64,AAA" }, /firma no es válida/], ["sin aceptar", { accept: false }, /declaración/]]) {
    const response = await post(route, body);
    assert.equal(response.status, 400, label);
    assert.match((await response.json()).error, expected, label);
  }
  assert.equal(route.rows.consentSignatures[0].status, "pendiente");
  assert.equal((await get(route)).status, 200);
});

test("POST: el representante legal debe indicar nombre y relación, y la firma queda a su nombre", async () => {
  const route = await setup();
  const missing = await post(route, { signerRole: "representante", signerName: "Ana Soto", signerRelation: "" });
  assert.equal(missing.status, 400);
  const ok = await post(route, { signerRole: "representante", signerName: "  Ana   Soto ", signerRelation: "madre" });
  assert.equal(ok.status, 200);
  const row = route.rows.consentSignatures[0];
  assert.deepEqual([row.signerName, row.signerRole, row.signerRelation], ["Ana Soto", "representante", "madre"]);
});

test("POST: rechaza otro origen y el documento anulado después de enviar el enlace", async () => {
  const route = await setup();
  assert.equal((await post(route, {}, { origin: "https://otro.example" })).status, 403);
  route.rows.patientDocuments[0].status = "anulado";
  assert.equal((await post(route, {})).status, 404);
  assert.equal(route.rows.consentSignatures[0].status, "pendiente");
});

test("si la copia por correo falla, la firma igual queda registrada", async () => {
  const route = await setup({ copyFails: true });
  const response = await post(route, { t: TOKEN, accept: true, image: png, signerRole: "paciente", identity: "12.345.678-5" });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.copySent, false);
  assert.equal(route.rows.consentSignatures[0].status, "firmado");
});

test("Formulario público: el RUT se formatea automáticamente al escribir o pegar, incluyendo K", async () => {
  const html = await (await get(await setup())).text();
  const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
  const handlers = {};
  const ident = { dataset: { rut: "1" }, value: "", addEventListener: (type, fn) => { handlers[type] = fn; } };
  const noop = { style: {}, addEventListener() {} };
  const pad = { ...noop, getContext: () => ({}) };
  runInNewContext(script, {
    URLSearchParams, location: { search: "?t=ficticio" },
    document: { getElementById: id => id === "ident" ? ident : id === "pad" ? pad : noop, querySelector: () => ({value:"paciente"}), querySelectorAll: () => [] },
  });
  for (const [raw, formatted] of [["", ""], ["1","1"], ["12","1-2"], ["123456785","12.345.678-5"], ["12.345.678-5","12.345.678-5"], ["1234567k","1.234.567-K"]]) {
    ident.value = raw; handlers.input(); assert.equal(ident.value, formatted);
  }
  // Simula la escritura carácter a carácter después de cada reformateo.
  ident.value = "";
  for (const char of "123456785") { ident.value += char; handlers.input(); }
  assert.equal(ident.value, "12.345.678-5");
});
test("Documento extranjero: exige el número completo sin aplicar máscara RUT", async () => {
  const route = await setup({document:"AB-C789"});
  const html = await (await get(route)).text();
  assert.match(html, /Documento de identidad completo del paciente/);
  assert.match(html, /data-rut="0"/);
  assert.doesNotMatch(html, /AB-C789/);
  assert.equal((await post(route,{identity:"C789"})).status,400);
  assert.equal((await post(route,{identity:"ab-c789"})).status,200);
});

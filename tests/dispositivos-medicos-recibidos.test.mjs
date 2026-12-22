import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isMedicalKind, MEDICAL_IMAGE_KIND, MEDICAL_KINDS_SQL, medicalNote, parseReport, REPORT_PROMPT, REPORT_SCHEMA } from "../lib/report-reading.ts";
import { deviceBody, registerDevice } from "../lib/device-register.ts";
import { cleanProductFields, PRODUCT_IMAGE_KIND, productFigureLines } from "../lib/biomedical-products.ts";
import { buildImageTree } from "../lib/image-tree.ts";
import { NizaClinicOperations } from "../lib/live-clinic-operations.ts";

// Casos inventados: ningún dato de pacientes.
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const input = { patientId: 7, imageId: 31, tooth: "36", placedOn: "2026-12-22", note: " Control en 7 días " };
const reading = { legible: true, category: "implante", brand: "Marca Prueba", model: "Implante 3,3 x 9", diameter: "3,3", length: "9", lot: "L123", expiry: "2028-05" };

test("la IA reconoce un dispositivo médico y no copia indicaciones de la etiqueta", () => {
  assert.ok(REPORT_SCHEMA.properties.tipo_documento.enum.includes("dispositivo"));
  assert.match(REPORT_PROMPT, /«dispositivo» si es la foto/);
  const device = parseReport({ tipo_documento: "dispositivo", centro: "Marca Prueba", examen: "Implante", paciente: "Persona Prueba", resumen: "No reutilizar" });
  assert.deepEqual([device.tipoDocumento, device.centro, device.resumen], ["dispositivo", "Marca Prueba", ""]);
  assert.ok(isMedicalKind("dispositivo"));
  assert.ok(MEDICAL_KINDS_SQL.includes("'dispositivo'"));
  assert.equal(MEDICAL_IMAGE_KIND.dispositivo, PRODUCT_IMAGE_KIND);
  assert.match(medicalNote("dispositivo", { center: "Marca Prueba", signer: "", date: "2026-12-22", exam: "Implante", summary: "" }), /^Dispositivo médico · Marca Prueba/);
});

test("el registro toma lo leído, respeta lo escrito y queda por revisar", () => {
  const body = deviceBody({ ...input, typed: { model: "Nombre corregido" }, hint: { brand: "Otra" } }, ["(17)280600(10)QR9"], reading);
  assert.deepEqual([body.model, body.brand, body.category, body.tooth, body.note, body.pendingReview], ["Nombre corregido", "Marca Prueba", "implante", "3.6", "Control en 7 días", true]);
  assert.deepEqual([body.lot, body.expiry], ["QR9", "2028-06"], "el código manda sobre la IA");
  assert.ok(cleanProductFields(body, "2026-12-22"));
  const unread = deviceBody({ ...input, hint: { model: "Injerto" } }, [], null);
  assert.deepEqual([unread.category, unread.model, unread.lot], ["otro", "Injerto", ""], "sin lectura no se supone que sea un implante");
});

test("si la lectura falla se registra igual con la foto; si falla el registro, se avisa", async () => {
  const calls = [];
  const fetcher = ok => async (url, init) => { calls.push([url, JSON.parse(init.body)]); if (url.endsWith("/leer")) throw new Error("sin IA"); return ok ? Response.json({ product: { id: 5 } }) : Response.json({ error: "Sin conexión" }, { status: 503 }); };
  assert.deepEqual(await registerDevice(fetcher(true), input), { product: { id: 5 }, unread: true });
  assert.equal(calls[1][1].imageId, 31);
  await assert.rejects(registerDevice(fetcher(false), input), /Sin conexión/);
});

test("un producto sin revisar lo dice en el documento y la pantalla lo marca hasta guardarlo", () => {
  const base = { reference: "", lot: "L1", serial: "", expiry: "", manufacturer: "", note: "", placedOnLabel: "hoy" };
  assert.match(productFigureLines({ ...base, pendingReview: true })[0], /pendientes de revisión/);
  assert.doesNotMatch(productFigureLines(base).join(" "), /pendientes/);
  assert.match(read("app/api/productos/route.ts"), /body\.reviewed === true && current\.aiRead === AI_PENDING\) change\.aiRead = 1/);
  assert.match(read("components/biomedical-products.tsx"), /reviewed: true/);
  assert.match(read("app/drive-backup.ts"), /pendingReview: p\.aiRead === AI_PENDING/, "el respaldo distingue lo que falta revisar");
  assert.match(read("app/page.tsx"), /onOpenProduct=\{\(patientId,productId\)/);
});

test("en Imagenología la foto queda en «Dispositivos médicos»", () => {
  const tree = buildImageTree([{ id: 1, patientId: 7, url: "", name: "a.jpg", kind: PRODUCT_IMAGE_KIND, note: "", size: 1, contentType: "image/jpeg", addedAt: "" }]);
  assert.deepEqual(tree.map(branch => [branch.id, branch.leaves[0].label]), [["medicos", "Dispositivos médicos"]]);
});

const nizaServer = ({ registers = true } = {}) => {
  let items = [{ id: 2, name: "foto.jpg", docKind: "dispositivo", receivedOn: "2026-12-22", patientName: "", exam: "Implante" }];
  const log = [];
  const fetcher = async (url, init = {}) => {
    const method = init.method ?? "GET"; log.push(method + " " + url);
    if (url.startsWith("/api/niza/patient-reference")) return Response.json({ patient: { id: 7, name: "Paciente de prueba" } });
    if (url === "/api/inbox") return Response.json({ items });
    if (url === "/api/inbox/2" && method === "GET") return new Response(new Blob(["x"], { type: "image/jpeg" }));
    if (url === "/api/inbox/2") { items = []; return Response.json({ ok: true }); }
    if (url === "/api/images") { log.push("tooth " + init.body.get("tooth")); return Response.json({ image: { id: 31, patientId: 7 } }, { status: 201 }); }
    if (url === "/api/images/31") return Response.json({ ok: true });
    if (url === "/api/productos/leer") return Response.json({ fields: reading });
    if (url === "/api/productos") { log.push(init.body); return registers ? Response.json({ product: { id: 5 } }, { status: 201 }) : Response.json({ error: "Falló" }, { status: 503 }); }
    throw new Error("ruta inesperada " + url);
  };
  return { fetcher, log, items: () => items };
};
const assign = async server => {
  const niza = new NizaClinicOperations(server.fetcher, () => "review");
  const prepared = await niza.run({ action: "prepare", operation: "inbox_assign", fields: { id: 2, patientId: 7, kind: PRODUCT_IMAGE_KIND, tooth: 36, note: "Control en 7 días" } }, () => true);
  assert.equal(prepared.reviewId, "review", JSON.stringify(prepared));
  return niza.run({ action: "apply", reviewId: "review" }, () => true, true);
};

test("Niza asigna el dispositivo y lo registra en Productos", async () => {
  const server = nizaServer();
  const result = await assign(server);
  assert.equal(result.productId, 5, JSON.stringify(result));
  assert.ok(server.log.includes("tooth 36"));
  assert.match(server.log.find(line => line.startsWith("{")), /"tooth":"3.6".*"note":"Control en 7 días"/);
  assert.match(server.log.find(line => line.startsWith("{")), /"placedOn":""/, "la fecha de recepción no es la de colocación");
  assert.equal(server.items().length, 0);
});

test("si el registro falla, Niza quita la foto suelta y el archivo sigue en la bandeja", async () => {
  const server = nizaServer({ registers: false });
  const result = await assign(server);
  assert.ok(result.error || result.uncertain, JSON.stringify(result));
  assert.ok(server.log.includes("DELETE /api/images/31"));
  assert.equal(server.items().length, 1);
});

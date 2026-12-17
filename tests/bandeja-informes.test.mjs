import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { pickInboxFiles, senderLooksForged, INBOX_ADDRESS } from "../lib/inbound-mail.ts";

const bytes = (...values) => new Uint8Array(values);
const pdf = new TextEncoder().encode("%PDF-1.4 contenido");

test("solo se aceptan PDF, JPG y PNG según su contenido real", () => {
  const files = pickInboxFiles([
    { filename: "informe.pdf", mimeType: "application/pdf", content: pdf },
    { filename: "foto.jpg", mimeType: "image/jpeg", content: bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2) },
    { filename: "falso.pdf", mimeType: "application/pdf", content: new TextEncoder().encode("<html>no soy pdf</html>") },
    { filename: "texto.txt", mimeType: "text/plain", content: "hola" },
    { filename: "vacio.pdf", mimeType: "application/pdf", content: new Uint8Array(0) },
  ]);
  assert.deepEqual(files.map(file => [file.name, file.contentType]), [["informe.pdf", "application/pdf"], ["foto.jpg", "image/jpeg"]]);
});

test("limita adjuntos y tamaño, y limpia nombres", () => {
  const many = Array.from({ length: 9 }, (_, index) => ({ filename: `a${index}.pdf`, content: pdf }));
  assert.equal(pickInboxFiles(many).length, 5);
  assert.equal(pickInboxFiles([{ filename: "grande.pdf", content: new Uint8Array(10 * 1024 * 1024 + 1).fill(0x25) }]).length, 0);
  assert.equal(pickInboxFiles([{ filename: "../../x/\u0000y.pdf", content: pdf }])[0].name.includes("/"), false);
  assert.equal(pickInboxFiles([{ filename: "", content: pdf }])[0].name, "informe-1.pdf");
});

test("descarta remitentes con verificación fallida y deja pasar los demás", () => {
  assert.equal(senderLooksForged("mx.cloudflare.net; dkim=pass; spf=pass; dmarc=pass"), false);
  assert.equal(senderLooksForged("x; dkim=fail; spf=fail"), true);
  assert.equal(senderLooksForged("x; dmarc=fail"), true);
  assert.equal(senderLooksForged("x; spf=fail; dkim=pass"), false);
  assert.equal(senderLooksForged(null), false);
});

test("el Worker atiende el correo entrante y la bandeja está aislada por cuenta", () => {
  assert.equal(INBOX_ADDRESS, "informes@speakdent.cl");
  const worker = readFileSync("worker.ts", "utf8");
  assert.match(worker, /async email\(message: ForwardableEmailMessage/);
  const inbound = readFileSync("app/inbound-mail.ts", "utf8");
  assert.match(inbound, /resolveOwnerWithRegistration/);
  assert.match(inbound, /senderLooksForged/);
  assert.match(inbound, /FROM patients WHERE owner_id/);
  for (const file of ["app/api/inbox/route.ts", "app/api/inbox/[id]/route.ts"]) {
    const route = readFileSync(file, "utf8");
    assert.match(route, /personalId \?\? user\.userId/);
    assert.match(route, /owner_id = \?/);
  }
  assert.match(readFileSync("app/api/inbox/[id]/route.ts", "utf8"), /origin/);
});

test("existe la migración de la bandeja y el esquema coincide", () => {
  const sql = readdirSync("drizzle").find(name => /^\d{4}_report_inbox\.sql$/.test(name));
  assert.ok(sql);
  const text = readFileSync(`drizzle/${sql}`, "utf8");
  for (const column of ["owner_id", "from_email", "object_key", "content_type", "received_at"]) assert.match(text, new RegExp(column));
  assert.match(readFileSync("db/schema.ts", "utf8"), /sqliteTable\("report_inbox"/);
});

test("la ficha del paciente no ofrece la bandeja: se asigna desde «Imagenología recibida»", () => {
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.doesNotMatch(page, /report-inbox|Usar en este paciente|\/api\/inbox/);
  assert.match(readFileSync("components/received-imaging.tsx", "utf8"), /Asignar/);
});

const png = (width, height, extra = 0) => {
  const out = new Uint8Array(33 + extra);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(out.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
};
const jpeg = (width, height) => bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 0, 0, 0, 0, 0);

test("lee el tamaño de PNG y JPG desde su cabecera", async () => {
  const { imageSize } = await import("../lib/inbound-mail.ts");
  assert.deepEqual(imageSize(png(120, 80)), { width: 120, height: 80 });
  assert.deepEqual(imageSize(jpeg(2900, 1400)), { width: 2900, height: 1400 });
  assert.equal(imageSize(pdf), null);
});

test("en los correos descarta logos e imágenes de la firma, sin perder radiografías ni PDF", () => {
  const files = pickInboxFiles([
    { filename: "image.png", content: png(150, 150, 20000), disposition: "inline", contentId: "<logo@firma>" },
    { filename: "image.png", content: png(600, 180, 20000) },
    { filename: "banner.jpg", content: jpeg(640, 320), contentId: "<banner>" },
    { filename: "informe.pdf", content: pdf },
    { filename: "panoramica.jpg", content: jpeg(2900, 1400) },
    { filename: "periapical.png", content: png(480, 640, 20000) },
    { filename: "pegada.jpg", content: jpeg(1600, 1200), disposition: "inline", contentId: "<rx>" },
  ], { skipSignatureImages: true });
  assert.deepEqual(files.map(file => file.name), ["informe.pdf", "panoramica.jpg", "periapical.png", "pegada.jpg"]);
  // Los logos no gastan los cinco cupos del correo.
  const logos = Array.from({ length: 6 }, () => ({ filename: "image.png", content: png(90, 90), contentId: "<x>" }));
  assert.equal(pickInboxFiles([...logos, { filename: "informe.pdf", content: pdf }], { skipSignatureImages: true }).length, 1);
  // Lo que se sube desde el equipo no se filtra: lo eligió el profesional.
  assert.equal(pickInboxFiles([{ filename: "logo.png", content: png(90, 90) }]).length, 1);
  const inbound = readFileSync("app/inbound-mail.ts", "utf8");
  assert.match(inbound, /pickInboxFiles\(await wordAttachmentsAsPdf\(parsed\.attachments\), \{ skipSignatureImages: true \}\)/);
  assert.match(readFileSync("app/api/inbox/route.ts", "utf8"), /isSignatureImage\(/);
});

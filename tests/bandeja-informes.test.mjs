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

test("Imágenes muestra la bandeja y la quita al guardar el informe en la ficha", () => {
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.match(page, /data-testid="report-inbox"/);
  assert.match(page, /Usar en este paciente/);
  assert.match(page, /if \(item\.inboxId\) void removeFromInbox\(item\.inboxId\)/);
});

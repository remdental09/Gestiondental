import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { intakeReceiptEmail } from "../lib/appointment-mail.ts";

test("el acuse del preingreso lleva nombre, clínica y fecha de Chile, sin respuestas de salud", () => {
  const mail = intakeReceiptEmail({ patientName: "Ana María Pérez Soto", clinicName: "Clínica Sonrisa", receivedAt: "2026-12-10T18:30:00Z" });
  assert.match(mail.subject, /^Recibimos tu declaración de salud · Clínica Sonrisa$/);
  assert.match(mail.text, /^Hola Ana:/);
  assert.match(mail.text, /en Clínica Sonrisa el jueves 10 de diciembre a las 15:30/);
  assert.match(mail.text, /no contiene información clínica/);
  for (const clinical of ["diabetes", "alergia", "embaraz", "medicamento"]) assert.ok(!mail.text.toLowerCase().includes(clinical));
});

test("el acuse escapa el HTML y funciona sin nombre de clínica", () => {
  const mail = intakeReceiptEmail({ patientName: "<b>Ana</b>", clinicName: "", receivedAt: "2026-12-10T18:30:00Z" });
  assert.equal(mail.subject, "Recibimos tu declaración de salud");
  assert.ok(!mail.html.includes("<b>Ana"));
});

test("el preingreso se guarda antes del acuse y el acuse nunca lo hace fallar", () => {
  const route = readFileSync(new URL("../app/api/ingreso-paciente/route.ts", import.meta.url), "utf8");
  const saved = route.indexOf("db.insert(patientIntakeLinks)");
  const receipt = route.indexOf("queueIntakeReceipt({");
  assert.ok(saved > 0 && receipt > saved, "el acuse va después de guardar");
  const mailer = readFileSync(new URL("../app/intake-receipt-mail.ts", import.meta.url), "utf8");
  assert.match(mailer, /Nunca lanza error[\s\S]*catch \(error\)/);
  assert.match(readFileSync(new URL("../app/scheduled.ts", import.meta.url), "utf8"), /sendIntakeReceipts\(\)/);
});

test("el acuse se reserva antes de enviarse (sin correos duplicados) y tiene su migración", () => {
  const mailer = readFileSync(new URL("../app/intake-receipt-mail.ts", import.meta.url), "utf8");
  const claim = mailer.indexOf("SET claimed_at = ? WHERE intake_id = ? AND sent_at IS NULL");
  assert.ok(claim > 0 && claim < mailer.indexOf("sendMailWithSender(sender"), "se reserva antes de llamar a Gmail");
  assert.match(mailer, /if \(!claim\?\.meta\?\.changes\) continue;/);
  const migration = readFileSync(new URL("../drizzle/0060_intake_receipt_mails.sql", import.meta.url), "utf8");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS `intake_receipt_mails`[\s\S]*`claimed_at` text/);
  assert.match(readFileSync(new URL("../db/schema.ts", import.meta.url), "utf8"), /sqliteTable\("intake_receipt_mails"/);
});

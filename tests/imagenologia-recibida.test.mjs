import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { bestStoredNameMatches } from "../app/patient-identity.ts";

const read = file => readFileSync(file, "utf8");

test("el menú tiene «Imagenología recibida» solo para quien escribe en la ficha", () => {
  const page = read("app/page.tsx");
  assert.match(page, /\{name:"Imagenología recibida",icon:Inbox\}/);
  assert.match(page, /section==="Imagenología recibida"&&navAllowed\(spaceRole,"Imagenología recibida"\)/);
  assert.doesNotMatch(read("lib/role-policy.ts"), /Imagenología recibida/);
  assert.match(page, /label:"Imagenología"/);
});

test("la tabla trae las columnas pedidas y asigna con confirmación", () => {
  const view = read("components/received-imaging.tsx");
  for (const column of ["Paciente", "Centro radiológico", "Radiólogo que firma", "Examen", "Tipo"]) assert.match(view, new RegExp(column));
  assert.match(view, /suggestPatients/);
  assert.match(view, /preselected\(suggestion\)/);
  assert.match(view, /disabled=\{busy \|\| chosen === ""\}/);
  assert.match(view, /fetch\(`\/api\/inbox\/\$\{item\.id\}`, \{ method: "DELETE" \}\)/);
});

test("la lectura corre al recibir el correo y se puede repetir", () => {
  assert.match(read("app/inbound-mail.ts"), /context\.waitUntil\(Promise\.all\(saved\.map\(id => readInboxItem/);
  assert.match(read("app/inbox-reading.ts"), /read_status = 'leido'/);
  assert.match(read("app/api/inbox/[id]/leer/route.ts"), /readInboxItem/);
  const migration = readdirSync("drizzle").find(name => /^\d{4}_report_inbox_reading\.sql$/.test(name));
  assert.ok(migration);
  for (const column of ["read_status", "doc_kind", "patient_name", "center", "radiologist", "report_date", "exam_date", "exam"]) assert.match(read(`drizzle/${migration}`), new RegExp(column));
});

test("el nombre leído solo sugiere: con homónimos no se elige solo", () => {
  const patients = [{ id: 1, name: "Gloria Sepúlveda Keim" }, { id: 2, name: "Gloria Sepúlveda Soto" }, { id: 3, name: "Danilo Mendoza Cárcamo" }];
  assert.deepEqual(bestStoredNameMatches("Gloria Sepúlveda Keim", patients).map(p => p.id), [1]);
  assert.notEqual(bestStoredNameMatches("Gloria Sepúlveda", patients).length, 1);
  assert.deepEqual(bestStoredNameMatches("Persona Inexistente", patients), []);
});

test("correos autorizados: se confirman con código y el buzón los reconoce", async () => {
  const route = read("app/api/inbox/remitentes/route.ts");
  assert.match(route, /origin/);
  assert.match(route, /judgeSenderCode/);
  assert.match(route, /SENDERS_MAX/);
  assert.match(route, /verified_at <> ''/);
  assert.match(read("app/inbound-mail.ts"), /FROM report_inbox_senders WHERE email = \? AND verified_at <> ''/);
  assert.match(read("drizzle/0043_report_inbox_senders.sql"), /WHERE `verified_at` <> ''/);
  assert.match(read("components/received-imaging.tsx"), /<InboxSenders\/>/);
  assert.match(read("app/page.tsx"), /section==="Imagenología recibida"\?"Informes y radiografías, por correo o desde tu equipo"/);
  const { judgeSenderCode } = await import("../lib/inbox-senders.ts");
  const now = new Date("2026-12-03T12:00:00Z");
  const row = { code_hash: "abc", code_expires_at: "2026-12-03T12:10:00Z", attempts: 0 };
  assert.equal(judgeSenderCode(row, "abc", now), "ok");
  assert.equal(judgeSenderCode(row, "zzz", now), "incorrecto");
  assert.equal(judgeSenderCode({ ...row, code_expires_at: "2026-12-03T11:00:00Z" }, "abc", now), "expirado");
  assert.equal(judgeSenderCode({ ...row, attempts: 5 }, "abc", now), "intentos");
});

test("la IA también lee el correo: asunto, archivo, reenvío y fecha", async () => {
  const { mailContextText, REPORT_PROMPT, MAIL_BODY_MAX } = await import("../lib/report-reading.ts");
  const text = mailContextText({ subject: "Fwd: WILLIANIS URDANETA TORO", fileName: "URDANETA_TORO_WILLIANIS_150.jpg", date: "2026-04-15", body: "De: 3DRay Centro Radiológico\n\n\n\nJunto con saludar, adjunto lo solicitado." });
  assert.match(text, /^Asunto: WILLIANIS URDANETA TORO/);
  assert.match(text, /Nombre del archivo: URDANETA_TORO_WILLIANIS_150\.jpg/);
  assert.match(text, /Fecha del correo: 2026-04-15/);
  assert.match(text, /3DRay Centro Radiológico/);
  assert.doesNotMatch(text, /\n\n\n/);
  assert.equal(mailContextText({ subject: "", fileName: "", date: "", body: "x".repeat(MAIL_BODY_MAX + 500) }).length < MAIL_BODY_MAX + 40, true);
  assert.match(REPORT_PROMPT, /Lo que dice el archivo manda sobre el correo/);
  assert.match(read("app/report-ai.ts"), /mailContextText\(mail\)/);
  assert.match(read("app/inbox-reading.ts"), /mail_body, mail_date/);
  assert.match(read("app/inbox-reading.ts"), /row\.mail_date/);
  const inbound = read("app/inbound-mail.ts");
  assert.match(inbound, /mail_body, mail_date/);
  assert.match(inbound, /parsed\.text/);
  for (const column of ["mail_body", "mail_date"]) assert.match(read("drizzle/0044_report_inbox_mail.sql"), new RegExp(column));
});

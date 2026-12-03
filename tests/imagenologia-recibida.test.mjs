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
  assert.match(view, /bestStoredNameMatches/);
  assert.match(view, /found\.length === 1/);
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

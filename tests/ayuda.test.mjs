import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { HELP_TOPICS, searchTopics, topicsFor } from "../lib/help-guide.ts";
import { apiDenied } from "../lib/role-policy.ts";

const source = ["app", "components", "lib"].flatMap(dir => readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true })
  .filter(file => /\.tsx?$/.test(file) && !/help-(guide|assistant|panel)/.test(file))
  .map(file => readFileSync(new URL(`../${dir}/${file}`, import.meta.url), "utf8"))).join("\n");

test("ayuda: cada nombre entre «» de la guía existe en la aplicación", () => {
  const missing = [];
  for (const topic of HELP_TOPICS) for (const step of topic.steps) for (const [, label] of step.matchAll(/«([^»]+)»/g)) if (!source.includes(label)) missing.push(`${topic.id}: ${label}`);
  assert.deepEqual(missing, []);
});

test("ayuda: identificadores únicos y destinos válidos", () => {
  assert.equal(new Set(HELP_TOPICS.map(t => t.id)).size, HELP_TOPICS.length);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  for (const { go } of HELP_TOPICS) {
    if (!go) continue;
    if ("section" in go) assert.ok(page.includes(`{name:"${go.section}",icon:`), go.section);
    else assert.ok(page.includes(`{value:"${go.tab}",label:"${go.label}"`), go.tab);
  }
});

test("ayuda: recepción y asistente no reciben temas que su cuenta no puede usar", () => {
  for (const role of ["recepcion", "asistente"]) {
    const ids = topicsFor(role).map(t => t.id);
    for (const id of ["dictar", "odontograma", "documentos", "equipo", "exportar-importar"]) assert.ok(!ids.includes(id), `${role} ${id}`);
    assert.ok(ids.includes("agenda"));
    assert.equal(apiDenied(role, "POST", "/api/ayuda"), null);
  }
  assert.ok(!topicsFor("asistente").some(t => t.id === "presupuesto"));
  assert.equal(topicsFor("titular").length, HELP_TOPICS.length);
});

test("ayuda: la búsqueda sin IA entiende preguntas corrientes", () => {
  const first = question => searchTopics(question, HELP_TOPICS)[0]?.id;
  assert.equal(first("¿cómo hago el presupuesto?"), "presupuesto");
  assert.equal(first("cómo completo el odontograma"), "odontograma");
  assert.equal(first("cómo dicto"), "dictar");
  assert.equal(first("cómo rectifico un error"), "rectificar");
});

const { askHelp, helpPrompt, stripPersonalData } = await import("../lib/help-assistant.ts").catch(() => ({}));
const canRun = { skip: !askHelp && "no se pudo cargar el asistente" };

test("ayuda: RUT, correos y teléfonos no salen hacia la IA", canRun, () => {
  const clean = stripPersonalData("paciente 12.345.678-5, ana@correo.cl, +56 9 8765 4321, pieza 3.6");
  assert.equal(clean, "paciente [RUT], [correo], [número], pieza 3.6");
});

test("ayuda: la IA recibe la guía y solo se aceptan temas conocidos", canRun, async () => {
  let sent;
  const fetcher = async (_url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: "Toca «Dictar».", topics: ["dictar", "inventado"] }) } }] })); };
  const result = await askHelp({ question: "¿cómo dicto? RUT 12.345.678-5", history: [], place: "Evoluciones", topics: HELP_TOPICS }, "clave", { fetcher });
  assert.deepEqual(result, { answer: "Toca «Dictar».", topics: ["dictar"] });
  assert.ok(sent.messages[0].content === helpPrompt(HELP_TOPICS));
  assert.ok(!sent.messages.at(-1).content.includes("12.345.678"));
});

const quota = await import("../lib/help-quota.ts").catch(() => null);
const sqlite = await import("node:sqlite").catch(() => null);

test("ayuda: máximo 10 consultas con IA por persona y día de Chile", { skip: !(quota && sqlite) && "node:sqlite no disponible" }, async () => {
  const raw = new sqlite.DatabaseSync(":memory:");
  const db = { prepare: query => ({ bind: (...values) => ({ first: async () => raw.prepare(query).get(...values) ?? null, run: async () => raw.prepare(query).run(...values) }) }) };
  const { HELP_DAILY_LIMIT, takeHelpQuery, refundHelpQuery } = quota;
  assert.equal(HELP_DAILY_LIMIT, 10);
  const today = new Date("2026-11-30T18:00:00Z");
  for (let left = 9; left >= 0; left--) assert.equal(await takeHelpQuery(db, "ana", today), left);
  assert.equal(await takeHelpQuery(db, "ana", today), null);
  assert.equal(await takeHelpQuery(db, "ana", today), null);
  assert.equal(await takeHelpQuery(db, "luis", today), 9, "cada persona tiene su cupo");
  await refundHelpQuery(db, "ana", today);
  assert.equal(await takeHelpQuery(db, "ana", today), 0);
  // 02:00 UTC todavía es el 30 en Chile; a las 03:00 UTC empieza el día siguiente.
  assert.equal(await takeHelpQuery(db, "ana", new Date("2026-12-01T02:00:00Z")), null);
  assert.equal(await takeHelpQuery(db, "ana", new Date("2026-12-01T03:30:00Z")), 9);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EngineSwitch } from "../lib/niza-engines.ts";
import { engineForOrder, orderGuide } from "../lib/niza-order-guide.ts";

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const all = [{ name: "find_patient" }, { name: "list_agenda" }, { name: "structure_clinical_evolution" }];
const instructions = { directo: "D", clinico: "C", gestion: "G", todos: "T" };
const make = () => { const sent = []; const s = new EngineSwitch(event => { sent.push(event); return true; }, all, 200, instructions); return { s, sent }; };
const ack = (s, sent) => s.handle({ type: "session.updated", client_event_id: sent.at(-1).event_id });

test("la orden decide el motor sin depender de Niza", () => {
  assert.equal(engineForOrder("Niza, evoluciona a Carolina Soto"), "clinico");
  assert.equal(engineForOrder("muéstrame la radiografía de Ana"), "clinico");
  assert.equal(engineForOrder("agéndale a Juan el martes a las 10"), "gestion");
  assert.equal(engineForOrder("¿cuánto ha pagado Carolina?"), "presupuestos");
  assert.equal(engineForOrder("guarda el presupuesto y mándalo por correo"), "presupuestos");
  assert.equal(engineForOrder("¿cuánto llevo cobrado en la caja hoy?"), "gestion");
  assert.equal(engineForOrder("haz el presupuesto de Ana y agéndala el martes"), null);
  assert.equal(engineForOrder("recuérdame llamar al laboratorio"), "gestion");
  assert.equal(engineForOrder("ábreme la agenda de mañana y la evolución de Ana"), null);
  assert.equal(engineForOrder("hola Niza"), null);
});

test("la guía trae las reglas del manual de la orden y no se arma para saludos", () => {
  const guide = orderGuide("evoluciona a Carolina Soto", "Inicio", "clinico");
  assert.match(guide, /structure_clinical_evolution/);
  assert.match(guide, /YA tiene ficha/);
  assert.match(guide, /motor «clinico»/);
  assert.ok(guide.length < 3500);
  assert.equal(orderGuide("hola Niza"), "");
  assert.equal(orderGuide("gracias"), "");
});

test("prepare carga el motor y la guía en un solo session.update", async () => {
  const { s, sent } = make();
  const done = s.prepare("clinico", "GUIA");
  await tick();
  assert.equal(sent.length, 1);
  const update = sent[0].session.delegation.responses;
  assert.equal(update.instructions, "C\nGUIA");
  assert.deepEqual(update.tools.map(t => t.name), ["find_patient", "structure_clinical_evolution"]);
  ack(s, sent);
  assert.equal(await done, true);
  assert.equal(s.engine, "clinico");
  // La misma orden no vuelve a enviar nada.
  assert.equal(await s.prepare("clinico", "GUIA"), true);
  assert.equal(sent.length, 1);
});

test("un select_engine posterior conserva la guía de la orden", async () => {
  const { s, sent } = make();
  const first = s.prepare("clinico", "GUIA");
  await tick(); ack(s, sent); await first;
  const change = s.select("gestion");
  await tick();
  assert.equal(sent.at(-1).session.delegation.responses.instructions, "G\nGUIA");
  ack(s, sent);
  assert.equal((await change).engine, "gestion");
});

test("sin motor reconocido deja el que estaba y solo cambia la guía", async () => {
  const { s, sent } = make();
  const first = s.prepare(null, "GUIA");
  await tick();
  assert.equal(sent[0].session.delegation.responses.instructions, "D\nGUIA");
  ack(s, sent); await first;
  assert.equal(s.engine, "directo");
});

test("las cargas no se pisan: la del panel y la del modelo van una tras otra", async () => {
  const { s, sent } = make();
  const a = s.prepare("clinico", "GUIA");
  const b = s.select("gestion");
  await tick();
  assert.equal(sent.length, 1);
  ack(s, sent); await a; await tick();
  assert.equal(sent.length, 2);
  ack(s, sent);
  assert.equal((await b).engine, "gestion");
});

test("si OpenAI no confirma, prepare no cambia nada y el modelo aún puede llamar select_engine", async () => {
  const sent = [];
  const s = new EngineSwitch(event => { sent.push(event); return true; }, all, 20, instructions);
  assert.equal(await s.prepare("clinico", "GUIA"), false);
  assert.equal(s.engine, "directo");
});

test("el panel prepara cada orden al oírla y el chat escrito recibe la misma guía", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /prepareOrder\(said\)/);
  assert.match(panel, /input_audio_buffer\.speech_stopped/);
  assert.match(panel, /engines\.prepare\(engine, guide, engine==="clinico"\?clinicalAreaForOrder\(text,/);
  const chat = readFileSync(new URL("../app/api/niza/chat/route.ts", import.meta.url), "utf8");
  assert.match(chat, /orderGuide\(claim\.turn\.user_text\)/);
});

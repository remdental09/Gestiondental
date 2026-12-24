import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorkersAiModel } from "../lib/dictation/workers-ai.ts";
import { EVOLUTION_MOTOR_TOOLS, EVOLUTION_READY_MESSAGE, dictationAgentWanted, quietEvolutionForVoice, waitForReadyPlan, withReadyPlan } from "../lib/live-evolution-fast.ts";
import { AdaptiveReasoning, nextReasoning } from "../lib/live-adaptive-reasoning.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const nota = { motivo: "Control.", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: "Resina oclusal en 3.6.", plan: "", indicaciones: "", presupuesto: "" };
const good = { nota, hallazgos: [], procedimientos: [], presupuesto: [], ficha: [], texto_corregido: "Resina oclusal en 3.6.", periodonto: [], pagos: [], citas: [], diagnosticos: [], dudas: [] };
const input = { transcript: "pieza 3.6 resina oclusal", chart: [] };
const toolReply = { choices: [{ message: { content: null, tool_calls: [{ id: "c0", type: "function", function: { name: "buscar_diagnostico", arguments: JSON.stringify({ consulta: "caries dentina" }) } }] } }] };
const finalReply = { choices: [{ message: { content: JSON.stringify(good) } }] };

/** OpenAI simulado: cada vuelta tarda `ms`; el agente primero pide una herramienta (lo habitual) y luego responde. */
function slowOpenAi(ms, calls) {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    await new Promise((resolve) => setTimeout(resolve, ms));
    return Response.json(body.tools && calls.length === 1 ? toolReply : finalReply);
  };
}

async function timed(agent) {
  const calls = [];
  const model = createWorkersAiModel(null, { openAi: { apiKey: "sk-prueba-no-real", model: "gpt-5.6-luna", fetcher: slowOpenAi(120, calls) }, preferOpenAi: true, agent });
  const started = performance.now();
  const answer = await model.complete(input);
  return { calls: calls.length, ms: performance.now() - started, usedModel: answer.usedModel };
}

test("dictado de voz: una sola vuelta al modelo en vez de las vueltas del agente", async () => {
  const agent = await timed(true);
  const voice = await timed(dictationAgentWanted({voice:true, listed:true, sensitivity:"basic"}));
  assert.equal(agent.calls, 2, "el agente pide herramientas y vuelve a enviar las ~68.000 instrucciones");
  assert.equal(voice.calls, 1);
  assert.match(voice.usedModel, /^openai\/gpt-5\.6-luna$/);
  assert.ok(voice.ms < agent.ms * 0.75, `voz ${Math.round(voice.ms)} ms vs agente ${Math.round(agent.ms)} ms`);
});

test("agente: voz básica en una pasada, revisión completa y dictado manual conservan sus herramientas", () => {
  assert.equal(dictationAgentWanted({ voice: true, listed: true }), false);
  assert.equal(dictationAgentWanted({ voice: true, listed: true, sensitivity:"full" }), true);
  assert.equal(dictationAgentWanted({ voice: true, listed: true, sensitivity:"full", flag:"0" }), false);
  assert.equal(dictationAgentWanted({ voice: true, listed: true, flag: "1" }), true);
  assert.equal(dictationAgentWanted({ voice: true, listed: true, flag: "0" }), false);
  assert.equal(dictationAgentWanted({ voice: false, listed: true }), true, "el botón Dictar de la ficha queda igual");
  assert.equal(dictationAgentWanted({ voice: false, listed: true, flag: "0" }), true, "el apagado solo toca la voz");
  assert.equal(dictationAgentWanted({ voice: false, listed: false }), false);
  assert.equal(dictationAgentWanted({ voice: true, listed: false, flag: "1" }), false);
});

test("la propuesta lista viaja con el resultado del motor: sin otra vuelta de Niza", async () => {
  let polls = 0;
  const waits = [];
  const ready = { found: true, ready: true, reviewId: "r", revision: "v1", body: "Resina oclusal en 3.6.", message: "Lee la evolución" };
  const plan = await waitForReadyPlan(() => (++polls < 3 ? { found: true, ready: false, reviewId: "r", blockedReasons: ["ocupada"], message: "" } : ready), { wait: async (ms) => { waits.push(ms); } });
  assert.equal(plan, ready);
  assert.equal(polls, 3, "espera a que la pantalla muestre la propuesta");
  const offer = { question: "¿La guardo?", confirmationId: "c1" };
  const out = withReadyPlan({ reviewId: "r", prepared: true, saved: false, next: "get_clinical_review_plan", message: "viejo" }, plan, offer);
  assert.equal(out.next, undefined);
  assert.equal(out.saveOffer, offer);
  assert.equal(out.revision, "v1");
  assert.equal(out.saved, false);
  assert.equal(out.message, EVOLUTION_READY_MESSAGE);
  assert.match(EVOLUTION_READY_MESSAGE, /No llames get_clinical_review_plan/);
});

test("si la propuesta no queda lista a tiempo, o cambia la ficha, Niza la lee como antes", async () => {
  const notReady = () => ({ found: true, ready: false, reviewId: "r", message: "" });
  assert.equal(await waitForReadyPlan(notReady, { timeoutMs: 100, stepMs: 50, wait: async () => {} }), null);
  assert.equal(await waitForReadyPlan(() => ({ found: true, ready: true, reviewId: "r", revision: "v", message: "" }), { isCurrent: () => false }), null);
  assert.equal(await waitForReadyPlan(() => ({ found: true, ready: true, reviewId: "r", message: "" }), { timeoutMs: 0 }), null, "sin revision no hay qué confirmar");
});

test("el panel arma saveOffer con la misma revisión, sin avisos para leer ni consulta de avisos clínicos", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /waitForReadyPlan\(\(\)=>liveDictationBridge\.inspect\(patientId,reviewId\)/);
  assert.match(panel, /quietEvolutionForVoice\(plan\?\.revision \? withReadyPlan\(result,plan,askVoiceConfirmation\("save_clinical_review",\{patientId,reviewId,revision:plan\.revision\},evolutionSaveQuestion\(plan\)\)\) : result\)/);
  assert.match(panel, /if \(item\.name==="get_clinical_review_plan"\) output=JSON\.stringify\(quietEvolutionForVoice\(/);
  assert.match(panel, /\["mark_teeth","complete_budget_treatment"\]\.includes\(item\.name\)/);
  assert.doesNotMatch(panel, /offersEvolution/, "las evoluciones ya no piden avisos clínicos a /api/niza-clinical-alerts");
});

test("quietEvolutionForVoice quita avisos, dudas y sugerencias; conserva los bloqueos reales si no está lista", () => {
  const ready = quietEvolutionForVoice({ ready: true, revision: "v", body: "Texto", warnings: ["Hay contradicciones clínicas con el odontograma."], clarifications: ["¿Qué cara?"], blockedReasons: [], clinicalAlerts: [{ x: 1 }], alertInstruction: "Menciona", saveOffer: { question: "¿Guardo la evolución?" } });
  for (const key of ["warnings", "clarifications", "blockedReasons", "clinicalAlerts", "alertInstruction"]) assert.ok(!(key in ready), key);
  assert.equal(ready.body, "Texto");
  assert.deepEqual(ready.saveOffer, { question: "¿Guardo la evolución?" });
  assert.match(ready.screenNotes, /no los leas/);
  const blocked = quietEvolutionForVoice({ ready: false, blockedReasons: ["Confirma la identidad del paciente."], warnings: [] });
  assert.deepEqual(blocked.blockedReasons, ["Confirma la identidad del paciente."]);
  assert.ok(!("screenNotes" in blocked), "sin avisos ocultos no agrega nada");
  assert.ok(!JSON.stringify(ready).includes("contradicciones"));
});

test("las funciones del motor de evolución no suben a alto: la voz responde con el nivel base", () => {
  for (const name of EVOLUTION_MOTOR_TOOLS) assert.equal(nextReasoning(name, JSON.stringify({ saved: true, verified: true }), "medium"), "medium", name);
  assert.equal(nextReasoning("review_patient_image", JSON.stringify({ saved: true }), "medium"), "high", "imágenes y farmacología siguen en alto");
});

test("si el nivel ya rige, no se espera la confirmación de OpenAI", async () => {
  const sent = [];
  const r = new AdaptiveReasoning((event) => { sent.push(event); return true; }, "medium", true, 30);
  assert.equal(r.needsChange("medium"), false);
  assert.equal(r.needsChange("high"), true);
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /const applied = !change \|\|/);
  assert.equal(sent.length, 0);
});

test("guardar solo la nota por voz relee la ficha una vez antes de escribir, no dos", () => {
  const dictation = read("../components/clinical-dictation.tsx");
  assert.match(dictation, /saveNoteWithWarnings\(request\.isCurrent, fresh\)/);
  assert.match(dictation, /const fresh = justRead \?\? await reload\(\)/);
  assert.match(dictation, /voiceAmendNowRef\.current \? 50 : 900/);
});

import {LiveRutGuard} from "../lib/live-rut-guard.ts";
test("búsqueda directa y junto al motor evitan la espera de RUT para nombres",()=>{
  const guard=new LiveRutGuard();
  for(const [tool,key] of [["find_patient","query"],["select_engine","patient"]]){
    const args={[key]:"Ana Pérez"};
    assert.equal(guard.transcriptWaitMs(tool,args,1,""),200);
    assert.equal(guard.transcriptWaitMs(tool,args,1,"Busca a Ana Pérez"),200);
    for(const heard of ["RUT","RUN","ocho millones","12.345","busca por root"])
      assert.equal(guard.transcriptWaitMs(tool,args,1,heard),6000,heard);
    for(const raw of ["8111466-8","ocho millones","RUT",""])
      assert.equal(guard.transcriptWaitMs(tool,{[key]:raw},1,""),6000,raw);
    assert.equal(guard.transcriptWaitMs(tool,{...args,identityRut:""},1,""),6000);
  }
  assert.equal(guard.transcriptWaitMs("select_engine",{engine:"clinico"},1,""),0);
  assert.equal(guard.transcriptWaitMs("fill_new_patient_form",{name:"Ana Pérez"},1,""),6000);
});
test("la espera de entrada y la búsqueda se miden por separado y se conserva la nomenclatura",()=>{
  const panel=read("../components/gpt-live-panel.tsx");
  assert.match(panel,/rutGuard\.current\.transcriptWaitMs/);
  assert.match(panel,/patientSearchAlongside.*trace\.run\("http"/);
  const route=read("../app/api/dictation/structure/route.ts");
  assert.match(route,/\[learned, personalTerms, style\] = await Promise\.all/);
  assert.match(route,/readExpressionProfile\(db as unknown as GlossaryDb,user.userId,personalIdOf\(user\)\)/);
  assert.match(route,/dictationWithNumbering\(dictated, numbering\)/);
});

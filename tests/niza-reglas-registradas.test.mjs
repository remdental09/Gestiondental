import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NIZA_RULES, NIZA_RULE_KINDS, activeNizaRules, rulesForOrder, ruleLine, voiceLayerRules } from "../lib/niza-rules.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { orderGuide } from "../lib/niza-order-guide.ts";
import { consultNizaManual, nizaManualMarkdown } from "../lib/niza-manual.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const DATE = "domingo, 20 de diciembre de 2026";
const ENGINES = ["directo", "clinico", "gestion"];
const enginesOf = scope => scope === "base" ? ENGINES : Array.isArray(scope) ? scope : [scope];
const instructionsFor = (engine, mode) => nizaInstructions(engine, { vademecum: true, engines: true, mode }, DATE);

// ── 1. Nada se borra sin marcarlo retirado ─────────────────────────────────────────────────────────────────────────────
test("registro: cada id guardado sigue en el registro; una regla se retira, no se borra", () => {
  const saved = JSON.parse(read("tests/fixtures/niza-reglas-ids.json"));
  const present = new Set(NIZA_RULES.map(rule => rule.id));
  for (const id of saved) assert.ok(present.has(id), `La regla «${id}» desapareció de lib/niza-rules.ts: márcala estado «retirada» con retiro {fecha, motivo} en vez de borrarla.`);
  for (const rule of NIZA_RULES) assert.ok(saved.includes(rule.id), `Regla nueva «${rule.id}»: agrega su id a tests/fixtures/niza-reglas-ids.json.`);
  assert.equal(new Set(NIZA_RULES.map(rule => rule.id)).size, NIZA_RULES.length, "ids repetidos");
});

test("registro: toda regla está tipificada, con origen y prueba que existe; las retiradas explican por qué", () => {
  for (const rule of NIZA_RULES) {
    assert.ok(rule.tipo in NIZA_RULE_KINDS, rule.id + ": tipo");
    assert.match(rule.origen.fecha, /^2026-\d\d-\d\d$/, rule.id + ": fecha");
    assert.ok(rule.origen.motivo.length > 15, rule.id + ": motivo");
    assert.ok(existsSync(new URL("../" + rule.prueba, import.meta.url)), rule.id + ": no existe " + rule.prueba);
    assert.ok(rule.regla.length > 20 && rule.orden.length && rule.ejemplo, rule.id);
    if (rule.estado === "retirada") assert.ok(rule.retiro?.fecha && rule.retiro?.motivo, rule.id + ": retirada sin fecha y motivo");
    else assert.equal(rule.retiro, undefined, rule.id + ": retiro en una regla vigente");
  }
});

test("reglas de Luis que nunca se retiran: nunca anular pagos y confirmaciones destructivas", () => {
  for (const id of ["permiso-nunca-anular-pagos", "confirmar-acciones-destructivas", "confirmar-por-voz-sin-ventanas"])
    assert.equal(NIZA_RULES.find(rule => rule.id === id)?.estado, "vigente", id);
});

// ── 2. Cada regla llega a la sesión de voz, al chat escrito y a la capa que habla ─────────────────────────────────────────
test("sesión de voz: cada regla vigente va en el instructivo de su motor, en manos libres y con pantalla", () => {
  for (const rule of activeNizaRules()) for (const mode of ["manos", "pantalla"]) {
    for (const engine of enginesOf(rule.motores)) assert.ok(instructionsFor(engine, mode).includes(ruleLine(rule)), `${rule.id} no llega al motor ${engine} (${mode})`);
    assert.ok(instructionsFor("todos", mode).includes(ruleLine(rule)), `${rule.id} no llega a «todos» (${mode})`);
  }
});

test("una regla de un motor no se cuela en el otro", () => {
  for (const rule of activeNizaRules().filter(rule => rule.motores !== "base")) {
    const scope = enginesOf(rule.motores);
    for (const engine of ENGINES.filter(engine => !scope.includes(engine))) assert.ok(!instructionsFor(engine, "pantalla").includes(ruleLine(rule)), `${rule.id} no debería ir en ${engine}`);
  }
});

test("chat escrito: usa el mismo instructivo «todos» con las reglas fijas y la guía por orden", () => {
  const route = read("app/api/niza/chat/route.ts");
  assert.match(route, /nizaInstructions\("todos"/);
  assert.match(route, /orderGuide\(claim\.turn\.user_text\)/);
  for (const rule of activeNizaRules()) assert.ok(nizaInstructions("todos", { vademecum: false, engines: false, mode: "pantalla" }, "").includes(ruleLine(rule)), rule.id);
});

test("sesión de voz: la ruta entrega los instructivos por motor y las reglas de la capa que habla", () => {
  const route = read("app/api/live/session/route.ts");
  assert.match(route, /nizaInstructions\(engine, instructionOptions, localDate\)/);
  assert.match(route, /voiceLayerRules\(\),\r?\n\]\.join\(" "\)/, "la capa que habla dejó de recibir voiceLayerRules()");
  assert.match(route, /instructions: LIVE_INSTRUCTIONS \+ speakerLine/);
});

test("capa que habla: las reglas marcadas capaVoz se entregan completas", () => {
  const voice = voiceLayerRules();
  const marked = activeNizaRules().filter(rule => rule.capaVoz);
  assert.ok(marked.length >= 4);
  for (const rule of marked) assert.ok(voice.includes(rule.capaVoz), rule.id);
  assert.match(voice, /Nunca anules, elimines ni retires un pago/);
});

// ── 3. El texto que ya vive en instructivos largos y en el código no se reescribe sin querer ──────────────────────────────
test("anclas: el texto registrado sigue en el instructivo donde vive (si lo reescriben, hay que decidir)", () => {
  for (const rule of activeNizaRules().filter(rule => rule.ancla)) {
    const { texto, motores, modos } = rule.ancla;
    for (const engine of enginesOf(motores ?? rule.motores)) for (const mode of modos ?? ["manos", "pantalla"])
      assert.ok(instructionsFor(engine, mode).includes(texto), `${rule.id}: el instructivo del motor ${engine} (${mode}) ya no contiene «${texto.slice(0, 70)}». Actualiza el ancla o retira la regla con motivo.`);
  }
});

test("código: lo que hace cumplir cada regla sigue ahí", () => {
  for (const rule of activeNizaRules().filter(rule => rule.codigo)) assert.ok(read(rule.codigo.archivo).includes(rule.codigo.contiene), `${rule.id}: ${rule.codigo.archivo} ya no contiene «${rule.codigo.contiene}»`);
});

// ── 4. Enrutado por orden y manual ───────────────────────────────────────────────────────────────────────────────────────
test("guía por orden: la frase de ejemplo de cada regla la trae, sin que Niza tenga que acordarse", () => {
  for (const rule of activeNizaRules()) {
    assert.ok(rulesForOrder(rule.ejemplo, 30).some(found => found.id === rule.id), `${rule.id}: su ejemplo «${rule.ejemplo}» no la enruta`);
    assert.ok(orderGuide(rule.ejemplo, "Inicio").length > 0, rule.id);
  }
  // Las reglas más críticas viajan en la guía aunque la frase toque varios temas.
  assert.match(orderGuide("Anula el pago de Juan Pérez"), /\[permiso-nunca-anular-pagos\]/);
  assert.match(orderGuide("Elimina ese control de la agenda"), /\[confirmar-acciones-destructivas\]/);
  assert.match(orderGuide("Guárdalo, déjalo listo el presupuesto"), /\[confirmar-presupuesto-guardalo\]/);
  assert.match(orderGuide("Muéstrame la receta de Juan Pérez"), /\[vista-telefono-solo-si-lo-pide\]/);
  assert.ok(orderGuide("Recétale amoxicilina 500 cada 8 horas por 7 días").length <= 3400);
});

test("consult_speakdent_manual y docs/NIZA-MANUAL.md también traen los arreglos registrados", () => {
  const answer = consultNizaManual({ query: "Anula el pago de Juan Pérez" });
  assert.ok(answer.fixes?.some(fix => fix.id === "permiso-nunca-anular-pagos"));
  const doc = read("docs/NIZA-MANUAL.md");
  assert.equal(doc, nizaManualMarkdown(), "docs/NIZA-MANUAL.md desactualizado: node --experimental-strip-types scripts/niza-manual-md.mjs");
  for (const rule of NIZA_RULES) assert.ok(doc.includes("**" + rule.id + "**"), rule.id);
});

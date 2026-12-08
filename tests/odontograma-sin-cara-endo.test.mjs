import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { proposeChangesFromEvolution } from "../lib/evolution-changes.ts";

// Todas las frases son inventadas.
const chart = (teeth = {}) => ({ teeth, surfaces: {}, crowns: {}, extras: {}, missingReason: {} });
const write = (body, teeth) => proposeChangesFromEvolution(body, "2026-12-04", chart(teeth));
const dictate = async (transcript) => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { today: "2026-12-04" })).proposal;
const asksFace = (list) => list.some((text) => /Falta la (?:cara|superficie)/.test(text));

test("al guardar una nota escrita, la restauración y la provisoria sin cara preguntan la cara", () => {
  for (const body of [
    "Se realiza restauración de resina compuesta en la pieza 2.2.",
    "Se realiza obturación provisoria con IRM en la pieza 4.7.",
    "Se realiza aplicación de sellante en la pieza 1.1.",
  ]) {
    const result = write(body);
    assert.equal(result.cards.length, 0, body);
    assert.ok(asksFace(result.notices), `${body} -> ${JSON.stringify(result.notices)}`);
  }
});

test("el sellante sin cara en molar sigue proponiéndose en oclusal, sin marcar", () => {
  const result = write("Se realiza aplicación de sellante en las piezas 1.7 y 2.7.");
  assert.deepEqual(result.cards.map((card) => card.review), [true, true]);
  assert.ok(!asksFace(result.notices));
});

test("no pregunta la cara si está dicha, si es un plan o si es el sellado de una endodoncia", () => {
  for (const body of [
    "Se realiza obturación provisoria con IRM en la cara oclusal de la pieza 4.7.",
    "Se aplica sellante de fosas y fisuras en la pieza 1.6.",
    "Se planifica la aplicación de sellantes en las piezas 1.7 y 2.7.",
    "Se deja sello provisorio en la pieza 3.6 tras la conductometría.",
  ]) assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("el dictado pregunta la cara de una obturación provisoria", async () => {
  assert.ok(asksFace((await dictate("Se realiza obturación provisoria con IRM en la pieza 4.7.")).clarifications));
});

test("tratamiento endodóntico sin etapa dicha: queda «en proceso»", () => {
  const [card] = write("Se realiza tratamiento endodóntico en la pieza 1.2.").cards;
  assert.equal(card?.lines[0].after, "Endodoncia en proceso");
});

test("no ofrece endodoncia si se niega, se planifica o la pieza está ausente", () => {
  assert.equal(write("No se realiza tratamiento endodóntico en la pieza 1.2.").cards.length, 0);
  assert.equal(write("Se planifica realizar tratamiento endodóntico en la pieza 1.2.").cards.length, 0);
  assert.equal(write("Se realiza tratamiento endodóntico en la pieza 1.2.", { 12: "Ausente" }).cards.length, 0);
});

test("obturación con gutapercha: endodoncia terminada", () => {
  const [card] = write("Se realiza obturación con gutapercha en la pieza 1.2.").cards;
  assert.equal(card?.lines[0].after, "Endodoncia terminada");
});

test("una pieza no queda a la vez en proceso y terminada", () => {
  for (const [body, expected] of [
    ["Se realiza trepanación endodóntica en la pieza 1.2. Se realiza obturación con gutapercha en la pieza 1.2.", "Endodoncia terminada"],
    ["Se realiza tratamiento endodóntico en la pieza 1.2. Se realiza obturación con gutapercha en la pieza 1.2.", "Endodoncia terminada"],
    ["Se realiza tratamiento endodóntico en la pieza 1.2. Se deja medicación intraconducto en la pieza 1.2.", "Endodoncia en proceso"],
  ]) {
    const [card] = write(body).cards;
    assert.deepEqual(card?.lines.map((line) => line.after), [expected], body);
    assert.equal(card.review, false, body);
  }
});

test("la obturación con gutapercha planificada o la desobturación no dan la endodoncia por terminada", () => {
  for (const body of [
    "Se planifica la obturación con gutapercha en la pieza 1.2.",
    "En la próxima sesión se realizará la obturación con gutapercha en la pieza 1.2.",
    "Se realiza desobturación con gutapercha parcial en la pieza 1.2.",
  ]) assert.ok(!write(body).cards.some((card) => card.lines.some((line) => line.after === "Endodoncia terminada") && !card.review), body);
});

test("no pregunta la cara por líneas de arancel, diagnóstico, examen ni por hallazgos", () => {
  const body = "Examen\nSe observa caries radicular en la pieza 1.5.\n\nPrestaciones (arancel)\n5005024 · Reconstrucción dentinaria con resina compuesta (FDI 3.7)";
  assert.ok(!asksFace(write(body).notices), JSON.stringify(write(body).notices));
});

// Casos de la segunda revisión independiente (frases inventadas).
const states = (body, teeth, extras = {}) => proposeChangesFromEvolution(body, "2026-12-04", { ...chart(teeth), extras }).cards
  .flatMap((card) => card.lines.map((line) => `${card.tooth}:${line.after}${card.review ? ":sin marcar" : ""}`));
const finishedMarked = (body) => states(body).some((state) => /Endodoncia terminada$/.test(state));

test("la gutapercha negada, futura, retirada, parcial, observada o de plan no da la endodoncia por terminada", () => {
  for (const body of [
    "No se logra obturación con gutapercha en la pieza 1.2.",
    "Aún no se obtura con gutapercha la pieza 1.2.",
    "Se realizará obturación con gutapercha en la pieza 1.2.",
    "Falta la obturación con gutapercha en la pieza 1.2.",
    "Se retira la obturación con gutapercha de la pieza 1.2.",
    "Se realiza prueba de cono previa a la obturación con gutapercha en la pieza 1.2.",
    "Se realiza obturación con gutapercha del conducto distal en la pieza 3.6; conductos mesiales pendientes.",
    "Se observa obturación con gutapercha deficiente en la pieza 1.2.",
    "Plan\nSe realiza obturación con gutapercha en la pieza 1.2.",
  ]) assert.ok(!finishedMarked(body), `${body} -> ${states(body)}`);
  for (const body of [
    "Se realiza obturación con gutapercha en la pieza 1.2.",
    "En la pieza 1.2 se realiza irrigación con hipoclorito de sodio y EDTA, seguida de obturación con gutapercha y TotalFill.",
  ]) assert.ok(finishedMarked(body), `${body} -> ${states(body)}`);
});

test("con un conducto sin encontrar o medicación en la pieza, la gutapercha no queda marcada", () => {
  const pending = "Pieza 1.6: el conducto MV2 aún no se encuentra.\nSe realiza obturación con gutapercha en la pieza 1.6.";
  assert.deepEqual(states(pending), ["16:Endodoncia terminada:sin marcar"]);
  assert.ok(!finishedMarked("Se realiza obturación con gutapercha en la pieza 1.2. Se deja medicación intraconducto en la pieza 1.2."));
});

test("el dictado conserva en la nota la frase de la obturación que no se logró", async () => {
  const proposal = await dictate("Se realiza trepanación en la pieza 1.2. No se logra obturación con gutapercha en la pieza 1.2.");
  assert.deepEqual(proposal.odontogram.map((item) => item.status), ["Endodoncia en proceso"]);
  assert.match(proposal.evolution.body, /No se logra obturación con gutapercha/);
});

test("la endodoncia sin etapa no se ofrece a otra pieza, a un plan ni a un relato", () => {
  const tooth38 = states("Se realiza endodoncia en la pieza 1.2 y exodoncia de la pieza 3.8.");
  assert.ok(!tooth38.some((state) => /^38:Endodoncia/.test(state)), `${tooth38}`);
  for (const body of [
    "Si persiste el dolor se realiza endodoncia en la pieza 3.6.",
    "Mañana se inicia endodoncia en la pieza 3.6.",
    "Plan\nSe realiza endodoncia en la pieza 3.6.",
    "Se realizó endodoncia en la pieza 3.6 hace 5 años.",
    "Paciente señala que se realizó endodoncia en la pieza 3.6.",
  ]) assert.ok(!states(body).some((state) => /en proceso/.test(state)), `${body} -> ${states(body)}`);
});

test("sigue preguntando el diagnóstico de una endodoncia sin etapa", async () => {
  const proposal = await dictate("Se realiza endodoncia en la pieza 3.6.");
  assert.ok(proposal.clarifications.some((text) => /diagn[oó]stico de FDI 3\.6/.test(text)));
});

test("pregunta la cara con otras redacciones habituales", () => {
  for (const body of [
    "Se obtura la 3.6 con resina compuesta.",
    "Realizo restauración de resina en la pieza 3.6.",
    "Restauración de resina compuesta en la pieza 2.2.",
    "Se aplicaron sellantes en las piezas 1.1 y 2.1.",
    "Se realiza restauración de resina en la pieza 3.6, se indica control en 6 meses.",
    "Se realiza restauración de resina oclusal en la pieza 4.6 y otra restauración en la 3.6.",
  ]) assert.ok(asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("no pregunta la cara por controles, relatos, planes ni sellados de endodoncia", () => {
  for (const body of [
    "Se realizará restauración de resina en la pieza 3.6.",
    "Se realiza control de la restauración de resina en la pieza 3.6.",
    "Paciente refiere que se realizó una restauración en la pieza 3.6 hace un año.",
    "Se recomienda aplicación de sellantes en la pieza 1.6.",
    "Plan\nAplicación de sellantes en la pieza 1.6.",
    "Se realiza pulpectomía en la pieza 3.6 y se deja obturación provisoria.",
    "Se deja algodón y vidrio ionómero.",
  ]) assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("la endodoncia previa no anula el retratamiento que quedó en proceso hoy", () => {
  const body = "Endodoncia previa en la pieza 1.2. Se realiza retratamiento endodóntico en la pieza 1.2. Se deja medicación intraconducto en la pieza 1.2.";
  assert.deepEqual(states(body, { 12: "Endodoncia terminada" }), ["12:Endodoncia en proceso"]);
});

const G = "Se realiza obturación con gutapercha en la pieza 3.6.";

test("algo pendiente en un conducto deja la terminada sin marcar", async () => {
  for (const rest of [
    "Los conductos mesiales quedan para la próxima sesión.",
    "Queda un conducto por obturar.",
    "Resta obturar el conducto distal.",
    "Quedan por obturar los conductos mesiales.",
    "Falta obturar el distal.",
    "MB2 no localizado.",
    "Sin lograr localizar MV2.",
    "El MV2 queda sin instrumentar.",
    "No se pudo localizar el conducto mesiolingual.",
    "No fue posible permeabilizar el conducto mesial.",
    "Conducto mesial no permeable.",
    "Se deja hidróxido de calcio en el conducto distal.",
    "El distal se obturará en la próxima sesión.",
  ]) {
    const body = `${G} ${rest}`;
    assert.ok(!finishedMarked(body), `${body} -> ${states(body)}`);
    const marked = (await dictate(body)).odontogram.some((item) => item.status === "Endodoncia terminada" && !item.advisory);
    assert.ok(!marked, `dictado: ${body}`);
  }
  assert.ok(finishedMarked("Se realiza obturación de los conductos con gutapercha en la pieza 3.6 sin complicaciones."));
});

test("el sello provisorio de una endodoncia no pregunta la cara, aunque la pieza vaya en otra frase", async () => {
  for (const body of [
    "Se realiza trepanación en la pieza 3.6. Se coloca obturación provisoria.",
    "Pieza 3.6: se realiza conductometría. Se deja obturación provisoria.",
    "Se realiza biopulpectomía en la pieza 3.6. Se coloca obturación provisoria.",
    "Se realiza endodoncia en la pieza 3.6. Se deja obturación provisoria con Cavit.",
    `${G} Se coloca obturación provisoria.`,
  ]) {
    assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
    assert.ok(!asksFace((await dictate(body)).clarifications), `dictado: ${body}`);
  }
});

test("la gutapercha anotada para otra sesión, otro centro o la anamnesis no propone nada", () => {
  for (const body of [
    `Próxima sesión:\n${G}`,
    `Plan próxima sesión:\n${G}`,
    `Siguiente sesión:\n${G}`,
    `Próximos pasos:\n${G}`,
    `Pendiente:\n${G}`,
    `En otra clínica.\n${G}`,
    `Anamnesis: ${G}`,
  ]) assert.deepEqual(states(body), [], body);
});

test("no pide la cara si la nota ya la dijo en la frase anterior", () => {
  for (const body of [
    "Caries oclusal en la pieza 3.6. Se restaura con resina compuesta.",
    "Pieza 3.6, cara oclusal. Se realiza restauración de resina.",
  ]) assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("«se realiza endodoncia» se ofrece sin marcar y no toca una terminada", () => {
  assert.deepEqual(states("Se realiza endodoncia en la pieza 3.6."), ["36:Endodoncia en proceso:sin marcar"]);
  assert.deepEqual(states("Se realiza endodoncia en la pieza 3.6.", { 36: "Endodoncia terminada" }), []);
  assert.deepEqual(states("Se realiza endodoncia en la pieza 3.6. Se deja medicación intraconducto en la pieza 3.6."), ["36:Endodoncia en proceso"]);
  assert.deepEqual(states(`Se realiza endodoncia en la pieza 3.6. ${G}`), ["36:Endodoncia terminada"]);
});

test("no pide la cara por actos que no llevan cara", () => {
  for (const body of [
    "Se realiza obturación retrógrada en la pieza 1.1.",
    "Se realiza ferulización con resina en la pieza 3.1.",
    "Se realiza carilla de resina en la pieza 1.1.",
    "Se realiza cementación con ionómero en la pieza 1.1.",
    "Restauración en buen estado en la pieza 3.6.",
    "Se obtura la 3.6 en O.",
  ]) assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("otras formas de dejar un conducto o una sesión pendiente", () => {
  for (const rest of [
    "Mesiales con medicación.",
    "Se completará el MV2 en otra sesión.",
    "Raíz palatina sin obturar.",
    "Aún queda el mesiolingual.",
    "Conducto mesial obturado solo hasta el tercio medio.",
  ]) assert.ok(!finishedMarked(`${G} ${rest}`), rest);
  for (const header of ["En la próxima sesión:", "Para la próxima sesión:", "Pendientes por hacer:", "Tratamiento pendiente:", "Plan a seguir:"]) {
    assert.deepEqual(states(`${header}\n${G}`), [], header);
  }
});

test("lo hecho hoy se sigue leyendo tras el motivo o bajo «Hoy:»", () => {
  assert.ok(finishedMarked(`Motivo: dolor en la pieza 3.6. ${G}`));
  assert.ok(finishedMarked(`Pendiente:\nControl radiográfico.\nHoy:\n${G}`));
  for (const body of [
    "Motivo de consulta: control. Se realiza restauración de resina en la pieza 2.2.",
    "Se realiza restauración de resina en la pieza 3.6 por filtración.",
    "Se retira banda y se realiza restauración de resina en la pieza 3.6.",
  ]) assert.ok(asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

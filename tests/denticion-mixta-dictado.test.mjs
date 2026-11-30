// Los estados del recambio dentario por el recorrido real del dictado y de la evolución escrita (no solo las funciones sueltas).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planChartWrites, proposeFromTranscript, sanitizeChart, surfacesNotApplied, verifyDictationSave } from "../lib/dictation/proposal.ts";
import { applyAcceptedChanges, proposeChangesFromEvolution } from "../lib/evolution-changes.ts";
import { fitToothOperations, toothDictationOperation } from "../lib/dictation/tooth-mode.ts";
import { chartLacks } from "../lib/audit/note-claims.ts";
import { lesionBlocker } from "../lib/tooth-status.ts";

const TODAY = "2026-11-30";
const dictate = async (transcript, rows) => {
  const chart = sanitizeChart(rows);
  const { proposal } = await proposeFromTranscript({ transcript, chart }, null, () => {}, { today: TODAY });
  return proposal;
};
const of = (proposal, tooth) => proposal.odontogram.filter((item) => item.tooth === tooth);
const asked = (proposal) => [...proposal.clarifications, ...(proposal.policyNotes ?? [])].join("\n");

test("el dictado lee «Sin erupcionar» y «Exfoliado» de la ficha, pero no los propone", () => {
  assert.deepEqual(sanitizeChart([{ tooth: 16, status: "Sin erupcionar" }, { tooth: 75, status: "Exfoliado" }, { tooth: 11, status: "inventado" }]),
    [{ tooth: 16, status: "Sin erupcionar" }, { tooth: 75, status: "Exfoliado" }]);
});

test("una cara o una corona dictada en una pieza que no está en boca queda sin aceptar y con el motivo", async () => {
  for (const [text, tooth, status] of [
    ["Obturación de resina oclusal en la pieza 1.6.", 16, "Sin erupcionar"],
    ["Caries oclusal en la pieza 7.5.", 75, "Exfoliado"],
    ["Corona en la pieza 7.5.", 75, "Exfoliado"],
  ]) {
    const proposal = await dictate(text, [{ tooth, status }]);
    const changes = of(proposal, tooth);
    assert.ok(changes.length, text);
    assert.ok(changes.every((item) => item.advisory && item.coherence === "incoherente"), text);
    assert.ok(changes.every((item) => toothDictationOperation(item) === null), text);
    assert.match(asked(proposal), new RegExp(status.toLowerCase()), text);
  }
});

test("«ausente» sobre una pieza exfoliada o sin erupcionar no entra solo al índice de caries", async () => {
  for (const [text, tooth, status] of [["Pieza 7.5 ausente.", 75, "Exfoliado"], ["Se realiza exodoncia de la pieza 7.5.", 75, "Exfoliado"], ["Pieza 1.7 ausente.", 17, "Sin erupcionar"]]) {
    const [change] = of(await dictate(text, [{ tooth, status }]), tooth);
    assert.equal(change.status, "Ausente", text);
    assert.equal(change.coherence, "incoherente", text);
  }
});

test("la exodoncia de una pieza sin erupcionar sí se propone: es una cirugía posible", async () => {
  const [change] = of(await dictate("Se realiza exodoncia de la pieza 1.7.", [{ tooth: 17, status: "Sin erupcionar" }]), 17);
  assert.equal(change.status, "Ausente");
  assert.equal(change.advisory, undefined);
});

const restored = (tooth, surface = "O") => ({ id: `s${tooth}${surface}`, tooth, kind: "surface", surface, finding: { condition: "restored", depth: null, icdas: null, activity: null }, sourceText: "resina", evidence: "resina" });

test("al guardar, la cara de una pieza fuera de boca se salta y se avisa; las demás se guardan", () => {
  const before = { teeth: { 16: "Sin erupcionar", 75: "Exfoliado" }, surfaces: {} };
  const accepted = [restored(16), restored(26), restored(75)];
  assert.deepEqual(planChartWrites(1, before, before, accepted).map((action) => action.tooth), [26]);
  assert.deepEqual(surfacesNotApplied(before, accepted).map((entry) => entry.tooth), [16, 75]);
  const check = verifyDictationSave({ patientId: 1, before, note: null, accepted, budgets: [] },
    { notes: [], budgets: [], toothStatuses: { 1: { teeth: before.teeth, surfaces: { 26: { O: restored(26).finding } } } } });
  assert.equal(check.ok, false);
  assert.match(check.messages.join("\n"), /FDI 1\.6: no se registró.*Sin erupcionar/);
  assert.ok(!check.messages.some((message) => /no coincide/.test(message)));
});

test("la evolución escrita no ofrece caras en piezas fuera de boca y deja sin marcar el cambio de su estado", () => {
  const surface = proposeChangesFromEvolution("Obturación de resina oclusal en la pieza 1.6.", TODAY, { teeth: { 16: "Sin erupcionar" } });
  assert.equal(surface.cards.length, 0);
  assert.match(surface.notices.join(" "), /1\.6 figura «Sin erupcionar»/);
  for (const [text, tooth, status] of [["Pieza 7.5 ausente.", 75, "Exfoliado"], ["Pieza 1.7 ausente.", 17, "Sin erupcionar"], ["Corona en la pieza 7.5.", 75, "Exfoliado"]]) {
    const result = proposeChangesFromEvolution(text, TODAY, { teeth: { [tooth]: status } });
    assert.equal(result.cards.length, 1, text);
    assert.equal(result.cards[0].review, true, text);
    assert.match(result.cards[0].note, new RegExp(status, "i"), text);
  }
  const normal = proposeChangesFromEvolution("Obturación de resina oclusal en la pieza 3.6.", TODAY, { teeth: {} });
  assert.equal(normal.cards[0].review, false);
  assert.deepEqual(normal.notices, []);
});

test("dictado de una pieza: lo que no cabe se quita con aviso y el diagnóstico se guarda igual", () => {
  const operations = [{ kind: "surface", surface: "O", finding: restored(16).finding }, { kind: "status", status: "Fisura coronaria" }, { kind: "diagnosis", title: "t", detail: "d" }];
  const fitted = fitToothOperations(operations, "Sin erupcionar");
  assert.deepEqual(fitted.operations.map((operation) => operation.kind), ["diagnosis"]);
  assert.equal(fitted.notices.length, 2);
  assert.deepEqual(fitToothOperations(operations, "Sin hallazgos").operations, operations);
  // Si el mismo guardado saca la pieza de boca, sus caras tampoco van.
  assert.deepEqual(fitToothOperations([{ kind: "status", status: "Ausente" }, operations[0]], undefined).operations.map((operation) => operation.kind), ["status"]);
});

test("una lesión que la pieza no admite se rechaza con el motivo en la ficha y por MCP", () => {
  for (const status of ["Ausente", "Sin erupcionar", "Exfoliado", "Implante", "Indicación de exodoncia"]) assert.equal(lesionBlocker(status), status);
  for (const status of [undefined, "Sin hallazgos", "Corona", "Fisura coronaria"]) assert.equal(lesionBlocker(status), null);
  for (const path of ["../app/api/clinical/route.ts", "../app/mcp-tooth-status.ts"]) assert.match(readFileSync(new URL(path, import.meta.url), "utf8"), /if \(blocker\) return/);
});

test("una extracción escrita solo queda reflejada con «Ausente»", () => {
  const claim = { tooth: 75, estado: "ausente" };
  assert.equal(chartLacks({ teeth: { 75: "Ausente" }, surfaces: {} }, claim), false);
  for (const status of ["Exfoliado", "Sin erupcionar"]) assert.equal(chartLacks({ teeth: { 75: status }, surfaces: {} }, claim), true);
});

test("«Aceptar y guardar» escribe el odontograma aunque el servidor no devuelva uno, y un rechazo no corta lo demás", async () => {
  const chart = { teeth: { 16: "Sin erupcionar" }, surfaces: {} };
  const accepted = [restored(16), restored(26), restored(36)];
  const saved = [];
  const result = await applyAcceptedChanges({
    patientId: 1, noteId: 9, shown: chart, chart, accepted,
    save: async (action) => { if (action.tooth === 26) throw new Error("rechazado"); saved.push(action); return { odontogram: { ...chart, marca: action.tooth } }; },
  });
  assert.deepEqual(saved.map((action) => [action.action, action.tooth, action.sourceEvolutionId]), [["setToothSurface", 36, 9]]);
  assert.equal(result.chart.marca, 36);
  assert.equal(result.pending.length, 2);
  assert.match(result.pending.join(" "), /1\.6.*2\.6.*rechazado/);
  assert.deepEqual(result.applied, [16, 36]);
});

const empty = { teeth: {}, surfaces: {}, crowns: {}, extras: {} };
const written = (body, chart = empty) => proposeChangesFromEvolution(body, TODAY, { ...empty, ...chart });
const brief = (items) => items.map((item) => `${item.tooth} ${item.status ?? `${item.surface}:${item.finding?.condition}`}`);

test("lo negado, rechazado, suspendido o pendiente no cambia el odontograma, escrito ni dictado", async () => {
  for (const text of [
    "No se realiza exodoncia de la pieza 3.5.",
    "No se realizó la extracción de la pieza 3.5.",
    "No se hace la exodoncia de la pieza 3.5, paciente reagenda.",
    "No fue posible realizar la exodoncia de la pieza 3.5.",
    "Se suspende exodoncia de la pieza 3.5 por hipertensión.",
    "Exodoncia de la pieza 3.5, se suspende por hipertensión.",
    "Exodoncia de la pieza 3.5 pendiente.",
    "Se difiere exodoncia de la pieza 3.5.",
    "Paciente rechaza exodoncia de la pieza 3.5.",
    "Paciente no acepta la exodoncia de la pieza 3.5.",
    "No se indica exodoncia de la pieza 3.5.",
    "Sin indicación de exodoncia en la pieza 3.5.",
    "No se realiza obturación oclusal en la pieza 2.5.",
    "Pendiente obturación oclusal en la pieza 2.5.",
    "No se cementa la corona en la pieza 3.6.",
    "Se retira la corona de la pieza 3.6.",
    "No presenta corona en la pieza 2.5.",
    // El punto de la numeración FDI no corta la frase: el remate después de la pieza también cuenta.
    "La exodoncia de la pieza 3.5 no se realizó.",
    "Exodoncia pieza 3.5 postergada.",
    "Paciente se niega a la exodoncia de la pieza 3.5.",
    "Implante en pieza 3.5 suspendido.",
    "Cementación de corona en la pieza 3.6 pendiente.",
    "Obturación oclusal pieza 2.5 pendiente.",
  ]) {
    assert.deepEqual(brief(written(text).items), [], `escrita: ${text}`);
    assert.deepEqual(brief((await dictate(text, [])).odontogram.filter((item) => !item.advisory)), [], `dictado: ${text}`);
  }
});

test("lo que sí se hizo se sigue proponiendo, aunque otra frase quede pendiente", () => {
  for (const [text, expected] of [
    ["Se realiza exodoncia de la pieza 3.5.", ["35 Ausente"]],
    ["Se realiza exodoncia de la pieza 3.5, queda pendiente retiro de sutura.", ["35 Ausente"]],
    ["Se realiza exodoncia de la pieza 3.5 sin complicaciones, no requiere sutura.", ["35 Ausente"]],
    ["Se realiza exodoncia de la pieza 3.5. Exodoncia de la pieza 4.5 pendiente.", ["35 Ausente"]],
    ["Se indica exodoncia de la pieza 3.5, paciente pendiente de pase médico.", ["35 Indicación de exodoncia"]],
    ["Obturación de resina oclusal en la pieza 2.5, pendiente pulido.", ["25 O:restored"]],
    ["Se realiza exodoncia de la pieza 3.5 no se realiza radiografía.", ["35 Ausente"]],
  ]) assert.deepEqual(brief(written(text).items), expected, text);
});

test("la evolución escrita no quita en silencio un implante, una corona ni un registro de cara", () => {
  const crowned = { teeth: { 36: "Implante" }, crowns: { 36: { material: "Zirconio", foundation: "implant" } } };
  assert.deepEqual(written("Corona en la pieza 3.6.", crowned).items, []);
  for (const text of ["Se realiza exodoncia de la pieza 3.6.", "Pieza 3.6 ausente."]) {
    const [card] = written(text, crowned).cards;
    assert.equal(card.review, true, text);
    assert.match(card.note, /corona registrada \(zirconio\)/, text);
  }
  const [natural] = written("Se realiza exodoncia de la pieza 4.6.", { teeth: { 46: "Corona" }, crowns: { 46: { material: "Disilicato", foundation: "tooth" } }, surfaces: { 46: { O: restored(46).finding } } }).cards;
  assert.equal(natural.review, true);
  assert.match(natural.note, /caras registradas.*corona registrada/);
  const [sound] = written("Pieza 2.5 sin caries oclusal.", { surfaces: { 25: { O: restored(25).finding } } }).cards;
  assert.equal(sound.review, true);
  const [fresh] = written("Se realiza exodoncia de la pieza 3.5.").cards;
  assert.equal(fresh.review, false);
});

test("la evolución escrita no ofrece lo que el servidor rechaza", () => {
  const broken = written("Fisura coronaria en la pieza 1.1.", { teeth: { 11: "Indicación de exodoncia" } });
  assert.deepEqual(broken.items, []);
  assert.match(broken.notices.join(" "), /Indicación de exodoncia.*Fisura coronaria/);
  const implant = written("Obturación de resina oclusal en la pieza 3.6.", { teeth: { 36: "Implante" } });
  assert.deepEqual(implant.items, []);
  assert.match(implant.notices.join(" "), /no se le registran caras/);
  assert.ok(!written("Caries oclusal en la pieza 1.7. Fisura coronaria en la pieza 1.7.", { teeth: { 17: "Sin erupcionar" } }).items.length);
});

test("caras en una pieza sin erupcionar e implante en una exfoliada piden confirmación", async () => {
  const unerupted = await dictate("Se indica exodoncia de la pieza 1.7. Caries oclusal en la pieza 1.7.", [{ tooth: 17, status: "Sin erupcionar" }]);
  assert.ok(of(unerupted, 17).filter((item) => item.kind === "surface").every((item) => item.advisory));
  const exfoliated = await dictate("Se instala implante en la pieza 7.5.", [{ tooth: 75, status: "Exfoliado" }]);
  assert.ok(of(exfoliated, 75).length);
  assert.ok(of(exfoliated, 75).every((item) => item.advisory));
});

test("una pieza que cambió mientras se revisaba no se pisa", async () => {
  const saved = [];
  const result = await applyAcceptedChanges({
    patientId: 1, noteId: 9, accepted: [restored(26), restored(36)],
    shown: { teeth: {}, surfaces: {} },
    chart: { teeth: { 26: "Implante" }, surfaces: {}, crowns: {} },
    save: async (action) => { saved.push(action.tooth); return {}; },
  });
  assert.deepEqual(saved, [36]);
  assert.deepEqual(result.applied, [36]);
  assert.match(result.pending.join(" "), /2\.6.*cambió/);
});

test("los fallos del odontograma y el aviso del servidor no se pierden", () => {
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(dictation, /datos opcionales no se completaron\.", \.\.\.chartFailures, errorMessage/);
  assert.match(dictation, /setFormError\(\[\.\.\.chartFailures, errorMessage\]/);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /\[appliedMessage,data\.chart\?\.warning\]/);
  assert.match(page, /shown:shownChart/);
});

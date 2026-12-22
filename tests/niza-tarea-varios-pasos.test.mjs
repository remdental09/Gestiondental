import assert from "node:assert/strict";
import test from "node:test";
import { answeredBy, facesFrom, facesInOrder, isCommitLabel, needsOf, nextTaskStep, numberingInOrder, numberingOf, pickPreset, presetOf, saidOption, teethFrom, teethInOrder } from "../lib/niza-task-plan.ts";
import { EVOLVE_PRESETS } from "../lib/tooth-evolve.ts";
import { liveUiFunctions, liveUiNames } from "../lib/live-ui.ts";
import { inEngine } from "../lib/niza-engines.ts";

const view = (over = {}) => ({ chart: true, chartTab: true, tooth: 25, canEvolve: true, form: null, review: null, other: "", ...over });
const form = (preset, over = {}) => ({ tooth: 25, preset, faces: [], values: {}, date: "2026-12-22", note: "", problem: "", ...over });
const goal = (over = {}) => ({ preset: null, tooth: null, faces: null, texts: [], date: null, note: null, ...over });
const next = (v, g, answered = [], asked = "", approved = false) => nextTaskStep(v, g, new Set(answered), asked, approved);
const id = text => pickPreset(text).match?.id;

test("«Agrega una resina compuesta»: un paso a la vez y solo pregunta las caras", () => {
  const g = goal({ preset: presetOf("resina") });
  assert.deepEqual(next(view({ chart: false }), g), { do: "open_chart" });
  assert.equal(next(view({ tooth: null }), g).question, "¿En qué pieza?");
  assert.deepEqual(next(view(), g), { do: "open_form" });
  assert.deepEqual(next(view({ form: form("ionomero") }), g), { do: "pick_preset", preset: "resina" });
  assert.deepEqual(next(view({ form: form("resina") }), g), { do: "ask", key: "caras", question: "¿En qué caras?" });
  assert.deepEqual(next(view({ form: form("resina") }), goal({ faces: ["O"] })), { do: "faces", faces: ["O"] });
  assert.deepEqual(next(view({ form: form("resina", { faces: ["O"] }) }), goal({ faces: ["O"] })), { do: "review" });
});

test("guardar exige el «sí» sobre exactamente lo que se leyó", () => {
  const v = view({ form: form("resina", { faces: ["O"] }), review: { text: "Ana | 2.5 oclusal" } }), g = goal({ faces: ["O"] });
  assert.deepEqual(next(v, g, [], "Ana | 2.5 oclusal", true), { do: "confirm" });
  assert.deepEqual(next(v, g, [], "Ana | 2.5 mesial", true), { do: "back" });
  assert.deepEqual(next(v, g, [], "Ana | 2.5 oclusal", false), { do: "back" });
  assert.deepEqual(next(v, g, [], "", true), { do: "back" });
});

test("lo que viene puesto de fábrica no se da por dicho", () => {
  const corona = presetOf("corona_pfu"), values = { "Material de la corona": "Zirconio" };
  assert.equal(next(view({ form: form("corona_pfu", { values }) }), goal({ preset: corona })).key, "material");
  assert.deepEqual(next(view({ form: form("corona_pfu", { values }) }), goal({ preset: corona, texts: ["circonio"] })), { do: "review" });
  assert.deepEqual(next(view({ form: form("corona_pfu", { values }) }), goal({ preset: corona }), ["material"]), { do: "review" });
  assert.equal(next(view({ form: form("sellante", { faces: ["O"] }) }), goal()).key, "caras");
  const overlay = { Tipo: "Overlay", Material: "Disilicato" };
  assert.deepEqual(next(view({ form: form("overlay", { faces: ["O", "D"], values: overlay }) }), goal({ texts: ["overlay de disilicato"] })), { do: "faces", faces: [] });
  assert.equal(next(view({ form: form("overlay", { values: overlay }) }), goal()).key, "tipo,material");
});

test("caras con caries registrada quedan propuestas; otra ventana o sin ficha detiene la tarea", () => {
  assert.deepEqual(next(view({ form: form("resina", { faces: ["D"] }) }), goal()), { do: "review" });
  assert.equal(next(view({ other: "Anamnesis" }), goal({ preset: presetOf("resina") })).do, "stop");
  assert.equal(next(view({ chart: false, chartTab: false }), goal({ preset: presetOf("resina") })).do, "stop");
  assert.deepEqual(next(view({ form: form("resina") }), goal({ preset: presetOf("resina"), tooth: 14 })), { do: "pick_tooth", tooth: 14 });
});

test("reconoce la prestación por como se dice", () => {
  for (const [said, expected] of [["una resina compuesta", "resina"], ["resina mesio oclusal", "resina"], ["corona de zirconio", "corona_pfu"], ["corona de resina compuesta", "corona_pfu"],
    ["corona provisoria", "corona_prov"], ["obturación de amalgama", "amalgama"], ["tapadura de resina", "resina"], ["exodoncia", "extraccion"], ["carilla de resina", "carilla"],
    ["endodoncia terminada", "endo_terminada"], ["sellante", "sellante"], ["pulpectomía", "pulpectomia"], ["overlay de disilicato", "overlay"], ["destartraje subgingival", "destartraje_sub"]]) assert.equal(id(said), expected, said);
  assert.deepEqual(pickPreset("endodoncia").options.map(item => item.id), ["endo_proceso", "endo_terminada"]);
  assert.ok(pickPreset("una obturación").options.length > 1);
  assert.deepEqual(pickPreset("xilófono"), {});
  for (const preset of EVOLVE_PRESETS) assert.equal(pickPreset(preset.label).match?.label, preset.label, preset.label);
});

test("caras y piezas dichas; lo dudoso no se adivina", () => {
  assert.deepEqual(facesFrom("mesial y oclusal"), ["M", "O"]);
  assert.deepEqual(facesFrom("MOD"), ["M", "O", "D"]);
  assert.deepEqual(facesFrom("ocluso distal"), ["O", "D"]);
  assert.deepEqual(facesFrom("palatina o lingual"), ["P"]);
  assert.equal(facesFrom("mesial o distal"), null);
  assert.equal(facesFrom("la de siempre"), null);
  assert.deepEqual(facesInOrder("resina mesio oclusal"), ["M", "O"]);
  assert.equal(facesInOrder("una resina compuesta"), null);
  assert.deepEqual(teethFrom("2.5"), [25]);
  assert.deepEqual(teethFrom("dos punto cinco".replace("dos", "2").replace("cinco", "5")), [25]);
  assert.deepEqual(teethFrom("2.5 y 2.6"), [25, 26]);
  assert.deepEqual(teethInOrder("resina en la 1.4"), [14]);
  assert.deepEqual(teethInOrder("tres resinas"), []);
});

test("la numeración nombrada manda: FDI no se lee como chilena y la Universal se pregunta", () => {
  assert.deepEqual(teethFrom("12"), [24]);
  for (const said of ["FDI 12", "12 FDI", "pieza 12 en FDI", "F.D.I. 12", "fdi 1.2"]) assert.deepEqual(teethFrom(said), [12], said);
  assert.deepEqual(teethFrom("12", "fdi"), [12]);
  assert.deepEqual(teethFrom("chilena 12"), [24]);
  assert.deepEqual(teethFrom("chilena 36"), []);
  for (const said of ["Universal 19", "19 universal", "la 19 americana", "19 EE. UU.", "FDI 12 chilena 5"]) { assert.equal(numberingOf(said), "unclear", said); assert.deepEqual(teethFrom(said), [], said); }
  for (const said of ["resina en la pieza FDI 12", "resina en la FDI 12", "resina en la pieza 12 en numeración FDI", "resina en la 12 FDI"]) { assert.deepEqual(teethInOrder(said), [12], said); assert.equal(id(said), "resina", said); }
  assert.deepEqual(teethInOrder("resina en la pieza 12"), [24]);
  assert.equal(numberingInOrder("resina en la universal 19"), "unclear");
  assert.equal(numberingInOrder("resina con adhesivo universal en la 1.4"), null);
});

test("materiales: «cerámica» no se toma por «metal cerámica»", () => {
  const [crown] = needsOf(presetOf("corona_pfu"));
  assert.equal(saidOption(crown, ["cerámica"]), null);
  assert.equal(saidOption(crown, ["metal cerámica"]), "Metal cerámica");
  assert.equal(saidOption(crown, ["zirconia"]), "Zirconio");
  const [filling] = needsOf(presetOf("reparacion_obturacion"));
  assert.equal(saidOption(filling, ["ionómero"]), "Vidrio ionómero");
  assert.equal(saidOption(needsOf(presetOf("puente"))[0], ["pilar", "un puente"]), "Pilar de puente");
  assert.deepEqual(answeredBy(presetOf("corona_pfu"), goal({ texts: ["zirconio"] })), ["material"]);
});

test("las opciones son las que muestra la ventana", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../components/tooth-evolve.tsx", import.meta.url), "utf8");
  for (const preset of EVOLVE_PRESETS) for (const item of needsOf(preset)) assert.ok(source.includes(">" + item.label + "\n"), item.label);
  assert.ok(readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8").includes('data-testid="clinical-review"'));
});

test("guardar y enviar esperan autorización; la función está en todos los motores", () => {
  for (const label of ["Guardar", "Confirmar y registrar", "Enviar correo", "Emitir"]) assert.ok(isCommitLabel(label), label);
  for (const label of ["Agenda", "Editar datos", "Odontograma"]) assert.ok(!isCommitLabel(label) , label);
  assert.ok(liveUiNames.has("complete_task") && liveUiFunctions.some(item => item.name === "complete_task"));
  for (const engine of ["directo", "clinico", "gestion"]) assert.ok(inEngine("complete_task", engine));
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clinicalAlerts } from "../lib/clinical-alerts.ts";
import { emptyAnamnesis, hasAnamnesis, mergeAnamnesis, normalizeAnamnesis, withFollowUp } from "../lib/anamnesis.ts";
import { fichaMarkdown } from "../lib/backup-markdown.ts";

// Casos inventados: ningún dato de pacientes.
const TODAY = "2026-12-05";
const run = (data, context = {}) => clinicalAlerts({ ...emptyAnamnesis(), ...data }, { today: TODAY, ...context });
const find = (result, id) => result.alerts.find(a => a.id === id);
const ids = result => result.alerts.map(a => a.id);
const answer = (data, id, v, on = TODAY, context = {}) => {
  const question = run(data, context).alerts.map(a => a.question).find(q => q?.id === id);
  assert.ok(question, `se esperaba la pregunta ${id}`);
  return withFollowUp({ ...emptyAnamnesis(), ...data }, id, v, question.basis, on);
};
const text = alert => `${alert.title} ${alert.because} ${alert.actions.join(" ")}`;

test("anticoagulante directo por marca: conducta según riesgo de sangrado y hora de la toma", () => {
  const data = { medications: "Xarelto 20 mg una vez al día", anticoagulants: "si" };
  const first = find(run(data), "doac-rivaroxaban");
  assert.equal(first.level, "rojo");
  assert.match(text(first), /no suspender/);
  assert.match(text(first), /si es en la noche, no cambia/);
  assert.equal(first.question.id, "hora-rivaroxaban");
  const night = clinicalAlerts(answer(data, "hora-rivaroxaban", "noche"), { today: TODAY });
  assert.match(text(find(night, "doac-rivaroxaban")), /no cambiar la toma de la noche/);
  assert.equal(night.answered[0].answer, "En la noche");
  assert.match(text(find(run({ medications: "Eliquis 5 mg" }), "doac-apixaban")), /omitir la dosis de la mañana/);
});

test("antivitamina K, heparina, aspirina y antiagregantes potentes", () => {
  assert.match(text(find(run({ medications: "Neosintrom" }), "avk")), /INR de 4 o más/);
  assert.equal(find(run({ medications: "Clexane 40 mg" }), "hbpm").level, "ambar");
  assert.equal(find(run({ medications: "Cardioaspirina 100 mg" }), "aspirina").level, "ambar");
  const dual = run({ medications: "Aspirina 100 mg, clopidogrel 75 mg", anticoagulants: "si" });
  assert.equal(find(dual, "antiagregante").level, "rojo");
  assert.equal(find(dual, "aspirina"), undefined);
  assert.doesNotMatch(find(dual, "analgesia").because, /anticoagulante/);
  assert.equal(find(run({ anticoagulants: "si" }), "anticoagulante-sin-nombre").level, "rojo");
});

test("AINE: una sola línea con todos los motivos; roja o ámbar según la interacción", () => {
  const red = run({ medications: "Sertralina 50 mg. Valsartán 160 mg", anticoagulants: "si" });
  assert.equal(red.alerts.filter(a => a.id === "analgesia").length, 1);
  assert.equal(find(red, "analgesia").level, "rojo");
  assert.match(find(red, "analgesia").because, /anticoagulante.*sertralina.*valsartán/);
  assert.equal(find(run({ medications: "Losartán" }), "analgesia").level, "ambar");
  assert.equal(find(run({ pregnancy: "embarazada" }), "analgesia").level, "rojo");
  assert.equal(find(run({ conditions: ["renal"] }), "analgesia").level, "rojo");
  assert.equal(find(run({ allergies: "Ibuprofeno" }), "analgesia").level, "rojo");
  const asthma = { conditions: ["asma"] };
  assert.equal(find(run(asthma), "analgesia").question.id, "asma-aine");
  assert.equal(find(clinicalAlerts(answer(asthma, "asma-aine", "no-tolera"), { today: TODAY }), "analgesia").level, "rojo");
  assert.equal(find(clinicalAlerts(answer(asthma, "asma-aine", "tolera"), { today: TODAY }), "analgesia"), undefined);
});

test("antibióticos, epinefrina y alergia a penicilina", () => {
  const statin = find(run({ medications: "Atorvastatina 20 mg" }), "antimicrobianos");
  assert.match(text(statin), /claritromicina/);
  assert.match(text(statin), /azólicos/);
  assert.doesNotMatch(text(statin), /metronidazol/);
  assert.match(text(find(run({ medications: "Warfarina" }), "antimicrobianos")), /metronidazol/);
  for (const drug of ["Propranolol", "Amitriptilina", "Venlafaxina"]) assert.match(find(run({ medications: drug }), "epinefrina").title, /2 tubos/, drug);
  assert.equal(find(run({ medications: "Atenolol" }), "epinefrina"), undefined);
  assert.equal(find(run({ observations: "Consume cocaína los fines de semana" }), "cocaina").level, "rojo");
  assert.equal(find(run({ allergies: "Penicilina" }), "alergia-penicilina").level, "rojo");
  assert.equal(find(run({}, { allergies: "Amoxicilina" }), "alergia-penicilina").level, "rojo");
  assert.equal(find(run({ allergies: "Niega alergia a penicilina" }), "alergia-penicilina"), undefined);
});

test("infarto y stent: pregunta la fecha, vence solo con el tiempo y distingue el tipo", () => {
  const stent = { otherConditions: "Stent coronario" };
  assert.equal(find(run(stent), "coronario").level, "ambar");
  const recent = answer(stent, "coronario-fecha", "menos-6-semanas");
  assert.equal(find(clinicalAlerts(recent, { today: TODAY }), "coronario").level, "rojo");
  assert.equal(find(clinicalAlerts(recent, { today: "2027-07-01" }), "coronario"), undefined);
  const middle = answer(stent, "coronario-fecha", "6-semanas-6-meses");
  const asked = clinicalAlerts(middle, { today: TODAY });
  assert.equal(find(asked, "coronario").question.id, "stent-tipo");
  const q = find(asked, "coronario").question;
  assert.equal(find(clinicalAlerts(withFollowUp(middle, "stent-tipo", "metalico", q.basis, TODAY), { today: TODAY }), "coronario"), undefined);
  assert.equal(find(clinicalAlerts(withFollowUp(middle, "stent-tipo", "farmacoactivo", q.basis, TODAY), { today: TODAY }), "coronario").level, "rojo");
  // Un registro nuevo invalida la respuesta anterior: se vuelve a preguntar.
  const old = answer(stent, "coronario-fecha", "mas-6-meses");
  assert.equal(find(clinicalAlerts(old, { today: TODAY }), "coronario"), undefined);
  assert.equal(find(clinicalAlerts({ ...old, otherConditions: "Stent coronario. Nuevo stent en 2026" }, { today: TODAY }), "coronario").question.id, "coronario-fecha");
  assert.equal(find(run({ surgeries: "Stent ureteral" }), "coronario"), undefined);
});

test("endocarditis: solo máximo riesgo lleva profilaxis", () => {
  assert.equal(find(run({ otherConditions: "Endocarditis en 2018" }), "endocarditis").level, "rojo");
  const heart = { conditions: ["cardiopatia"] };
  assert.equal(find(run(heart), "endocarditis").level, "ambar");
  assert.equal(find(clinicalAlerts(answer(heart, "cardiopatia-cual", "protesis"), { today: TODAY }), "endocarditis").level, "rojo");
  const none = clinicalAlerts(answer(heart, "cardiopatia-cual", "ninguna"), { today: TODAY });
  assert.equal(find(none, "endocarditis"), undefined);
  assert.deepEqual(none.others, ["Enfermedad cardíaca"]);
});

test("antirresortivos y radioterapia", () => {
  assert.equal(find(run({ medications: "Xgeva mensual" }), "antirresortivo").level, "rojo");
  const oral = { medications: "Alendronato 70 mg semanal" };
  assert.equal(find(run(oral), "antirresortivo").level, "ambar");
  assert.match(text(find(clinicalAlerts(answer(oral, "antirresortivo-motivo", "osteoporosis"), { today: TODAY }), "antirresortivo")), /no está contraindicada/);
  assert.match(text(find(clinicalAlerts(answer(oral, "antirresortivo-motivo", "cancer"), { today: TODAY }), "antirresortivo")), /Implantes contraindicados/);
  assert.ok(find(run({ observations: "Dejó el alendronato hace 2 años" }), "antirresortivo"), "lo suspendido sigue importando");
  const cancer = { conditions: ["cancer"] };
  assert.deepEqual(ids(run(cancer)).sort(), ["antirresortivo", "radioterapia"]);
  const noRadio = clinicalAlerts(answer(cancer, "radioterapia-zona", "no"), { today: TODAY });
  assert.equal(find(noRadio, "radioterapia"), undefined);
  assert.equal(find(clinicalAlerts(answer(cancer, "radioterapia-zona", "si"), { today: TODAY }), "radioterapia").level, "rojo");
});

test("otras patologías: hipertensión, suprarrenal, diabetes, GLP-1, prótesis articular, duplicidad", () => {
  assert.match(text(find(run({ conditions: ["hipertension"] }), "hipertension")), /160\/100/);
  assert.equal(find(run({ otherConditions: "Insuficiencia suprarrenal" }), "suprarrenal").level, "rojo");
  assert.ok(find(run({ conditions: ["diabetes"] }), "diabetes"));
  assert.ok(find(run({ medications: "Ozempic" }), "glp1"));
  assert.ok(find(run({ surgeries: "Prótesis de cadera" }), "protesis-articular"));
  assert.ok(find(run({ medications: "Janumet 1000 mg. Metformina 500 mg" }), "duplicado-metformina"));
  assert.equal(find(run({ medications: "Janumet cada 12 horas" }), "duplicado-metformina"), undefined);
});

test("lo negado, lo familiar y las alergias no se convierten en antecedentes", () => {
  for (const data of [
    { otherConditions: "Niega hipertensión, diabetes y cáncer" },
    { medications: "No toma warfarina ni aspirina" },
    { medications: "Niega medicamentos" },
    { observations: "Madre diabética. Padre con infarto" },
    { observations: "Antecedentes familiares: diabetes, cáncer" },
    { observations: "Sin stent ni infarto" },
    { medications: "Suspendió la warfarina" },
  ]) assert.deepEqual(ids(run(data)), [], JSON.stringify(data));
  // Pero una negación anterior no tapa lo que sí toma.
  assert.ok(find(run({ observations: "No fuma, toma Xarelto" }), "doac-rivaroxaban"));
  assert.ok(find(run({ observations: "Vive con su padre, toma warfarina" }), "avk"));
  assert.ok(find(run({ observations: "Niega alergias pero usa clopidogrel" }), "antiagregante"));
  for (const [phrase, id] of [
    ["No sabe la dosis de warfarina", "avk"], ["Toma warfarina sin controles", "avk"], ["Dejó de fumar y toma warfarina", "avk"],
    ["Sin antecedentes salvo hipertensión", "hipertension"], ["Sin otras enfermedades además de diabetes", "diabetes"],
    ["Niega alergias, usa losartán", "analgesia"], ["No presenta alergias y usa Xarelto", "doac-rivaroxaban"],
    ["Tuvo cáncer de mama", "antirresortivo"],
  ]) assert.ok(find(run({ observations: phrase }), id), phrase);
  assert.deepEqual(ids(run({ observations: "Su mamá tiene diabetes" })), []);
});

test("fichas antiguas: se leen los antecedentes de la ficha; sin datos no hay alertas", () => {
  assert.ok(find(run({}, { history: "Usa acenocumarol" }), "avk"));
  assert.deepEqual(run({}, { history: "Sin registrar", allergies: "Sin registrar" }), { alerts: [], answered: [], others: [] });
});

test("lo rojo va primero y cada conducta clínica cita su fuente", () => {
  const result = run({ medications: "Rivaroxabán, losartán, semaglutida", conditions: ["diabetes", "hipertension", "cancer", "cardiopatia"] });
  const levels = result.alerts.map(a => a.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => (a === b ? 0 : a === "rojo" ? -1 : 1)));
  for (const alert of result.alerts) {
    assert.ok(alert.sources.length > 0, alert.id);
    for (const source of alert.sources) assert.match(source.url, /^https:\/\//);
  }
});

test("respuestas de un toque: se guardan, sobreviven al dictado, no cuentan como anamnesis y quedan en el respaldo", () => {
  const answered = withFollowUp(emptyAnamnesis(), "radioterapia-zona", "no", "", TODAY);
  assert.equal(hasAnamnesis(answered), false);
  assert.deepEqual(normalizeAnamnesis(answered).followUps, { "radioterapia-zona": { v: "no", on: TODAY, basis: "" } });
  assert.ok(mergeAnamnesis(answered, { ...emptyAnamnesis(), allergies: "Látex" }).followUps);
  assert.deepEqual(withFollowUp(answered, "radioterapia-zona", "", "", TODAY).followUps, {});
  assert.equal("followUps" in normalizeAnamnesis({ followUps: { "x y": { v: "a", on: "ayer" } } }), false);
  const record = anamnesis => ({ patient: { id: 1, name: "Paciente de prueba" }, anamnesis, evolutions: [], budgets: [], appointments: [], periodontalExams: [], odontogram: {}, imageMetadata: [] });
  assert.match(fichaMarkdown(record(answered)), /Radioterapia en cabeza o cuello: No/);
  assert.doesNotMatch(fichaMarkdown(record(emptyAnamnesis())), /alertas clínicas/);
});

test("la ventana «Anamnesis» muestra las alertas y la API guarda una respuesta sin pisar lo demás", () => {
  const dialog = readFileSync(new URL("../components/anamnesis-dialog.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../app/api/anamnesis/route.ts", import.meta.url), "utf8");
  assert.equal(dialog.match(/<ClinicalGuidance /g).length, 3, "hover, pantalla táctil y formulario");
  assert.match(dialog, /method: "PATCH"/);
  const patch = api.slice(api.indexOf("export async function PATCH"), api.indexOf("export async function POST"));
  assert.match(patch, /ownedPatient\(user\.userId/);
  assert.match(patch, /origin/);
  assert.match(patch, /loadAnamnesis\(user\.userId, patientId, true\)/);
});

/* ── Frases de la segunda revisión (inventadas) ── */
const alerted = (field, phrase, id) => assert.ok(find(run({ [field]: phrase }), id), `${phrase} → ${id}`);
const silent = (field, phrase) => assert.deepEqual(ids(run({ [field]: phrase })), [], phrase);

test("una alergia, un «no», una suspensión o un familiar no tapan lo que el paciente sí tiene o toma", () => {
  for (const [phrase, id] of [
    ["Alergia a penicilina, hipertenso en tratamiento con losartán", "hipertension"],
    ["Alérgico a AINE, en tratamiento con warfarina", "avk"], ["Alergia al látex y diabetes", "diabetes"],
    ["No fuma y es diabético", "diabetes"], ["No fuma usa warfarina", "avk"], ["No fuma ni bebe toma aspirina", "aspirina"],
    ["No controla su diabetes", "diabetes"], ["No ha suspendido el clopidogrel", "antiagregante"], ["Paciente no vidente usa warfarina", "avk"],
    ["Suspendió la warfarina y ahora toma Xarelto", "doac-rivaroxaban"], ["Cambió warfarina por Xarelto porque ya no controlaba INR", "doac-rivaroxaban"],
    ["Hipertenso ya no toma remedios", "hipertension"], ["El médico le dejó el Xarelto", "doac-rivaroxaban"], ["Nunca ha suspendido el Xarelto", "doac-rivaroxaban"],
    ["Toma warfarina igual que su mamá", "avk"], ["Vive con su hermana usa Xarelto", "doac-rivaroxaban"], ["Trasplante de células madre por mieloma", "antirresortivo"],
    ["La madre refiere que usa insulina", "diabetes"], ["Niega alergias, hipertenso", "hipertension"],
  ]) alerted("observations", phrase, id);
  assert.equal(find(run({ observations: "Cambió warfarina por Xarelto porque ya no controlaba INR" }), "avk"), undefined);
});

test("alergias: lo negado se respeta y las excepciones se leen", () => {
  for (const phrase of ["Niega alergia al látex, alérgica a penicilina", "No alergias salvo penicilina", "Niega alergias, excepto penicilina",
    "Betalactámicos", "PNC", "Augmentin", "Clavinex", "Amoval"]) alerted("allergies", phrase, "alergia-penicilina");
  for (const phrase of ["No tolera ibuprofeno", "AAS", "Meloxicam", "Nimesulida"]) alerted("allergies", phrase, "analgesia");
  for (const phrase of ["Alergia a penicilina", "Alérgica a la penicilina"]) alerted("observations", phrase, "alergia-penicilina");
  for (const phrase of ["Látex, niega penicilina", "Madre alérgica a penicilina", "¿Penicilina? No", "Alergia a penicilina descartada"]) silent("allergies", phrase);
});

test("lo negado, preguntado o familiar no se vuelve antecedente", () => {
  for (const phrase of ["¿Toma warfarina? No, nunca", "¿Diabetes? No", "Diabetes: no", "Warfarina: no", "Diabetes (-)",
    "Paciente niega diabetes, hipertensión y cáncer", "No presenta hipertensión, diabetes ni asma", "No toma warfarina, aspirina ni clopidogrel",
    "Cáncer descartado", "Se descartó infarto", "Preguntó si la aspirina le hace mal",
    "Madre diabética, hipertensa y con cáncer", "Padre con diabetes, infarto, stent", "Hijo diabético", "Esposo con infarto", "La mamá es diabética",
    "Antecedentes mórbidos familiares: hipertensión, diabetes", "AF: diabetes", "Resistencia a la insulina", "Hipertensión ocular"]) silent("observations", phrase);
});

test("abreviaturas y marcas habituales", () => {
  for (const [phrase, id] of [
    ["HTA", "hipertension"], ["DM2", "diabetes"], ["DM II insulinorequiriente", "diabetes"], ["IAM 2026", "coronario"], ["TACO", "anticoagulante-sin-nombre"],
    ["ERC en diálisis", "analgesia"], ["Aspirinetas", "aspirina"], ["Zoledrónico anual", "antirresortivo"], ["Lovastatina", "antimicrobianos"],
    ["Nitrendipino", "antimicrobianos"], ["Prótesis mitral", "endocarditis"], ["Prótesis aórtica mecánica", "endocarditis"], ["Válvula aórtica mecánica", "endocarditis"],
    ["Piroxicam", "analgesia"], ["Nimesulida", "analgesia"],
  ]) alerted("otherConditions", phrase, id);
  assert.equal(find(run({ otherConditions: "Válvula aórtica mecánica" }), "endocarditis").level, "rojo");
  assert.deepEqual(run({ surgeries: "Bypass coronario" }).others, ["Antecedente: bypass coronario"]);
  assert.match(find(run({ observations: "Anticoagulado por fibrilación auricular" }), "analgesia").because, /anticoagulante/);
  for (const condition of ["gastrica", "coagulacion"]) assert.ok(find(run({ conditions: [condition] }), "analgesia"), condition);
});

test("una respuesta antigua deja de valer cuando aparece algo nuevo sobre el tema", () => {
  const level = (data, id) => find(clinicalAlerts(data, { today: TODAY }), id)?.question?.id;
  const heart = answer({ conditions: ["cardiopatia"] }, "cardiopatia-cual", "ninguna");
  assert.equal(level({ ...heart, conditions: ["cardiopatia", "valvular"] }, "endocarditis"), "cardiopatia-cual");
  assert.ok(find(clinicalAlerts({ ...heart, otherConditions: "Prótesis mitral instalada 2026" }, { today: TODAY }), "endocarditis"));
  const bone = answer({ medications: "Alendronato" }, "antirresortivo-motivo", "osteoporosis");
  assert.equal(level({ ...bone, conditions: ["cancer"], otherConditions: "Metástasis óseas" }, "antirresortivo"), "antirresortivo-motivo");
  const noRadio = answer({ conditions: ["cancer"] }, "radioterapia-zona", "no");
  assert.equal(level({ ...noRadio, otherConditions: "Cáncer de lengua 2027" }, "radioterapia"), "radioterapia-zona");
  const long = "Stent coronario " + "instalado en un centro de prueba ".repeat(10);
  const stent = answer({ surgeries: long }, "coronario-fecha", "mas-6-meses");
  assert.equal(level({ ...stent, surgeries: `${long}. Nuevo stent 2027` }, "coronario"), "coronario-fecha");
  // Lo que agrega cuidado no se pierde al editar la ficha.
  const prosthesis = answer({ conditions: ["cardiopatia"] }, "cardiopatia-cual", "protesis");
  assert.equal(find(clinicalAlerts({ ...prosthesis, otherConditions: "Cardiopatía en control" }, { today: TODAY }), "endocarditis").level, "rojo");
});

test("textos: sin bloqueo troncular como mayor riesgo, el embarazo se sigue viendo y el cáncer se nombra", () => {
  assert.doesNotMatch(text(find(run({ medications: "Xarelto" }), "doac-rivaroxaban")), /troncular|raspado/);
  assert.ok(run({ pregnancy: "embarazada" }).others.includes("Embarazo"));
  const cancer = run({ conditions: ["cancer"] });
  assert.match(find(cancer, "antirresortivo").title, /^Cáncer/);
  assert.match(find(cancer, "radioterapia").title, /^Cáncer/);
  const summary = readFileSync(new URL("../components/patient-anamnesis-summary.tsx", import.meta.url), "utf8");
  assert.match(summary, /recorded && anamnesis\s*\n\s*\? anamnesisAlerts/);
});

test("negar alergias no niega los fármacos ni las enfermedades que siguen", () => {
  for (const [phrase, id] of [
    ["Sin alergias usa Xarelto", "doac-rivaroxaban"], ["Sin alergias toma losartán", "analgesia"], ["Niega alergias usa warfarina", "avk"],
    ["No refiere alergias usa aspirina", "aspirina"], ["Niega alergias, losartán y warfarina", "avk"], ["Niega alergias, enoxaparina", "hbpm"],
    ["Sin alergias, Eliquis 5 mg cada 12 h", "doac-apixaban"], ["Niega alergias, Xarelto", "doac-rivaroxaban"], ["Niega alergias, HTA en tratamiento", "hipertension"],
    ["Niega alergias, stent", "coronario"], ["Niega alergias, insuficiencia renal", "analgesia"],
  ]) alerted("observations", phrase, id);
  silent("allergies", "Sin alergia a AINE ni penicilina");
  silent("allergies", "Niega alergia a AINE, penicilina");
});

test("suspensiones temporales y términos habituales no se pierden", () => {
  for (const [phrase, id] of [
    ["Suspendió el Sintrom por 3 días antes de venir", "avk"], ["Suspendió Xarelto hace 2 días y lo reinició", "doac-rivaroxaban"], ["Suspende aspirina antes de cirugías", "aspirina"],
    ["Preguntada por fármacos refiere warfarina", "avk"], ["DM", "diabetes"], ["DM (+)", "diabetes"], ["DM no controlada", "diabetes"],
    ["Stents coronarios", "coronario"], ["Dos infartos", "coronario"], ["Irradiado en cuello", "radioterapia"], ["RT en cuello", "radioterapia"],
    ["CA de mama", "radioterapia"], ["Adenocarcinoma", "radioterapia"], ["Neoplasia", "radioterapia"], ["Tumor maligno", "radioterapia"],
    ["Heparina 5000 UI", "hbpm"], ["Ácido alendrónico", "antirresortivo"], ["IRC", "analgesia"], ["Hemofílico", "analgesia"], ["Anuloplastia", "endocarditis"],
  ]) alerted("otherConditions", phrase, id);
  assert.equal(find(run({ otherConditions: "Niega HTA, DM, IAM" }), "coronario"), undefined);
});

test("más formas de nombrar a la familia o de negar", () => {
  for (const phrase of ["Su abuelo falleció de un infarto", "Abuela materna: diabetes, HTA", "Antecedente materno de diabetes", "Diabetes por línea paterna",
    "Diabetes en la familia", "Familiar directo con cáncer", "No registra antecedentes de diabetes", "No consigna hipertensión", "Sin historia previa de infarto",
    "Niega antecedentes de importancia como diabetes", "Resistente a la insulina"]) silent("observations", phrase);
});

test("cualquier texto nuevo vuelve a preguntar lo que apagaba una alerta", () => {
  const cases = [
    [{ conditions: ["cancer"] }, "radioterapia-zona", "no", "radioterapia", ["Recidiva", "Cobaltoterapia"]],
    [{ conditions: ["cardiopatia"] }, "cardiopatia-cual", "ninguna", "endocarditis", ["Tetralogía de Fallot reparada con defecto residual", "Trasplantado hace 1 año"]],
    [{ conditions: ["osteoporosis"] }, "antirresortivo-uso", "no", "antirresortivo", ["Inyección anual para los huesos"]],
    [{ surgeries: "Infarto 2019" }, "coronario-fecha", "mas-6-meses", "coronario", ["Infarto 2019", "Hospitalizado por angina"]],
  ];
  for (const [data, id, value, alert, additions] of cases) {
    const saved = answer(data, id, value);
    for (const more of additions) assert.equal(find(clinicalAlerts({ ...saved, observations: more }, { today: TODAY }), alert)?.question?.id, id, `${id}: ${more}`);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { itemKey } from "../lib/dictation/coherence-cases.ts";

// Errores que la IA cometió en dictados reales al pasar del texto al odontograma (plan tomado como hecho, láser como corona,
// incluidas como ausentes, caras agregadas, poste en conducto como cara, corona sobre TiBase como diente natural…).
// Dictados ficticios: la IA simulada devuelve el hallazgo equivocado y las reglas deben atajarlo.
// Cada hallazgo: [pieza FDI, tipo, condición o estado, evidencia, caras].
const CASOS = [
  {"id": "A-plan-extraccion-no-implante", "dictado": "Se planifica realizar la extracción de la pieza 1.5. Se planifica la conexión del implante de la pieza 3.4 en noviembre.", "ia": [["1.5", "estado", "Implante", "Se planifica realizar la extracción de la pieza 1.5."], ["3.4", "estado", "Implante", "Se planifica la conexión del implante de la pieza 3.4 en noviembre."]], "noAplica": ["15 Implante", "15 Ausente"]},
  {"id": "B-plan-exo-no-ausente", "dictado": "Se evalúa el CBCT. La pieza 2.8 no presenta antagonista y es de difícil higiene. Se planifica exodoncia de la pieza 2.8.", "ia": [["2.8", "estado", "Ausente", "La pieza 2.8 no presenta antagonista"]], "noAplica": ["28 Ausente"]},
  {"id": "C-exo-proxima-sesion", "dictado": "Se realiza destartraje y se aplican sellantes en las piezas 3.6 y 4.6. Se planifica exodoncia de las piezas 5.3 y 6.3 en la próxima sesión con óxido nitroso.", "ia": [["5.3", "estado", "Ausente", "exodoncia de las piezas 5.3 y 6.3"], ["6.3", "estado", "Ausente", "exodoncia de las piezas 5.3 y 6.3"]], "noAplica": ["53 Ausente", "63 Ausente"]},
  {"id": "E-laser-no-corona", "dictado": "Se realiza láser para hipersensibilidad dentinaria en las piezas 3.3 y 3.2, 4 joules por vestibular. Se repite la corona de la pieza 4.2 por caries.", "ia": [["3.3", "estado", "Corona", "láser para hipersensibilidad dentinaria en las piezas 3.3 y 3.2"], ["3.2", "estado", "Corona", "láser para hipersensibilidad dentinaria en las piezas 3.3 y 3.2"], ["4.2", "estado", "Corona", "Se repite la corona de la pieza 4.2 por caries."]], "noAplica": ["33 Corona:tooth", "32 Corona:tooth"]},
  {"id": "F-incluidas-no-ausentes", "dictado": "En el escáner se observan las piezas 1.8 y 2.8 ausentes, y las piezas 1.7, 3.8 y 4.8 incluidas. La pieza 2.7 está semierupcionada.", "ia": [["1.7", "estado", "Ausente", "las piezas 1.7, 3.8 y 4.8 incluidas"], ["3.8", "estado", "Ausente", "las piezas 1.7, 3.8 y 4.8 incluidas"], ["2.7", "estado", "Ausente", "La pieza 2.7 está semierupcionada."]], "aplica": ["18 Ausente", "28 Ausente"], "noAplica": ["17 Ausente", "38 Ausente", "48 Ausente", "27 Ausente"]},
  {"id": "G-exo-resto-radicular", "dictado": "Se realiza exodoncia de resto radicular de la pieza 1.4 y curetaje del granuloma. Se sutura con catgut.", "ia": [["1.4", "estado", "Granuloma apical", "curetaje del granuloma"]], "aplica": ["14 Ausente"]},
  {"id": "H-caras-exactas", "dictado": "Se realizan restauraciones de resina compuesta: pieza 1.6 en caras mesial y oclusal; pieza 1.5 en caras distal y oclusal.", "ia": [["1.6", "superficie", "obturacion", "pieza 1.6 en caras mesial y oclusal", ["M", "O", "D"]], ["1.5", "superficie", "obturacion", "pieza 1.5 en caras distal y oclusal", ["M", "O", "D"]]], "aplica": ["16 M restored", "16 O restored", "15 D restored", "15 O restored"], "noAplica": ["16 D restored", "15 M restored"]},
  {"id": "I-caries-restaurada", "dictado": "Se observan caries profundas en la pieza 2.5, caras oclusal y distal, y en la pieza 2.6, caras oclusal y mesial. Se eliminan las caries y se restauran con resina compuesta.", "ia": [["2.5", "superficie", "caries", "caries profundas en la pieza 2.5", ["M", "O", "D"]], ["2.6", "superficie", "caries", "en la pieza 2.6, caras oclusal y mesial", ["M", "O", "D"]]], "aplica": ["25 O restored", "25 D restored", "26 O restored", "26 M restored"], "noAplica": ["25 M caries", "26 D caries", "25 M restored", "26 D restored"]},
  {"id": "L-corona-sobre-implante", "dictado": "Se instala corona en la pieza 1.6 sobre TiBase con torque de 30 newton y cierre de chimenea con composite.", "ia": [["1.6", "estado", "Corona", "Se instala corona en la pieza 1.6 sobre TiBase"]], "aplica": ["16 Corona:implant"], "noAplica": ["16 Corona:tooth"]},
  {"id": "M-poste-palatino", "dictado": "Se instala poste de fibra en el conducto palatino de la pieza 2.6 y se reconstruye el muñón con composite.", "ia": [["2.6", "superficie", "obturacion", "poste de fibra en el conducto palatino de la pieza 2.6", ["P"]]], "noAplica": ["26 P restored"]},
  {"id": "S-impresion-pfp-no-implante", "dictado": "Se realiza impresión digital superior para prótesis fija plural de 1.2 a 2.3. Se realiza impresión digital para coronas sobre implantes en las piezas 2.4 y 4.6.", "ia": [["1.2", "estado", "Implante", "prótesis fija plural de 1.2 a 2.3"], ["2.3", "estado", "Implante", "prótesis fija plural de 1.2 a 2.3"]], "noAplica": ["12 Implante", "11 Implante", "23 Implante"]},
  {"id": "T-plan-exo-implante-decide", "dictado": "Se informa mal pronóstico de la pieza 4.6. Se decide realizar exodoncia e implante en la pieza 4.6.", "ia": [["4.6", "estado", "Implante", "Se decide realizar exodoncia e implante en la pieza 4.6."]], "noAplica": ["46 Implante", "46 Ausente"]},
];

const hallazgo = ([pieza, tipo, valor, evidencia, caras = []]) => ({
  pieza, sistema: "fdi", tipo, condicion: tipo === "superficie" ? valor : "", estado: tipo === "estado" ? valor : "",
  caras, profundidad: "", material: "", color: "", evidencia,
});

const iaQueSeEquivoca = (dictado, hallazgos) => ({
  id: "mock", model: "mock",
  async complete() {
    return JSON.stringify({
      nota: { motivo: "", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: dictado, plan: "", indicaciones: "", presupuesto: "" },
      hallazgos: hallazgos.map(hallazgo), procedimientos: [], presupuesto: [], ficha: [], texto_corregido: dictado,
      periodonto: [], pagos: [], citas: [], diagnosticos: [], diagnosticos_sugeridos: [], dudas: [], actos: [], lista_clinica: [],
    });
  },
});

for (const caso of CASOS) {
  test(`odontograma no copia el error de la IA: ${caso.id}`, async () => {
    const { proposal } = await proposeFromTranscript({ transcript: caso.dictado, chart: [] }, iaQueSeEquivoca(caso.dictado, caso.ia), () => {}, { today: "2026-12-06" });
    const marcado = new Set(proposal.odontogram.filter((item) => !item.advisory && !item.conflict).map(itemKey));
    for (const key of caso.aplica ?? []) assert.ok(marcado.has(key), `debía aplicarse «${key}»; quedó: ${[...marcado].join(", ") || "—"}`);
    for (const key of caso.noAplica ?? []) assert.ok(!marcado.has(key), `no debía aplicarse «${key}»`);
  });
}

test("sellante sin cara en molar: se propone oclusal sin marcar y se avisa", async () => {
  const { proposal } = await proposeFromTranscript({ transcript: "Se aplica sellante en las piezas 3.6 y 4.6.", chart: [] }, null, () => {}, { today: "2026-12-06" });
  assert.deepEqual(proposal.odontogram.filter((item) => !item.advisory).map(itemKey), []);
  assert.deepEqual(proposal.odontogram.filter((item) => item.advisory).map(itemKey).sort(), ["36 O sealant", "46 O sealant"]);
  assert.ok(proposal.clarifications.some((note) => /sellante.*FDI 3\.6.*oclusal/.test(note)));
});

test("sellante sin cara en incisivo: no se adivina la cara", async () => {
  const { proposal } = await proposeFromTranscript({ transcript: "Se aplica sellante en la pieza 1.2.", chart: [] }, null, () => {}, { today: "2026-12-06" });
  assert.equal(proposal.odontogram.some((item) => item.tooth === 12 && item.kind === "surface"), false);
});

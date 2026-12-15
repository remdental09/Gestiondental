import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chartConsistencyDoubts, clinicalContradictions } from "../lib/dictation/proposal.ts";

test("chartConsistencyDoubts detecta composite o caries en pieza chilena 18 cuando FDI 4.7 está ausente", () => {
  const chart = [{ tooth: 47, status: "Ausente" }];
  const doubtsSame = chartConsistencyDoubts(
    "Tiene una caries en la pieza 18. Se elimina caries y colocamos composite oclusodistal.",
    chart,
  );
  assert.equal(doubtsSame.length, 1);
  assert.match(doubtsSame[0], /FDI 4\.7 figura como ausente/);

  const doubtsNextSentence = chartConsistencyDoubts(
    "Revisamos la pieza 18. Colocamos composite oclusodistal.",
    chart,
  );
  assert.equal(doubtsNextSentence.length, 1);
  assert.match(doubtsNextSentence[0], /FDI 4\.7 figura como ausente/);
});

test("clinicalContradictions reúne contradicciones de aclaraciones y de coherencia, y devuelve vacío si no hay", () => {
  assert.deepEqual(
    clinicalContradictions({
      clarifications: [
        "FDI 4.7 figura como ausente en la ficha y se dictó un tratamiento en esa pieza: «caries en la pieza 18». ¿Es la pieza correcta?",
        "Falta la profundidad de la caries en FDI 4.7.",
      ],
      odontogram: [
        { coherence: "incoherente", advisory: "Incoherencia clínica · FDI 4.7: figura ausente." },
        { coherence: "reemplaza", advisory: "Reemplaza lo registrado en FDI 3.6." },
      ],
    }),
    [
      "FDI 4.7 figura como ausente en la ficha y se dictó un tratamiento en esa pieza: «caries en la pieza 18». ¿Es la pieza correcta?",
      "Incoherencia clínica · FDI 4.7: figura ausente.",
    ],
  );

  assert.deepEqual(
    clinicalContradictions({
      clarifications: ["Falta la profundidad de la caries."],
      odontogram: [{ coherence: "reemplaza", advisory: "Reemplaza lo registrado." }],
    }),
    [],
  );
});

test("clinical-dictation.tsx muestra la contradicción discreta fuera de detail y no frena Guardar (Luis, 15-dic)", () => {
  const src = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  const alertIdx = src.indexOf('data-testid="dictation-clinical-contradictions"');
  const detailIdx = src.indexOf("{detail && <>");
  assert.ok(alertIdx > 0, "falta el bloque dictation-clinical-contradictions");
  assert.ok(detailIdx > alertIdx, "el aviso de contradicción debe mostrarse fuera de {detail && <>");
  assert.match(src, /no impide guardar/);
  assert.doesNotMatch(src, /dictation-contradiction-ack/, "ya no hay casilla obligatoria");
  assert.doesNotMatch(src, /contradictionAck/);
  const confirm = src.split("const confirm = async")[1].split("const reviewWarnings")[0];
  assert.doesNotMatch(confirm, /contradictions\.length/, "Guardar no se detiene por una contradicción");
  assert.doesNotMatch(src, /Guardar igualmente con advertencias/);
});

test("tooth-evolve.tsx incluye combinaciones rápidas O, O-M, O-D, M-O-D y Todas, y odontogram.tsx lo muestra arriba", () => {
  const evolveSrc = readFileSync(new URL("../components/tooth-evolve.tsx", import.meta.url), "utf8");
  for (const id of ["evolve-preset-${preset.id}", '"O"', '"O-M"', '"O-D"', '"M-O-D"', '"Todas"']) {
    assert.ok(evolveSrc.includes(id), `falta ${id} en tooth-evolve.tsx`);
  }
  const odoSrc = readFileSync(new URL("../components/odontogram.tsx", import.meta.url), "utf8");
  const headerIdx = odoSrc.indexOf('data-testid="tooth-history"');
  const evolveIdx = odoSrc.indexOf("<ToothEvolve");
  assert.ok(evolveIdx > 0 && evolveIdx < headerIdx, "<ToothEvolve> debe estar en la barra superior de la pieza");
});

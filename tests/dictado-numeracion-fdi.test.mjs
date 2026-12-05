import test from 'node:test';
import assert from 'node:assert/strict';
import { fixWrongFdiEquivalences } from '../lib/dictation/clinical-items.ts';
import { aiSystemPrompt, buildModelUserPrompt, proposeFromTranscript } from '../lib/dictation/proposal.ts';

test('el prompt prohíbe calcular equivalencias FDI por cuenta propia y repetir el número chileno como FDI', () => {
  const system = aiSystemPrompt();
  assert.match(system, /sin calcular ni inventar equivalencias FDI/i);
  assert.match(system, /FDI siempre lleva punto/i);

  const user = buildModelUserPrompt({ transcript: 'Tiene una caries en la pieza 18.', chart: [] });
  assert.match(user, /nacional chilena 18 · FDI 4\.7/);
  assert.match(user, /EXCLUSIVAMENTE el número con punto indicado aquí/i);
});

test('fixWrongFdiEquivalences corrige todas las formas de equivalencia FDI errónea para piezas chilenas', () => {
  const map18 = new Map([[18, 47]]);
  assert.equal(
    fixWrongFdiEquivalences('Se observa caries oclusodistal en la pieza 18, correspondiente a la pieza 18 en nomenclatura FDI.', map18).body,
    'Se observa caries oclusodistal en la pieza 18, correspondiente a la pieza 4.7 en nomenclatura FDI.',
  );
  assert.equal(
    fixWrongFdiEquivalences('Pieza 18, correspondiente a FDI 1.8.', map18).body,
    'Pieza 18, correspondiente a FDI 4.7.',
  );
  assert.equal(
    fixWrongFdiEquivalences('En la pieza 18 (FDI 18) se realiza restauración.', map18).body,
    'En la pieza 18 (FDI 4.7) se realiza restauración.',
  );
  assert.equal(
    fixWrongFdiEquivalences('En la pieza 18 (FDI 1.8) se realiza restauración.', map18).body,
    'En la pieza 18 (FDI 4.7) se realiza restauración.',
  );
  assert.equal(
    fixWrongFdiEquivalences('Pieza 18 (18 en nomenclatura FDI) con caries.', map18).body,
    'Pieza 18 (4.7 en nomenclatura FDI) con caries.',
  );

  const map12 = new Map([[12, 24]]);
  assert.equal(
    fixWrongFdiEquivalences('En la pieza 12, equivalente a la pieza 1.2 en sistema FDI.', map12).body,
    'En la pieza 12, equivalente a la pieza 2.4 en sistema FDI.',
  );

  const map30 = new Map([[30, 36]]);
  assert.equal(
    fixWrongFdiEquivalences('En la pieza 30, correspondiente a la pieza 30 en sistema FDI.', map30).body,
    'En la pieza 30, correspondiente a la pieza 3.6 en sistema FDI.',
  );
});

test('fixWrongFdiEquivalences no altera dictados FDI genuinos ni equivalencias ya correctas', () => {
  const alreadyCorrect = 'Se observa caries en la pieza 18, correspondiente a la pieza 4.7 en nomenclatura FDI.';
  const resCorrect = fixWrongFdiEquivalences(alreadyCorrect, new Map([[18, 47]]));
  assert.equal(resCorrect.body, alreadyCorrect);
  assert.deepEqual(resCorrect.notes, []);

  const genuineFdi = 'Se observa caries en la pieza FDI 18 (1.8).';
  const resEmpty = fixWrongFdiEquivalences(genuineFdi, new Map());
  assert.equal(resEmpty.body, genuineFdi);
  assert.deepEqual(resEmpty.notes, []);

  // Sin etiqueta FDI en la cláusula correspondiente, no se modifica.
  const noFdiTag = 'En la pieza 18, correspondiente a la pieza 18 del examen anterior.';
  assert.equal(fixWrongFdiEquivalences(noFdiTag, new Map([[18, 47]])).body, noFdiTag);
});

test('proposeFromTranscript corrige la equivalencia FDI errónea devuelta por el modelo en la nota clínica', async () => {
  const transcript = 'Tiene una caries oclusal distal en la pieza 18. Se elimina caries, colocamos base cavitaria con vidrio ionómero y obturación de composite oclusodistal en la pieza 18.';
  const mockModel = {
    id: 'mock',
    model: 'mock-gpt',
    async complete() {
      return JSON.stringify({
        nota: {
          motivo: '',
          anamnesis: '',
          alergias: '',
          medicamentos: '',
          examen: 'Se observa caries oclusodistal en la pieza 18, correspondiente a la pieza 18 en nomenclatura FDI.',
          diagnostico: '',
          procedimientos: 'Se elimina la caries de la pieza 18. Se coloca una base cavitaria con vidrio ionómero y se realiza obturación de composite en las caras oclusal y distal.',
          plan: '',
          indicaciones: '',
          presupuesto: '',
        },
        hallazgos: [
          { pieza: '18', sistema: 'chilena', tipo: 'superficie', condicion: 'caries', estado: '', caras: ['O', 'D'], profundidad: '', material: '', color: '', evidencia: 'Tiene una caries oclusal distal en la pieza 18.' },
          { pieza: '18', sistema: 'chilena', tipo: 'superficie', condicion: 'obturacion', estado: '', caras: ['O', 'D'], profundidad: '', material: '', color: '', evidencia: 'obturación de composite oclusodistal en la pieza 18.' },
        ],
        procedimientos: [
          { texto: 'Obturación de composite oclusodistal en pieza 18', evidencia: 'obturación de composite oclusodistal en la pieza 18.', codigo: '' },
        ],
        presupuesto: [],
        ficha: [],
        texto_corregido: transcript,
        periodonto: [],
        pagos: [],
        citas: [],
        diagnosticos: [],
        diagnosticos_sugeridos: [],
        dudas: [],
        actos: [],
        lista_clinica: [],
      });
    },
  };

  const outcome = await proposeFromTranscript({ transcript, chart: [] }, mockModel, () => {}, { today: '2026-12-05' });
  const body = outcome.proposal.evolution?.body ?? '';
  assert.equal(outcome.proposal.evolution?.title, 'Atención · nacional chilena 18 · FDI 4.7');
  assert.doesNotMatch(body, /pieza 18 en nomenclatura FDI/i);
  assert.match(body, /correspondiente a la pieza 4\.7 en nomenclatura FDI/);
  assert.ok(outcome.proposal.odontogram.some((item) => item.tooth === 47));
  assert.equal(outcome.proposal.odontogram.some((item) => item.tooth === 18), false);
});

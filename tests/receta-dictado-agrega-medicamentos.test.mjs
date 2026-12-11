import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDictation } from '../lib/document-dictation.ts';
import { parseMedications } from '../lib/clinical-documents.ts';

// Datos inventados. Falla reportada: al dictar otro medicamento, el dictado borraba los anteriores y el borrador guardaba solo 1.
const med = (nombre) => ({ nombre, dosis: '', via: 'oral', cantidad: '', posologia: '1', unidad: 'comprimido', cada: '8', cadaUnidad: 'hora', duracion: '3', duracionUnidad: 'día', indicaciones: '' });
const json = (...names) => JSON.stringify(names.map(med));

test('un nuevo dictado agrega medicamentos y conserva los que ya estaban', () => {
  const first = mergeDictation({ medicamentos: '', prescripcion: '', instrucciones: '' }, { medicamentos: json('Amoxicilina 500 mg', 'Ibuprofeno 400 mg'), prescripcion: '', instrucciones: '' });
  assert.equal(parseMedications(first.medicamentos).length, 2);
  const second = mergeDictation(first, { medicamentos: json('Clorhexidina 0,12%'), prescripcion: '', instrucciones: 'Evitar tabaco' });
  assert.deepEqual(parseMedications(second.medicamentos).map(m => m.nombre), ['Amoxicilina 500 mg', 'Ibuprofeno 400 mg', 'Clorhexidina 0,12%']);
  assert.equal(second.instrucciones, 'Evitar tabaco');
});

test('un dictado sin medicamentos no borra los existentes', () => {
  const kept = mergeDictation({ medicamentos: json('Amoxicilina 500 mg') }, { medicamentos: '', prescripcion: 'Enjuague', instrucciones: '' });
  assert.equal(parseMedications(kept.medicamentos).length, 1);
  assert.equal(kept.prescripcion, 'Enjuague');
});

test('una fila vacía del formulario no queda entre los medicamentos', () => {
  const blank = JSON.stringify([{ ...med(''), nombre: '' }]);
  const merged = mergeDictation({ medicamentos: blank }, { medicamentos: json('Ibuprofeno 400 mg') });
  assert.equal(parseMedications(merged.medicamentos).length, 1);
});

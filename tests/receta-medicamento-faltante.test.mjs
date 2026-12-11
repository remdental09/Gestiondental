import test from 'node:test';
import assert from 'node:assert/strict';
import { missingMedicationParts } from '../lib/live-document.ts';

// Datos inventados. El formulario marca en rojo lo que el dentista olvidó decir al dictar.
const row = (over) => ({ nombre: '', dosis: '', via: '', cantidad: '', posologia: '1', unidad: 'comprimido', cada: '', cadaUnidad: 'hora', duracion: '', duracionUnidad: 'día', indicaciones: '', ...over });

test('marca lo que faltó decir de un medicamento dictado', () => {
  assert.deepEqual(missingMedicationParts(row({ nombre: 'Ibuprofeno 400 mg', cada: '8', duracion: '3' })), ['via']);
  assert.deepEqual(missingMedicationParts(row({ nombre: 'Amoxicilina 500 mg' })), ['cada', 'duracion', 'via']);
  assert.deepEqual(missingMedicationParts(row({ nombre: 'Amoxicilina 500 mg', unidad: '', posologia: '', cada: '8', duracion: '7', via: 'oral' })), ['dosis']);
});

test('completo, fila vacía y receta antigua no se marcan', () => {
  assert.deepEqual(missingMedicationParts(row({ nombre: 'Ibuprofeno 400 mg', cada: '8', duracion: '3', via: 'oral' })), []);
  assert.deepEqual(missingMedicationParts(row({})), []);
  assert.deepEqual(missingMedicationParts(row({ nombre: 'Paracetamol', unidad: '', posologia: '', dosis: '1 cada 8 horas por 3 días', cada: '8', duracion: '3', via: 'oral' })), []);
});

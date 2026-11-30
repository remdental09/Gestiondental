import test from 'node:test';
import assert from 'node:assert/strict';
import { claimCaptureTooth, IMAGE_TEETH, isImageTooth, patientImageDescription, patientImageHasCapacity, patientImageKind, patientImageViewName, PATIENT_IMAGE_VIEWS, RADIOGRAPH_TYPES } from '../lib/patient-image-view.ts';

test('general patient images expose all CBCT views and keep radiographs separate', () => {
  assert.deepEqual(PATIENT_IMAGE_VIEWS, ['Panorámica', 'Transversal', 'Axial', 'Vista 3D', 'Radiografía']);
  for (const view of PATIENT_IMAGE_VIEWS.filter(item => item !== 'Radiografía')) {
    assert.equal(patientImageKind(view), 'Captura CBCT');
  }
  assert.equal(patientImageKind('Radiografía'), 'Radiografía');
});

test('a general patient image records its selected view in the description', () => {
  assert.equal(patientImageDescription('', 'Transversal'), 'Transversal');
  assert.equal(patientImageDescription('Plan preoperatorio', 'Axial'), 'Plan preoperatorio · Axial');
});

test('selected cuts are checked as a batch against the remaining patient image capacity', () => {
  assert.equal(patientImageHasCapacity(98, 2, 100), true);
  assert.equal(patientImageHasCapacity(99, 2, 100), false);
});

test('imaging chart accepts all permanent and primary FDI teeth and rejects invalid codes', () => {
  assert.equal(IMAGE_TEETH.length, 52);
  for (const tooth of IMAGE_TEETH) assert.equal(isImageTooth(tooth), true, `expected FDI ${tooth} to be valid`);
  for (const tooth of [0, 10, 19, 29, 39, 49, 50, 56, 60, 66, 70, 76, 80, 86, 99]) {
    assert.equal(isImageTooth(tooth), false, `expected ${tooth} to be invalid`);
  }
});

test('capture retries keep the tooth chosen for that capture while later captures can change tooth', () => {
  const pending = new Map();
  assert.equal(claimCaptureTooth('capture-1', 14, pending), 14);
  assert.equal(claimCaptureTooth('capture-1', 15, pending), 14);
  pending.delete('capture-1');
  assert.equal(claimCaptureTooth('capture-2', 15, pending), 15);
});

test('el tipo de radiografía elegido a mano queda en la descripción, solo en la vista Radiografía', () => {
  assert.equal(patientImageDescription('', 'Radiografía', 'Radiografía periapical'), 'Radiografía periapical');
  assert.equal(patientImageDescription('Control 3.6', 'Radiografía', 'Radiografía bite-wing'), 'Control 3.6 · Radiografía bite-wing');
  assert.equal(patientImageDescription('', 'Radiografía', null), 'Radiografía');
  assert.equal(patientImageViewName('Axial', 'Radiografía periapical'), 'Axial');
  assert.equal(new Set(RADIOGRAPH_TYPES.map(type => type.id)).size, RADIOGRAPH_TYPES.length);
});

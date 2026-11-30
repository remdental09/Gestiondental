import test from 'node:test';
import assert from 'node:assert/strict';
import { patientImageDescription, patientImageKind, PATIENT_IMAGE_VIEWS } from '../lib/patient-image-view.ts';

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


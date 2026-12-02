import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('las ventanas emergentes parten al doble de ancho (de 32rem a 64rem)', () => {
  const dialog = read('components/ui/dialog.tsx');
  assert.match(dialog, /sm:max-w-5xl/);
  assert.doesNotMatch(dialog, /sm:max-w-lg/);
});

test('ninguna ventana emergente conserva los anchos angostos anteriores', () => {
  for (const file of ['app/page.tsx', 'components/anamnesis-dialog.tsx', 'components/budget-payment-dialog.tsx', 'components/quick-budget-dialog.tsx', 'components/patient-intake-dialog.tsx']) {
    for (const tag of read(file).match(/<DialogContent\b[^>]*>/g) ?? []) assert.doesNotMatch(tag, /sm:max-w-(md|lg|xl|2xl|3xl)(?![\w-])/, `${file}: ${tag.slice(0, 90)}`);
  }
});

test('«Agendar cita» pone el formulario y la semana lado a lado en pantallas anchas', () => {
  const page = read('app/page.tsx');
  assert.match(page, /data-testid="appt-columns"/);
  assert.match(page, /lg:grid-cols-2/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const panel = readFileSync(new URL('../components/today-panel.tsx', import.meta.url), 'utf8');
test('Inicio avisa arriba quiénes vienen mañana, también cuando no viene nadie', () => {
  assert.ok(panel.indexOf('data-testid="today-tomorrow"') < panel.indexOf('>Tu día<'));
  assert.match(panel, /Mañana no vienen pacientes/);
  assert.match(panel, /const coming = tomorrow\.filter\([^\n]*\.closed\)/);
  assert.equal(panel.match(/data-testid="today-tomorrow"/g).length, 1);
});

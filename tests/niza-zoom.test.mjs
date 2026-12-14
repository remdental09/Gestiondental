import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextZoom, zoomMessage, ZOOM_STEPS, LIVE_ZOOM_INSTRUCTION } from '../lib/live-zoom.ts';
import { liveUiNames, liveUiFunctions } from '../lib/live-ui.ts';
import { engineHomes } from '../lib/niza-engines.ts';
import { nizaInstructions } from '../lib/niza-instructions.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('zoom: sube y baja por pasos de 100 a 250 y avisa en los límites', () => {
  assert.deepEqual([...ZOOM_STEPS], [100, 125, 150, 175, 200, 250]);
  assert.deepEqual(nextZoom(100, 'in'), { percent: 125 });
  assert.deepEqual(nextZoom(125, 'in'), { percent: 150 });
  assert.deepEqual(nextZoom(250, 'in'), { percent: 250, atEdge: 'max' });
  assert.deepEqual(nextZoom(150, 'out'), { percent: 125 });
  assert.deepEqual(nextZoom(100, 'out'), { percent: 100, atEdge: 'min' });
  assert.deepEqual(nextZoom(210, 'in'), { percent: 250 }, 'desde un tamaño intermedio sube al siguiente paso');
  assert.deepEqual(nextZoom(210, 'out'), { percent: 200 });
  assert.deepEqual(nextZoom(200, 'reset'), { percent: 100 });
});

test('zoom: un porcentaje dicho se ajusta al rango y lo inválido se rechaza', () => {
  assert.deepEqual(nextZoom(100, 'set', 150), { percent: 150 });
  assert.deepEqual(nextZoom(100, 'set', '175%'), { percent: 175 });
  assert.deepEqual(nextZoom(100, 'set', 400), { percent: 250, atEdge: 'max' });
  assert.deepEqual(nextZoom(150, 'set', 50), { percent: 100, atEdge: 'min' });
  assert.ok('error' in nextZoom(100, 'set'));
  assert.ok('error' in nextZoom(100, 'set', 'grande'));
  assert.ok('error' in nextZoom(100, 'acercar'));
});

test('zoom: Niza dice el tamaño y cómo volver', () => {
  assert.equal(zoomMessage({ percent: 150 }), 'Pantalla al 150 por ciento. Dile «tamaño normal» para volver.');
  assert.equal(zoomMessage({ percent: 100 }), 'Tamaño normal.');
  assert.equal(zoomMessage({ percent: 100, atEdge: 'min' }), 'Ya está en tamaño normal.');
  assert.match(zoomMessage({ percent: 250, atEdge: 'max' }), /Ya está en el máximo, 250 por ciento/);
});

test('zoom: la herramienta está registrada, en el motor directo y en las instrucciones', () => {
  assert.ok(liveUiNames.has('zoom_screen'));
  const tool = liveUiFunctions.find(item => item.name === 'zoom_screen');
  assert.deepEqual(tool.parameters.properties.action.enum, ['in', 'out', 'reset', 'set']);
  assert.deepEqual(tool.parameters.required, ['action']);
  assert.deepEqual(engineHomes('zoom_screen'), ['directo']);
  assert.match(source('lib/live-adaptive-reasoning.ts'), /"scroll_screen","zoom_screen"/);
  for (const mode of ['manos', 'pantalla']) assert.ok(nizaInstructions('directo', { mode }, '').includes(LIVE_ZOOM_INSTRUCTION), mode);
  assert.match(LIVE_ZOOM_INSTRUCTION, /No lo uses si no lo pide/);
});

test('zoom: botones + y − junto al botón de Niza, que siguen lo hecho por voz', () => {
  const panel = source('components/gpt-live-panel.tsx');
  for (const id of ['niza-zoom', 'niza-zoom-in', 'niza-zoom-out', 'niza-zoom-reset']) assert.match(panel, new RegExp(`data-testid="${id}"`), id);
  assert.match(panel, /addEventListener\(ZOOM_EVENT, sync\)/);
  assert.match(source('lib/live-ui.ts'), /if \(name === "zoom_screen"\) \{\s*const screen = changeZoom\(args\.action, args\.percent\)/);
  // Se reinicia al abrir la app: no se guarda en ningún almacenamiento.
  assert.doesNotMatch(source('lib/live-zoom.ts'), /localStorage|sessionStorage/);
  // Codex (PR 883): el zoom de lectura no cambia el tamaño ni la paginación de lo que se imprime.
  assert.match(source('app/globals.css'), /@media print\{[\s\S]{0,200}html\{zoom:1!important\}/);
});

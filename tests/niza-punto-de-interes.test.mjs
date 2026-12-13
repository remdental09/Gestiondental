import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scrollTopFor, startsInView } from '../lib/live-focus.ts';
import { NIZA_MODE_KEY, resolveNizaMode } from '../lib/install-app.ts';
import { nizaInstructions } from '../lib/niza-instructions.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('punto de interés: baja hasta dejar el inicio del contenido bajo lo fijo', () => {
  assert.equal(scrollTopFor(1500, 120), 1372);
  assert.equal(scrollTopFor(50, 120), 0, 'nunca scroll negativo');
});

test('punto de interés: solo cuenta como a la vista si empieza bajo lo fijo y deja ver contenido', () => {
  assert.equal(startsInView(130, 120, 800), true);
  assert.equal(startsInView(900, 120, 800), false, 'abajo, fuera de pantalla');
  assert.equal(startsInView(740, 120, 800), false, 'apenas asoma el borde');
  assert.equal(startsInView(40, 120, 800), false, 'tapado por la cabecera');
});

test('modo de Niza: app instalada = manos libres; navegador = con pantalla; la elección manual manda', () => {
  assert.equal(resolveNizaMode(null, true), 'manos');
  assert.equal(resolveNizaMode(null, false), 'pantalla', 'teléfono en navegador cuenta como pantalla');
  assert.equal(resolveNizaMode('pantalla', true), 'pantalla');
  assert.equal(resolveNizaMode('manos', false), 'manos');
  assert.equal(resolveNizaMode('cualquier cosa', false), 'pantalla');
  assert.equal(NIZA_MODE_KEY, 'gd-niza-modo');
});

test('instrucciones: cada modo recibe su regla de mostrar', () => {
  const pantalla = nizaInstructions('todos', { mode: 'pantalla' }, '');
  const manos = nizaInstructions('todos', { mode: 'manos' }, '');
  assert.match(pantalla, /Modo con pantalla/);
  assert.match(pantalla, /No uses show_app\. Si pide volver al micrófono o a manos libres, llama show_microphone/);
  assert.match(manos, /vuelve a manos libres/);
  assert.doesNotMatch(manos, /Modo con pantalla/);
  assert.match(manos, /point\.inView/, 'manos libres también lleva al punto antes de show_app');
  assert.match(manos, /scroll_screen hasta dejarlo a la vista antes de show_app/);
  assert.match(manos, /NO abres ni muestras nada en pantalla mientras no lo pida/);
  assert.match(manos, /muestra justo lo que se estaba conversando/);
  assert.equal(nizaInstructions('todos', {}, ''), manos, 'sin modo = manos libres como hasta ahora');
});

test('panel: abre el punto de interés tras navegar y manda el modo al abrir la sesión', () => {
  const panel = source('components/gpt-live-panel.tsx');
  assert.match(panel, /bringPointIntoView\(target\)/);
  assert.match(panel, /\.\.\.\(point \? \{ point \} : \{\}\)/);
  assert.match(panel, /mode: launcherRef\.current \|\| launcherUsedRef\.current \? "manos" : nizaModeRef\.current/);
  assert.match(panel, /data-testid="niza-mode-toggle"/);
  assert.match(source('app/api/live/session/route.ts'), /mode: \(body as Record<string, unknown>\)\.mode === "pantalla"/);
  // Codex (PR 882): el cambio manual de modo se respeta al volver del segundo plano y «Voz sola» activa la pantalla del micrófono.
  assert.match(panel, /installed: installed && nizaModeRef\.current === "manos", hiddenMs/);
  assert.match(panel, /else if \(floating\) setLauncher\(true\)/);
});

test('ventanas: la ficha de la pieza en el celular cuenta como ventana activa y se cierra al volver al micrófono', () => {
  const ui = source('lib/live-ui.ts');
  assert.match(ui, /const isModalLike = /);
  assert.match(ui, /getComputedStyle\(el\)\.position === "fixed"/);
  assert.match(ui, /isModalLike\(el\)\)\.at\(-1\)/);
  assert.match(source('lib/live-cleanup.ts'), /button\[aria-label="Cerrar ficha de la pieza"\]/);
  assert.match(source('components/odontogram.tsx'), /aria-label="Cerrar ficha de la pieza"/);
});

test('manos libres: «vuelve al micrófono» en modo con pantalla pasa a manos libres y entrega sus reglas', () => {
  const panel = source('components/gpt-live-panel.tsx');
  assert.match(panel, /const toHandsFree = item\.name === "show_microphone" && floating && !launcherUsedRef\.current && !draftRef\.current/);
  assert.match(panel, /chooseNizaMode\("manos"\)/);
  assert.match(panel, /session\.instructions\.append", event_id: "speakdent_mode"[^]*content: LIVE_VIEW_INSTRUCTION/);
});

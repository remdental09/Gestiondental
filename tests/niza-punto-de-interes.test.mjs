import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scrollTopFor, startsInView } from '../lib/live-focus.ts';
import { instructionsForMode } from '../lib/live-view.ts';
import { EngineSwitch } from '../lib/niza-engines.ts';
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

test('modo de Niza en escritorio y teléfono', () => {
  assert.equal(resolveNizaMode(null, true), 'manos');
  assert.equal(resolveNizaMode(null, false), 'pantalla', 'navegador de PC cuenta como pantalla');
  assert.equal(resolveNizaMode(null, false, true), 'manos', 'Android parte en manos libres aunque sea el navegador');
  assert.equal(resolveNizaMode('pantalla', true), 'pantalla');
  assert.equal(resolveNizaMode('manos', false), 'manos');
  assert.equal(resolveNizaMode('cualquier cosa', false), 'pantalla');
  assert.equal(NIZA_MODE_KEY, 'gd-niza-modo-2');
});

test('instrucciones: cada modo recibe su regla de mostrar', () => {
  const pantalla = nizaInstructions('todos', { mode: 'pantalla' }, '');
  const manos = nizaInstructions('todos', { mode: 'manos' }, '');
  assert.match(pantalla, /Modo con pantalla/);
  assert.match(pantalla, /No uses show_app\. Si pide volver al micrófono o a manos libres, llama show_microphone/);
  assert.match(manos, /vuelve a manos libres/);
  assert.doesNotMatch(manos, /Modo con pantalla/);
  assert.match(manos, /point\.inView/, 'manos libres también lleva al punto antes de show_app');
  assert.match(manos, /usa scroll_screen hasta dejarlo a la vista y luego show_app/);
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
  // Desde el 16-dic-2026 al volver vale lo guardado a mano (no el «Ir a SpeakDent» de esa visita) y el teléfono cuenta como manos libres.
  assert.match(panel, /installed: handsFreeHome && homeMode === "manos", hiddenMs/);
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

test('manos libres a mitad de sesión: los instructivos guardados de cada motor también cambian de modo (Codex, PR 884)', () => {
  const pantalla = nizaInstructions('clinico', { engines: true, mode: 'pantalla' }, '');
  const manos = nizaInstructions('clinico', { engines: true, mode: 'manos' }, '');
  assert.equal(instructionsForMode(pantalla, 'manos'), manos);
  assert.equal(instructionsForMode(manos, 'pantalla'), pantalla);
  assert.equal(instructionsForMode('sin regla de modo', 'manos'), 'sin regla de modo');
  const sent = [];
  const engines = new EngineSwitch(event => { sent.push(event); return true; }, [{ name: 'find_patient' }, { name: 'mark_teeth' }], 50, { clinico: pantalla, todos: pantalla });
  engines.mapInstructions(text => instructionsForMode(text, 'manos'));
  void engines.select('clinico');
  const update = JSON.stringify(sent.at(-1));
  assert.ok(update.includes('vuelve a manos libres'), 'el motor cargado lleva las reglas de manos libres');
  assert.ok(!update.includes('Modo con pantalla'));
  assert.match(source('components/gpt-live-panel.tsx'), /enginesRef\.current\?\.mapInstructions\(text => instructionsForMode\(text, "manos"\)\)/);
});

test("el interruptor de modo muestra siempre Niza manos libres y conserva el cambio de modo", () => {
  const panel = source('components/gpt-live-panel.tsx');
  const button = panel.match(/<button\b[^\n]*data-testid="niza-mode-toggle"[^\n]*<\/button>/)?.[0];
  assert.ok(button, 'el selector de modo existe');
  assert.match(button, />Niza manos libres<\/button>$/);
  assert.doesNotMatch(button, /Niza con pantalla/);
  assert.match(button, /chooseNizaMode\(nizaMode === "pantalla" \? "manos" : "pantalla"\)/);
  assert.match(button, /aria-pressed=\{nizaMode === "manos"\}/);
});

test("en el teléfono hay un solo botón de voz: Niza manos libres abre siempre la pantalla del micrófono", () => {
  const panel = source('components/gpt-live-panel.tsx');
  const [, phone, desktop] = panel.match(/\{phoneWake \? (<button[^]*?<\/button>) : <>([^]*?)<\/>\}/) ?? [];
  assert.ok(phone, 'el teléfono tiene su propio botón');
  assert.match(phone, /onClick=\{\(\) => chooseNizaMode\("manos"\)\}/);
  assert.match(phone, /Niza manos libres/);
  assert.doesNotMatch(phone, /gpt-live-floating-start/);
  assert.match(desktop, /data-testid="niza-mode-toggle"/);
  assert.match(desktop, /data-testid="gpt-live-floating-start"/);
});

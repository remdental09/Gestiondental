import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { watchScreen, scrollSettled, screenBusy, LOADING_TEXT, QUIET_MS, SETTLE_MIN_MS, SETTLE_MAX_MS } from '../lib/live-settle.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// MutationObserver de mentira: cada llamada a mutate() avisa como si la página hubiera cambiado.
function fakeObserver() {
  const observers = new Set();
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const node = { closest: () => null };
  return { mutate: (target = node) => { for (const o of observers) o.callback([{ target }]); }, count: () => observers.size };
}

test('pantalla rápida: si la pantalla ya está quieta, no se espera más que el mínimo', async () => {
  fakeObserver();
  const watch = watchScreen({});
  const start = Date.now();
  const result = await watch.quiet({ busy: () => false });
  watch.stop();
  assert.equal(result.settled, true);
  assert.ok(Date.now() - start < SETTLE_MIN_MS + 120, 'antes eran 270 ms + 300 ms fijos');
});

test('pantalla rápida: la ventana de aviso ya cuenta como espera (sin pausa extra)', async () => {
  fakeObserver();
  const watch = watchScreen({});
  await wait(320); // lo que tarda settleAlertDialog en descartar una pregunta de la app
  const start = Date.now();
  const result = await watch.quiet({ busy: () => false });
  watch.stop();
  assert.equal(result.settled, true);
  assert.ok(Date.now() - start < 40, 'la pantalla estuvo quieta durante la ventana de aviso');
});

test('pantalla rápida: mientras la pantalla sigue cambiando, espera a que se calme', async () => {
  const fake = fakeObserver();
  const watch = watchScreen({});
  const timer = setInterval(() => fake.mutate(), 40);
  setTimeout(() => clearInterval(timer), 500);
  const result = await watch.quiet({ busy: () => false });
  watch.stop();
  assert.equal(result.settled, true);
  assert.ok(result.waitedMs >= 500 + QUIET_MS - 30, `esperó ${result.waitedMs} ms`);
});

test('pantalla rápida: con algo «cargando» espera, pero con tope', async () => {
  fakeObserver();
  const watch = watchScreen({});
  const result = await watch.quiet({ busy: () => true, maxMs: 400 });
  watch.stop();
  assert.equal(result.settled, false);
  assert.ok(result.waitedMs >= 400 && result.waitedMs < 600);
  assert.equal(SETTLE_MAX_MS, 1500);
});

test('pantalla rápida: los cambios del propio panel de Niza no cuentan', async () => {
  const fake = fakeObserver();
  const watch = watchScreen({});
  const own = { closest: selector => (selector.includes('gpt-live') ? {} : null) };
  const timer = setInterval(() => fake.mutate(own), 30);
  const result = await watch.quiet({ busy: () => false });
  clearInterval(timer);
  watch.stop();
  assert.ok(result.waitedMs < SETTLE_MIN_MS + 120, `esperó ${result.waitedMs} ms por el medidor de voz`);
});

test('pantalla rápida: una vigilancia que nadie cierra se apaga sola', async () => {
  const fake = fakeObserver();
  watchScreen({});
  assert.equal(fake.count(), 1);
  const code = read('lib/live-settle.ts');
  assert.match(code, /WATCH_LIFETIME_MS = 10_000/);
});

test('pantalla rápida: el desplazamiento suave termina cuando la página deja de moverse', async () => {
  let top = 0;
  const element = { get scrollTop() { return top; } };
  const timer = setInterval(() => { if (top < 300) top += 60; }, 20);
  const start = Date.now();
  await scrollSettled(element, 700);
  clearInterval(timer);
  assert.equal(top, 300);
  assert.ok(Date.now() - start < 500);
});

test('pantalla rápida: sin esperas fijas tras clics, pero con las mismas confirmaciones', () => {
  const computer = read('lib/live-computer.ts');
  assert.match(computer, /before\.watch\.quiet\(\)/);
  assert.doesNotMatch(computer, /await wait\(150\)/);
  // La ventana de aviso de la app sigue igual: 300 ms, o 1,2 s para lo que suele preguntar.
  assert.match(computer, /settleAlertDialog\(dialogs, approved, likelyAsks\(label\) \? 1200 : 300\)/);
  assert.match(computer, /needsSpokenYes\(el, label\) && !approved\) return askVoiceConfirmation\("click"/);
  const panel = read('components/gpt-live-panel.tsx');
  assert.match(panel, /!liveComputerNames\.has\(item\.name\) && item\.name !== "list_buttons"\) await settleScreen/);
  const ui = read('lib/live-ui.ts');
  assert.match(ui, /likelyAsks\(target\.label\) && !warning\) await new Promise\(resolve => setTimeout\(resolve, 1500\)\)/);
  const confirm = read('lib/live-voice-confirm.ts');
  assert.match(confirm, /if \(waited >= waitMs\) break;/);
});

test('pantalla rápida: Niza reutiliza la pantalla que devuelve cada acción', async () => {
  const { LIVE_COMPUTER_INSTRUCTION, liveComputerFunctions } = await import('../lib/live-computer-tools.ts');
  assert.match(LIVE_COMPUTER_INSTRUCTION, /vuelve a mirar con look_at_screen solo si/);
  assert.match(liveComputerFunctions.find(f => f.name === 'look_at_screen').description, /ya traen la pantalla nueva/);
});

test('pantalla rápida: «Cargando odontograma…» de una pestaña cuenta como cargando (Codex)', () => {
  const status = text => ({ textContent: text, closest: () => null, getClientRects: () => [1] });
  const root = items => ({ querySelector: () => null, querySelectorAll: selector => (selector === '[role="status"]' ? items : []) });
  assert.equal(screenBusy(root([status('Cargando odontograma…')])), true);
  assert.equal(screenBusy(root([status('Buscando la ficha del paciente…')])), true);
  assert.equal(screenBusy(root([status('✓ Correo enviado')])), false);
  const inNiza = { textContent: 'Cargando…', closest: () => ({}), getClientRects: () => [1] };
  assert.equal(screenBusy(root([inNiza])), false, 'los avisos del propio panel de Niza no cuentan');
  assert.ok(LOADING_TEXT.test('Cargando documentación…'));
});

test("una pantalla quieta espera la ficha solicitada y suelta el observador incluso si no llega", async () => {
  const { settleScreen } = await import("../lib/live-settle.ts");
  const fake = fakeObserver();
  const previous = globalThis.document;
  globalThis.document = { body: {}, querySelector: () => null, querySelectorAll: () => [] };
  try {
    let reads = 0;
    const found = await settleScreen({ minMs: 0, quietMs: 0, ready: () => ++reads > 1 });
    assert.equal(found.settled, true);
    assert.ok(reads > 1);
    assert.equal(fake.count(), 0);
    const absent = await settleScreen({ minMs: 0, quietMs: 0, maxMs: 50, ready: () => false });
    assert.equal(absent.settled, false);
    assert.equal(fake.count(), 0);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

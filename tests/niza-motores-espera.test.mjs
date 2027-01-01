import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE_CONFIRM_MS, EngineSwitch } from '../lib/niza-engines.ts';

// Una confirmación lenta (datos móviles, en el auto) no debe contarse como «la agenda no se cargó» (15-dic-2026).

const tools = [{ name: 'find_patient' }, { name: 'list_agenda' }, { name: 'mark_teeth' }];

test('la espera por omisión es de varios segundos', () => assert.ok(ENGINE_CONFIRM_MS >= 5000));

test('un motor confirmado a los 3 s queda cargado, sin pasar a «todas las funciones» ni fallar', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const engines = new EngineSwitch(event => { sent.push(event); return true; }, tools);
  const pending = engines.select('gestion');
  t.mock.timers.tick(3000);
  engines.handle({ type: 'session.updated', client_event_id: sent[0].event_id });
  const result = await pending;
  assert.equal(result.loaded, true);
  assert.equal(result.engine, 'gestion');
  assert.equal(sent.length, 1, 'una sola carga, sin reintento innecesario');
  assert.equal(engines.engine, 'gestion');
  t.mock.timers.reset();
});

test('sin ninguna confirmación sigue fallando a tiempo y lo dice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engines = new EngineSwitch(() => true, tools);
  const pending = engines.select('gestion');
  t.mock.timers.tick(ENGINE_CONFIRM_MS);
  await Promise.resolve();
  t.mock.timers.tick(ENGINE_CONFIRM_MS);
  const result = await pending;
  assert.equal(result.loaded, false);
  t.mock.timers.reset();
});

test('30-dic · un rechazo después del acuse invalida solo el motor correspondiente', async()=>{
  const events=[];
  const engines=new EngineSwitch(e=>{events.push(e);return true},tools);
  const select=async()=>{
    const p=engines.select('gestion');
    engines.handle({type:'session.updated',client_event_id:events.at(-1).event_id});
    assert.equal((await p).loaded,true);
  };
  await select();
  const reject=()=>engines.handle({type:'error',error:{code:'responses_validation_failed',event_id:events[0].event_id}});
  reject();
  assert.equal(engines.engine,'desconocido');
  await select();
  assert.equal(events.length,2);
  reject();
  assert.equal(engines.engine,'gestion');
});

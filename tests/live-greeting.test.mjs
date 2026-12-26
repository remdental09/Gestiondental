import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASSISTANT_NAME, greetingInstructions, greetingName, OPENER_COUNT, openingPhrase, timeOfDayGreeting, shouldGreetAfterIdle, GREETING_IDLE_MS, RESUME_WITHOUT_GREETING, resumeGreeting, shouldGreetOnStart, liveStartTrigger } from '../lib/live-greeting.ts';

// Chile en diciembre es UTC-3.
const at = (utcHour) => new Date(Date.UTC(2026, 11, 9, utcHour, 0, 0));

test('saluda según la hora de Chile', () => {
  assert.equal(timeOfDayGreeting(at(12)), 'Buenos días'); // 09:00
  assert.equal(timeOfDayGreeting(at(18)), 'Buenas tardes'); // 15:00
  assert.equal(timeOfDayGreeting(at(1)), 'Buenas noches'); // 22:00
  assert.equal(timeOfDayGreeting(at(7)), 'Buenas noches'); // 04:00
});

test('usa el primer nombre, sin títulos ni correos', () => {
  assert.equal(greetingName('Luis Rodríguez Pérez'), 'Luis');
  assert.equal(greetingName('Dr. Luis Rodríguez'), 'Luis');
  assert.equal(greetingName('luis@correo.cl'), '');
  assert.equal(greetingName(null), '');
});

test('rota las frases de apertura y todas dicen el nombre cuando se conoce', () => {
  const phrases = new Set();
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    const phrase = openingPhrase('Luis Rodríguez', pick, at(18));
    assert.match(phrase, /Luis/);
    phrases.add(phrase);
  }
  assert.equal(phrases.size, OPENER_COUNT);
  assert.ok(OPENER_COUNT >= 5);
  assert.ok([...phrases].some(phrase => phrase.includes('Buenas tardes')));
  assert.ok([...phrases].some(phrase => phrase.includes('¿En qué te puedo ayudar')));
});

test('la asistente se llama Niza y lo dice en algunas aperturas y en sus instrucciones', () => {
  assert.equal(ASSISTANT_NAME, 'Niza');
  const phrases = Array.from({ length: OPENER_COUNT }, (_, pick) => openingPhrase('Luis', pick, at(18)));
  assert.ok(phrases.filter(phrase => phrase.includes('Niza')).length >= 2);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /Te llamas Niza/);
});

test('sin nombre conocido no deja comas ni huecos raros', () => {
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    const phrase = openingPhrase(null, pick, at(12));
    assert.doesNotMatch(phrase, /,\s*[.?!]|\s{2}|\s,/);
  }
});

test('la instrucción pide hablar primero y la sesión nueva la recibe al crearla', () => {
  assert.match(greetingInstructions('Luis', 0, at(18)), /Saluda ahora mismo/);
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /const greeting = shouldGreetOnStart\(liveStartTrigger\(input.trigger\), history.available, history.last, now\)/);
  assert.match(session, /greetingInstructions\(speaker\.fullName/);
  assert.match(session, /input: liveStartupInput\(startupGreeting\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  // El envío posterior queda como respaldo para servidores anteriores.
  assert.match(panel, /type: "session\.instructions\.append", event_id: "speakdent_greeting", delegation_id: null/);
  assert.match(panel, /if \(!data.startupSeeded\)/);
});

test('saludo personal solo al primer acceso o tras dos horas completas', () => {
  const now = at(18);
  const previous = ms => new Date(now.getTime() - ms).toISOString();
  assert.equal(shouldGreetAfterIdle(null, now), true);
  assert.equal(shouldGreetAfterIdle(previous(0), now), false);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS - 1), now), false);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS), now), true);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS + 1), now), true);
  assert.equal(shouldGreetAfterIdle(previous(-1), now), false);
  assert.equal(shouldGreetAfterIdle('invalid', now), false);
  assert.match(RESUME_WITHOUT_GREETING, /Saluda en voz alta/);
  assert.match(RESUME_WITHOUT_GREETING, /Evita responder únicamente «Te escucho»/);
  assert.match(RESUME_WITHOUT_GREETING, /tarea pendiente/);
});

test('historial de sesiones personal y previo al registro nuevo', () => {
  const route = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(route, /SELECT MAX\(updated_at\) AS last_activity FROM live_session_usage WHERE owner_id = \?/);
  assert.match(route, /\.bind\(voiceOwner\)\.first/);
  assert.ok(route.indexOf('SELECT MAX(updated_at)') < route.indexOf('INSERT INTO live_session_usage'));
  assert.match(route, /: resumeGreeting\(speaker\.fullName\)/);
});

test('«Niza, despierta» saluda siempre con el nombre, aunque haya hablado hace poco', () => {
  const now = at(18);
  const recent = new Date(now.getTime() - 60_000).toISOString();
  assert.equal(shouldGreetOnStart('wake', true, recent, now), true);
  assert.equal(shouldGreetOnStart('wake', false, null, now), true);
  // El botón mantiene la regla de las dos horas.
  assert.equal(shouldGreetOnStart('button', true, recent, now), false);
  assert.equal(shouldGreetOnStart('button', false, null, now), false);
  assert.equal(shouldGreetOnStart('button', true, null, now), true);
  assert.equal(liveStartTrigger('wake'), 'wake');
  for (const other of [undefined, null, 'WAKE', 'boton', 1, {}]) assert.equal(liveStartTrigger(other), 'button');
  const phrase = greetingInstructions('Luis Rodríguez', 1, now);
  assert.match(phrase, /«Hola, Luis\. ¿En qué te puedo ayudar\?»/);
  assert.doesNotMatch(phrase, /doctor/i);
});

test('la frase de activación abre la sesión marcada como «wake» y el saludo sigue siendo uno solo', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /useNizaWake\(wakeDevice !== "none" && wakeListensHere\(wakePlace\) && wakeReady, \(\) => \{ void startSession\("wake"\); \}/);
  assert.match(panel, /const startSession = async \(trigger: "button" \| "wake" = "button", transport: "voice" \| "text" = "voice", trustedTap = false\)/);
  assert.match(panel, /nizaModeRef\.current, trigger \}\)/);
  // Los botones pasan sólo el indicador del gesto real. El origen sigue siendo «button».
  assert.match(panel, /startSession\("button","voice",event\.isTrusted\)/);
  assert.doesNotMatch(panel, /onClick=\{startSession\}/);
  // Un solo envío del saludo por sesión: se vacía antes de mandarlo.
  assert.equal(panel.match(/event_id: "speakdent_greeting"/g).length, 1);
  assert.match(panel, /const greeting = greetingRef\.current;\s*greetingRef\.current = "";/);
});

test("la reconexión saluda con el nombre del usuario", () => {
  assert.match(resumeGreeting("Dr. Luis Rodríguez"), /Hola, Luis, qué gusto saludarte/);
  assert.doesNotMatch(resumeGreeting(null), /undefined|null/);
});

test("iPhone y Android en Manos libres trasladan el saludo al reproductor",async()=>{
  const {greetingAfterPlayback}=await import("../lib/live-greeting.ts");
  const start={startupVersion:1,greetOnPlayback:true,enginePlatform:"android",mode:"manos"};
  assert.equal(greetingAfterPlayback(start,false),true);
  assert.equal(greetingAfterPlayback({...start,enginePlatform:"ios"},false),true);
  for(const change of [{enginePlatform:"pc"},{mode:"pantalla"},{resumeCall:true},
    {greetOnPlayback:undefined},{greetOnPlayback:"true"},{startupVersion:0}]){
    assert.equal(greetingAfterPlayback({...start,...change},false),false);
  }
  assert.equal(greetingAfterPlayback(start,true),false);
});

test("la sesión de voz parte activa para saludar: solo el modo silencioso espera oír una voz",async()=>{
  const {liveWakePolicy}=await import("../lib/live-greeting.ts");
  assert.deepEqual(liveWakePolicy(false),{});
  assert.deepEqual(liveWakePolicy(true),{wake_policy:{type:"speech"}});
  const route=readFileSync(new URL("../app/api/live/session/route.ts",import.meta.url),"utf8");
  assert.match(route,/\.\.\.liveWakePolicy\(quiet\)/);
  assert.doesNotMatch(route,/^\s*wake_policy:/m);
});

test("Teléfono: el evento de salida por sí solo no acredita voz y el reintento exige silencio medido",async()=>{
 const {watchPhoneGreeting}=await import('../lib/live-greeting.ts');
 for(const mode of ["silence","energy","unknown","input","closed","halo","late"]){
   let now=0,retries=0,active=true,input=false;
   const tasks=[];
   watchPhoneGreeting({active:()=>active,interrupted:()=>input,signal:()=>mode==="halo",
     sample:async()=>{input=mode==="input";active=mode!=="closed";
       return {received:5,remoteDuration:1,remoteEnergy:mode==="unknown"?undefined:mode==="energy"?0.2:0};},
     retry:()=>retries++,report:()=>{},now:()=>now,delay:(fn,ms)=>tasks.push({fn,ms})});
   assert.equal(tasks[0].ms,2400);
   while(tasks.length){const {fn,ms}=tasks.shift();now+=mode==="late"?4000:ms;fn();await new Promise(r=>setImmediate(r));}
   assert.equal(retries,mode==="silence"?1:0,mode);
 }
});

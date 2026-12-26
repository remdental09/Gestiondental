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

test("Teléfono: insiste hasta oír el saludo, sin pisar la voz en camino ni al profesional",async()=>{
 const {watchPhoneGreeting,GREETING_CHECK}=await import('../lib/live-greeting.ts');
 const run=async({heardAt=Infinity,textAt=0,wordsAt=Infinity,noise=[0,0],closedAt=Infinity,energy=true,meter=true,received=5,frozen=false,cure=Infinity,phone="android"}={})=>{
   let now=0;const retries=[],reports=[],tasks=[],rebinds=[];
   watchPhoneGreeting({active:()=>now<closedAt,interrupted:()=>now>=wordsAt,busy:()=>now>=noise[0]&&now<noise[1],
     signal:()=>false,meter:()=>meter,generatedAt:()=>textAt&&now>=textAt?textAt:0,
     sample:async()=>({received:received&&received+now,remoteDuration:frozen&&rebinds.length<cure?1:1+now,...(energy?{remoteEnergy:now>=heardAt?0.2:0}:{})}),
     retry:()=>retries.push(now),...(phone==="android"?{reconnect:()=>rebinds.push(now)}:{}),report:stage=>reports.push(stage),now:()=>now,delay:(fn,ms)=>tasks.push({fn,ms,at:now+ms})});
   assert.equal(tasks[0].ms,GREETING_CHECK.first);
   while(tasks.length){tasks.sort((a,b)=>a.at-b.at);const {fn,at}=tasks.shift();now=at;fn();await new Promise(r=>setImmediate(r));}
   return {retries,reports,rebinds};
 };
 assert.deepEqual(await run({heardAt:1500}),{retries:[],reports:["audio_greeting_verified"],rebinds:[]});
 // Android 19:18: el texto llegó a los 1.964 ms; el reintento a los 2.400 caía sobre la voz en camino.
 assert.deepEqual((await run({textAt:1964,heardAt:2600})).retries,[]);
 const mute=await run({textAt:1964});
 assert.equal(mute.retries.length,GREETING_CHECK.retries);assert.ok(mute.retries[0]>=1964+GREETING_CHECK.afterText);
 assert.equal(mute.reports.at(-1),"audio_greeting_missing");
 assert.deepEqual((await run({heardAt:6000})).reports.at(-1),"audio_greeting_verified");
 // Un ruido aplaza; las palabras y el cierre cancelan.
 assert.ok((await run({noise:[0,4500]})).retries[0]>=4500);
 assert.deepEqual((await run({wordsAt:2000})).retries,[]);
 assert.deepEqual((await run({closedAt:2000})).retries,[]);
 // Safari sin energía informada: vale el medidor local si funciona; sin ninguna medición no se insiste.
 assert.equal((await run({energy:false})).retries.length,GREETING_CHECK.retries);
 assert.deepEqual((await run({energy:false,meter:false})).retries,[]);
 assert.deepEqual((await run({received:0})).retries,[]);
 // Reproductor detenido: se reconecta a los 1,2 s y no a los 7; si vuelve a sonar no se insiste en reconectar.
 const stuck=await run({frozen:true});
 assert.ok(stuck.reports.includes("audio_greeting_stalled"));
 assert.equal(stuck.rebinds[0],1200);assert.equal(stuck.rebinds.length,GREETING_CHECK.reconnects);
 assert.deepEqual((await run({frozen:true,cure:1,heardAt:2000})).rebinds,[1200]);
 // iPhone reproduce bien: solo se registra. Una salida que avanza nunca se reconecta.
 const iphone=await run({frozen:true,phone:"iphone"});
 assert.deepEqual(iphone.rebinds,[]);assert.ok(iphone.reports.includes("audio_greeting_stalled"));
 assert.deepEqual((await run({})).rebinds,[]);
});

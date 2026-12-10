import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VIEW_RETURN_HINT, LIVE_SHOW_IDLE_SECONDS, LIVE_VIEW_INSTRUCTION, liveViewFunctions, liveViewNames, liveViewResult, VIEW_IDLE_NOTICE } from "../lib/live-view.ts";
import { LIVE_IDLE_SECONDS } from "../lib/live-idle.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("mostrando un resultado Niza espera un minuto, no los 15 segundos de siempre", () => {
  assert.equal(LIVE_SHOW_IDLE_SECONDS, 60);
  assert.equal(LIVE_IDLE_SECONDS, 15);
  assert.match(VIEW_IDLE_NOTICE, /60 segundos/);
});

test("las dos órdenes existen, no piden datos y están en las herramientas de Niza", () => {
  assert.deepEqual([...liveViewNames].sort(), ["show_app", "show_microphone"]);
  assert.deepEqual(liveViewFunctions.map(fn => fn.name).sort(), ["show_app", "show_microphone"]);
  for (const fn of liveViewFunctions) assert.deepEqual(fn.parameters.required ?? [], []);
  assert.match(read("../lib/live-clinical.ts"), /liveScreenFunctions, liveViewFunctions, liveNavigationFunctions/);
  assert.match(read("../app/api/live/session/route.ts"), /LIVE_VIEW_INSTRUCTION/);
  assert.match(LIVE_VIEW_INSTRUCTION, /show_app/);
  assert.match(LIVE_VIEW_INSTRUCTION, /No llames show_app por tu cuenta/);
});

test("«muéstrame» y «vuelve al micrófono» solo actúan si hay pantalla del micrófono", () => {
  assert.equal(liveViewResult("show_app", true).shown, true);
  assert.equal(liveViewResult("show_microphone", true).shown, true);
  assert.equal(liveViewResult("show_app", true).changed, true);
  assert.equal(liveViewResult("show_microphone", false).shown, false);
});

test("«muéstrame» con la app ya a la vista no es un fallo ni se repite (registro del 10-dic-2026)", () => {
  // Pantalla grande del computador: no hay pantalla del micrófono, pero lo pedido ya se ve.
  const desktop = liveViewResult("show_app", false);
  assert.equal(desktop.shown, true);
  assert.equal(desktop.changed, false);
  assert.match(desktop.message, /No vuelvas a llamar show_app/);
  // Ya mostrando con la franja: tampoco cambia nada y recuerda cómo volver.
  const strip = liveViewResult("show_app", false, false, true);
  assert.equal(strip.shown, true);
  assert.equal(strip.changed, false);
  assert.match(strip.message, /franja[\s\S]*vuelve al micrófono/);
  // El panel solo cambia la pantalla cuando changed=true.
  assert.match(read("../components/gpt-live-panel.tsx"), /if \(result\.changed\) \{/);
});

test("con un borrador de evolución abierto no se dice que se volvió al micrófono", () => {
  const result = liveViewResult("show_microphone", true, true);
  assert.equal(result.shown, false);
  assert.match(result.message, /borrador/);
  assert.equal(liveViewResult("show_microphone", true, false).shown, true);
  assert.equal(liveViewResult("show_app", true, true).shown, true);
  assert.match(read("../components/gpt-live-panel.tsx"), /launcherUsedRef\.current, !!draftRef\.current,/);
});

test("el panel espera un minuto mientras muestra y vuelve solo al micrófono al terminar", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /liveViewNames\.has\(item\.name\)/);
  assert.match(panel, /Math\.max\(LIVE_IDLE_SECONDS \* 1000, holdSecondsNow\(\) \* 1000\)/);
  assert.match(panel, /viewingRef\.current \? LIVE_SHOW_IDLE_SECONDS : taskIsActive/);
  assert.match(panel, /const holdWhileShowing = \(\) => \{[\s\S]{0,700}idleNoticeNow\(\)[\s\S]{0,120}\}, hold \* 1000\)/);
  assert.match(panel, /if \(!holdWhileShowing\(\)\) \{\s*setIdleNotice\(IDLE_NOTICE\);\s*finishSession\(\);/);
  assert.match(panel, /!sessionOpen && returnToMicRef\.current && launcherUsedRef\.current\) \{ returnToMicRef\.current = false; setLauncher\(true\)/);
  assert.match(panel, /session\.resumed[\s\S]{0,400}viewHoldTimerRef\.current/);
});

test("el profesional sabe qué decir para volver: aviso en pantalla y Niza se lo recuerda", () => {
  assert.match(VIEW_RETURN_HINT, /vuelve al micrófono/);
  assert.match(VIEW_RETURN_HINT, /1 minuto/);
  assert.match(LIVE_VIEW_INSTRUCTION, /recuérdale que puede decir «vuelve al micrófono»/);
  assert.match(liveViewResult("show_app", true).message, /vuelve al micrófono/);
  assert.match(read("../components/gpt-live-panel.tsx"), /niza-return-hint/);
});

test("mientras muestra un resultado el panel es una franja delgada que no tapa la pantalla, y el texto para Niza no se muestra", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /const compactView = floating && sessionOpen && !launcher && launcherUsedRef\.current && !draft && !error;/);
  assert.match(panel, /if \(compactView\) \{/);
  assert.match(panel, /niza-compact-notice/, "un fallo de Niza se ve en la franja");
  assert.match(panel, /data-testid="niza-compact"/);
  assert.match(panel, /data-testid="niza-compact-finish"/);
  assert.match(panel, /setNavigationMessage\(result\.shown \? "" : result\.message\)/);
  const strip = panel.slice(panel.indexOf('data-testid="niza-compact"') - 450, panel.indexOf('data-testid="niza-compact-finish"'));
  assert.doesNotMatch(strip, /gpt-live-credit|creditBar|max-h-|w-\[min/, "la franja no lleva la barra de minutos ni una tarjeta alta");
});

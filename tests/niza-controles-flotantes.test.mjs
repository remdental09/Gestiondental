import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
const help = readFileSync(new URL('../components/help-panel.tsx', import.meta.url), 'utf8');
test('despertar y dormir controlan la escucha y conservan la frase como alternativa', () => {
  assert.match(panel, /anyWakeArmed \? "Dormir a Niza" : phoneWake \? "Con aplausos" : "Despertar a Niza"/);
  assert.match(panel, /if \(anyWakeArmed\) \{ wake\.stop\(\); claps\.stop\(\); rememberPhoneWake\(false\); \}/);
  assert.match(panel, /claps\.enable\(\)/);
  assert.match(panel, /void wake\.enable\(\)/);
  // En el computador el mismo botón arma los aplausos y la frase; en el teléfono se elige una.
  assert.match(panel, /claps\.enable\(\);[\s\S]{0,260}if \(phoneWake\) \{ wake\.stop\(\); rememberPhoneWake\(false\); \} else void wake\.enable\(\);/);
  assert.match(panel, /wake\.armed && wakeListening && <p[^>]*>Di «Niza, despierta»\./);
  assert.doesNotMatch(panel, /Apagar escucha por frase/);
});
test('el control de despertar queda debajo del asistente y el diagnóstico se despliega a petición', () => {
  const floating = panel.slice(panel.indexOf('if (floating && !sessionOpen && !draft && !error && !chatOpen) {'));
  assert.ok(floating.indexOf('data-testid="gpt-live-floating-start"') < floating.indexOf('{wakeControl(!desktopDock)}'));
  const detail = panel.slice(panel.indexOf('<details className={compact'), panel.indexOf('</details>'));
  assert.match(detail, /<summary/);
  assert.match(detail, /onClick=\{wake\.testPhrase\}/);
  assert.match(detail, /onClick=\{wake\.clearDiagnostic\}/);
});
test('ayuda es un botón circular sin texto persistente', () => {
  const button = help.match(/<button\b[^\n]*data-testid="help-open"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert.ok(button);
  assert.match(button, /size-9/);
  assert.match(button, /rounded-full/);
  assert.match(button, /<CircleHelp\b/);
  assert.match(button, /aria-label="Abrir Ayuda"/);
  assert.doesNotMatch(button, /<span/);
});

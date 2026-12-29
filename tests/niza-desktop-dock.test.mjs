import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const dock = source('components/niza-desktop-dock.tsx');
const panel = source('components/gpt-live-panel.tsx');
const page = source('app/page.tsx');

test('el acceso de PC está abajo a la derecha, sobre Ayuda, cerrado por defecto', () => {
  const header = page.slice(page.indexOf('<header ref={headerRef}'), page.indexOf('</header>', page.indexOf('<header ref={headerRef}')));
  assert.doesNotMatch(header, /niza-desktop-dock/);
  assert.match(page, /<\/header>\s*\{phoneDevice===false&&<div ref=\{setNizaDesktopDock\} data-testid="niza-desktop-dock" className="fixed bottom-\[[^"]+\] right-4/);
  assert.match(page, /phoneDevice===false\?"pb-28":"pb-16"/);
  assert.match(dock, /absolute bottom-full right-0/);
  assert.match(page, /<GptLivePanel[^\n]*desktopDock=\{nizaDesktopDock\}/);
  assert.match(panel, /wakeDevice !== "phone" && desktopDock !== undefined/);
  assert.match(panel, /createPortal\([\s\S]*?<\/NizaDesktopDock>, desktopDock\)/);
  assert.match(dock, /useState\(false\)/);
  assert.match(dock, /hidden=\{!open\}/);
  assert.doesNotMatch(dock, /fixed bottom|fixed inset/);
});

test('puede cerrar sin bloquear clics ni perder los controles; el rescate activo permanece visible', () => {
  assert.match(dock, /pointerdown", onPointer, true/);
  assert.doesNotMatch(dock, /preventDefault\(|stopPropagation\(|onBlur=/);
  assert.match(dock, /event.key === "Escape"/);
  assert.match(dock, /trigger.current\?\.focus\(\)/);
  assert.match(dock, /\{children\}/);
  assert.match(dock, /expanded \|\| forceOpen/);
  assert.match(panel, /forceOpen=\{rescueState === "asking" \|\| rescueState === "sharing"\}/);
  const idle = panel.slice(panel.indexOf('if (floating && !sessionOpen && !draft && !error && !chatOpen) {'), panel.indexOf('return (\n    <section style={floating'));
  for (const marker of ['NizaDesktopTask', 'niza-zoom', 'niza-mode-toggle', 'gpt-live-floating-start', 'Escribir a Niza', 'wakeControl(!desktopDock)', '{rescueControl}']) assert.ok(idle.includes(marker), marker);
  assert.match(idle, /DESKTOP_QUIET_VOICE_AVAILABLE && wakeDevice === "desktop"[^\n]*\n\s*<NizaDesktopTask/);
  assert.match(idle, /\{idleControls\}/);
  assert.match(idle, /\{idleAudio\}\{desktopDock/);
  assert.match(idle, /phoneWake \? <button/);
});

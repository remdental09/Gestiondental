import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Inicio muestra el post-it de recordatorios en la esquina y baja a la lista al tocarlo", () => {
  const page = read("app/page.tsx");
  assert.match(page, /section==="Inicio"&&<ReminderPostIt items=\{reminders\.items\} now=\{reminders\.now\}\/>/);
  const src = read("components/reminders.tsx");
  assert.match(src, /export function ReminderPostIt/);
  assert.match(src, /scrollIntoView/);
  assert.match(src, /id="recordatorios-panel"/);
  assert.match(src, /y \{more\} más…/);
  assert.match(src, /slice\(0, 2\)/);
});

test("el vuelo del post-it es CSS puro, con sombra que se afila, doblez y respeta «reducir movimiento»", () => {
  const css = read("app/globals.css");
  assert.match(css, /@keyframes postit-fly/);
  assert.match(css, /drop-shadow/);
  assert.match(css, /--postit-f/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.postit-fly, \.postit-tape \{ animation: none/);
  assert.doesNotMatch(css.slice(css.indexOf("Post-it de recordatorios")), /overflow-x:\s*(auto|scroll)/);
});

test("el post-it no tapa botones: en celular se reserva su alto y desde md va en la fila", () => {
  const page = read("app/page.tsx");
  assert.match(page, /max-md:min-h-\[176px\]/);
  assert.match(read("components/reminders.tsx"), /md:static/);
});

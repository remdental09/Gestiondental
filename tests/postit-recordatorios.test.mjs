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

import { KEYS, sampleKeys, wrapText, startPostIt } from "../lib/postit-gl.ts";

test("el vuelo 3D empieza fuera de la pantalla y termina pegado, casi recto y sin flexión", () => {
  const start = sampleKeys(0), end = sampleKeys(1);
  assert.ok(start[0] > 250 && start[1] > 300, "entra desde arriba a la derecha, fuera de la hoja");
  assert.deepEqual(end.slice(0, 3).map(Math.abs), [0, 0, 0]);
  assert.ok(Math.abs(end[5] + 0.052) < 1e-9, "queda inclinado 3° como el resto del diseño");
  assert.equal(end[6], 0, "sin flexión al pegarse");
  assert.ok(end[8] > 0 && end[8] <= 24, "queda una esquina enrollada pequeña");
  assert.equal(KEYS[KEYS.length - 1][0], 1);
  // La trayectoria es continua: ningún salto grande entre cuadros.
  let prev = sampleKeys(0);
  for (let i = 1; i <= 200; i++) { const cur = sampleKeys(i / 200); assert.ok(Math.abs(cur[0] - prev[0]) < 40 && Math.abs(cur[1] - prev[1]) < 40); prev = cur; }
});

test("el texto del post-it se parte en 2 líneas como máximo y agrega «…» si sobra", () => {
  const measure = value => value.length * 6;
  assert.deepEqual(wrapText("Llamar al laboratorio por la corona", 130, 2, measure), ["Llamar al laboratorio", "por la corona"]);
  const long = wrapText("Probable: cirugía de Ana Prueba: revisar insumos e instrumental completo", 130, 2, measure);
  assert.equal(long.length, 2);
  assert.ok(long[1].endsWith("…"));
  assert.ok(long.every(line => measure(line) <= 130));
});

test("sin WebGL2 el post-it devuelve null y queda la versión CSS", () => {
  const canvas = { getContext: () => null };
  assert.equal(startPostIt(canvas, { content: { title: "x", rows: [], more: 0 }, animate: true, reduceMotion: false, rightPad: 24, topPad: 150 }), null);
});

test("el post-it 3D es diferido (import dinámico) y la versión CSS sigue como respaldo", () => {
  const src = read("components/reminders.tsx");
  assert.match(src, /import\("@\/lib\/postit-gl"\)/);
  assert.doesNotMatch(src, /from "@\/lib\/postit-gl"/);
  assert.match(src, /postit-gl/);
  assert.match(src, /reduceMotion/);
});

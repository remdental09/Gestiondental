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
  assert.match(src, /slice\(0, 3\)/);
});

test("el vuelo del post-it es CSS puro, con sombra que se afila, doblez y respeta «reducir movimiento»", () => {
  const css = read("app/globals.css");
  assert.match(css, /@keyframes postit-fly/);
  assert.match(css, /drop-shadow/);
  assert.match(css, /--postit-f/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.postit-fly, \.postit-tape \{ animation: none/);
  assert.doesNotMatch(css.slice(css.indexOf("Post-it de recordatorios")), /overflow-x:\s*(auto|scroll)/);
});

test("el post-it va en la fila del encabezado (su alto empuja los botones, no los tapa) y no recorta el mensaje", () => {
  const page = read("app/page.tsx");
  assert.match(page, /max-md:order-1 max-md:self-start/);
  assert.match(page, /max-md:order-3/);
  const src = read("components/reminders.tsx");
  assert.match(src, /max-md:order-2 md:order-last/);
  assert.doesNotMatch(src.slice(src.indexOf("export function ReminderPostIt")), /line-clamp/);
  assert.match(src, /measurePostIt/);
});

import { KEYS, MAX_HEIGHT, layoutPostIt, sampleKeys, wrapText, startPostIt } from "../lib/postit-gl.ts";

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
  assert.equal(startPostIt(canvas, { content: { title: "x", rows: [], more: 0, height: 176 }, animate: true, reduceMotion: false, rightPad: 24, topPad: 150 }), null);
});

test("el post-it 3D es diferido (import dinámico) y la versión CSS sigue como respaldo", () => {
  const src = read("components/reminders.tsx");
  assert.match(src, /import\("@\/lib\/postit-gl"\)/);
  assert.doesNotMatch(src, /from "@\/lib\/postit-gl"/);
  assert.match(src, /postit-gl/);
  assert.match(src, /reduceMotion/);
});

const measure = { body: value => value.length * 6, meta: value => value.length * 5 };

test("el papel muestra el mensaje completo en varias líneas, con paciente y fecha, y su alto se ajusta al contenido", () => {
  const largo = "Para que viene, recordar que tengo que llevar los insumos del implante y revisar el consentimiento firmado";
  const uno = layoutPostIt("Recordatorios · 1", [{ text: largo, meta: "Ana Prueba Soto · mar 15 dic" }], measure);
  assert.equal(uno.rows.length, 1);
  assert.equal(uno.more, 0);
  assert.ok(uno.rows[0].lines.length >= 3, "el mensaje se parte en varias líneas");
  assert.ok(!uno.rows[0].lines.join(" ").includes("…"), "sin recortar con puntos suspensivos");
  assert.equal(uno.rows[0].lines.join(" "), largo);
  assert.ok(uno.rows[0].meta.join(" ").includes("Ana Prueba Soto"));
  const corto = layoutPostIt("Recordatorios · 1", [{ text: "Llamar", meta: "mar 15 dic" }], measure);
  assert.ok(uno.height > corto.height, "un mensaje largo agranda el papel");
  assert.ok(corto.height < 120, "uno corto no deja papel vacío");
});

test("si no caben todos, el papel crece hasta un máximo y el resto queda en «y N más…»", () => {
  const items = Array.from({ length: 8 }, (_, n) => ({ text: `Recordatorio número ${n + 1} con un texto bastante largo para ocupar varias líneas`, meta: "Juan Pérez · lun 14 dic" }));
  const out = layoutPostIt("Recordatorios · 8", items, measure);
  assert.ok(out.height <= MAX_HEIGHT);
  assert.ok(out.rows.length >= 1 && out.rows.length < 8);
  assert.equal(out.rows.length + out.more, 8);
  const un = layoutPostIt("x", [{ text: "a ".repeat(400), meta: "b" }], measure);
  assert.equal(un.rows.length, 1, "al menos uno se muestra aunque sea larguísimo");
  assert.ok(un.height <= MAX_HEIGHT);
});

test("la X cierra el post-it solo hasta la próxima recarga y el vuelo se repite en cada inicio", () => {
  const src = read("components/reminders.tsx");
  const post = src.slice(src.indexOf("export function ReminderPostIt"), src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.match(post, /data-testid="reminder-postit-close"/);
  assert.match(post, /setDismissed\(true\)/);
  assert.doesNotMatch(post, /localStorage|sessionStorage/, "el cierre no se guarda: reaparece al recargar");
  assert.match(post, /let postItPlayed = false/, "el vuelo es por carga de la app, así que se repite en cada inicio o recarga");
  assert.match(read("app/globals.css"), /\.postit-x \{ animation/);
});

test("el formulario de recordatorio muestra el mensaje completo: área de texto que crece, letra pequeña, sin una sola línea", () => {
  const src = read("components/reminders.tsx");
  const form = src.slice(src.indexOf("¿Qué hay que recordar?"), src.indexOf("reminder-dictate"));
  assert.match(form, /<textarea/);
  assert.match(form, /data-testid="reminder-text"/);
  assert.match(form, /text-sm/);
  assert.match(form, /overflow-hidden/);
  assert.doesNotMatch(form, /<Input/);
  assert.match(src, /box\.style\.height = `\$\{box\.scrollHeight/);
  const row = src.slice(src.indexOf('data-testid="reminder-row"'), src.indexOf('data-testid="reminder-row-patient"'));
  assert.doesNotMatch(row, /truncate|line-clamp/);
});


test("al agregar o editar otro recordatorio, el papel HTML no queda oculto por el contexto WebGL anterior", () => {
  const src = read("components/reminders.tsx");
  const post = src.slice(src.indexOf("export function ReminderPostIt"), src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.ok(post.includes("dismissed || postItPlayed"), "no se reinicia WebGL tras el primer vuelo");
  assert.ok(post.includes("glFrame?.signature === signature"), "un dibujo viejo no oculta el texto nuevo");
  assert.ok(post.includes("key={signature} ref={canvasRef}"), "cada contenido tiene un lienzo distinto");
  assert.ok(post.includes('addEventListener("webglcontextlost", fallback)'));
  assert.ok(post.includes("setGlFrame(null)"), "al fallar o terminar el vuelo vuelve el HTML");
  assert.ok(post.includes("setTimeout(fallback, mod.DUR * 1000 + 350)"));
  assert.ok(post.includes('visibility: gl ? "visible" : "hidden"'), "el lienzo inactivo no tapa la nota");
  assert.match(read("app/globals.css"), /\.postit-static \.postit-fly, \.postit-static \.postit-tape, \.postit-static \.postit-x \{ animation: none; \}/);
  const first = { text: "Llamar al laboratorio", meta: "Nota" };
  const second = { text: "Revisar insumos", meta: "Nota" };
  const before = layoutPostIt("Recordatorios · 1", [first], measure);
  const after = layoutPostIt("Recordatorios · 2", [first, second], measure);
  assert.equal(before.rows.length, 1);
  assert.equal(after.rows.length, 2);
  assert.equal(after.rows[1].lines.join(" "), second.text);
});

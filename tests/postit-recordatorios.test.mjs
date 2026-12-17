import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Inicio muestra una tarjeta por recordatorio y abre su texto completo al tocarla", () => {
  const page = read("app/page.tsx");
  assert.ok(page.includes('section==="Inicio"&&<ReminderPostIt items={reminders.items} now={reminders.now}/>'));
  const src = read("components/reminders.tsx");
  assert.match(src, /export function ReminderPostIt/);
  assert.ok(src.includes("scrollIntoView"));
  assert.ok(src.includes('id="recordatorios-panel"'));
  assert.ok(src.includes('id={`recordatorio-${item.id}`}'));
  assert.ok(src.includes('shown.map((item, slot) => <IndividualPostIt key={item.id}'));
  assert.ok(src.includes('Ver recordatorio completo:'));
  assert.ok(src.includes('+{more} más · Ver todos'));
});

test("el vuelo del post-it es CSS puro, con sombra que se afila, doblez y respeta «reducir movimiento»", () => {
  const css = read("app/globals.css");
  assert.match(css, /@keyframes postit-fly/);
  assert.match(css, /drop-shadow/);
  assert.match(css, /--postit-f/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.postit-fly, \.postit-tape \{ animation: none/);
  assert.doesNotMatch(css.slice(css.indexOf("Post-it de recordatorios")), /overflow-x:\s*(auto|scroll)/);
});

test("los post-it quedan en una fila adaptable y el texto largo abre el recordatorio completo", () => {
  const page = read("app/page.tsx");
  assert.match(page, /max-md:order-1 max-md:self-start/);
  assert.match(page, /max-md:order-3/);
  const src = read("components/reminders.tsx");
  assert.match(src, /max-md:order-2 md:order-last/);
  assert.match(src, /makeCardTexture/);
  assert.ok(src.includes('title={item.text}'));
  const css = read("app/globals.css");
  assert.ok(css.includes('repeat(var(--paper-count), minmax(0, 144px))'));
  assert.ok(css.includes('repeat(var(--paper-count), minmax(0, 1fr))'));
  assert.ok(css.includes('max-width: 359px'));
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

test("cada X solo oculta su tarjeta hasta la próxima recarga", () => {
  const src = read("components/reminders.tsx");
  const post = src.slice(src.indexOf("const postItPlayed"), src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.ok(post.includes('data-testid="reminder-postit-close"'));
  assert.ok(post.includes("postItDismissed.add(item.id)"));
  assert.ok(post.includes("setDismissed(previous => new Set([...previous, item.id]))"));
  assert.doesNotMatch(post, /localStorage|sessionStorage|onAct\(/);
  assert.ok(post.includes("const postItPlayed = new Set"));
  assert.ok(read("app/globals.css").includes(".postit-card .postit-card-close"));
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


test("al agregar o editar otro recordatorio, un canvas anterior no puede ocultar el texto nuevo", () => {
  const src = read("components/reminders.tsx");
  const post = src.slice(src.indexOf("const postItPlayed"), src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.ok(post.includes("postItPlayed.has(item.id)"));
  assert.ok(post.includes("glFrame?.signature === signature"));
  assert.ok(post.includes("key={`${signature}:${layoutVersion}`} ref={canvasRef}"));
  assert.ok(post.includes('addEventListener("webglcontextlost", fallback)'));
  assert.ok(post.includes("setGlFrame(null)"));
  assert.ok(post.includes("setSettled(true)"));
  assert.ok(post.includes('visibility: gl ? "visible" : "hidden"'));
  assert.ok(post.includes('durationMs: POSTIT_DURATION_MS, delayMs: animate ? delay : 0'));
  assert.ok(post.includes('if (!run) { fallback(); return; }'));
  assert.ok(post.includes('onClose={() => {'));
});


import { POSTIT_COLORS, POSTIT_DURATION_MS, POSTIT_MAX_VISIBLE, POSTIT_MAX_VISIBLE_MOBILE, postItColumns, postItDelay, postItPalette, postItPreview, visiblePostIts } from "../lib/postit-display.ts";

test("dos y tres recordatorios usan tarjetas separadas y colores distintos desde el segundo", () => {
  const one = [{ id: 1, text: "Llamar al laboratorio" }];
  const two = [...one, { id: 2, text: "Revisar instrumental" }];
  const three = [...two, { id: 3, text: "Confirmar entrega" }];
  for (const pending of [one, two, three]) {
    const { shown, more } = visiblePostIts(pending, new Set());
    assert.equal(shown.length, pending.length);
    assert.equal(more, 0);
    assert.equal(new Set(shown.map((_, slot) => POSTIT_COLORS[slot].light)).size, shown.length);
  }
  assert.ok(postItDelay(0) < postItDelay(1) && postItDelay(1) < postItDelay(2));
  assert.ok(POSTIT_DURATION_MS + postItDelay(2) <= 2300);
});

test("cerrar una tarjeta no borra el recordatorio ni oculta las otras; aparecen los siguientes pendientes", () => {
  const pending = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, eventDay: "2026-12-20" }));
  const before = visiblePostIts(pending, new Set(), 3);
  assert.deepEqual(before.shown.map(i => i.id), [1, 2, 3]);
  assert.equal(before.more, 2);
  const after = visiblePostIts(pending, new Set([2]), 3);
  assert.deepEqual(after.shown.map(i => i.id), [1, 3, 4]);
  assert.equal(after.more, 1);
  assert.equal(pending.length, 5);
  assert.equal(visiblePostIts(pending, new Set([1,2,3,4,5])).shown.length, 0);
});

test("Inicio muestra hasta 10 post-it en escritorio y 6 en celular (Luis, 16-dic: «me salen solo 3»)", () => {
  assert.equal(POSTIT_MAX_VISIBLE, 10);
  assert.equal(POSTIT_MAX_VISIBLE_MOBILE, 6);
  const pending = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, eventDay: "2026-12-2" + index }));
  const all = visiblePostIts(pending, new Set());
  assert.equal(all.shown.length, 8);
  assert.equal(all.more, 0);
  const many = Array.from({ length: 14 }, (_, index) => ({ id: index + 1, eventDay: "2026-12-1" + (index % 10) }));
  assert.deepEqual(visiblePostIts(many, new Set()).shown.length, 10);
  assert.equal(visiblePostIts(many, new Set()).more, 4);
  assert.equal(visiblePostIts(many, new Set(), POSTIT_MAX_VISIBLE_MOBILE).shown.length, 6);
  assert.equal(visiblePostIts(many, new Set(), POSTIT_MAX_VISIBLE_MOBILE).more, 8);
  // Rejilla: 5 columnas en escritorio, 3 en celular; nunca más columnas que papeles.
  assert.deepEqual([1, 3, 5, 8, 10].map(n => postItColumns(n)), [1, 3, 5, 5, 5]);
  assert.deepEqual([1, 2, 6].map(n => postItColumns(n, true)), [1, 2, 3]);
  // Colores: ningún papel repite el color del de al lado ni del de arriba.
  for (const columns of [5, 3, 2]) {
    for (let slot = 1; slot < 10; slot++) {
      const color = postItPalette(slot, columns).light;
      if (slot % columns) assert.notEqual(color, postItPalette(slot - 1, columns).light, `al lado, ${columns} columnas, papel ${slot}`);
      if (slot >= columns) assert.notEqual(color, postItPalette(slot - columns, columns).light, `arriba, ${columns} columnas, papel ${slot}`);
    }
  }
  // Con 10 papeles el último sale en menos de ~3 s, no en 10 × 280 ms.
  assert.ok(POSTIT_DURATION_MS + postItDelay(9, 10) <= 3100);
  assert.equal(postItDelay(2, 3), postItDelay(2));
});

test("las «Solo nota» sin fecha también salen arriba aunque haya muchos recordatorios con fecha", () => {
  const dated = Array.from({ length: 12 }, (_, index) => ({ id: index + 1, eventDay: "2026-12-" + String(17 + index) }));
  const notes = [{ id: 100, eventDay: "" }, { id: 101, eventDay: "" }];
  const { shown, more } = visiblePostIts([...dated, ...notes], new Set());
  assert.equal(shown.length, 10);
  assert.ok(shown.some(item => item.id === 100) && shown.some(item => item.id === 101), "las dos notas quedan visibles");
  assert.equal(more, 4);
  const manyNotes = Array.from({ length: 9 }, (_, index) => ({ id: 200 + index, eventDay: "" }));
  const mixed = visiblePostIts([...dated.slice(0, 9), ...manyNotes], new Set());
  assert.equal(mixed.shown.filter(item => !item.eventDay).length, 5, "notas: hasta la mitad de los lugares");
  assert.equal(mixed.shown.filter(item => item.eventDay).length, 5);
  // Si hay pocos fechados, las notas ocupan el resto.
  const fewDated = visiblePostIts([...dated.slice(0, 2), ...manyNotes], new Set());
  assert.equal(fewDated.shown.length, 10);
  assert.equal(fewDated.shown.filter(item => item.eventDay).length, 2);
});

test("la vista compacta no altera el recordatorio completo y limita el texto largo", () => {
  const long = "Revisar instrumental y documentación ".repeat(12);
  const preview = postItPreview(long);
  assert.ok(preview.endsWith("…"));
  assert.ok(Array.from(preview).length <= 110);
  assert.equal(postItPreview("Llamar al laboratorio"), "Llamar al laboratorio");
  assert.ok(long.length > preview.length);
});


test("WebGL se intenta también en móviles y se escala al ancho de cada papel", () => {
  const src = read("components/reminders.tsx");
  const post = src.slice(src.indexOf("const postItPlayed"), src.indexOf("export function LegacyAutoRemindersCleanup"));
  assert.ok(post.includes("canvas.parentElement?.clientWidth"));
  assert.ok(post.includes("cardWidth / mod.PW"));
  assert.ok(post.includes("if (!canvas || !snapshot || !note)"));
  assert.ok(!post.includes("(min-width: 768px)"));
  const css = read("app/globals.css");
  assert.ok(!css.includes(".postit-card-canvas { display: none; }"));
  assert.ok(post.includes("prefers-reduced-motion: reduce"));
});


test("el texto del pósit fijo es completo, con tipografía compacta y sin recorte de líneas", () => {
  const src = read("components/reminders.tsx");
  assert.ok(src.includes('<span className="postit-card-preview">{item.text}</span>'));
  const css = read("app/globals.css");
  const rules = [...css.matchAll(/\.postit-card \.postit-card-preview\s*\{([^}]+)\}/g)].map(m => m[1]);
  assert.ok(rules.some(rule => rule.includes("font-size: 11px")));
  assert.ok(rules.some(rule => rule.includes("font-size: 10px")));
  assert.ok(rules.every(rule => !/line-clamp|overflow:\s*hidden/.test(rule)));
});


test("al aterrizar, se conserva el último fotograma WebGL y se libera el contexto sin sustituirlo por CSS", () => {
  const src = read("components/reminders.tsx");
  const engine = read("lib/postit-gl.ts");
  const css = read("app/globals.css");
  assert.ok(src.includes("ctx.drawImage(source, 0, 0)"));
  assert.ok(src.includes('phase: "frozen"'));
  assert.ok(src.includes("postit-static postit-frozen"));
  assert.ok(src.includes("makeCardTexture(note, palette)"));
  assert.ok(src.includes("canvas.removeEventListener(\"webglcontextlost\", fallback)"));
  assert.ok(engine.includes("else options.onSettled?.(canvas)"));
  assert.ok(css.includes(".postit-card.postit-frozen .postit-fly { opacity: 0; animation: none; }"));
});


test("la limpieza heredada de marcas del navegador nunca elimina recordatorios", () => {
  const cleanup = readFileSync(new URL("../components/reminders.tsx", import.meta.url), "utf8").split("export function LegacyAutoRemindersCleanup")[1];
  assert.ok(cleanup);
  assert.doesNotMatch(cleanup, /action:\s*["']remove|\bact\s*\(|\bfetch\s*\(/);
  assert.match(cleanup, /localStorage\.removeItem\("gd-prep-auto-map"\)/);
});

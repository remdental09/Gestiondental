import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("los diálogos no se ensanchan más que la pantalla del teléfono (columna de grilla con minmax(0,1fr))", () => {
  assert.match(read("components/ui/dialog.tsx"), /z-50 grid w-full max-w-\[calc\(100%-2rem\)\] grid-cols-\[minmax\(0,1fr\)\]/);
});

test("el diálogo del dictado no desborda en horizontal y su fecha y nota ocupan solo el ancho disponible", () => {
  const dictation = read("components/clinical-dictation.tsx");
  assert.match(dictation, /overflow-y-auto overflow-x-hidden overscroll-contain/);
  assert.match(dictation, /type="date" aria-label="Fecha de atención"/);
  assert.match(dictation, /className="mt-1 w-full min-w-0 max-w-full" type="date"/);
  assert.match(dictation, /<Textarea className="mt-2 min-h-56 w-full min-w-0 max-w-full/);
});

test("«Nueva evolución» da la ventana al registro clínico: pantalla completa en el teléfono y botones sobre el teclado", () => {
  const dialog = read("components/note-dialog.tsx");
  assert.match(dialog, /max-sm:h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0/);
  assert.match(dialog, /aria-label="Registro clínico"[^\n]*className="field-sizing-fixed min-h-28 min-w-0 flex-1 resize-none text-base/);
  assert.match(dialog, /window\.visualViewport/);
  assert.match(dialog, /data-testid="note-dictate-ai"/);
  assert.ok(!dialog.includes("Cancelar"), "se cierra con la X: sin una segunda fila de botones");
  const page = read("app/page.tsx");
  assert.match(page, /<NoteDialog open=\{modal==="note"\}[^\n]*onSave=\{save\} onClose=\{resetModal\}/);
  assert.match(page, /<Dialog open=\{modal!==null&&modal!=="note"\}/);
});

test("evolución manual: cerrar no tapa al paciente y los botones permanecen fuera del área de scroll", () => {
  const dialog = read("components/note-dialog.tsx");
  assert.match(dialog, /showCloseButton=\{false\}/);
  const header = dialog.slice(dialog.indexOf("<DialogHeader"), dialog.indexOf("</DialogHeader>"));
  assert.match(header, /Paciente:/);
  assert.match(header, /<DialogClose asChild>/);
  assert.match(header, /min-w-0 flex-1/);
  assert.match(header, /break-words/);
  assert.doesNotMatch(header, /sticky|absolute|-mb-|truncate/);
  assert.match(dialog, /min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden/);
  assert.match(dialog, /grid shrink-0 grid-cols-2[^\n]*data-testid="note-actions"/);
  assert.ok(dialog.indexOf('data-testid="note-actions"') > dialog.indexOf('data-testid="note-fields"'));
  assert.match(dialog, /safe-area-inset-top/);
  assert.match(dialog, /safe-area-inset-bottom/);
  assert.match(dialog, /htmlFor="note-record"/);
});

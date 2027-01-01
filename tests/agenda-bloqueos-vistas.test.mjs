import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("cada mosaico semanal ofrece bloquear y desbloquear un día y conserva permiso de asistente", () => {
  const page = read("app/page.tsx");
  const mosaics = [...page.matchAll(/<WeeklyAgendaMosaic[\s\S]*?\/>/g)].map(m => m[0]);
  assert.ok(mosaics.length >= 3);
  for (const mosaic of mosaics) assert.match(mosaic, /onBlockDay=\{spaceRole==="asistente"\?undefined:openBlockDay\}/);
  assert.match(page, /data-testid="agenda-day-block"/);
  assert.match(page, /data-testid="weekly-agenda-block"/);
  assert.match(page, /blocksOn\(blocked.blocks,day.key\)/);
});
test("la ventana de agendar permite bloquear sin perder el borrador y la miniatura marca los bloqueos", () => {
  const page = read("app/page.tsx");
  const mini = read("components/appointment-week-mini.tsx");
  assert.match(page, /data-testid="appt-block-day"/);
  assert.match(page, /open=\{!!newAppt&&!blockSeed\}/);
  assert.match(page, /<AgendaBlockDialog seed=\{blockSeed\} onClose=\{\(\)=>setBlockSeed\(null\)\}/);
  assert.match(mini, /data-testid="appt-week-day-block"/);
  assert.match(mini, /onBlockDay\(key\)/);
  assert.match(mini, /data-testid="appt-week-block"/);
  assert.match(mini, /freeSummary\(busy\(activeDay\)\)/);
  assert.match(mini, /conflictsWith\(busy\(proposed.day\), proposed\)/);
});
test("las vistas usan lectura limitada al espacio y el mismo servidor de bloques", () => {
  const reader = read("app/api/agenda-box/blocks/route.ts");
  const dialog = read("components/agenda-block-dialog.tsx");
  const route = read("app/api/agenda-box/route.ts");
  assert.match(reader, /listBlocks\(user.userId, from, to\)/);
  assert.match(reader, /listBoxes\(user.userId\)/);
  assert.doesNotMatch(reader, /loadBoxAppointments|syncAppEventsFromGoogle/);
  assert.match(dialog, /fetch\("\/api\/agenda-box",/);
  const day = read("components/agenda-box-day.tsx");
  for (const ui of [dialog,day]) assert.match(ui, /Motivo del bloqueo \(opcional\)/);
  assert.doesNotMatch(dialog, /canSave = .*reason/);
  assert.doesNotMatch(day, /required value=\{blockReason\}|!blockReason.trim/);
  assert.doesNotMatch(route, /Indica el motivo del bloqueo/);
  assert.match(dialog, /occurrenceDay: day/);
  assert.match(dialog, /window.dispatchEvent\(new Event\(AGENDA_CHANGED\)\)/);
  assert.match(route, /agendaActionDenied\(role, body.action\)/);
  assert.match(route, /addBlock\(owner, body, true\)/);
});

test("el selector de períodos se usa en las dos ventanas de bloqueo y muestra rango, atajos y explicación",()=>{
 const period=read("components/agenda-block-period.tsx");
 for(const path of ["components/agenda-block-dialog.tsx","components/agenda-box-day.tsx"])assert.match(read(path),/<AgendaBlockPeriod /);
 assert.match(period,/Tramo de fechas/);
 assert.match(period,/Hasta el día \(inclusive\)/);
 assert.match(period,/addDays\(day,n-1\)/);
 assert.match(period,/1 semana/);
 assert.match(period,/2 semanas/);
 assert.match(period,/selecciona la fecha final/i);
 assert.match(period,/se incluyen ambos extremos/);
});

test("la lectura de bloqueos conserva el fallo y permite reintentar sin habilitar guardado", () => {
  const reader = read("app/api/agenda-box/blocks/route.ts");
  const hook = read("components/use-agenda-blocks.ts");
  const dialog = read("components/agenda-block-dialog.tsx");
  assert.match(reader, /status: 503/);
  assert.match(hook, /res\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(hook, /loaded: Boolean\(data\) && !error/);
  assert.match(dialog, /canSave = data.loaded/);
  assert.match(dialog, /onClick=\{data.retry\}/);
});

test("las migraciones D1 de agenda no comparten promesas pendientes entre solicitudes", () => {
  const box = read("app/box-db.ts");
  const pro = read("app/professionals-db.ts");
  assert.match(box, /let boxSchemaReady = false/);
  assert.match(box, /if \(boxSchemaReady\) return/);
  assert.match(box, /boxSchemaReady = true/);
  assert.doesNotMatch(box, /boxSchema \?\?=/);
  assert.match(pro, /let ready = false/);
  assert.match(pro, /if \(!ready\)/);
  assert.match(pro, /ready = true/);
  assert.doesNotMatch(pro, /ready \?\?=/);
});

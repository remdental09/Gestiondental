import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaWeekDays, mondayOfAgendaWeek, santiagoDateISO, shiftAgendaWeek } from '../app/agenda-week.ts';

test('viernes, sábado y domingo muestran la semana que contiene sus citas', () => {
  assert.equal(mondayOfAgendaWeek('2026-10-30'), '2026-10-26');
  assert.equal(mondayOfAgendaWeek('2026-10-31'), '2026-10-26');
  assert.equal(mondayOfAgendaWeek('2026-11-01'), '2026-10-26');
  assert.equal(mondayOfAgendaWeek('2026-12-12'), '2026-12-07');
  assert.equal(mondayOfAgendaWeek('2026-10-26'), '2026-10-26');
  assert.equal(mondayOfAgendaWeek('2026-11-02'), '2026-11-02');
});

test('la medianoche del sábado en Santiago no usa la fecha UTC', () => {
  const saturdayAfterMidnight = new Date('2026-10-31T03:13:00.000Z');
  assert.equal(santiagoDateISO(saturdayAfterMidnight), '2026-10-31');
  assert.equal(mondayOfAgendaWeek(santiagoDateISO(saturdayAfterMidnight)), '2026-10-26');
  const fridayEvening = new Date('2026-10-31T02:59:00.000Z');
  assert.equal(santiagoDateISO(fridayEvening), '2026-10-30');
  assert.equal(mondayOfAgendaWeek(santiagoDateISO(fridayEvening)), '2026-10-26');
});

test('la semana mostrada corre de lunes a domingo en Santiago', () => {
  const days = agendaWeekDays('2026-11-02');
  assert.deepEqual(days.map((day) => day.key), [
    '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08',
  ]);
  assert.equal(shiftAgendaWeek('2026-10-26', 1), '2026-11-02');
  assert.equal(shiftAgendaWeek('2026-11-02', -1), '2026-10-26');
});

test('en móvil se abre Sin box si la cita está allí y los demás box están vacíos', async () => {
  const { columnsFor, preferredBoxIndex } = await import('../lib/agenda-box.ts');
  const boxes = [{ id: 1, enabled: true }, { id: 2, enabled: true }];
  const appointments = [{ boxId: null }];
  const columns = columnsFor(boxes, appointments);
  assert.deepEqual(columns, [{ id: 1 }, { id: 2 }, { id: null }]);
  assert.equal(preferredBoxIndex(columns, appointments, new Set([1, 2])), 2);
  assert.equal(preferredBoxIndex(columns, [{ boxId: 2 }], new Set([1, 2])), 1);
});

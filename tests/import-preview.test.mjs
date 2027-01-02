import test from "node:test";
import assert from "node:assert/strict";
import { calendarPreview } from "../lib/calendar-preview.ts";

// Horarios ya ejercitados por citas-en-agenda y calendario de agenda-block-google-sync.
const event = {
  eventId: "5", title: "Cita", startAt: "2026-11-12T18:00:00.000Z",
  endAt: "2026-11-12T18:30:00.000Z", status: "confirmed",
};
const batch = { calendarId: "cal", events: [event] };

test("la vista previa de calendario conserva el lote sin heredar la acción de un archivo", () => {
  const preview = calendarPreview({ ...batch, action: "previewDriveRecords", records: [] });
  assert.deepEqual(preview, batch);
  assert.deepEqual(calendarPreview({ ...batch, events: [{ ...event, status: "cancelled" }] }).events[0].status, "cancelled");
});

test("se rechazan antes de renderizar fechas inválidas, títulos no textuales y claves duplicadas", () => {
  for (const invalid of [null, {}, { ...event, title: {} }, { ...event, startAt: "" },
    { ...event, startAt: event.endAt }, { ...event, endAt: null }]) {
    assert.throws(() => calendarPreview({ ...batch, events: [invalid] }), /cita 1/);
  }
  assert.throws(() => calendarPreview({ ...batch, events: [event, event] }), /cita 2/);
  for (const invalid of [null, {}, { ...batch, events: [] }, { ...batch, events: Array(251).fill(event) }]) {
    assert.throws(() => calendarPreview(invalid), /250/);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { toothHistoryFeed } from "../lib/tooth-history-feed.ts";

const event = (id, tooth, clinicalDate, recordedAt = `${clinicalDate}T12:00:00Z`) => ({ id, tooth, clinicalDate, recordedAt, eventType: "surface", title: "Hallazgo" });
const image = (id, tooth, addedOn, addedAt = `${addedOn}T12:00:00Z`) => ({ id, tooth, addedOn, addedAt, kind: "Radiografía", name: "radiografía", url: `/api/image/${id}`, contentType: "image/png", note: "" });

test("la historia ordena hallazgos, procedimientos e imágenes de una pieza por fecha clínica", () => {
  const sessions = toothHistoryFeed(24, [event("hallazgo", 24, "2026-11-01"), event("procedimiento", 24, "2026-12-02")], [image(1, 24, "2026-12-02")]);
  assert.deepEqual(sessions.map(session => [session.day, session.items.map(item => item.key)]), [
    ["2026-12-02", ["event:procedimiento", "image:1"]],
    ["2026-11-01", ["event:hallazgo"]],
  ]);
});

test("no asigna a una pieza imágenes generales ni de otra pieza; una vista pasada omite el futuro", () => {
  const sessions = toothHistoryFeed(24, [event("antes", 24, "2026-10-01"), event("después", 24, "2026-12-01"), event("otra", 25, "2026-09-01")], [image(1, null, "2026-10-01"), image(2, 25, "2026-10-01"), image(3, 24, "2026-10-02"), image(4, 24, "2026-12-01")], "2026-10-31");
  assert.deepEqual(sessions.flatMap(session => session.items.map(item => item.key)), ["image:3", "event:antes"]);
});

test("usa la fecha chilena del archivo cuando no tiene fecha clínica", () => {
  const sessions = toothHistoryFeed(36, [], [{ ...image(9, 36, "2026-01-01"), addedOn: "", addedAt: "2026-01-02T00:30:00Z" }]);
  assert.equal(sessions[0].day, "2026-01-01");
});

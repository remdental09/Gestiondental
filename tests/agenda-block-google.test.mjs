import test from "node:test";
import assert from "node:assert/strict";
import { blockFingerprint, blockFromGoogle, blockGoogleBody, blockGoogleId, blockGooglePatch, isBlockGoogleEvent, ownsBlockGoogleEvent, planBlockSync } from "../lib/agenda-block-google.ts";

const block = { id: 17, boxId: null, professionalId: 8, day: "2026-12-31", start: "00:00", end: "24:00", repeat: "none", until: null, reason: "Vacaciones", note: "Nota privada" };
const id = "sd" + "a".repeat(64);
const event = () => ({ ...blockGoogleBody(block, id, "Profesional: A"), id, etag: '"v1"' });

test("ID estable y separado por clínica; solo eventos propios se modifican", async () => {
  assert.equal(await blockGoogleId("A", 17), await blockGoogleId("A", 17));
  assert.notEqual(await blockGoogleId("A", 17), await blockGoogleId("B", 17));
  assert.notEqual(await blockGoogleId("A", 17), await blockGoogleId("A", 18));
  assert.ok(isBlockGoogleEvent(event()));
  assert.ok(isBlockGoogleEvent({ id: id + "_20261231T030000Z", recurringEventId: id }));
  assert.ok(ownsBlockGoogleEvent(event(), id));
  assert.equal(ownsBlockGoogleEvent({ id }, id), false);
  assert.equal(isBlockGoogleEvent({ id: "appointment123" }), false);
});

test("día completo usa fin exclusivo y no comparte notas clínicas", async () => {
  const e = event();
  assert.deepEqual(e.start, { date: "2026-12-31" });
  assert.deepEqual(e.end, { date: "2027-01-01" });
  assert.equal(e.visibility, "private");
  assert.equal(e.transparency, "opaque");
  assert.ok(!JSON.stringify(e).includes(block.note));
  const parsed = blockFromGoogle(e, block);
  assert.equal(await blockFingerprint(parsed), await blockFingerprint(block));
  assert.equal(blockGooglePatch(e).start.dateTime, null);
});

test("horarios y series diarias o semanales conservan fechas liberadas", async () => {
  for (const repeat of ["daily", "weekly"]) {
    const b = { ...block, start: "09:15", end: "24:00", repeat, until: "2027-01-31", excludedDays: ["2027-01-07"] };
    const e = blockGoogleBody(b, id, "");
    assert.ok(e.start.dateTime && e.end.dateTime);
    assert.match(e.recurrence[0], new RegExp("FREQ=" + repeat.toUpperCase()));
    const parsed = blockFromGoogle(e, b);
    assert.ok(parsed);
    assert.equal(await blockFingerprint(parsed), await blockFingerprint(b));
    assert.equal(blockGooglePatch(e).start.date, null);
  }
  const b = { ...block, repeat: "daily", until: "2027-01-03", excludedDays: ["2027-01-01"] };
  assert.equal(await blockFingerprint(blockFromGoogle(blockGoogleBody(b, id, ""), b)), await blockFingerprint(b));
});

test("rechaza horarios y reglas de Google que SpeakDent no representa", () => {
  const e = event();
  assert.equal(blockFromGoogle({ ...e, end: { date: "2027-01-03" } }, block), null);
  assert.equal(blockFromGoogle({ ...e, start: { date: "2026-99-99" } }, block), null);
  assert.equal(blockFromGoogle({ ...e, recurrence: ["RRULE:FREQ=MONTHLY;UNTIL=20270131"] }, block), null);
  assert.equal(blockFromGoogle({ ...e, recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"] }, block), null);
  assert.equal(blockFromGoogle({ ...e, recurrence: ["RDATE:20270101"] }, block), null);
});

test("reconciliación distingue escritura, cambios remotos y conflictos de identidad", () => {
  const input = { removed: false, localHash: "h1", savedHash: "h1", savedEtag: '"v1"', event: event(), eventId: id, missing: false, conflict: false };
  assert.equal(planBlockSync(input), "synced");
  assert.equal(planBlockSync({ ...input, event: null, missing: true, savedHash: null }), "insert");
  assert.equal(planBlockSync({ ...input, localHash: "h2" }), "update");
  assert.equal(planBlockSync({ ...input, event: { ...event(), etag: '"v2"' } }), "pull");
  assert.equal(planBlockSync({ ...input, event: { id } }), "conflict");
  assert.equal(planBlockSync({ ...input, removed: true }), "delete");
  assert.equal(planBlockSync({ ...input, event: { id, status: "cancelled" } }), "pull_delete");
  assert.equal(planBlockSync({ ...input, event: null, missing: true }), "conflict");
  assert.equal(planBlockSync({ ...input, conflict: true }), "conflict");
});

import assert from "node:assert/strict";
import { chileLocalToIso } from "../../lib/appointment-events.ts";
import { withClinicalD1 } from "./clinical-d1.mjs";

/** Mismas citas, espacios y horarios de las pruebas de ficha y confirmacion-canal. D1 local, sin envíos. */
export async function withConfirmationReads(run, referenceRoot) {
  return withClinicalD1(async ({ db }) => {
    const { env, user } = globalThis.__ficha;
    const statements = [];
    env.DB = {
      prepare(sql) { statements.push(sql); return db.prepare(sql); },
      batch: list => db.batch(list),
    };
    const path = "app/api/appointment-confirmations/route.ts";
    const current = await import("../../" + path);
    const reference = referenceRoot && await import(new URL(path, referenceRoot));
    async function read(route = current) {
      statements.length = 0;
      const response = await route.GET();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      return response.json();
    }
    const empty = await read();
    const { day, time } = await db.prepare("SELECT day, time FROM appointments WHERE id = 1").first();
    const start = chileLocalToIso(day, time);
    const mail = "2026-12-10T10:00:00Z", whatsapp = "2026-12-10T11:00:00Z";
    await db.batch([
      db.prepare(`INSERT INTO calendar_events (id, owner_id, calendar_id, google_event_id, title, start_at, end_at, imported_at)
        SELECT id, owner_id, 'c', 'g1', reason, ?, ?, ? FROM appointments WHERE id IN (1, 3)`).bind(start, new Date(Date.parse(start) + 1800000).toISOString(), mail),
      db.prepare("INSERT INTO calendar_event_hints SELECT owner_id, calendar_id, google_event_id, ? FROM calendar_events WHERE id = 1").bind(user.email),
      db.prepare("INSERT INTO appointment_confirmations SELECT owner_id, id, start_at, ? FROM calendar_events WHERE id = 1").bind(mail),
      db.prepare("INSERT INTO appointment_attendance VALUES (?, 'app', 1, 'confirmada_email', ?)").bind(user.userId, mail),
      db.prepare(`INSERT INTO appointment_reminders (owner_id, event_id, start_at, token_hash, to_email, sent_at, response, responded_at)
        SELECT ?, -id, ?, CAST(-id AS TEXT), ?, ?, CASE id WHEN 2 THEN 'declined' ELSE 'confirmed' END, ? FROM appointments`).bind(user.userId, start, user.email, mail, mail),
      db.prepare(`INSERT INTO appointment_reminders (owner_id, event_id, start_at, token_hash, to_email, sent_at, response, responded_at)
        SELECT ?, id, start_at, CAST(id AS TEXT), ?, ?, 'confirmed', ? FROM calendar_events`).bind(user.userId, user.email, mail, mail),
      db.prepare(`INSERT INTO appointment_whatsapp_links (token_hash, owner_id, source, ref_id, start_at, created_at, response, responded_at, app_id, event_id)
        SELECT CAST(id AS TEXT), ?, 'cal', id, start_at, ?, 'confirmed', ?, id, id FROM calendar_events`).bind(user.userId, mail, whatsapp),
    ]);
    return run({ db, read, current, reference, statements, user, empty, mail, whatsapp });
  }, referenceRoot);
}

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withClinicalD1 } from "./helpers/clinical-d1.mjs";

test("lectura clínica y permisos con D1 local", async t => {
  await withClinicalD1(async ({ get, post, db }) => {
    const actor = globalThis.__ficha.user;
    const original = (await get("?paciente=1")).body.patients[0];
    const administrative = { action: "updatePatient", patientId: original.id, reason: original.reason };

    await t.test("editar la información administrativa no devuelve antecedentes a Recepción", async () => {
      actor.spaceRole = "recepcion";
      const result = await post(administrative);
      assert.equal(result.status, 200);
      assert.deepEqual([result.body.patient.allergies, result.body.patient.history], ["", ""]);
    });

    await t.test("los vacíos de la vista de Recepción no borran alergias ni historia clínica", async () => {
      actor.spaceRole = "recepcion";
      const desk = (await get("?paciente=1")).body.patients[0];
      const result = await post({ ...administrative, allergies: desk.allergies, history: desk.history });
      assert.equal(result.status, 200);
      actor.spaceRole = "titular";
      const read = (await get("?paciente=1")).body.patients[0];
      assert.deepEqual([read.allergies, read.history], [original.allergies, original.history]);
    });

    await t.test("una escritura clínica explícita requiere el rol adecuado y el origen correcto", async () => {
      actor.spaceRole = "recepcion";
      const edit = { ...administrative, allergies: original.allergies, history: original.history };
      assert.equal((await post(edit)).status, 403);
      actor.spaceRole = "titular";
      assert.equal((await post(edit, "https://example.test")).status, 403);
      assert.equal((await post(null)).status, 400);
      const result = await post(edit);
      assert.equal(result.status, 200);
      assert.equal(result.body.patient.allergies, original.allergies);
    });

    actor.spaceRole = "titular";
    await t.test("la selección por paciente acota las dos autorías y mantiene el dueño", async () => {
      const { authorsOf, budgetAuthorsOf } = await import("../app/clinic-team-db.ts");
      await db.prepare("INSERT INTO evolution_authors SELECT owner_id, id, owner_id, '', '', recorded_at FROM evolutions").run();
      await db.prepare("INSERT INTO budget_authors SELECT owner_id, id, owner_id, '', '', created_at FROM budgets").run();
      for (const [read, key] of [[authorsOf, 10], [budgetAuthorsOf, 1]]) {
        assert.equal((await read(db, actor.userId)).size, 2);
        assert.deepEqual([...(await read(db, actor.userId, 1)).keys()], [key]);
        assert.equal((await read(db, actor.userId, 3)).size, 0);
      }
      const [one, two, other] = await Promise.all([1, 2, 3].map(id => get("?paciente=" + id)));
      assert.deepEqual([one.status, two.status, other.status], [200, 200, 404]);
      assert.deepEqual(one.body.notes.map(row => row.patientId), [1]);
      assert.deepEqual(two.body.budgets.map(row => row.patientId), [2]);
    });

    await t.test("importación de agenda sin duplicados ni confirmación parcial ante un fallo de D1", async () => {
      // Misma cita que en citas-en-agenda.test.mjs con el título neutro de la vista previa.
      const event = { eventId: "5", title: "Cita", startAt: "2026-11-12T18:00:00.000Z", endAt: "2026-11-12T18:30:00.000Z", status: "confirmed" };
      const send = events => post({ action: "importCalendarEvents", calendarId: "cal", events });
      assert.equal((await send([event, event])).status, 400);
      assert.equal((await send([{ ...event, eventId: event.eventId.repeat(513) }])).status, 400);
      assert.equal((await send([{ ...event, startAt: "2026-02-30T18:00:00Z" }])).status, 400);
      await db.prepare(`CREATE TRIGGER reject_second BEFORE INSERT ON calendar_events
        WHEN new.google_event_id='99' BEGIN SELECT RAISE(ABORT, 'test'); END`).run();
      try {
        assert.ok((await send([event, { ...event, eventId: "99" }])).status >= 400);
        assert.equal(await db.prepare("SELECT COUNT(*) FROM calendar_events").first("COUNT(*)"), 0);
      } finally {
        await db.prepare("DROP TRIGGER reject_second").run();
      }
      for (const status of ["confirmed", "cancelled"]) {
        if (status === "cancelled") {
          await db.prepare("UPDATE calendar_events SET all_day=1, source_time_zone='UTC' WHERE owner_id=?").bind(actor.userId).run();
        }
        const result = await send([{ ...event, status: " " + status + " " }]);
        assert.equal(result.status, 200);
        assert.deepEqual(result.body, { imported: true, count: 1 });
        const { results } = await db.prepare("SELECT status, all_day, source_time_zone FROM calendar_events WHERE owner_id = ?").bind(actor.userId).all();
        assert.deepEqual(results, [{ status, all_day: 0, source_time_zone: "America/Santiago" }]);
      }
    });

    await t.test("las cuotas mantienen su identidad y orden al actualizar el presupuesto y releer la ficha", async () => {
      const record = (await get("?paciente=1")).body;
      const [budget] = record.budgets;
      const balance = budget.items[0].amount - record.payments[0].amount;
      const proposal = {
        action: "savePaymentSchedule", patientId: original.id, budgetId: budget.id, installmentCount: 2, frequency: "monthly",
        firstDueOn: new Date(Date.now() + 86400000).toISOString().slice(0, 10), expectedBalance: balance, expectedActiveScheduleId: null,
      };
      const saved = await post(proposal);
      assert.equal(saved.status, 201);
      const id = saved.body.paymentSchedule.id;
      for (const trigger of [
        "BEFORE INSERT ON payment_schedule_installments WHEN new.number=2 BEGIN SELECT RAISE(IGNORE); END",
        "AFTER INSERT ON payment_schedule_installments WHEN new.number=2 BEGIN UPDATE payment_schedule_installments SET amount=amount+1 WHERE id=new.id; END",
      ]) {
        await db.prepare("CREATE TRIGGER interrupt_schedule " + trigger).run();
        try {
          const interrupted = await post({ ...proposal, expectedActiveScheduleId: id });
          assert.ok(interrupted.status >= 400, "no confirmar una cuota omitida o distinta");
          assert.equal(interrupted.body.paymentSchedule, undefined);
          const [read] = (await get("?paciente=1")).body.budgets;
          assert.deepEqual(read.paymentSchedules, [saved.body.paymentSchedule], "se conserva el plan anterior íntegro");
        } finally {
          await db.prepare("DROP TRIGGER interrupt_schedule").run();
        }
      }
      const edited = await post({ action: "setBudgetStatus", patientId: original.id, budgetId: budget.id, alta: false });
      assert.equal(edited.status, 200);
      assert.deepEqual(edited.body.budget.paymentSchedules, [saved.body.paymentSchedule]);
      for (const done of [true, false]) {
        const result = await post({ action: "setBudgetItemDone", patientId: original.id, budgetId: budget.id, index: 0, done, doneOn: budget.createdOn });
        assert.equal(result.status, 200);
        assert.equal(result.body.budget.items[0].doneOn, done ? budget.createdOn : undefined);
      }
      const refreshed = (await get("?paciente=1")).body.budgets[0];
      assert.deepEqual(refreshed.paymentSchedules, edited.body.budget.paymentSchedules);
      assert.deepEqual((await get("?paciente=2")).body.budgets[0].paymentSchedules, []);
    });

    await t.test("la auditoría individual coincide con filtrar la completa y conserva contadores del espacio", async () => {
      const { GET } = await import("../app/api/auditoria/route.ts");
      const cases = JSON.parse(readFileSync(new URL("./fixtures/auditoria-fichas.json", import.meta.url), "utf8"));
      const sample = cases.find(row => row.id === "a01");
      await db.prepare("UPDATE tooth_statuses SET data = ?").bind(JSON.stringify(sample.chart)).run();
      await db.prepare("UPDATE budgets SET items = ?").bind(JSON.stringify(sample.budgets[0].items)).run();
      const audit = async (query = "") => {
        const res = await GET(new Request("https://x.test/api/auditoria" + query));
        assert.equal(res.status, 200);
        return res.json();
      };
      const complete = await audit(), single = await audit("?patientId=1");
      assert.ok(single.findings.length);
      assert.deepEqual(single.findings, complete.findings.filter(row => row.patientId === 1));
      assert.equal(single.pendientesIA, complete.pendientesIA);
      assert.deepEqual((await audit("?patientId=3")).findings, []);
    });

    await t.test("las extracciones de una nota respetan la versión y el espacio aunque coincida el ID", async () => {
      const { ensureNoteTable, recentNotesWithClaims, bodyHash } = await import("../app/audit-notes.ts");
      await ensureNoteTable(db);
      const { id, body } = await db.prepare("SELECT id, body FROM evolutions WHERE owner_id = ? AND patient_id = 1").bind(actor.userId).first();
      await db.prepare("UPDATE evolutions SET clinical_date = ? WHERE id = ?").bind(new Date().toISOString().slice(0, 10), id).run();
      const hash = await bodyHash(body);
      const store = owner => db.prepare("INSERT INTO audit_note_claims (owner_id,note_id,body_hash,claims,checked_at) VALUES (?,?,?,'[]',?)")
        .bind(owner, id, hash, new Date().toISOString()).run();
      const read = async () => (await recentNotesWithClaims(db, actor.userId)).find(row => row.id === id);
      await store("ajena");
      assert.equal((await read()).claims, null);
      await store(actor.userId);
      assert.deepEqual((await read()).claims, []);
      await db.prepare("UPDATE evolutions SET body = ? WHERE id = ?").bind("", id).run();
      assert.equal((await read()).claims, null);
    });

    await t.test("auditoría rechaza datos ilegibles sin emitir conclusiones parciales", async () => {
      const { GET } = await import("../app/api/auditoria/route.ts");
      const audit = () => GET(new Request("https://x.test/api/auditoria?patientId=1"));
      assert.equal((await audit()).status, 200);
      for (const [table, column, bad] of [
        ["tooth_statuses", "data", "{"],
        ["tooth_statuses", "data", '{"teeth":false}'],
        ["budgets", "items", "{"],
      ]) {
        const row = await db.prepare(`SELECT ${column} AS original FROM ${table} WHERE patient_id=1`).first();
        const write = value => db.prepare(`UPDATE ${table} SET ${column}=? WHERE patient_id=1`).bind(value).run();
        await write(bad);
        const response = await audit();
        assert.equal(response.status, 503);
        assert.deepEqual(Object.keys(await response.json()), ["error"]);
        await write(row.original);
        assert.equal((await audit()).status, 200);
      }
    });
  });
});

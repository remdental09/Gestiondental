import test from "node:test";
import assert from "node:assert/strict";
import { withClinicalD1 } from "./helpers/clinical-d1.mjs";

test("un fallo de lectura en D1 no se publica como datos clínicos vacíos", async t => {
  await withClinicalD1(async ({ db, get }) => {
    const { env, user } = globalThis.__ficha;
    const { GET: audit } = await import("../app/api/auditoria/route.ts");
    let fault;
    env.DB = {
      batch: statements => db.batch(statements),
      prepare(sql) {
        const table = /^\s*select\b.*?\bfrom\s+[`"]?([a-z_]+)/is.exec(sql)?.[1];
        if (!fault || table !== fault.table) return db.prepare(sql);
        const current = fault;
        const fail = async () => { current.hit = true; throw new Error(current.message); };
        return { bind() { return this; }, all: fail, first: fail, raw: fail, run: fail };
      },
    };
    const single = () => get("?paciente=1");
    const full = () => get("");
    const review = async () => {
      const response = await audit(new Request("https://x.test/api/auditoria?patientId=1"));
      return { status: response.status, body: await response.json() };
    };
    async function check(read, table, message = "D1_ERROR: SQLITE_BUSY", expected = 503) {
      fault = { table, message, hit: false };
      const { status, body } = await read();
      assert.ok(fault.hit, table);
      fault = undefined;
      assert.equal(status, expected, table);
      if (expected === 503) assert.deepEqual(Object.keys(body), ["error"]);
      return body;
    }
    assert.equal((await full()).status, 200);
    assert.equal((await review()).status, 200);
    await db.prepare("INSERT INTO budget_authors SELECT owner_id, id, ?, '', '', created_at FROM budgets").bind(user.personalId).run();
    user.personalId = user.userId;
    const before = (await single()).body;
    assert.equal(before.budgets[0].mine, false);
    assert.equal(before.payments.length, 1);
    assert.equal(before.notes[0].diagnoses.length, 1);

    await t.test("pagos, cuotas, diagnósticos, piezas y autoría", async () => {
      for (const table of ["payments", "payment_allocations", "payment_schedules", "payment_schedule_installments",
        "payment_schedule_allocations", "evolution_diagnoses", "evolution_pieces", "budget_authors", "evolution_authors"]) {
        await check(single, table);
      }
      assert.deepEqual((await single()).body, before);
    });
    await t.test("carga completa", async () => {
      for (const table of ["payments", "budget_authors", "evolution_authors", "patient_intake_links",
        "patient_profiles", "patient_addresses", "google_calendar_connections"]) await check(full, table);
      assert.equal((await full()).status, 200);
    });
    await t.test("auditoría sin conclusiones parciales", async () => {
      for (const table of ["budgets", "tooth_statuses", "evolutions", "audit_decisions"]) await check(review, table);
      assert.equal((await review()).status, 200);
    });
    await t.test("solo se tolera la ausencia de la propia tabla aditiva", async () => {
      await check(single, "payments", "D1_ERROR: no such table: patients: SQLITE_ERROR");
      await check(single, "payments", "D1_ERROR: no such column: amount: SQLITE_ERROR");
      const legacy = await check(single, "payments", "D1_ERROR: no such table: payments: SQLITE_ERROR", 200);
      assert.deepEqual(legacy.payments, []);
      assert.deepEqual(legacy.notes, before.notes);
    });
  });
});

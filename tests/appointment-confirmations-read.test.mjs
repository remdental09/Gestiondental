import test from "node:test";
import assert from "node:assert/strict";
import { withConfirmationReads } from "./helpers/appointment-confirmations.mjs";

test("confirmaciones por espacio y hora vigentes, sin lecturas repetidas ni caché entre solicitudes", async t => {
  await withConfirmationReads(async ({ db, read, current, statements, user, empty, mail, whatsapp }) => {
    assert.deepEqual(empty, { confirmed: {}, via: {}, hints: {}, declined: [], sent: {} });
    const marks = await read();
    assert.deepEqual(marks, {
      confirmed: { 1: mail, [-1]: whatsapp }, via: { 1: "whatsapp", [-1]: "whatsapp" },
      hints: { 1: user.email }, declined: [-2], sent: { 1: mail, [-1]: mail, [-2]: mail },
    });
    assert.ok(statements.length <= 6);
    assert.ok(statements.every(sql => /^\s*select\b/i.test(sql)), "el esquema actual no necesita DDL");
    assert.equal(statements.filter(sql => sql.includes("FROM appointment_attendance")).length, 1);

    await t.test("un fallo aislado de D1 no borra las marcas y uno persistente no entrega datos parciales", async () => {
      const expected = await read();
      const adapter = globalThis.__ficha.env.DB;
      const prepare = adapter.prepare.bind(adapter);
      for (const source of ["FROM appointment_attendance", "FROM appointment_whatsapp_links", "JOIN appointments a ON a.id = -r.event_id", "JOIN calendar_events e ON e.id = r.event_id"]) {
        let failures = 0;
        adapter.prepare = sql => {
          if (sql.includes(source) && ++failures === 1) throw new Error("D1 no disponible");
          return prepare(sql);
        };
        assert.deepEqual(await read(), expected);
        assert.equal(failures, 2, source);
        failures = 0;
        adapter.prepare = sql => {
          if (sql.includes(source)) { failures++; throw new Error("D1 no disponible"); }
          return prepare(sql);
        };
        const response = await current.GET();
        assert.equal(response.status, 503);
        assert.equal(failures, 2);
        assert.deepEqual(Object.keys(await response.json()), ["error"]);
        adapter.prepare = prepare;
        assert.deepEqual(await read(), expected);
      }
    });

    const original = user.userId;
    user.userId = "ajena";
    assert.deepEqual(await read(), empty);
    user.userId = original;
    await db.prepare("UPDATE appointment_whatsapp_links SET handled_at = ?").bind(whatsapp).run();
    assert.deepEqual((await read()).via, { 1: "correo", [-1]: "correo" });
    await db.prepare("DELETE FROM appointment_confirmations WHERE owner_id = ?").bind(original).run();
    assert.deepEqual((await read()).confirmed, { [-1]: mail }, "el correo no revierte una desmarcación manual del calendario");

    await db.prepare("UPDATE appointment_whatsapp_links SET handled_at = NULL").run();
    await db.prepare("UPDATE appointments SET time = '12:00'").run();
    await db.prepare("UPDATE calendar_events SET start_at = ?").bind(mail).run();
    assert.deepEqual(await read(), { ...empty, hints: marks.hints });
    globalThis.__ficha.user = null;
    statements.length = 0;
    assert.equal((await current.GET()).status, 401);
    assert.deepEqual(statements, []);
  });
});

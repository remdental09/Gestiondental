import test from "node:test";
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { assertPatientLoad, keepKnown, replaceOwned } from "../lib/patient-load.ts";

const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

/** La ruta real contra una base D1 local con las migraciones del repositorio. Sin red ni datos reales. */
async function loadRoute() {
  const stubs = {
    "cloudflare:workers": "export const env = globalThis.__ficha.env;",
    "@/app/chatgpt-auth": `export const getChatGPTUser = async () => globalThis.__ficha.user;
      export const personalIdOf = user => user.personalId ?? user.userId; export const spaceRoleOf = user => user.spaceRole;`,
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
      const base = specifier.startsWith("@/") ? new URL("../" + specifier.slice(2), import.meta.url)
        : specifier.startsWith(".") && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/") ? new URL(specifier, context.parentURL) : null;
      const file = base && ["", ".ts", ".tsx", "/index.ts"].map(end => new URL(base.href + end)).find(url => /\.\w+$/.test(url.pathname) && existsSync(url));
      return next(file ? file.href : specifier, context);
    },
  });
  // La carga completa importa la agenda de Google al usarla: el gancho sigue activo hasta el final de la prueba.
  return { route: await import("../app/api/clinical/route.ts?una-ficha"), close: () => hooks.deregister() };
}

test("la lectura de una ficha coincide con la carga completa y nunca entrega otra", async () => {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "una-ficha" } });
  let close = () => {};
  try {
    const db = await mf.getD1Database("DB");
    for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(name => name.endsWith(".sql")).sort())
      for (const sql of read("drizzle/" + file).split("--> statement-breakpoint").map(part => part.replace(/^--.*$/gm, "").trim()).filter(Boolean)) await db.prepare(sql).run();
    /** Completa las columnas obligatorias que la prueba no nombra. */
    const add = async (table, row) => {
      const info = (await db.prepare(`PRAGMA table_info(${table})`).all()).results;
      for (const col of info) if (!(col.name in row) && col.notnull && col.dflt_value === null && !(col.pk && /INT/i.test(col.type))) row[col.name] = /INT/i.test(col.type) ? 0 : "";
      const names = Object.keys(row);
      await db.prepare(`INSERT INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")})`).bind(...Object.values(row)).run();
    };
    for (const [id, owner] of [[1, "clinica"], [2, "clinica"], [3, "ajena"]]) {
      await add("patients", { id, owner_id: owner, name: "Ficha Ficticia " + id, allergies: "Alergia " + id, history: "Antecedente " + id });
      await add("evolutions", { id: id * 10, owner_id: owner, patient_id: id, clinical_date: "2026-12-2" + id, recorded_at: "2026-12-2" + id, title: "Control", body: "Se cementa corona de zirconio en la pieza 1.6", status: "vigente" });
      await add("evolution_diagnoses", { id: id * 10, owner_id: owner, patient_id: id, evolution_id: id * 10, title: "Diagnóstico " + id });
      await add("budgets", { id, owner_id: owner, patient_id: id, title: "Plan", items: JSON.stringify([{ label: "Corona ficticia", amount: 1000 * id }]), status: "Borrador", created_at: "2026-12-20" });
      await add("payments", { id, owner_id: owner, patient_id: id, budget_id: id, amount: 100 * id, method: "efectivo", paid_on: "2026-12-20", created_at: "2026-12-20" });
      await add("appointments", { id, owner_id: owner, patient_id: id, day: "2026-12-30", time: "09:00", reason: "Control" });
      await add("tooth_statuses", { patient_id: id, owner_id: owner, data: JSON.stringify({ teeth: { 16: "Corona", [20 + id]: "Ausente" } }), updated_at: "2026-12-20" });
      await add("periodontal_exams", { id, owner_id: owner, patient_id: id, recorded_at: "2026-12-20", teeth: "{}" });
    }
    globalThis.__ficha = { env: { DB: db }, user: { userId: "clinica", personalId: "persona", spaceRole: "titular", email: "p@example.com", displayName: "Prueba" } };
    const loaded = await loadRoute(); close = loaded.close;
    const get = async query => { const response = await loaded.route.GET(new Request("https://x.test/api/clinical" + query)); return { status: response.status, body: await response.json() }; };

    const full = await get(""), one = await get("?paciente=1");
    assert.equal(full.status, 200, JSON.stringify(full.body).slice(0, 200));
    assert.equal(one.status, 200, JSON.stringify(one.body).slice(0, 200));
    assert.equal(full.body.patients.length, 2);
    assert.equal(one.body.onlyPatient, 1);
    assert.equal(full.body.onlyPatient, undefined);
    for (const key of ["notes", "budgets", "payments", "appointments"]) {
      const expected = full.body[key].filter(row => row.patientId === 1);
      assert.ok(expected.length, key);
      assert.deepEqual(one.body[key], expected, key);
    }
    for (const key of ["toothStatuses", "periodontalExams"]) assert.deepEqual(one.body[key], { 1: full.body[key][1] }, key);
    assert.equal(one.body.toothStatuses[1].crowns[16].material, "Zirconio", "la corona deducida de la evolución también coincide");
    const { id, name, allergies, history } = full.body.patients.find(row => row.id === 1), only = one.body.patients;
    assert.equal(only.length, 1);
    assert.deepEqual([only[0].id, only[0].name, only[0].allergies, only[0].history], [id, name, allergies, history]);
    assert.equal(one.body.viewer.budgetCreationScope, full.body.viewer.budgetCreationScope, "el mismo profesional y espacio");

    assert.equal((await get("?paciente=3")).status, 404, "la ficha de otra clínica no se entrega");
    assert.equal((await get("?paciente=99")).status, 404);
    for (const bad of ["", "0", "-1", "1e3", "1,2", "abc", " 1"]) assert.equal((await get("?paciente=" + encodeURIComponent(bad))).status, 400, bad);
    globalThis.__ficha.user.spaceRole = "recepcion";
    const desk = await get("?paciente=1");
    assert.deepEqual([desk.body.notes, desk.body.toothStatuses, desk.body.patients[0].allergies], [[], {}, ""], "recepción sigue sin ver lo clínico");
    globalThis.__ficha.user = null;
    assert.equal((await get("?paciente=1")).status, 401);
  } finally { close(); delete globalThis.__ficha; await mf.dispose(); }
});

test("una lectura de otra ficha no sirve para comprobar el guardado", () => {
  assert.doesNotThrow(() => assertPatientLoad({ onlyPatient: 1, patients: [{ id: 1 }] }, 1));
  assert.doesNotThrow(() => assertPatientLoad({ patients: [{ id: 1 }, { id: 2 }] }, 1), "un servidor anterior responde todo");
  assert.throws(() => assertPatientLoad({ onlyPatient: 2, patients: [{ id: 2 }] }, 1));
  assert.throws(() => assertPatientLoad({ onlyPatient: 1, patients: [{ id: 2 }] }, 1));
});

test("actualizar una ficha en pantalla no toca las demás", () => {
  const all = [{ id: 9, patientId: 2, at: 9 }, { id: 5, patientId: 1, at: 5 }, { id: 3, patientId: 2, at: 3 }];
  assert.deepEqual(replaceOwned(all, 1, [{ id: 7, patientId: 1, at: 7 }, { id: 5, patientId: 1, at: 5 }], (a, b) => b.at - a.at).map(row => row.id), [9, 7, 5, 3]);
  assert.deepEqual(replaceOwned(all, 1, [], (a, b) => b.at - a.at).map(row => row.id), [9, 3]);
  assert.deepEqual(keepKnown([{ id: 1, name: "a", address: "x" }, { id: 2, name: "b", address: "y" }], [{ id: 1, name: "c" }]), [{ id: 1, name: "c", address: "x" }]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import * as modules from "node:module";
import { NizaClinicOperations, clinicOperationsTool } from "../lib/live-clinic-operations.ts";

const active = () => true;
const prepare = (ops, operation, fields, reviewId) => ops.run({ action: "prepare", operation, fields, reviewId }, active);
const apply = (ops, reviewId, approved = true, extra = {}) => ops.run({ action: "apply", reviewId, ...extra }, active, approved);
const create = "tariff_custom_create";
const update = "tariff_custom_update";
const service = { specialty: "operatoria", name: "Prestación simulada", price: 20500 };
const path = "/api/aranceles/custom";

test("cada operación admite la misma revisión en voz y chat sin ampliar las órdenes directas", async () => {
  assert.ok(clinicOperationsTool.parameters.properties.operation.enum.length >= 38);
  const writes = [];
  const state = { enabled: true, sendHour: 9, message: "Inicial" };
  const ops = new NizaClinicOperations(async (_, options) => {
    if (options.method === "PUT") {
      writes.push(JSON.parse(options.body));
      Object.assign(state, writes.at(-1));
    }
    return Response.json({ sender: state });
  });
  const first = await prepare(ops, "mail_settings", { sendHour: 10, message: "Agenda" });
  const second = await prepare(ops, "mail_settings", { sendHour: 11 }, first.reviewId);
  assert.ok(second.reviewId && second.reviewId !== first.reviewId);
  assert.deepEqual(second.fields, { sendHour: 11, message: "Agenda" });
  assert.ok((await apply(ops, first.reviewId)).error);
  assert.ok((await apply(ops, second.reviewId, true, { fields: { sendHour: 18 } })).error);
  assert.ok((await apply(ops, second.reviewId, true, { operation: "digest_send" })).error);
  assert.equal((await apply(ops, second.reviewId, false)).question, second.question);
  assert.equal(writes.length, 0);
  const result = await apply(ops, second.reviewId, true, { operation: "mail_settings", fields: second.fields });
  assert.equal(result.verified, true);
  assert.deepEqual(writes, [second.fields]);
});

test("una corrección no mueve campos a otro registro, ni deja activo el sí antiguo", async () => {
  let writes = 0;
  const ops = new NizaClinicOperations(async (_, options) => {
    if (options.method !== "GET") writes++;
    return Response.json({ professionals: [{ id: 1, name: "Profesional ficticio" }, { id: 2, name: "Otro ficticio" }] });
  });
  const first = await prepare(ops, "professional_update", { id: 1, specialty: "General", rut: "dato-privado" });
  assert.ok(first.reviewId);
  assert.ok((await prepare(ops, "team_role", { role: "admin" }, first.reviewId)).error);
  assert.ok((await prepare(ops, "professional_update", { id: 2 }, first.reviewId)).error);
  assert.ok((await apply(ops, first.reviewId)).error);
  const corrected = await prepare(ops, "professional_update", { specialty: "Operatoria" }, first.reviewId);
  assert.deepEqual(corrected.fields, { id: 1, specialty: "Operatoria" });
  assert.doesNotMatch(corrected.question, /dato-privado/);
  assert.ok((await prepare(ops, "professional_update", { insecure: "otro" }, corrected.reviewId)).error);
  assert.equal(writes, 0);
});

test("una corrección durante la relectura detiene la aprobación anterior", async () => {
  let resume, writes = 0, reads = 0;
  const ops = new NizaClinicOperations(async (_, options) => {
    if (options.method !== "GET") writes++;
    if (++reads === 2) await new Promise(resolve => { resume = resolve; });
    return Response.json({ items: [] });
  });
  const first = await prepare(ops, create, service);
  const delayed = apply(ops, first.reviewId);
  const second = await prepare(ops, create, { price: 19000 }, first.reviewId);
  resume();
  assert.ok((await delayed).error);
  assert.equal(second.fields.items[0].price, 19000);
  assert.equal(writes, 0);
});

test("rechaza listas incompletas, variantes ambiguas, precios inválidos y duplicados antes de escribir", async () => {
  const records = [{ id: 1, ...service }, { id: 2, ...service, specialty: "general" }];
  let writes = 0;
  const ops = new NizaClinicOperations(async (_, options) => {
    if (options.method !== "GET") writes++;
    return Response.json({ items: records });
  });
  assert.ok((await prepare(ops, create, service)).error);
  assert.ok((await prepare(ops, update, { currentName: service.name, price: 20000 })).error);
  assert.ok((await prepare(ops, update, { id: 1, currentName: "Otra", price: 20000 })).error);
  assert.ok((await prepare(ops, "tariff_custom_delete", { id: 5 })).error);
  const other = { specialty: "general", name: "Otra prestación" };
  for (const price of [0, NaN, false, 1.2, "1.5", "abc", 100000001, [1]]) assert.ok((await prepare(ops, create, { ...other, price })).error);
  assert.ok((await prepare(ops, create, { specialty: "general", items: [{ name: "Otra" }, { name: "OTRA", price: 1000 }] })).error);
  assert.ok((await prepare(ops, create, { ...other, items: [{ name: "Otra" }] })).error);
  assert.ok((await prepare(ops, create, { specialty: "general", items: [{ name: "Otra", extra: "dato" }] })).error);
  assert.ok((await prepare(new NizaClinicOperations(async () => Response.json({})), create, other)).error);
  assert.ok((await ops.run({ action: "execute", operation: create, fields: other }, active)).error);
  assert.equal(writes, 0);
});

test("una fila diferente, un lote parcial o un comprobante ajeno nunca equivalen a verificar el alta", async () => {
  const exact = { id: 7, ...service };
  for (const [receipt, saved, skipped] of [
    [[exact], [{ ...exact, name: "Otra" }], 0], [[exact], [{ ...exact, price: null }], 0],
    [[exact], [{ ...exact, specialty: "general" }], 0], [[exact], [{ ...exact, id: 9 }], 0],
    [[exact], [exact, { ...exact, id: 8 }], 0], [[exact], [exact], 1], [[], [exact], 0]
  ]) {
    let writes = 0;
    const ops = new NizaClinicOperations(async (_, options) => {
      if (options.method === "POST") {
        writes++;
        return Response.json({ created: 1, skipped, items: receipt });
      }
      return Response.json({ items: writes ? saved : [] });
    });
    const plan = await prepare(ops, create, service);
    const result = await apply(ops, plan.reviewId);
    assert.equal(result.uncertain, true);
    assert.equal(result.verified, undefined);
    assert.ok((await apply(ops, plan.reviewId)).error);
    assert.equal(writes, 1);
  }
});

test("la pregunta sobre 30 variantes cabe en voz y conserva la lista, la suma y las que no tienen precio", async () => {
  const ops = new NizaClinicOperations(async () => Response.json({ items: [] }));
  const items = Array.from({ length: 30 }, (_, i) => ({ name: "Variante de prueba " + i, price: i < 5 ? null : 100 }));
  const revision = await prepare(ops, create, { specialty: "operatoria", items });
  assert.deepEqual(revision.fields.items, items);
  assert.match(revision.question, /30 prestaciones.*Operatoria.*5 sin precio.*2\.?500 pesos.*\?$/);
  assert.ok(revision.question.length < 400);
});

test("cuando el inventario releído tiene el ID correcto y otra cantidad, no confirma", async () => {
  const move = { itemId: 1, quantity: 2, type: "Entrada", location: "Box" };
  const ops = new NizaClinicOperations(async (_, options) => options.method === "POST" ?
    Response.json({ movement: { ...move, id: 8 } }) :
    Response.json({ items: [{ id: 1, quantity: 5 }], movements: [{ ...move, id: 8, quantity: 9 }] }));
  const result = await ops.run({ action: "execute", operation: "inventory_movement", fields: move }, active);
  assert.equal(result.uncertain, true);
});

// Solamente cambia los enlaces a D1 y autenticación. El validador, los handlers y las sentencias SQL son los de la aplicación.
test("alta, corrección, verificación y baja contra la API de aranceles y SQLite en memoria", { skip: !modules.registerHooks }, async t => {
  const sqlite = new DatabaseSync(":memory:");
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__tariffRevision = { DB: { prepare: sql => statement(sql) } };
  const hook = modules.registerHooks({
    resolve(specifier, context, next) {
      const mock = source => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) });
      if (specifier === "cloudflare:workers") return mock("export const env = globalThis.__tariffRevision;");
      if (specifier === "@/app/chatgpt-auth") return mock("export const getChatGPTUser = async () => 'prueba'; export const personalIdOf = u => u;");
      if (specifier.startsWith("@/")) return next(new URL("../" + specifier.slice(2) + ".ts", import.meta.url).href, context);
      return next(specifier, context);
    },
  });
  t.after(() => { hook.deregister(); delete globalThis.__tariffRevision; sqlite.close(); });
  const api = await import("../app/api/aranceles/custom/route.ts");
  const db = await import("../app/custom-prestaciones-db.ts");
  const writes = [];
  const ops = new NizaClinicOperations(async (url, options) => {
    if (url === "/api/aranceles") return Response.json({ prices: {}, hidden: [], names: {}, preferences: {} });
    assert.equal(url, path);
    if (options.method !== "GET") writes.push(options.method);
    return api[options.method](new Request("https://prueba.invalid" + url, options));
  });

  const initial = { specialty: "Prótesis fija", items: [{ name: "Modelo  básico", price: 21000 }, { name: "Modelo especial" }] };
  const first = await prepare(ops, create, initial);
  assert.ok(first.reviewId, first.error);
  assert.ok((await prepare(ops, create, { price: 25000 }, first.reviewId)).error);
  const corrected = await prepare(ops, create, { currentName: "Modelo básico", price: "$ 25.000" }, first.reviewId);
  assert.ok(corrected.reviewId, corrected.error);
  assert.match(corrected.question, /Modelo básico/);
  assert.match(corrected.question, /sin precio/);
  corrected.fields.items[0].price = 1;
  initial.items[1].name = "Error posterior";
  assert.ok((await apply(ops, first.reviewId)).error);
  assert.equal(writes.length, 0);
  const attempts = await Promise.all([apply(ops, corrected.reviewId), apply(ops, corrected.reviewId)]);
  assert.equal(attempts.filter(x => x.verified).length, 1, JSON.stringify(attempts));
  assert.equal(attempts.find(x => x.verified).ids.length, 2);
  const list = async () => (await ops.run({ action: "list", area: "aranceles" }, active)).data.items;
  const [basic, special] = await list();
  assert.equal(basic.name, "Modelo básico");
  assert.equal(basic.specialty, "protesis-fija");
  assert.equal(basic.price, 25000);
  assert.equal(special.name, "Modelo especial");
  assert.equal(special.price, null);
  assert.ok((await prepare(ops, create, { name: basic.name, specialty: basic.specialty, price: 20000 })).error);
  const rename = await prepare(ops, update, { currentName: basic.name, name: "Modelo corregido", price: 23500 });
  const change = await prepare(ops, update, { price: null }, rename.reviewId);
  assert.equal(change.fields.id, basic.id);
  assert.equal((await apply(ops, change.reviewId)).verified, true);
  assert.deepEqual((await list())[0], { ...basic, name: "Modelo corregido", price: null });
  const remove = await prepare(ops, "tariff_custom_delete", { id: special.id });
  assert.match(remove.question, /Modelo especial/);
  assert.equal((await apply(ops, remove.reviewId)).verified, true);
  assert.equal((await list()).length, 1);
  assert.deepEqual(writes, ["POST", "PUT", "DELETE"]);
  assert.equal(await db.deleteCustom("otro", basic.id), false);
  assert.equal(await db.updateCustom("otro", basic.id, { price: 3 }), false);

  const concurrent = await Promise.allSettled(["Árbol", "árbol"].map(name => db.createCustom("prueba", "general", [{ name, price: 100 }], 500)));
  assert.equal(concurrent.filter(result => result.status === "fulfilled" && result.value.created === 1).length, 1);
  assert.equal((await db.listCustom("prueba")).filter(x => x.specialty === "general").length, 1);
  const request = (method, body) => api[method](new Request("https://prueba.invalid" + path, {
    method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
  }));
  const mixed = { specialty: "general", items: [{ name: "Árbol" }, { name: "Disponible" }] };
  assert.equal((await request("POST", { ...mixed, requireAll: true })).status, 409);
  assert.equal((await list()).some(x => x.name === "Disponible"), false);
  // El formulario manual conserva la incorporación parcial documentada.
  const manual = await (await request("POST", mixed)).json();
  assert.equal(manual.created, 1);
  assert.equal(manual.skipped, 1);
  const expected = manual.items.find(x => x.name === "Disponible");
  assert.equal((await request("PUT", { id: expected.id, price: 32000 })).status, 200);
  assert.equal((await request("PUT", { id: expected.id, expected, name: "Cambio atrasado", price: 1 })).status, 409);
  assert.equal((await request("DELETE", { id: expected.id, expected })).status, 409);
  assert.equal((await request("DELETE", { id: expected.id, expected: {} })).status, 400);
  assert.deepEqual((await list()).find(x => x.id === expected.id), { ...expected, price: 32000 });
  // Modificar otro valor entre la pregunta y la confirmación debe ser compatible.
  const untouched = await prepare(ops, update, { id: basic.id, price: 22000 });
  assert.equal((await request("PUT", { id: expected.id, price: 35000 })).status, 200);
  assert.equal((await apply(ops, untouched.reviewId)).verified, true);
  sqlite.exec("CREATE TRIGGER fallar BEFORE INSERT ON custom_prestaciones WHEN NEW.name = 'Fallo' BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END;");
  await assert.rejects(db.createCustom("prueba", "general", [{ name: "Parcial", price: 12 }, { name: "Fallo", price: null }], 500));
  assert.equal((await db.listCustom("prueba")).some(x => x.name === "Parcial"), false);
});

test("un rechazo HTTP de escritura permite corregir y una relectura fallida impide repetir", async () => {
  const original = { id: 4, ...service };
  let writes = 0;
  const ops = new NizaClinicOperations(async (_, options) => {
    if (options.method === "PUT") {
      assert.deepEqual(JSON.parse(options.body).expected, original);
      if (++writes === 1) return Response.json({ error: "El registro cambió." }, { status: 409 });
      return Response.json({ ok: true });
    }
    if (writes === 2) return Response.json({ error: "Falló la relectura." }, { status: 403 });
    return Response.json({ items: [original] });
  });
  const first = await prepare(ops, update, { id: 4, name: "Primera versión", price: 32500 });
  const rejected = await apply(ops, first.reviewId);
  assert.equal(rejected.saved, false);
  assert.ok((await apply(ops, first.reviewId)).error);
  const changed = await prepare(ops, update, { price: 30000 }, rejected.revisionToEdit);
  assert.equal(changed.fields.name, "Primera versión");
  assert.equal((await apply(ops, changed.reviewId)).uncertain, true);
  assert.ok((await apply(ops, changed.reviewId)).error);
  assert.equal(writes, 2);
});

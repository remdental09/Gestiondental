import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NizaClinicOperations, clinicOperationsTool } from "../lib/live-clinic-operations.ts";
import { inventoryItemInput, inventoryMovementInput, inventoryRequestId, INSERT_INVENTORY_MOVEMENT } from "../lib/clinic-inventory.ts";

test("inventario rechaza cantidades y fechas inválidas", () => {
  const item = { name: "Material", category: "Otro", quantity: 2, minimum: 1, unit: "cajas", location: "Box", expiration: "2028-02-29" };
  assert.ok(inventoryItemInput(item));
  for (const patch of [{ quantity: -1 }, { quantity: Infinity }, { expiration: "2027-02-29" }, { category: "inventada" }, { unit: "" }])
    assert.equal(inventoryItemInput({ ...item, ...patch }), null);
  assert.equal(inventoryMovementInput({ itemId: 1, type: "Consumo", quantity: 0, location: "Box" }), null);
  assert.equal(inventoryRequestId("corta"), null);
});

test("migración aplica movimientos una vez y protege existencias y propietarios", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../drizzle/0077_clinic_inventory.sql", import.meta.url), "utf8"));
  db.prepare("INSERT INTO clinic_inventory_items (owner_id,request_id,name,category,quantity,unit,minimum,location,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("clinica-a", "item-00000001", "Material", "Otro", 5, "cajas", 1, "Box", "2026-12-19");
  const move = db.prepare(INSERT_INVENTORY_MOVEMENT);
  const run = (owner, req, type, qty) => move.run(owner, req, type, qty, "Box", "2026-12-19", 1, owner, type, qty);
  run("clinica-b", "mov-00000001", "Consumo", 2);
  run("clinica-a", "mov-00000002", "Consumo", 6);
  assert.equal(db.prepare("SELECT quantity FROM clinic_inventory_items").get().quantity, 5);
  run("clinica-a", "mov-00000003", "Consumo", 3);
  run("clinica-a", "mov-00000003", "Consumo", 3);
  assert.equal(db.prepare("SELECT quantity FROM clinic_inventory_items").get().quantity, 2);
  run("clinica-a", "mov-00000004", "Entrada", 4);
  assert.equal(db.prepare("SELECT quantity FROM clinic_inventory_items").get().quantity, 6);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM clinic_inventory_movements").get().n, 2);
  db.close();
});

test("Niza prepara, confirma y relee un movimiento de inventario", async () => {
  const items = [{ id: 1, name: "Material", quantity: 5, unit: "cajas" }], movements = [];
  const calls = [];
  const fetcher = async (path, options = {}) => {
    calls.push([path, options.method]);
    if (options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.equal(body.action, "movement");
      items[0].quantity -= body.quantity;
      movements.push({ id: 2, itemId: 1, type: body.type, quantity: body.quantity });
      return Response.json({ movement: movements[0] });
    }
    return Response.json({ items, movements });
  };
  let serial = 0;
  const niza = new NizaClinicOperations(fetcher, () => "id-" + ++serial);
  assert.equal(clinicOperationsTool.name, "manage_clinic_operations");
  const plan = await niza.run({ action: "prepare", operation: "inventory_movement", fields: { itemId: 1, type: "Consumo", quantity: 2, location: "Box" } }, () => true);
  assert.ok(plan.reviewId);
  assert.equal(calls.filter(([, method]) => method === "POST").length, 0);
  await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true);
  assert.equal(items[0].quantity, 5);
  const result = await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true);
  assert.equal(result.verified, true);
  assert.equal(items[0].quantity, 3);
  assert.ok((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true)).error);
});

test("un cambio concurrente invalida la revisión y no escribe", async () => {
  let quantity = 5, writes = 0;
  const fetcher = async (_path, options = {}) => {
    if (options.method === "POST") { writes++; return Response.json({}); }
    return Response.json({ items: [{ id: 1, quantity }], movements: [] });
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const plan = await niza.run({ action: "prepare", operation: "inventory_movement", fields: { itemId: 1, type: "Consumo", quantity: 2, location: "Box" } }, () => true);
  quantity = 4;
  assert.match((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true)).error, /cambiaron/);
  assert.equal(writes, 0);
});

test("las operaciones desconocidas y las sesiones cerradas se rechazan", async () => {
  const niza = new NizaClinicOperations(async () => { throw Error("No debe consultar"); });
  assert.ok((await niza.run({ action: "prepare", operation: "fetch", fields: { path: "/api/secrets" } }, () => true)).error);
  assert.ok((await niza.run({ action: "list", area: "caja" }, () => false)).error);
});

test("el mapa de acceso cubre cada sección y pestaña de la aplicación", async () => {
  const { SECTION_ACCESS, PATIENT_ACCESS, nizaAccessMap } = await import("../lib/niza-access-map.ts");
  const { SPEAKDENT_SECTIONS, SPEAKDENT_PATIENT_TABS } = await import("../lib/speakdent-map.ts");
  for (const { id } of SPEAKDENT_SECTIONS) assert.ok(SECTION_ACCESS[id]?.tools.length, id);
  for (const { id } of SPEAKDENT_PATIENT_TABS) assert.ok(PATIENT_ACCESS[id]?.tools.length, id);
  assert.equal(nizaAccessMap("Inventario").tools[0], "manage_clinic_operations");
  assert.ok(nizaAccessMap("inexistente").error);
});

test("la apertura de caja se confirma y comprueba con los valores leídos", async () => {
  let detail = null, writes = 0;
  const fetcher = async (_path, options = {}) => {
    if (options.method === "POST") {
      writes++;
      const body = JSON.parse(options.body);
      assert.deepEqual(body, { action: "abrir", amount: 20000, note: "Inicio" });
      detail = { session: { id: 4 }, summary: { openingAmount: 20000 } };
      return Response.json({ ok: true });
    }
    return Response.json({ detail, lastFund: 10000 });
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const plan = await niza.run({ action: "prepare", operation: "cash_open", fields: { amount: 20000, note: "Inicio" } }, () => true);
  assert.equal(writes, 0);
  assert.equal((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true)).verified, true);
  assert.equal(writes, 1);
});

test("no anuncia éxito si la relectura no confirma el cambio", async () => {
  const fetcher = async (_path, options = {}) => options.method === "PUT"
    ? Response.json({ numbering: "chile" }) : Response.json({ numbering: "fdi" });
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const plan = await niza.run({ action: "prepare", operation: "numbering_update", fields: { numbering: "chile" } }, () => true);
  const result = await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true);
  assert.equal(result.uncertain, true);
  assert.notEqual(result.verified, true);
  const next = await niza.run({ action: "prepare", operation: "numbering_update", fields: { numbering: "chile" } }, () => true);
  assert.match((await niza.run({ action: "apply", reviewId: next.reviewId }, () => true, true)).error, /sin verificar/);
  await niza.run({ action: "list", area: "numeracion" }, () => true);
});

test("la asignación de archivos comprueba la identidad del paciente antes de pedir confirmación", async () => {
  const fetcher = async path => {
    if (path.startsWith("/api/niza/patient-reference")) return Response.json({ error: "Paciente no encontrado." }, { status: 404 });
    return Response.json({ items: [{ id: 2, name: "Informe" }] });
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const result = await niza.run({ action: "prepare", operation: "inbox_assign", fields: { id: 2, patientId: 99, kind: "Radiografía" } }, () => true);
  assert.match(result.error, /Paciente no encontrado/);
  assert.equal(result.reviewId, undefined);
});

test("voz y chat reciben el mismo catálogo de operaciones", () => {
  const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  assert.match(read("lib/live-clinical.ts"), /\[uploadPatientImageTool, clinicOperationsTool\]/);
  assert.match(read("app/api/live/session/route.ts"), /clinicalFunctions\(/);
  assert.match(read("app/api/niza/chat/route.ts"), /clinicalFunctions\(/);
  assert.match(read("lib/niza-engines.ts"), /const DIRECT = \[[^\n]*"manage_clinic_operations"/);
  assert.match(read("components/gpt-live-panel.tsx"), /clinicOperations\.current\.run/);
});

test("contactos exige confirmación y verifica el estado sin enviar mensajes", async () => {
  let contactedOn = null, writes = 0;
  const fetcher = async (path, options = {}) => {
    if (path.startsWith("/api/niza/patient-reference")) return Response.json({ patient: { id: 7, name: "Paciente de prueba" } });
    assert.equal(path, "/api/llamar");
    if (options.method === "POST") {
      writes++;
      assert.deepEqual(JSON.parse(options.body), { patientId: 7, list: "sinCita", contacted: true });
      contactedOn = "2026-12-19";
      return Response.json({ ok: true });
    }
    return Response.json({ today: "2026-12-19", lists: { sinCita: [{ patientId: 7, name: "Paciente de prueba", contactedOn }] } });
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const plan = await niza.run({ action: "prepare", operation: "contact_mark", fields: { patientId: 7, list: "sinCita", contacted: true } }, () => true);
  assert.match(plan.question, /Paciente de prueba/);
  await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true);
  assert.equal(writes, 0);
  assert.equal((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true)).verified, true);
  assert.equal(writes, 1);
  const list = await niza.run({ action: "list", area: "contactos" }, () => true);
  assert.equal(list.data.lists.sinCita.items[0].contactedOn, contactedOn);
});

test("eliminar ficha se bloquea antes de escribir sin permiso de administración", async () => {
  const fetcher = async (path, options = {}) => {
    assert.notEqual(options.method, "POST");
    if (path === "/api/equipo") return Response.json({ space: { manage: false, role: "dentista" }, team: {} });
    throw new Error("Consulta inesperada");
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const result = await niza.run({ action: "prepare", operation: "patient_delete", fields: { patientId: 7 } }, () => true);
  assert.match(result.error, /titular o administrador/);
  assert.equal(result.reviewId, undefined);
});

test("modificar profesional conserva campos omitidos y verifica RUT sin exponerlo en la lista", async () => {
  const professional = { id: 1, name: "Profesional de prueba", specialty: "General", rut: "12345678-9", color: "#473a6d", active: true, email: "" };
  const fetcher = async (path, options = {}) => {
    assert.equal(path, "/api/profesionales");
    if (options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.deepEqual(body, { id: 1, rut: "9876543-2", action: "guardar" });
      professional.rut = body.rut;
    }
    return Response.json({ professionals: [professional] });
  };
  const niza = new NizaClinicOperations(fetcher, () => "review");
  const list = await niza.run({ action: "list", area: "profesionales" }, () => true);
  assert.equal(list.data.professionals[0].rut, undefined);
  const plan = await niza.run({ action: "prepare", operation: "professional_update", fields: { id: 1, rut: "9876543-2" } }, () => true);
  assert.equal(plan.fields.rut, undefined);
  assert.equal((await niza.run({ action: "apply", reviewId: plan.reviewId }, () => true, true)).verified, true);
});


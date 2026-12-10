import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeAddress, formatAddress, hasAddress, emptyAddress } from "../lib/patient-address.ts";

test("la dirección se normaliza y el país por defecto es Chile", () => {
  assert.deepEqual(normalizeAddress({ street: "  Av.  Providencia   1234 ", commune: " Providencia " }), { street: "Av. Providencia 1234", unit: "", commune: "Providencia", country: "Chile" });
  assert.deepEqual(normalizeAddress(null), emptyAddress());
  assert.equal(normalizeAddress({ street: "x".repeat(500) }).street.length, 160);
  // Block / departamento / oficina va en su propia caja (pedido de Luis, 10-dic-2026).
  assert.deepEqual(normalizeAddress({ street: "Escandinavia 372", unit: "  Depto.   56  ", commune: "Las Condes" }), { street: "Escandinavia 372", unit: "Depto. 56", commune: "Las Condes", country: "Chile" });
  assert.equal(normalizeAddress({ unit: "y".repeat(500) }).unit.length, 80);
  assert.equal(normalizeAddress({ street: "Escandinavia 372", commune: "Las Condes" }).unit, "");
});

test("formato legible y país solo no cuenta como dirección", () => {
  assert.equal(formatAddress({ street: "Los Leones 100", unit: "", commune: "Ñuñoa", country: "Chile" }), "Los Leones 100, Ñuñoa, Chile");
  assert.equal(formatAddress({ street: "Escandinavia 372", unit: "Depto. 56, block B", commune: "Las Condes", country: "Chile" }), "Escandinavia 372, Depto. 56, block B, Las Condes, Chile");
  // Un departamento solo no es una dirección.
  assert.equal(hasAddress({ street: "", unit: "Depto. 56", commune: "", country: "Chile" }), false);
  assert.equal(hasAddress(emptyAddress()), false);
  assert.equal(formatAddress(emptyAddress()), "");
});

test("la API y la ficha usan calle, comuna y país", () => {
  const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(route, /loadAddresses\(ownerId\)/);
  assert.match(route, /saveAddress\(ownerId, p\.id, input\.address\)/);
  for (const id of ["patient-street", "patient-unit", "patient-commune", "patient-country"]) assert.equal(page.split(id).length - 1, 2, id);
  assert.match(page, /label="Dirección"/);
});

test("la caja de block o departamento se guarda en su propia columna y se respalda", () => {
  const db = readFileSync(new URL("../app/patient-address-db.ts", import.meta.url), "utf8");
  assert.match(db, /ALTER TABLE patient_addresses ADD COLUMN unit TEXT NOT NULL DEFAULT ''/);
  assert.match(db, /SELECT patient_id, street, unit, commune, country/);
  assert.match(db, /address\.street, address\.unit, address\.commune/);
  assert.match(readFileSync(new URL("../lib/backup-markdown.ts", import.meta.url), "utf8"), /record\.address\.street, record\.address\.unit/);
  assert.match(readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8"), /label="Block, departamento u oficina"/);
});

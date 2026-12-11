import test from "node:test";
import assert from "node:assert/strict";
import { COMUNAS, COMUNAS_POR_REGION, REGIONES, regionDeComuna } from "../lib/listas/comunas.ts";
import { CIUDADES_Y_COMUNAS } from "../lib/listas/ciudades.ts";
import { OCUPACIONES } from "../lib/listas/ocupaciones.ts";
import { PAISES, normalizeNationality } from "../lib/listas/nacionalidades.ts";
import { normalizeIntakeExtra, readIntakeExtra, intakeExtraHasData } from "../lib/intake-extra.ts";
import { normalizeProfile, emptyProfile } from "../lib/patient-profile.ts";

test("están las 346 comunas oficiales en 16 regiones, sin repetir", () => {
  assert.equal(Object.keys(COMUNAS_POR_REGION).length, 16);
  assert.equal(COMUNAS.length, 346);
  const names = COMUNAS.map(c => c.nombre);
  assert.equal(new Set(names).size, 346);
  for (const n of ["Providencia", "Ñuñoa", "Puerto Williams".replace("Puerto Williams", "Cabo de Hornos"), "Isla de Pascua", "Chillán Viejo", "Alto Biobío", "San Pedro de Atacama"]) assert.ok(names.includes(n), n);
});

test("las ciudades incluyen las comunas y las ocupaciones no traen repetidos graves", () => {
  assert.ok(CIUDADES_Y_COMUNAS.includes("Puerto Montt") && CIUDADES_Y_COMUNAS.includes("Maipú"));
  assert.equal(new Set(CIUDADES_Y_COMUNAS).size, CIUDADES_Y_COMUNAS.length);
  assert.ok(OCUPACIONES.length > 200 && OCUPACIONES.includes("Estudiante") && OCUPACIONES.includes("Gásfiter"));
});

test("los países empiezan por Chile y los vecinos, y no se repiten", () => {
  assert.deepEqual(PAISES.slice(0, 4).map(p => p.pais), ["Chile", "Perú", "Bolivia", "Argentina"]);
  assert.equal(new Set(PAISES.map(p => p.pais)).size, PAISES.length);
  assert.ok(PAISES.length >= 190);
});

test("la nacionalidad dictada o escrita se lleva al gentilicio de la lista; lo desconocido se conserva", () => {
  assert.equal(normalizeNationality("peruana"), "Peruano/a");
  assert.equal(normalizeNationality("Venezolano"), "Venezolano/a");
  assert.equal(normalizeNationality("chile"), "Chileno/a");
  assert.equal(normalizeNationality("Haití"), "Haitiano/a");
  assert.equal(normalizeNationality("francesa"), "Francés/a");
  assert.equal(normalizeNationality("alemán"), "Alemán/a");
  assert.equal(normalizeNationality("Estadounidense"), "Estadounidense");
  assert.equal(normalizeNationality("  Apátrida "), "Apátrida");
  assert.equal(normalizeNationality(""), "");
});

test("el perfil guarda nacionalidad como texto libre y los datos antiguos siguen cargando", () => {
  assert.equal(emptyProfile().nationality, "");
  assert.equal(normalizeProfile({ occupation: "Profesora" }).nationality, "");
  assert.equal(normalizeProfile({ nationality: "Peruano/a" }).nationality, "Peruano/a");
});

test("los datos opcionales del preingreso se limpian y aceptan texto fuera de la lista", () => {
  const extra = normalizeIntakeExtra({ commune: " Providencia ", region: "Metropolitana de Santiago", city: "Santiago", occupation: "Cuidadora de gatos", nationality: "colombiana", otra: "x" });
  assert.deepEqual(extra, { commune: "Providencia", region: "Metropolitana de Santiago", city: "Santiago", occupation: "Cuidadora de gatos", nationality: "Colombiano/a" });
  assert.equal(intakeExtraHasData(normalizeIntakeExtra(null)), false);
  assert.equal(readIntakeExtra(null), null);
  assert.equal(readIntakeExtra("{no es json"), null);
  assert.equal(readIntakeExtra(JSON.stringify(extra)).commune, "Providencia");
});

test("hay 16 regiones y la comuna da su región aunque falten tildes o mayúsculas", () => {
  assert.equal(REGIONES.length, 16);
  assert.equal(regionDeComuna("nunoa"), "Metropolitana de Santiago");
  assert.equal(regionDeComuna("PUERTO VARAS"), "Los Lagos");
  assert.equal(regionDeComuna("Lugar inventado"), "");
});

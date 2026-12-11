import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bandMatchesAge, consultVademecumData, liveVademecumFunctions } from "../lib/vademecum.ts";

const nucleo = JSON.parse(readFileSync(new URL("../public/datos/vademecum/nucleo-dental-sdcep.json", import.meta.url), "utf8"));
const fda = JSON.parse(readFileSync(new URL("../public/datos/vademecum/fda-extractos.json", import.meta.url), "utf8"));
const data = { nucleo, fda };

test("las bandas de edad se reconocen en años y en meses", () => {
  assert.equal(bandMatchesAge("6–11 meses", 0.75), true);
  assert.equal(bandMatchesAge("1–4 años", 4.5), true);
  assert.equal(bandMatchesAge("1–4 años", 5), false);
  assert.equal(bandMatchesAge("12–17 años", 14), true);
  assert.equal(bandMatchesAge("todas", 9), true);
  assert.equal(bandMatchesAge("1–11 años, 8–11 kg", 5), false, "las bandas por peso no se eligen por edad");
});

test("amoxicilina en un niño de 3 años: banda de 1–4 años y pide el peso", () => {
  const out = consultVademecumData({ farmaco: "Amoxicilina", edad_anos: 3 }, data);
  assert.equal(out.found, true);
  assert.equal(out.fuente, "nucleo_dental");
  assert.deepEqual(out.necesita, ["peso_kg"]);
  const bands = out.presentaciones[0].bandaPediatrica;
  assert.equal(bands.length, 1);
  assert.equal(bands[0].dosis, "250 mg");
  assert.match(out.presentaciones[0].fuente.url, /sdcepdentalprescribing/);
});

test("sin edad ni peso Niza debe preguntarlos, y a un adulto no se le piden", () => {
  assert.deepEqual(consultVademecumData({ farmaco: "ibuprofeno" }, data).necesita, ["edad_anos", "peso_kg"]);
  const adult = consultVademecumData({ farmaco: "ibuprofeno", edad_anos: 35 }, data);
  assert.deepEqual(adult.necesita, []);
  assert.equal(adult.presentaciones[0].adulto.dosis, "400 mg");
});

test("un fármaco fuera del núcleo sale de la ficha FDA, avisando que es de EE. UU. y con su fuente", () => {
  const out = consultVademecumData({ farmaco: "levetiracetam", via: "oral", edad_anos: 30 }, data);
  assert.equal(out.found, true);
  assert.equal(out.fuente, "ficha_fda");
  assert.match(out.avisoFuente, /EE\. UU\./);
  assert.match(out.presentaciones[0].fuente.url, /setid=/);
  assert.ok(out.presentaciones[0].dosis.length > 50);
});

test("lo que no está en las tablas no se inventa", () => {
  const out = consultVademecumData({ farmaco: "fármaco inexistente xyz" }, data);
  assert.equal(out.found, false);
  assert.match(out.message, /No inventes/);
  assert.equal(consultVademecumData({ farmaco: "" }, data).found, false);
});

test("la tabla del núcleo dental declara que está sin verificar y cada fila lleva fuente", () => {
  assert.equal(nucleo.verificado, false);
  for (const drug of nucleo.farmacos) assert.ok(drug.fuente.url.startsWith("https://sdcepdentalprescribing.nhs.scot/"), drug.id);
  assert.equal(liveVademecumFunctions[0].name, "consult_vademecum");
});

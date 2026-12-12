import test from "node:test";
import assert from "node:assert/strict";
import { catalogTariffKey, customTariffKey, validTariffKey, validTariffUnit, effectiveTariffUnit, tariffMatches, rankTariffs } from "../lib/arancel-smart.ts";
test("preferencias separadas por origen y unidad configurable", () => {
  assert.equal(catalogTariffKey("5001005"),"catalog:5001005");
  assert.equal(customTariffKey(42),"custom:42");
  assert.equal(validTariffKey("custom:0"),false);
  assert.equal(validTariffKey("catalog:5001005"),true);
  assert.equal(validTariffKey("catalog:abc"),false);
  assert.equal(validTariffUnit("arcada"),true);
  assert.equal(validTariffUnit("automatico"),false);
  assert.equal(effectiveTariffUnit("Sellante por pieza"),"pieza");
  assert.equal(effectiveTariffUnit("Sellante por pieza",{favorite:false,unit:"boca"}),"boca");
  assert.equal(effectiveTariffUnit("Evaluación"),"prestación");
});
test("búsqueda sin tildes por nombre, especialidad y código", () => {
  assert.equal(tariffMatches("endodoncia molar","Tratamiento molar","ENDODONCIA"),true);
  assert.equal(tariffMatches("protesis","Prótesis fija"),true);
  assert.equal(tariffMatches("5001005","Sellante","5001005"),true);
  assert.equal(tariffMatches("molar corona","Premolar"),false);
});
test("favoritos antes de precios definidos, sin alterar catálogo", () => {
  const rows = [{key:"a",price:0},{key:"b",price:500},{key:"c",price:0}];
  assert.deepEqual(rankTariffs(rows,x=>x.key,{c:{favorite:true,unit:null}},x=>x.price).map(x=>x.key),["c","b","a"]);
  assert.deepEqual(rows.map(x=>x.key),["a","b","c"]);
});

import { normalizeBudgetItems } from "../lib/budget-plans.ts";
test("identificador de prestación propia se conserva en el plan", () => {
  assert.equal(normalizeBudgetItems([{label:"Control", amount:1000, customTariffId:42}])[0].customTariffId,42);
  assert.equal(normalizeBudgetItems([{label:"Control", amount:1000, code:"5001005", customTariffId:42}])[0].customTariffId,undefined);
});

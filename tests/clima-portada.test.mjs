import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cityForSearch, formatTemperature, geocodeUrl, parseGeocode, parseTemperature } from "../lib/clima.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("clima: lee la ciudad y la temperatura de Open-Meteo", () => {
  assert.deepEqual(parseGeocode({ results: [{ name: "Concepción", latitude: -36.8, longitude: -73 }] }), { name: "Concepción", latitude: -36.8, longitude: -73 });
  assert.equal(parseGeocode({}), null);
  assert.equal(parseTemperature({ current: { temperature_2m: 23.6 } }), 23.6);
  assert.equal(parseTemperature({ current: {} }), null);
  assert.equal(parseTemperature({ current: { temperature_2m: 900 } }), null);
  assert.equal(formatTemperature(23.6), "24 °C");
  assert.equal(cityForSearch("Viña del Mar, Valparaíso"), "Viña del Mar");
  assert.equal(cityForSearch(""), "Santiago");
  assert.match(geocodeUrl("Viña del Mar"), /name=Vi%C3%B1a%20del%20Mar.*countryCode=CL/);
});

test("clima y indicadores aparecen en la pantalla del micrófono", () => {
  const panel = read("components/gpt-live-panel.tsx");
  assert.match(panel, /<IndicadoresTicker portada \/><ClimaChip \/>/);
  assert.match(read("app/api/clima/route.ts"), /loadClinic\(user\.userId\)/);
});

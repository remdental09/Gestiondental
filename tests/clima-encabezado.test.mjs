import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { climaVisible, describeCode, forecastUrl, parseTiempo, shortTemperature, uvLabel } from "../lib/clima.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("clima: lee el detalle del día de Open-Meteo y tolera lo que falte", () => {
  const data = {
    current: { temperature_2m: 27.4, apparent_temperature: 26.1, relative_humidity_2m: 31, weather_code: 1, is_day: 1, wind_speed_10m: 12.3 },
    daily: { temperature_2m_max: [30.2], temperature_2m_min: [12.8], precipitation_probability_max: [0], uv_index_max: [10.6], sunset: ["2026-12-11T20:52"] },
  };
  assert.deepEqual(parseTiempo(data), { temperature: 27.4, apparent: 26.1, humidity: 31, code: 1, isDay: true, wind: 12.3, max: 30.2, min: 12.8, rainChance: 0, uv: 10.6, sunset: "20:52" });
  const solo = parseTiempo({ current: { temperature_2m: 8, is_day: 0 } });
  assert.equal(solo.temperature, 8); assert.equal(solo.isDay, false); assert.equal(solo.max, null); assert.equal(solo.sunset, null);
  assert.equal(parseTiempo({ current: {} }), null);
  assert.match(forecastUrl(-33.4, -70.6), /weather_code.*daily=.*uv_index_max.*timezone=America%2FSantiago/);
});

test("clima: códigos del cielo en español de Chile, UV en palabras y temperatura corta", () => {
  assert.deepEqual(describeCode(0), { cielo: "despejado", texto: "Despejado" });
  assert.equal(describeCode(3).texto, "Nublado");
  assert.equal(describeCode(45).cielo, "niebla");
  assert.equal(describeCode(63).texto, "Lluvia");
  assert.equal(describeCode(95).cielo, "tormenta");
  assert.equal(describeCode(null).texto, "Sin detalle del cielo");
  assert.equal(uvLabel(2), "bajo"); assert.equal(uvLabel(6), "alto"); assert.equal(uvLabel(10.4), "muy alto"); assert.equal(uvLabel(11), "extremo");
  assert.equal(shortTemperature(27.4), "27°");
  assert.equal(climaVisible(null), true); assert.equal(climaVisible("no"), false);
});

test("encabezado: el buscador tiene prioridad en notebook y el clima está a la vista", () => {
  const search = read("components/patient-search.tsx");
  assert.match(search, /xl:min-w-\[17rem\]/, "el buscador nunca baja de 17rem desde 1280 px");
  const page = read("app/page.tsx");
  assert.match(page, /<ClimaEncabezado onEditCity=.*footnote=/);
  assert.match(page, /<IndicadoresSetting\/><ClimaSetting\/>/);
  assert.match(page, /min-\[1800px\]:inline">Ficha privada/);
  assert.match(page, /min-\[1800px\]:block" data-testid="app-updated"/);
  const ticker = read("components/indicadores-ticker.tsx");
  assert.match(ticker, /md:flex-col md:items-end md:gap-0 min-\[1700px\]:flex-row/, "UF, dólar y BTC en columna hasta pantallas muy anchas");
  const policy = read("lib/role-policy.ts");
  assert.equal(policy.match(/"\/api\/clima"/g).length, 2, "asistente y recepción también ven el clima");
});

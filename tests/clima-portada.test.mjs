import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cargarClima, cityCandidates, copiaVigente, formatTemperature, geocodeUrl, parseGeocode, parseTemperature } from "../lib/clima.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("clima: lee la ciudad y la temperatura de Open-Meteo", () => {
  assert.deepEqual(parseGeocode({ results: [{ name: "Concepción", latitude: -36.8, longitude: -73 }] }), { name: "Concepción", latitude: -36.8, longitude: -73 });
  assert.equal(parseGeocode({}), null);
  assert.equal(parseTemperature({ current: { temperature_2m: 23.6 } }), 23.6);
  assert.equal(parseTemperature({ current: {} }), null);
  assert.equal(parseTemperature({ current: { temperature_2m: 900 } }), null);
  assert.equal(formatTemperature(23.6), "24 °C");
  assert.deepEqual(cityCandidates("Viña del Mar, Valparaíso"), ["Viña del Mar"]);
  assert.deepEqual(cityCandidates(""), ["Santiago"]);
  assert.deepEqual(cityCandidates("Santiago Centro"), ["Santiago Centro", "Santiago"]);
  assert.deepEqual(cityCandidates("Stgo. Centro"), ["Stgo. Centro", "Santiago"]);
  assert.deepEqual(cityCandidates("Temuco - Araucanía"), ["Temuco"]);
  assert.deepEqual(cityCandidates("Comuna de Ñuñoa"), ["Comuna de Ñuñoa", "Ñuñoa"]);
  assert.match(geocodeUrl("Viña del Mar"), /name=Vi%C3%B1a%20del%20Mar.*countryCode=CL/);
});

test("clima y indicadores aparecen en la pantalla del micrófono", () => {
  const panel = read("components/gpt-live-panel.tsx");
  assert.match(panel, /<IndicadoresTicker portada \/><ClimaChip \/>/);
  assert.match(read("app/api/clima/route.ts"), /loadClinic\(user\.userId\)/);
});

const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });

test("clima: si el servidor no puede leer la fuente, la lee el navegador", async () => {
  const urls = [];
  const result = await cargarClima(async url => {
    urls.push(url);
    if (url === "/api/clima") return reply(503, { error: "No se pudo leer el clima.", ciudad: "Santiago Centro" });
    if (url.includes("geocoding")) return reply(200, url.includes("Centro") ? {} : { results: [{ name: "Santiago", latitude: -33.4, longitude: -70.6 }] });
    return reply(200, { current: { temperature_2m: 27.4, weather_code: 0, is_day: 1 } });
  });
  assert.equal(result.clima.city, "Santiago");
  assert.equal(result.clima.text, "27 °C");
  assert.equal(urls.length, 4);
});

test("clima: sin temperatura siempre queda un motivo", async () => {
  const lost = await cargarClima(async () => reply(404, { error: "No encontré la ciudad «Xyz».", ciudad: "Xyz" }));
  assert.deepEqual(lost, { problema: "No encontré la ciudad «Xyz».", ciudadNoEncontrada: true });
  const down = await cargarClima(async url => url === "/api/clima" ? reply(503, { error: "x", ciudad: "Temuco" }) : reply(429, {}));
  assert.match(down.problema, /no responde/);
  assert.equal((await cargarClima(async () => { throw new Error("red"); })).problema, "Sin conexión.");
  assert.match(read("components/clima-encabezado.tsx"), /data-estado="sin-datos"/);
});

test("clima: una copia de ayer no se muestra como la temperatura de ahora", () => {
  const now = Date.parse("2026-12-22T15:00:00Z");
  assert.equal(copiaVigente("2026-12-22T14:00:00Z", now), true);
  assert.equal(copiaVigente("2026-12-21T15:00:00Z", now), false);
  assert.equal(copiaVigente(undefined, now), false);
  assert.match(read("app/api/clima/route.ts"), /if \(hit && copiaVigente\(hit\.clima\.consultado\)\)/, "tampoco la copia del servidor");
});

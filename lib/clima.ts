/** Temperatura actual de la ciudad de la clínica (Open-Meteo, sin clave). Funciones puras para poder probarlas. */
export const DEFAULT_CITY = "Santiago";
export const CLIMA_TTL_MS = 10 * 60_000;

export const geocodeUrl = (city: string) =>
  `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=es&countryCode=CL`;
export const forecastUrl = (latitude: number, longitude: number) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}`
  + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m"
  + "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunset&forecast_days=1&timezone=America%2FSantiago";

/** Primer resultado de la búsqueda de la ciudad, o null si no hay. */
export function parseGeocode(data: unknown): { name: string; latitude: number; longitude: number } | null {
  const first = (data as { results?: Array<Record<string, unknown>> } | null)?.results?.[0];
  if (!first || typeof first.latitude !== "number" || typeof first.longitude !== "number") return null;
  return { name: typeof first.name === "string" && first.name ? first.name : DEFAULT_CITY, latitude: first.latitude, longitude: first.longitude };
}

/** Temperatura actual en °C, o null si la respuesta no la trae. */
export function parseTemperature(data: unknown): number | null {
  const value = (data as { current?: { temperature_2m?: unknown } } | null)?.current?.temperature_2m;
  return typeof value === "number" && Number.isFinite(value) && value > -60 && value < 60 ? value : null;
}

/** «24 °C» (redondeada, con coma si se pidiera decimal no hace falta aquí). */
export const formatTemperature = (value: number) => `${Math.round(value)} °C`;

/**
 * Formas de buscar la ciudad tal como la escribió la clínica, de la más fiel a la más general.
 * El buscador de Open-Meteo no entiende «Santiago Centro», «Stgo.» ni «Temuco - Araucanía».
 */
export function cityCandidates(raw: string): string[] {
  const clean = (value: string) => value.replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 60);
  const first = clean(raw.split(/[,;/(|]|\s[-–—]\s/)[0]);
  if (!first) return [DEFAULT_CITY];
  const simple = clean(first
    .replace(/^(?:ciudad|comuna)\s+de\s+/i, "")
    .replace(/^stgo\b\.?/i, "Santiago")
    .replace(/\s+(?:centro|de chile|chile)$/i, ""));
  return [...new Set([first, simple].filter(Boolean))];
}

export type ClimaCiudad = Tiempo & { city: string; text: string; consultado: string };
export type LeerJson = (url: string) => Promise<unknown>;
export type Lugar = NonNullable<ReturnType<typeof parseGeocode>>;

/** Primer lugar que coincide con la ciudad escrita; null si ninguna forma existe. Lanza si la fuente falla. */
export async function findPlace(raw: string, getJson: LeerJson): Promise<Lugar | null> {
  for (const name of cityCandidates(raw)) {
    const place = parseGeocode(await getJson(geocodeUrl(name)));
    if (place) return place;
  }
  return null;
}

/** Tiempo actual de un lugar ya encontrado. Lanza si no llega la temperatura. */
export async function readPlace(place: Lugar, getJson: LeerJson, now = Date.now()): Promise<ClimaCiudad> {
  const tiempo = parseTiempo(await getJson(forecastUrl(place.latitude, place.longitude)));
  if (!tiempo) throw new Error("sin temperatura");
  return { ...tiempo, city: place.name, text: formatTemperature(tiempo.temperature), consultado: new Date(now).toISOString() };
}

/** Una copia guardada en el navegador solo sirve por 3 horas: después ya no es «la temperatura de ahora». */
export const CLIMA_COPIA_MS = 3 * 60 * 60_000;
export const copiaVigente = (consultado: string | undefined, now = Date.now()) => {
  const age = now - Date.parse(consultado ?? "");
  return Number.isFinite(age) && age < CLIMA_COPIA_MS;
};

export type ResultadoClima = { clima: ClimaCiudad } | { problema: string; ciudadNoEncontrada?: boolean };

/**
 * Pide el clima a la app y, si el servidor no logra leer la fuente (cuota o corte), lo lee directo desde
 * este navegador. A la fuente solo va el nombre de la ciudad. Nunca lanza: siempre hay clima o un motivo.
 */
export async function cargarClima(request: typeof fetch = fetch): Promise<ResultadoClima> {
  let ciudad = "";
  try {
    const response = await request("/api/clima", { cache: "no-store" });
    const data = await response.json().catch(() => null) as (Partial<ClimaCiudad> & { error?: string; ciudad?: string }) | null;
    if (response.ok && data?.city && typeof data.temperature === "number") return { clima: data as ClimaCiudad };
    if (response.status === 404 && data?.ciudad) return { problema: data.error ?? "No encontré la ciudad.", ciudadNoEncontrada: true };
    if (response.status !== 503 || !data?.ciudad) return { problema: data?.error ?? `Error ${response.status}.` };
    ciudad = data.ciudad;
  } catch { return { problema: "Sin conexión." }; }
  try {
    const getJson: LeerJson = async url => {
      const response = await request(url, { signal: AbortSignal.timeout(8000), referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    };
    const place = await findPlace(ciudad, getJson);
    if (!place) return { problema: `No encontré la ciudad «${ciudad}».`, ciudadNoEncontrada: true };
    return { clima: await readPlace(place, getJson) };
  } catch { return { problema: "El servicio del clima no responde por ahora." }; }
}

/** Detalle del tiempo de hoy para el encabezado. Todo lo que no llegue queda en null. */
export type Tiempo = {
  temperature: number;
  apparent: number | null;
  humidity: number | null;
  code: number | null;
  isDay: boolean;
  wind: number | null;
  max: number | null;
  min: number | null;
  rainChance: number | null;
  uv: number | null;
  sunset: string | null;
};

const num = (value: unknown, low: number, high: number) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high ? value : null;
const first = (value: unknown) => Array.isArray(value) ? value[0] : undefined;

/** Lee la respuesta de Open-Meteo (actual + resumen del día). null si no trae la temperatura actual. */
export function parseTiempo(data: unknown): Tiempo | null {
  const temperature = parseTemperature(data);
  if (temperature === null) return null;
  const root = (data ?? {}) as { current?: Record<string, unknown>; daily?: Record<string, unknown> };
  const current = root.current ?? {};
  const daily = root.daily ?? {};
  const sunset = first(daily.sunset);
  return {
    temperature,
    apparent: num(current.apparent_temperature, -70, 70),
    humidity: num(current.relative_humidity_2m, 0, 100),
    code: num(current.weather_code, 0, 99),
    isDay: current.is_day !== 0,
    wind: num(current.wind_speed_10m, 0, 400),
    max: num(first(daily.temperature_2m_max), -60, 60),
    min: num(first(daily.temperature_2m_min), -60, 60),
    rainChance: num(first(daily.precipitation_probability_max), 0, 100),
    uv: num(first(daily.uv_index_max), 0, 20),
    sunset: typeof sunset === "string" && /T\d{2}:\d{2}/.test(sunset) ? sunset.slice(sunset.indexOf("T") + 1, sunset.indexOf("T") + 6) : null,
  };
}

/** Tipo de cielo para elegir el ícono. */
export type Cielo = "despejado" | "parcial" | "nublado" | "niebla" | "llovizna" | "lluvia" | "nieve" | "tormenta";

/** Código WMO de Open-Meteo → tipo de cielo y descripción en español de Chile. */
export function describeCode(code: number | null): { cielo: Cielo; texto: string } {
  if (code === null) return { cielo: "parcial", texto: "Sin detalle del cielo" };
  if (code === 0) return { cielo: "despejado", texto: "Despejado" };
  if (code === 1) return { cielo: "despejado", texto: "Mayormente despejado" };
  if (code === 2) return { cielo: "parcial", texto: "Parcialmente nublado" };
  if (code === 3) return { cielo: "nublado", texto: "Nublado" };
  if (code === 45 || code === 48) return { cielo: "niebla", texto: "Neblina" };
  if (code >= 51 && code <= 57) return { cielo: "llovizna", texto: "Llovizna" };
  if (code === 61) return { cielo: "lluvia", texto: "Lluvia débil" };
  if (code === 63) return { cielo: "lluvia", texto: "Lluvia" };
  if (code === 65) return { cielo: "lluvia", texto: "Lluvia intensa" };
  if (code === 66 || code === 67) return { cielo: "lluvia", texto: "Lluvia helada" };
  if (code >= 71 && code <= 77) return { cielo: "nieve", texto: "Nieve" };
  if (code >= 80 && code <= 82) return { cielo: "lluvia", texto: code === 82 ? "Chubascos fuertes" : "Chubascos" };
  if (code === 85 || code === 86) return { cielo: "nieve", texto: "Chubascos de nieve" };
  if (code === 95) return { cielo: "tormenta", texto: "Tormenta eléctrica" };
  if (code === 96 || code === 99) return { cielo: "tormenta", texto: "Tormenta con granizo" };
  return { cielo: "parcial", texto: "Variable" };
}

/** Índice UV en palabras, como lo informa la Dirección Meteorológica de Chile. */
export function uvLabel(uv: number): string {
  const rounded = Math.round(uv);
  if (rounded <= 2) return "bajo";
  if (rounded <= 5) return "moderado";
  if (rounded <= 7) return "alto";
  if (rounded <= 10) return "muy alto";
  return "extremo";
}

/** «24°» para el encabezado. */
export const shortTemperature = (value: number) => `${Math.round(value)}°`;

/** Preferencia por navegador: mostrar (por defecto) u ocultar el clima del encabezado. */
export const CLIMA_KEY = "clima.visible";
export const CLIMA_EVENT = "clima:visible";
/** Se avisa al guardar los datos de la clínica, para releer el clima con la ciudad nueva. */
export const CLIMA_RECARGAR_EVENT = "clima:recargar";
export const climaVisible = (stored: string | null) => stored !== "no";

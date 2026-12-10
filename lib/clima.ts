/** Temperatura actual de la ciudad de la clínica (Open-Meteo, sin clave). Funciones puras para poder probarlas. */
export const DEFAULT_CITY = "Santiago";
export const CLIMA_TTL_MS = 10 * 60_000;

export const geocodeUrl = (city: string) =>
  `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=es&countryCode=CL`;
export const forecastUrl = (latitude: number, longitude: number) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m&timezone=America%2FSantiago`;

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

/** Ciudad limpia para buscar: solo la primera parte si viene «Ciudad, Región». */
export const cityForSearch = (raw: string) => raw.split(",")[0].replace(/\s+/g, " ").trim().slice(0, 60) || DEFAULT_CITY;

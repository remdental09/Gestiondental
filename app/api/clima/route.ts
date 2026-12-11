import { getChatGPTUser } from "@/app/chatgpt-auth";
import { loadClinic } from "@/app/clinic-profile-db";
import { CLIMA_TTL_MS, cityForSearch, describeCode, forecastUrl, formatTemperature, geocodeUrl, parseGeocode, parseTiempo, type Tiempo } from "@/lib/clima";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// Copia por instancia: a Open-Meteo llega a lo más una consulta cada 10 minutos por ciudad.
const cache = new Map<string, { at: number; city: string; tiempo: Tiempo }>();

const getJson = async (url: string) => {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const body = (hit: { at: number; city: string; tiempo: Tiempo }) => ({
  city: hit.city,
  text: formatTemperature(hit.tiempo.temperature),
  descripcion: describeCode(hit.tiempo.code).texto,
  consultado: new Date(hit.at).toISOString(),
  ...hit.tiempo,
});

/** Tiempo actual de la ciudad de la clínica (Configuración → Clínica; si no hay, Santiago). No envía datos de pacientes. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const clinic = await loadClinic(user.userId).catch(() => null);
  const query = cityForSearch(clinic?.city ?? "");
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < CLIMA_TTL_MS) return Response.json(body(hit), { headers: { "Cache-Control": "private, max-age=60" } });
  try {
    const place = parseGeocode(await getJson(geocodeUrl(query)));
    if (!place) return Response.json({ error: `No encontré la ciudad «${query}».` }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const tiempo = parseTiempo(await getJson(forecastUrl(place.latitude, place.longitude)));
    if (!tiempo) return Response.json({ error: "No llegó la temperatura." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const fresh = { at: Date.now(), city: place.name, tiempo };
    cache.set(query, fresh);
    return Response.json(body(fresh), { headers: { "Cache-Control": "private, max-age=60" } });
  } catch {
    if (hit) return Response.json(body(hit));
    return Response.json({ error: "No se pudo leer el clima." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

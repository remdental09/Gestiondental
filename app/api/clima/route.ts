import { getChatGPTUser } from "@/app/chatgpt-auth";
import { loadClinic } from "@/app/clinic-profile-db";
import { CLIMA_TTL_MS, copiaVigente, DEFAULT_CITY, describeCode, findPlace, readPlace, type ClimaCiudad, type Lugar } from "@/lib/clima";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// Copias por instancia: el lugar no cambia; el tiempo se consulta a lo más cada 10 minutos por ciudad.
const places = new Map<string, Lugar>();
const cache = new Map<string, { at: number; clima: ClimaCiudad }>();

const getJson = async (url: string) => {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const answer = (clima: ClimaCiudad) => Response.json({ ...clima, descripcion: describeCode(clima.code).texto }, { headers: { "Cache-Control": "private, max-age=60" } });
const problem = (error: string, status: number, ciudad: string) => Response.json({ error, ciudad }, { status, headers: { "Cache-Control": "no-store" } });

/** Tiempo actual de la ciudad de la clínica (si no hay, Santiago). No envía datos de pacientes. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const clinic = await loadClinic(user.userId).catch(() => null);
  const ciudad = clinic?.city?.trim() || DEFAULT_CITY;
  const hit = cache.get(ciudad);
  if (hit && Date.now() - hit.at < CLIMA_TTL_MS) return answer(hit.clima);
  try {
    const place = places.get(ciudad) ?? await findPlace(ciudad, getJson);
    if (!place) return problem(`No encontré la ciudad «${ciudad}».`, 404, ciudad);
    places.set(ciudad, place);
    const clima = await readPlace(place, getJson);
    cache.set(ciudad, { at: Date.now(), clima });
    return answer(clima);
  } catch (error) {
    // Queda en los registros del Worker por qué falló la fuente (sin datos del espacio).
    console.warn("clima: fuente con error", error instanceof Error ? error.message : "desconocido");
    // Una lectura de más de 3 horas ya no es la de ahora: mejor que la pida el navegador.
    if (hit && copiaVigente(hit.clima.consultado)) return answer(hit.clima);
    return problem("No se pudo leer el clima.", 503, ciudad);
  }
}

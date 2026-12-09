import { getChatGPTUser } from "@/app/chatgpt-auth";
import { fetchIndicadores, mergeIndicadores, SERVER_TTL_MS, type Indicadores } from "@/lib/indicadores";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// Copia por instancia del Worker: con esto las fuentes públicas reciben a lo más una consulta cada 5 minutos por instancia.
let cached: Indicadores | null = null;
let inflight: Promise<Indicadores> | null = null;
let lastAttempt = 0;

const getJson = async (url: string) => {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "SpeakDent-indicadores" }, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

async function refresh() {
  lastAttempt = Date.now();
  const next = await fetchIndicadores(getJson);
  cached = mergeIndicadores(cached, next);
  return cached;
}

/** UF, dólar observado y bitcoin desde fuentes públicas. No recibe ni envía datos del espacio o de pacientes. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  // Aunque las fuentes fallen, no se reintenta antes de 5 minutos: se responde con la última lectura buena.
  const fresh = Date.now() - lastAttempt < SERVER_TTL_MS;
  const data = fresh && !inflight ? cached : await (inflight ??= refresh().finally(() => { inflight = null; })).catch(() => cached);
  if (!data || (!data.uf && !data.dolar && !data.btc)) return Response.json({ error: "No se pudieron leer los indicadores." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return Response.json(data, { headers: { "Cache-Control": "private, max-age=60" } });
}

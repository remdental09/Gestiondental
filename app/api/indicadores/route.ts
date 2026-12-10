import { getChatGPTUser } from "@/app/chatgpt-auth";
import { fetchIndicadores, mergeIndicadores, SERVER_TTL_MS, type Indicadores } from "@/lib/indicadores";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// Copia por instancia del Worker: con esto las fuentes públicas reciben a lo más una consulta cada 5 minutos por instancia.
let cached: Indicadores | null = null;
let inflight: Promise<Indicadores> | null = null;
let lastAttempt = 0;

const getSource = async (url: string, as: "json" | "text" = "json") => {
  const response = await fetch(url, { headers: { Accept: as === "json" ? "application/json" : "text/html", "User-Agent": "Mozilla/5.0 (compatible; SpeakDent-indicadores/1.0)" }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return as === "json" ? response.json() : response.text();
};

async function refresh() {
  lastAttempt = Date.now();
  const next = await fetchIndicadores(getSource);
  // Queda en los registros del Worker qué fuente falló (sin datos del espacio).
  if (next.errores?.length) console.warn("indicadores: fuentes con error", next.errores.join(" · "));
  cached = mergeIndicadores(cached, next);
  return cached;
}

/** UF, dólar y bitcoin desde fuentes públicas. No recibe ni envía datos del espacio o de pacientes. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  // Aunque las fuentes fallen, no se reintenta antes de 5 minutos: se responde con la última lectura buena.
  // Si la última vez no llegó nada, se reintenta al minuto.
  const hasAny = Boolean(cached && (cached.uf || cached.dolar || cached.btc));
  const fresh = Date.now() - lastAttempt < (hasAny ? SERVER_TTL_MS : 60_000);
  const data = fresh && !inflight ? cached : await (inflight ??= refresh().finally(() => { inflight = null; })).catch(() => cached);
  if (!data || (!data.uf && !data.dolar && !data.btc)) return Response.json({ error: "No se pudieron leer los indicadores.", errores: data?.errores ?? [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return Response.json(data, { headers: { "Cache-Control": "private, max-age=60" } });
}

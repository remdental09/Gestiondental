import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { readVoiceSettings, recordVoiceEvent, saveVoiceSettings, voiceHealth, type VoiceConfigDb } from "@/app/niza-voice-config-db";
import { isLiveVoiceModel, LIVE_MODEL_SPECS, LIVE_VOICE_MODELS } from "@/lib/live-models";
import { probeLiveModel } from "@/lib/live-model-probe";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const database = () => (env as unknown as { DB?: VoiceConfigDb }).DB;
async function developer() {
  const user = await getChatGPTUser();
  return user && isDeveloperEmail(user.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS) ? user : null;
}
function monthRange(now: Date) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [year, month] = day.slice(0, 7).split("-").map(Number);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  return { from: day.slice(0, 7) + "-01", to: next + "-01" };
}

/** Modelos de voz de Niza: configuración vigente, estado y consumo por modelo. Solo desarrolladores. */
export async function GET() {
  if (!await developer()) return json({ error: "Acceso solo para desarrolladores autorizados." }, 403);
  const db = database();
  if (!db) return json({ error: "Base de datos no disponible." }, 503);
  try {
    const now = new Date();
    const { from, to } = monthRange(now);
    const [settings, health] = await Promise.all([readVoiceSettings(db, env as never), voiceHealth(db, from, to, now.getTime())]);
    return json({ ...settings, models: LIVE_VOICE_MODELS.map(id => ({ id, ...LIVE_MODEL_SPECS[id] })), health: health.models, recent: health.recent, now: now.getTime() });
  } catch {
    return json({ error: "No se pudo leer el estado de los modelos de voz." }, 503);
  }
}

/** Guarda la configuración (modelo principal, respaldo, despliegue gradual). Vale para la próxima sesión, sin publicar. */
export async function PUT(request: Request) {
  const user = await developer();
  if (!user) return json({ error: "Acceso solo para desarrolladores autorizados." }, 403);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const db = database();
  if (!db) return json({ error: "Base de datos no disponible." }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  try {
    const config = await saveVoiceSettings(db, body, user.email || "desarrollador", env as never);
    return json({ saved: true, config });
  } catch {
    return json({ error: "No se pudo guardar la configuración de voz." }, 500);
  }
}

/** Prueba real de conexión de un modelo con la API key del Worker: una sesión silenciosa de pocos segundos. */
export async function POST(request: Request) {
  if (!await developer()) return json({ error: "Acceso solo para desarrolladores autorizados." }, 403);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const db = database();
  const key = env.OPENAI_API_KEY?.trim();
  if (!db || !key) return json({ error: "Falta la base de datos o OPENAI_API_KEY en el Worker." }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  const model = (body as { model?: unknown } | null)?.model;
  if (!isLiveVoiceModel(model)) return json({ error: "Modelo no reconocido." }, 400);
  const result = await probeLiveModel(model, key);
  await recordVoiceEvent(db, { model, kind: "probe", ok: result.ok, status: result.status, code: result.code, latencyMs: result.startedMs, detail: result.closed ? `cerrada ${result.billedSeconds ?? "?"} s` : "cierre sin confirmar" });
  return json(result);
}

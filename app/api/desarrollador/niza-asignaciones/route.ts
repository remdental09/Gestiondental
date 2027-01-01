import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { loadDeveloperData } from "@/app/app-users-db";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { allocationAdminData, enableAllocations, setAllocation, setPoolRemaining, unfreezeAllocations, reconcileAllocation, type AllocationDb } from "@/app/niza-allocation-db";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const database = () => (env as unknown as { DB?: AllocationDb }).DB;
async function developer() {
  const user = await getChatGPTUser();
  return user && isDeveloperEmail(user.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS) ? user : null;
}
async function people() {
  const { users, profiles } = await loadDeveloperData();
  const rows = new Map<string, { id: string; name: string; email: string; registered: boolean }>();
  for (const u of users) rows.set(u.owner_id, { id: u.owner_id, name: u.google_name || u.email, email: u.email, registered: false });
  for (const p of profiles) rows.set(p.owner_id, { id: p.owner_id, name: [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email, email: p.email, registered: true });
  return rows;
}
export async function GET() {
  const user = await developer();
  if (!user) return json({ error: "Acceso solo para desarrolladores autorizados." }, 403);
  const db = database();
  if (!db) return json({ error: "Base de datos no disponible." }, 503);
  try {
    const [persons, data] = await Promise.all([people(), allocationAdminData(db)]);
    const accounts = new Map(data.accounts.map(a => [a.owner_id, a]));
    const holds = new Set(data.holds.map(h => h.owner_id));
    return json({
      pool: data.pool, totals: data.totals,
      users: [...persons.values()].map(p => {
        const a = accounts.get(p.id);
        return { ...p, availableSeconds: (a?.granted_seconds ?? 0) - (a?.spent_seconds ?? 0),
          spentSeconds: a?.spent_seconds ?? 0, revision: a?.revision ?? 0, inUse: holds.has(p.id) };
      }).sort((a,b) => Number(b.registered)-Number(a.registered) || a.name.localeCompare(b.name, "es")),
      pending: data.holds.length,
      openVoice: data.openVoice,
      holds: data.holds.map(h => ({ token: h.token, owner: persons.get(h.owner_id)?.name || h.owner_id, startedMs: h.started_ms, canReconcile: Boolean(h.can_reconcile) })),
    });
  } catch { return json({ error: "No se pudo cargar la distribución." }, 503); }
}
export async function PUT(request: Request) {
  const user = await developer();
  if (!user) return json({ error: "Acceso solo para desarrolladores autorizados." }, 403);
  if (request.headers.get("origin") !== new URL(request.url).origin || !request.headers.get("content-type")?.includes("application/json"))
    return json({ error: "Origen o formato no permitido." }, 403);
  const db = database();
  if (!db) return json({ error: "Base de datos no disponible." }, 503);
  const raw = await request.text();
  if (raw.length > 2048) return json({ error: "Solicitud demasiado grande." }, 413);
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw); if (!input || typeof input !== "object" || Array.isArray(input)) throw Error(); }
  catch { return json({ error: "Solicitud inválida." }, 400); }
  if (input.action === "reconcile") {
    if (input.confirmed !== true || typeof input.token !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(input.token)) return json({ error: "Confirmación inválida." }, 400);
    try { await reconcileAllocation(db, input.token, user.email); return json({ saved: true }); }
    catch { return json({ error: "La sesión cambió o sigue activa. Actualiza el panel." }, 409); }
  }
  const revision = input.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
    return json({ error: "Actualiza el panel antes de guardar." }, 400);
  const minutes = input.minutes;
  if (input.action !== "enable" && input.action !== "unfreeze" && (typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes < 0 || minutes > 1000000))
    return json({ error: "Indica minutos enteros entre 0 y 1.000.000." }, 400);
  try {
    if (input.action === "pool") await setPoolRemaining(db, minutes as number, revision, user.email);
    else if (input.action === "assign") {
      const owner = input.owner;
      if (typeof owner !== "string" || !(await people()).has(owner)) return json({ error: "Cuenta desconocida." }, 404);
      await setAllocation(db, owner, minutes as number, revision, user.email);
    } else if (input.action === "enable") await enableAllocations(db, revision, user.email);
    else if (input.action === "unfreeze") await unfreezeAllocations(db, revision, user.email);
    else return json({ error: "Acción inválida." }, 400);
    return json({ saved: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/pool_exceeded/.test(msg)) return json({ error: "La asignación supera el fondo disponible." }, 409);
    if (/voice_active/.test(msg)) return json({ error: "No se activó: hay sesiones de Niza abiertas o cerrándose. Termina las conversaciones de voz; las que quedaron colgadas se liberan solas en máximo una hora." }, 409);
    if (/changed|in_use|session_in_use/.test(msg)) return json({ error: "Los datos cambiaron o hay una sesión activa. Actualiza y vuelve a intentar." }, 409);
    return json({ error: "No se pudo guardar la distribución." }, 503);
  }
}

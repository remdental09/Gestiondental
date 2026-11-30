// Caja de la clínica (apertura, gastos, ingresos y cierre con arqueo). La asistente no entra: no cobra.
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf, type ChatGPTUser } from "@/app/chatgpt-auth";
import { loadProfile } from "@/app/clinician-profile-db";
import { addCashMovement, cashDetail, closeCash, closedCashSessions, openCash, openCashSession, openOvernight, paymentsOutsideCash, voidCashMovement, type CashDb, type CashResult } from "@/lib/cash";
import { chileDay } from "@/lib/chile-day";
import { displayName } from "@/lib/clinician-profile";
import { ROLE_DENIED } from "@/lib/role-policy";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function context(): Promise<{ user: ChatGPTUser; db: CashDb } | Response> {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (spaceRoleOf(user) === "asistente") return json({ error: ROLE_DENIED }, 403);
  const db = (env as unknown as { DB?: CashDb }).DB;
  return db ? { user, db } : json({ error: "La base de datos no está disponible." }, 503);
}

/** Caja abierta y último fondo; `?id=` una caja con su detalle; `?cerradas=1` la lista; `?aviso=1` solo si quedó abierta. */
export async function GET(request: Request) {
  const ctx = await context();
  if (ctx instanceof Response) return ctx;
  const { db, user } = ctx, params = new URL(request.url).searchParams, today = chileDay(new Date().toISOString());
  try {
    if (params.get("id") !== null) {
      const id = Number(params.get("id"));
      const detail = Number.isSafeInteger(id) ? await cashDetail(db, user.userId, id) : null;
      return detail ? json({ detail }) : json({ error: "Caja no encontrada." }, 404);
    }
    if (params.get("cerradas") === "1") return json({ sessions: await closedCashSessions(db, user.userId) });
    const open = await openCashSession(db, user.userId);
    if (params.get("aviso") === "1") return json({ overnightSince: open && openOvernight(open, today) ? open.openedAt : null });
    const [detail, outside, last] = await Promise.all([
      open ? cashDetail(db, user.userId, open.id) : Promise.resolve(null),
      paymentsOutsideCash(db, user.userId, today),
      closedCashSessions(db, user.userId, 1),
    ]);
    return json({ today, detail, outside, lastFund: last[0]?.leftFund ?? null });
  } catch { return json({ error: "No se pudo leer la caja. Intenta de nuevo." }, 503); }
}

export async function POST(request: Request) {
  const ctx = await context();
  if (ctx instanceof Response) return ctx;
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return json({ error: "Solicitud inválida." }, 400);
  const { db, user } = ctx;
  // Quien abre, anota o cierra queda registrado con su propio nombre, también dentro de una clínica compartida.
  const personalId = personalIdOf(user);
  const profile = await loadProfile(personalId).catch(() => null);
  const actor = { id: personalId, name: (profile ? displayName(profile) : "") || user.fullName || user.displayName || user.email };
  try {
    let result: CashResult;
    if (body.action === "abrir") result = await openCash(db, user.userId, actor, { amount: body.amount, note: body.note });
    else if (body.action === "movimiento") result = await addCashMovement(db, user.userId, actor, { sessionId: body.sessionId, kind: body.kind, amount: body.amount, reason: body.reason, requestId: body.requestId });
    else if (body.action === "anular") result = await voidCashMovement(db, user.userId, actor, body.movementId);
    else if (body.action === "cerrar") result = await closeCash(db, user.userId, actor, { sessionId: body.sessionId, counted: body.counted, leftFund: body.leftFund, expected: body.expected, note: body.note });
    else return json({ error: "Acción no válida." }, 400);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, result.status);
  } catch { return json({ error: "No se pudo guardar en la caja. Intenta de nuevo." }, 503); }
}

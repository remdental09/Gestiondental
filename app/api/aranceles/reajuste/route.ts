import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { loadPrices } from "@/app/aranceles-db";
import { listCustom } from "@/app/custom-prestaciones-db";
import { applyAdjustment, lastAdjustment, undoAdjustment, type AdjustDb } from "@/app/tariff-adjust-db";
import { planAdjustment, pricedTariffs, validPercent, validRounding } from "@/lib/tariff-adjust";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });

async function owner(request?: Request): Promise<{ ownerId: string; db: AdjustDb } | Response> {
  const viewer = await getChatGPTUser();
  const ownerId = viewer ? personalIdOf(viewer) : null;
  if (!ownerId) return fail("Inicia sesión.", 401);
  const origin = request?.headers.get("origin");
  if (request && origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const db = (env as unknown as { DB?: AdjustDb }).DB;
  return db ? { ownerId, db } : fail("La base de datos no está disponible.", 503);
}
/** Arancel releído de la base: es lo que la pantalla muestra después de aplicar o deshacer. */
async function current(ownerId: string, db: AdjustDb) {
  const [prices, customs, last] = await Promise.all([loadPrices(ownerId), listCustom(ownerId), lastAdjustment(db, ownerId)]);
  return { prices, customs, last };
}

export async function GET() {
  const who = await owner();
  if (who instanceof Response) return who;
  try { return Response.json({ last: await lastAdjustment(who.db, who.ownerId) }, { headers }); } catch { return fail("No se pudo leer el último reajuste.", 500); }
}

/** Reajusta todos los precios del profesional. `count` y `total` son los del arancel que vio al confirmar. */
export async function POST(request: Request) {
  const who = await owner(request);
  if (who instanceof Response) return who;
  try {
    const body = await request.json() as { percent?: unknown; rounding?: unknown; count?: unknown; total?: unknown };
    if (!validPercent(body.percent) || !validRounding(body.rounding)) return fail("Indica un porcentaje entre −90 % y +100 %, distinto de cero.");
    const { rows, count, total } = pricedTariffs(await loadPrices(who.ownerId), await listCustom(who.ownerId));
    const changed = () => current(who.ownerId, who.db).then(state => Response.json({ error: "Tu arancel cambió mientras lo revisabas. Mira los precios actuales y vuelve a aplicar si corresponde.", ...state }, { status: 409, headers }));
    if (body.count !== count || body.total !== total) return changed();
    const plan = planAdjustment(rows, body.percent, body.rounding);
    if (plan.tooHigh) return fail("Con ese porcentaje algún precio supera el máximo permitido.");
    if (!plan.changes.length) return fail("Con ese porcentaje y redondeo no cambia ningún precio.");
    if (!await applyAdjustment(who.db, who.ownerId, { percent: body.percent, rounding: body.rounding, changes: plan.changes, count, total })) return changed();
    return Response.json(await current(who.ownerId, who.db), { headers });
  } catch { return fail("No se pudo confirmar el reajuste. Recarga Aranceles y revisa los precios antes de repetirlo.", 500); }
}

/** Deshace el último reajuste; los precios editados a mano después se conservan. */
export async function DELETE(request: Request) {
  const who = await owner(request);
  if (who instanceof Response) return who;
  try {
    const id = (await request.json() as { id?: unknown }).id;
    if (typeof id !== "string" || !id) return fail("Reajuste inválido.");
    const restored = await undoAdjustment(who.db, who.ownerId, id);
    if (restored === null) return fail("Ese reajuste ya no se puede deshacer.", 409);
    return Response.json({ restored, ...await current(who.ownerId, who.db) }, { headers });
  } catch { return fail("No se pudo deshacer el reajuste.", 500); }
}

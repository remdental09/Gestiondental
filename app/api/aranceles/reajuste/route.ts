import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { loadPrices, personalTariffsOnly } from "@/app/aranceles-db";
import { listCustom } from "@/app/custom-prestaciones-db";
import { applyAdjustment, lastAdjustment, undoAdjustment, type AdjustDb } from "@/app/tariff-adjust-db";
import { planAdjustment, pricedTariffs, sameTariffs, validPercent, validRounding } from "@/lib/tariff-adjust";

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
// No ofrecer deshacer un reajuste que también afectaría precios ocultos.
async function visibleAdjustment(db: AdjustDb, ownerId: string, personal: boolean) {
  const last = await lastAdjustment(db, ownerId);
  if (!personal || !last) return last;
  const catalog = await db.prepare("SELECT 1 FROM tariff_adjustments a,json_each(a.items) j WHERE a.owner_id=? AND a.id=? AND json_extract(j.value,'$[0]') LIKE 'catalog:%' LIMIT 1").bind(ownerId,last.id).first();
  return catalog ? null : last;
}
/** Arancel releído de la base: es lo que la pantalla muestra después de aplicar o deshacer. */
async function current(ownerId: string, db: AdjustDb) {
  const personal = await personalTariffsOnly(ownerId);
  const [prices, customs, last] = await Promise.all([personal ? {} : loadPrices(ownerId), listCustom(ownerId), visibleAdjustment(db, ownerId, personal)]);
  return { prices, customs, last };
}

export async function GET() {
  const who = await owner();
  if (who instanceof Response) return who;
  try { return Response.json({ last: await visibleAdjustment(who.db, who.ownerId, await personalTariffsOnly(who.ownerId)) }, { headers }); } catch { return fail("No se pudo leer el último reajuste.", 500); }
}

/** Reajusta todos los precios del profesional. `seen` es el arancel, precio por precio, que vio al confirmar. */
export async function POST(request: Request) {
  const who = await owner(request);
  if (who instanceof Response) return who;
  try {
    const body = await request.json() as { percent?: unknown; rounding?: unknown; seen?: unknown };
    if (!validPercent(body.percent) || !validRounding(body.rounding)) return fail("Indica un porcentaje entre −90 % y +100 %, distinto de cero.");
    const [personal, prices, customs] = await Promise.all([personalTariffsOnly(who.ownerId),loadPrices(who.ownerId),listCustom(who.ownerId)]);
    const { rows, seen } = pricedTariffs(personal ? {} : prices, customs);
    const changed = () => current(who.ownerId, who.db).then(state => Response.json({ error: "Tu arancel cambió mientras lo revisabas. Mira los precios actuales y vuelve a aplicar si corresponde.", ...state }, { status: 409, headers }));
    if (!sameTariffs(body.seen, seen)) return changed();
    const plan = planAdjustment(rows, body.percent, body.rounding);
    if (plan.tooHigh) return fail("Con ese porcentaje algún precio supera el máximo permitido.");
    if (!plan.changes.length) return fail("Con ese porcentaje y redondeo no cambia ningún precio.");
    if (!await applyAdjustment(who.db, who.ownerId, { percent: body.percent, rounding: body.rounding, changes: plan.changes, seen: personal ? pricedTariffs(prices, customs).seen : seen })) return changed();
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
    if (await personalTariffsOnly(who.ownerId) && (await visibleAdjustment(who.db, who.ownerId, true))?.id !== id)
      return fail("Este reajuste incluye precios ocultos o ya no está vigente.", 409);
    const restored = await undoAdjustment(who.db, who.ownerId, id);
    if (restored === null) return fail("Ese reajuste ya no se puede deshacer.", 409);
    return Response.json({ restored, ...await current(who.ownerId, who.db) }, { headers });
  } catch { return fail("No se pudo deshacer el reajuste.", 500); }
}

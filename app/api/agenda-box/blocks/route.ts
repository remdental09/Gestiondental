import { getChatGPTUser } from "@/app/chatgpt-auth";
import { listBlocks } from "@/app/agenda-box-db";
import { blockGoogleStatuses } from "@/app/agenda-block-google";
import { listProfessionals } from "@/app/professionals-db";
import { ownerSeedOf } from "@/app/professional-owner";
import { listBoxes } from "@/app/box-db";
import { addDays, isIsoDay } from "@/lib/agenda-box";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Lectura ligera: no consulta Google ni devuelve datos de pacientes. */
export async function GET(request: Request) {
  try {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers });
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from"), to = searchParams.get("to");
  if (!isIsoDay(from) || !isIsoDay(to) || to < from || to > addDays(from, 41)) return Response.json({ error: "Rango inválido." }, { status: 400, headers });
  const professionals = (await listProfessionals(user.userId, await ownerSeedOf(user))).map(({id,name,active})=>({id,name,active}));
  const [blocks, boxes] = await Promise.all([listBlocks(user.userId, from, to), listBoxes(user.userId)]);
  if (blocks.length >= 500) return Response.json({ error: "Demasiados bloqueos para mostrar el rango completo." }, { status: 409, headers });
  const statuses = await blockGoogleStatuses(user.userId, blocks.map(b => b.id)).catch(() => ({} as Record<number, string>));
  return Response.json({ blocks: blocks.map(b => ({ ...b, googleSync: statuses[b.id] ?? "pendiente" })), professionals, boxes: boxes.map(({ id, name, enabled }) => ({ id, name, enabled })) }, { headers });
  } catch (cause) {
    // No devolver una lista vacía ni exponer datos internos ante un fallo.
    console.error("[agenda-box/blocks] Fallo de lectura", cause instanceof Error ? cause.name : "Error");
    return Response.json({ error: "No se pudieron cargar los bloqueos. Reintenta." }, { status: 503, headers });
  }
}

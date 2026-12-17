import { getChatGPTUser } from "@/app/chatgpt-auth";
import { listBlocks } from "@/app/agenda-box-db";
import { listProfessionals } from "@/app/professionals-db";
import { ownerSeedOf } from "@/app/professional-owner";
import { listBoxes } from "@/app/box-db";
import { addDays, isIsoDay } from "@/lib/agenda-box";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Lectura ligera: no consulta Google ni devuelve datos de pacientes. */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión." }, { status: 401, headers });
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from"), to = searchParams.get("to");
  if (!isIsoDay(from) || !isIsoDay(to) || to < from || to > addDays(from, 41)) return Response.json({ error: "Rango inválido." }, { status: 400, headers });
  const [blocks, boxes, professionals] = await Promise.all([listBlocks(user.userId, from, to), listBoxes(user.userId), ownerSeedOf(user).then(seed => listProfessionals(user.userId, seed)).then(rows=>rows.map(({id,name,active})=>({id,name,active})))]);
  if (blocks.length >= 500) return Response.json({ error: "Demasiados bloqueos para mostrar el rango completo." }, { status: 409, headers });
  return Response.json({ blocks, professionals, boxes: boxes.map(({ id, name, enabled }) => ({ id, name, enabled })) }, { headers });
}

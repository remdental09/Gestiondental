import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { createProtocol, listProtocols, removeProtocol, updateProtocol } from "@/app/budget-protocols-db";
import { normalizeProtocol } from "@/lib/budget-protocols";
import { prestacionByCode } from "@/lib/prestaciones-catalog";
import { listCustom } from "@/app/custom-prestaciones-db";
export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"private, no-store"};
const fail = (error:string,status=400) => Response.json({error},{status,headers});
async function owner(request?:Request) {
  const viewer = await getChatGPTUser();
  const ownerId = viewer ? personalIdOf(viewer) : null;
  if (!ownerId) return fail("Inicia sesión.",401);
  const origin = request?.headers.get("origin");
  if (request && origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.",403);
  return ownerId;
}
export async function GET() {
  const who = await owner();
  if (who instanceof Response) return who;
  try {return Response.json({items:await listProtocols(who)},{headers});}
  catch {return fail("No se pudieron cargar tus protocolos.",500);}
}
export async function POST(request:Request) {
  const who = await owner(request);
  if (who instanceof Response) return who;
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Solicitud inválida.");
    const body = raw as Record<string, unknown>;
    const draft = normalizeProtocol(body);
    if (!draft) return fail("Revisa el nombre, las prestaciones, fases, cantidades y unidades.");
    const customs = draft.rows.some(row => row.customTariffId) ? await listCustom(who) : [];
    if (draft.rows.some(row => (row.code && !prestacionByCode(row.code)) || (row.customTariffId && !customs.some(item => item.id === row.customTariffId)))) return fail("Una prestación vinculada no existe en tu arancel.");
    const id = body.id;
    if (id !== undefined && (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id))) return fail("Protocolo inválido.");
    const saved = id ? await updateProtocol(who,id,draft) : await createProtocol(who,draft);
    if (!saved) return fail(id ? "Protocolo no encontrado." : "Alcanzaste el máximo de protocolos.",id ? 404 : 409);
    return Response.json({item:saved},{headers});
  } catch {return fail("No se pudo guardar el protocolo.",500);}
}
export async function DELETE(request:Request) {
  const who = await owner(request);
  if (who instanceof Response) return who;
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Solicitud inválida.");
    const {id} = raw as Record<string, unknown>;
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return fail("Protocolo inválido.");
    await removeProtocol(who,id);
    return Response.json({ok:true},{headers});
  } catch {return fail("No se pudo eliminar el protocolo.",500);}
}

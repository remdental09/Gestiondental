import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { personalTariffsOnly, setPersonalTariffsOnly, loadHidden, loadNames, loadPrices, savePrice, setHidden, setName, loadTariffPreferences, saveTariffPreference } from "@/app/aranceles-db";
import { normalizePrice } from "@/lib/aranceles";
import { validTariffKey, validTariffUnit, type TariffPreference } from "@/lib/arancel-smart";
import { listCustom } from "@/app/custom-prestaciones-db";
import { normalizeName } from "@/lib/custom-prestaciones";
import { prestacionByCode } from "@/lib/prestaciones-catalog";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });

export async function GET() {
  const viewer = await getChatGPTUser();
  const ownerId = viewer ? personalIdOf(viewer) : null;
  if (!ownerId) return fail("Inicia sesión.", 401);
  try {
    if (await personalTariffsOnly(ownerId)) {
      const own = Object.entries(await loadTariffPreferences(ownerId)).filter(([key]) => key.startsWith("custom:"));
      return Response.json({ personalOnly:true, prices:{}, hidden:[], names:{}, preferences:Object.fromEntries(own) }, {headers});
    }
    const [prices, hidden, names, preferences] = await Promise.all([loadPrices(ownerId), loadHidden(ownerId), loadNames(ownerId), loadTariffPreferences(ownerId)]); return Response.json({ personalOnly:false, prices, hidden, names, preferences }, { headers }); } catch { return fail("No se pudo leer el arancel.", 500); }
}

/** Fija (price = número) o quita (price = null) el precio de una prestación del catálogo. */
export async function PUT(request: Request) {
  const viewer = await getChatGPTUser();
  const ownerId = viewer ? personalIdOf(viewer) : null;
  if (!ownerId) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  try {
    const body = await request.json() as { code?: unknown; price?: unknown };
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!prestacionByCode(code)) return fail("Prestación no encontrada en el catálogo.");
    if (body.price === null) { await savePrice(ownerId, code, null); return Response.json({ code, price: null }, { headers }); }
    const price = normalizePrice(body.price);
    if (price === null) return fail("El precio debe ser un número entero en pesos, mayor que 0.");
    await savePrice(ownerId, code, price);
    return Response.json({ code, price }, { headers });
  } catch { return fail("No se pudo guardar el precio.", 500); }
}

/** Borra (hidden = true) o recupera (hidden = false) una prestación del catálogo en la lista de este profesional. */
export async function POST(request: Request) {
  const viewer = await getChatGPTUser();
  const ownerId = viewer ? personalIdOf(viewer) : null;
  if (!ownerId) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  try {
    const body = await request.json() as { code?: unknown; personalOnly?: unknown; hidden?: unknown; name?: unknown; tariffKey?: unknown; favorite?: unknown; unit?: unknown };
    if ("personalOnly" in body) {
      if (typeof body.personalOnly !== "boolean") return fail("Preferencia inválida.");
      await setPersonalTariffsOnly(ownerId, body.personalOnly);
      return Response.json({ personalOnly:body.personalOnly }, {headers});
    }
    if ("tariffKey" in body) {
      if (!validTariffKey(body.tariffKey)) return fail("Prestación inválida.");
      const key = body.tariffKey;
      const exists = key.startsWith("catalog:") ? !!prestacionByCode(key.slice(8)) : (await listCustom(ownerId)).some(item => item.id === Number(key.slice(7)));
      if (!exists) return fail("Prestación no encontrada en tu arancel.", 404);
      const patch: Partial<TariffPreference> = {};
      if ("favorite" in body) { if (typeof body.favorite !== "boolean") return fail("Favorito inválido."); patch.favorite = body.favorite; }
      if ("unit" in body) { if (body.unit !== null && !validTariffUnit(body.unit)) return fail("Unidad de cobro inválida."); patch.unit = body.unit; }
      if (!Object.keys(patch).length) return fail("No hay cambios.");
      await saveTariffPreference(ownerId, key, patch);
      return Response.json({ tariffKey: key, preference: (await loadTariffPreferences(ownerId))[key] }, { headers });
    }
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!prestacionByCode(code)) return fail("Prestación no encontrada en el catálogo.");
    if ("name" in body) {
      if (body.name === null) { await setName(ownerId, code, null); return Response.json({ code, name: null }, { headers }); }
      const name = normalizeName(body.name);
      if (!name) return fail("El nombre debe tener entre 3 y 120 letras.");
      await setName(ownerId, code, name);
      return Response.json({ code, name }, { headers });
    }
    if (typeof body.hidden !== "boolean") return fail("Solicitud no válida.");
    await setHidden(ownerId, code, body.hidden);
    return Response.json({ code, hidden: body.hidden }, { headers });
  } catch { return fail("No se pudo actualizar la prestación.", 500); }
}

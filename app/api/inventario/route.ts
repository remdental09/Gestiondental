import { env } from "cloudflare:workers";
import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { INSERT_INVENTORY_MOVEMENT, inventoryItemInput, inventoryMovementInput, inventoryRequestId } from "@/lib/clinic-inventory";
import { ROLE_DENIED } from "@/lib/role-policy";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
type Statement = { bind(...values: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
type Db = { prepare(sql: string): Statement };
async function context() {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (["asistente", "recepcion"].includes(spaceRoleOf(user))) return json({ error: ROLE_DENIED }, 403);
  const db = (env as unknown as { DB?: Db }).DB;
  return db ? { db, owner: user.userId } : json({ error: "Base de datos no disponible." }, 503);
}
const itemColumns = "id, name, detail, category, quantity, unit, minimum, location, expiration";
export async function GET() {
  const ctx = await context();
  if (ctx instanceof Response) return ctx;
  try {
    const [items, movements] = await Promise.all([
      ctx.db.prepare("SELECT " + itemColumns + " FROM clinic_inventory_items WHERE owner_id = ? ORDER BY id DESC").bind(ctx.owner).all(),
      ctx.db.prepare("SELECT m.id, m.item_id AS itemId, i.name AS itemName, m.type, m.quantity, i.unit, m.location, m.created_at AS 'when' FROM clinic_inventory_movements m JOIN clinic_inventory_items i ON i.id = m.item_id AND i.owner_id = m.owner_id WHERE m.owner_id = ? ORDER BY m.id DESC LIMIT 100").bind(ctx.owner).all(),
    ]);
    return json({ items: items.results, movements: movements.results });
  } catch { return json({ error: "No se pudo leer el inventario." }, 503); }
}
export async function POST(request: Request) {
  const ctx = await context();
  if (ctx instanceof Response) return ctx;
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const requestId = inventoryRequestId(body?.requestId);
  if (!body || !requestId) return json({ error: "Solicitud inválida." }, 400);
  const { db, owner } = ctx, now = new Date().toISOString();
  try {
    if (body.action === "item") {
      const item = inventoryItemInput(body);
      if (!item) return json({ error: "Revisa los datos del material." }, 400);
      await db.prepare("INSERT OR IGNORE INTO clinic_inventory_items (owner_id, request_id, name, detail, category, quantity, unit, minimum, location, expiration, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(owner, requestId, item.name, item.detail, item.category, item.quantity, item.unit, item.minimum, item.location, item.expiration, now).all();
      const saved = await db.prepare("SELECT " + itemColumns + " FROM clinic_inventory_items WHERE owner_id = ? AND request_id = ?").bind(owner, requestId).first<Record<string, unknown>>();
      if (!saved || Object.entries(item).some(([key, value]) => (saved[key] ?? "") !== value)) return json({ error: "La solicitud ya corresponde a otro material." }, 409);
      return json({ item: saved });
    }
    if (body.action === "movement") {
      const move = inventoryMovementInput(body);
      if (!move) return json({ error: "Revisa el movimiento." }, 400);
      // INSERT SELECT comprueba propietario y stock dentro de la misma escritura. El trigger actualiza la existencia.
      await db.prepare(INSERT_INVENTORY_MOVEMENT)
        .bind(owner, requestId, move.type, move.quantity, move.location, now, move.itemId, owner, move.type, move.quantity).all();
      const saved = await db.prepare("SELECT id, item_id AS itemId, type, quantity, location FROM clinic_inventory_movements WHERE owner_id = ? AND request_id = ?").bind(owner, requestId).first<Record<string, unknown>>();
      if (!saved || Object.entries(move).some(([key, value]) => saved[key] !== value)) return json({ error: "Material inexistente, stock insuficiente o solicitud repetida con otros datos." }, 409);
      return json({ movement: saved });
    }
    return json({ error: "Acción inválida." }, 400);
  } catch { return json({ error: "No se pudo guardar el inventario. Comprueba el estado antes de repetir." }, 503); }
}

export const INVENTORY_CATEGORIES = ["Bioseguridad", "Anestesia", "Restauración", "Endodoncia", "Impresión", "Ortodoncia", "Instrumental", "Otro"] as const;
export type InventoryCategory = typeof INVENTORY_CATEGORIES[number];
export type InventoryItem = { id: number; name: string; detail: string; category: InventoryCategory; quantity: number; unit: string; minimum: number; location: string; expiration?: string };
export type InventoryMovement = { id: number; itemId: number; itemName: string; type: "Entrada" | "Consumo"; quantity: number; unit: string; location: string; when: string };
const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const amount = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000_000 ? v : null;
const day = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
export function inventoryItemInput(raw: Record<string, unknown>) {
  const name = text(raw.name, 160), unit = text(raw.unit, 40), location = text(raw.location, 100);
  const quantity = amount(raw.quantity), minimum = amount(raw.minimum), expiration = text(raw.expiration, 10);
  if (!name || !unit || !location || quantity === null || minimum === null || !(INVENTORY_CATEGORIES as readonly unknown[]).includes(raw.category) || (expiration && !day(expiration))) return null;
  return { name, unit, location, quantity, minimum, expiration, detail: text(raw.detail, 400), category: raw.category as InventoryCategory };
}
export function inventoryMovementInput(raw: Record<string, unknown>) {
  const itemId = Number(raw.itemId), quantity = amount(raw.quantity), location = text(raw.location, 100);
  if (!Number.isSafeInteger(itemId) || itemId < 1 || quantity === null || quantity <= 0 || !location || (raw.type !== "Entrada" && raw.type !== "Consumo")) return null;
  return { itemId, quantity, location, type: raw.type };
}
export const inventoryRequestId = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9_-]{12,80}$/.test(v) ? v : null;

// La misma sentencia sirve para comprobar el propietario y el stock en la escritura.
export const INSERT_INVENTORY_MOVEMENT = "INSERT OR IGNORE INTO clinic_inventory_movements (owner_id, request_id, item_id, type, quantity, location, created_at) SELECT ?, ?, id, ?, ?, ?, ? FROM clinic_inventory_items WHERE id = ? AND owner_id = ? AND (? = 'Entrada' OR quantity >= ?)";

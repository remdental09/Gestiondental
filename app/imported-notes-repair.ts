import { and, eq, like, or } from "drizzle-orm";
import { getDb } from "@/db";
import { evolutions } from "@/db/schema";
import { cleanStoredNoteBody } from "@/lib/rich-text";

/**
 * Limpieza de evoluciones importadas que quedaron guardadas con el JSON del editor de la otra plataforma
 * ({"ops":[{"insert":"…"}]} o {"type":"doc",…}). Hace las veces de migración de datos: corre sola al cargar
 * la ficha, solo toca evoluciones importadas (requestId «imp…») de la cuenta, y deja la línea «Importada desde…».
 * Una vez limpias, la búsqueda no encuentra nada y no escribe. Si algo falla, la ficha carga igual.
 */
const CLEAN_FOR_MS = 10 * 60 * 1000;
const cleanSince = new Map<string, number>(); // por instancia del Worker: evita repetir la búsqueda en cada carga

export async function repairImportedNotes(ownerId: string): Promise<number> {
  const seen = cleanSince.get(ownerId);
  if (seen && Date.now() - seen < CLEAN_FOR_MS) return 0;
  const db = getDb();
  const rows = await db.select({ id: evolutions.id, body: evolutions.body }).from(evolutions).where(and(
    eq(evolutions.ownerId, ownerId),
    like(evolutions.requestId, "imp%"),
    or(like(evolutions.body, '%"ops"%'), like(evolutions.body, '%"insert"%'), like(evolutions.body, '%"type":"doc"%')),
  )).limit(500);
  let fixed = 0;
  const updates = rows.flatMap(row => {
    const body = cleanStoredNoteBody(row.body);
    if (body === row.body || !body.trim()) return [];
    fixed++;
    return [db.update(evolutions).set({ body }).where(and(eq(evolutions.id, row.id), eq(evolutions.ownerId, ownerId)))];
  });
  for (let i = 0; i < updates.length; i += 50) {
    const batch = updates.slice(i, i + 50);
    await db.batch(batch as unknown as [never, ...never[]]);
  }
  if (rows.length < 500) cleanSince.set(ownerId, Date.now());
  return fixed;
}

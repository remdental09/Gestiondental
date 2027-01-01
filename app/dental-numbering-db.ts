import { ensureFollowup } from "@/app/followup-db";
import { DEFAULT_DENTAL_NUMBERING, isDentalNumbering } from "@/lib/dental-numbering-preference";
import type { ToothNumbering } from "@/lib/tooth-numbering";

/** Nomenclatura que el profesional eligió en Configuración (preferencia personal); FDI si nunca eligió. */
export async function readDentalNumbering(personalId: string): Promise<ToothNumbering> {
  const db = await ensureFollowup();
  const row = await db.prepare("SELECT value FROM owner_prefs WHERE owner_id = ? AND key = 'dentalNumbering'").bind(personalId).first<{ value: string }>();
  return isDentalNumbering(row?.value) ? row.value : DEFAULT_DENTAL_NUMBERING;
}

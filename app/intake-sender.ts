import { loadProfile, profileDb } from "@/app/clinician-profile-db";
import { intakeSender, type IntakeSender } from "@/lib/intake-invite";

/** Doctor y clínica del espacio dueño del enlace de preingreso. Nunca falla: sin datos, el texto va sin nombres. */
export async function loadIntakeSender(ownerId: string): Promise<IntakeSender> {
  const profile = await loadProfile(ownerId).catch(() => null);
  if (!profile?.clinicName?.trim()) return intakeSender(profile);
  // La tabla del equipo puede no existir aún: entonces no hay más dentistas.
  const other = await profileDb()?.prepare("SELECT 1 AS found FROM clinic_members WHERE clinic_id = ? AND status = 'activa' AND role IN ('dentista', 'admin') LIMIT 1")
    .bind(ownerId).first<{ found: number }>().catch(() => null);
  return intakeSender(profile, !!other);
}

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { patientIntakeLinks } from "@/db/schema";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

/** Preingresos recibidos que aún no son ficha. Es la misma lista de /api/clinical, sin cargar todas las fichas: permite revisarla seguido. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión para ver los preingresos." }, { status: 401, headers: noStore });
  try {
    const rows = await getDb().select({ id: patientIntakeLinks.id, name: patientIntakeLinks.submittedName, birthDate: patientIntakeLinks.submittedBirthDate, rut: patientIntakeLinks.submittedRut, phone: patientIntakeLinks.submittedPhone, email: patientIntakeLinks.submittedEmail, receivedAt: patientIntakeLinks.usedAt })
      .from(patientIntakeLinks)
      .where(and(eq(patientIntakeLinks.ownerId, user.userId), isNull(patientIntakeLinks.patientId), isNotNull(patientIntakeLinks.usedAt), isNotNull(patientIntakeLinks.submittedName)))
      .orderBy(desc(patientIntakeLinks.usedAt));
    return Response.json({ pendingPatientIntakes: rows.map(row => ({ id: row.id, name: row.name || "", birthDate: row.birthDate || "", rut: row.rut || "", phone: row.phone || "", email: row.email || "", receivedAt: row.receivedAt || "" })) }, { headers: noStore });
  } catch {
    return Response.json({ error: "No se pudieron actualizar los preingresos." }, { status: 503, headers: noStore });
  }
}

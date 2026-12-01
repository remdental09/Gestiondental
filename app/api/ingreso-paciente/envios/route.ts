import { desc, eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { patientIntakeLinks } from "@/db/schema";
import { describeIntakeSend } from "@/lib/intake-sends";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const LIMIT = 200;

/** Listado de envíos de preingreso del espacio: cuándo salió cada enlace, a qué correo y en qué estado está. No incluye RUT ni teléfono. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return Response.json({ error: "Inicia sesión para ver los envíos." }, { status: 401, headers: noStore });
  try {
    const rows = await getDb().select({
      id: patientIntakeLinks.id,
      createdAt: patientIntakeLinks.createdAt,
      expiresAt: patientIntakeLinks.expiresAt,
      usedAt: patientIntakeLinks.usedAt,
      patientId: patientIntakeLinks.patientId,
      submittedName: patientIntakeLinks.submittedName,
      sentTo: patientIntakeLinks.sentTo,
      emailStatus: patientIntakeLinks.emailStatus,
    }).from(patientIntakeLinks)
      .where(eq(patientIntakeLinks.ownerId, user.userId))
      .orderBy(desc(patientIntakeLinks.createdAt), desc(patientIntakeLinks.id))
      .limit(LIMIT);
    const now = new Date().toISOString();
    return Response.json({ sends: rows.map(({ id, ...row }) => describeIntakeSend(row, id, now)), limit: LIMIT }, { headers: noStore });
  } catch {
    return Response.json({ error: "No se pudo cargar el listado. Intenta de nuevo." }, { status: 503, headers: noStore });
  }
}

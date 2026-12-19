import { and, eq } from "drizzle-orm";
import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { patients } from "@/db/schema";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Identidad mínima para confirmar asignaciones y controles sin cargar la historia clínica. */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !["titular", "admin", "dentista", "recepcion"].includes(spaceRoleOf(user))) return json({ error: "Acceso no permitido." }, 403);
  const patientId = Number(new URL(request.url).searchParams.get("patientId"));
  if (!Number.isSafeInteger(patientId) || patientId < 1) return json({ error: "Paciente inválido." }, 400);
  try {
    const [patient] = await getDb().select({ id: patients.id, name: patients.name }).from(patients)
      .where(and(eq(patients.ownerId, user.userId), eq(patients.id, patientId))).limit(1);
    return patient ? json({ patient }) : json({ error: "Paciente no encontrado." }, 404);
  } catch { return json({ error: "No se pudo verificar la ficha." }, 503); }
}

import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { ensureFollowup } from "@/app/followup-db";
import { json, sameOrigin } from "@/app/followup-http";
import { DEFAULT_DENTAL_NUMBERING, isDentalNumbering } from "@/lib/dental-numbering-preference";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión." }, 401);
  try {
    const db = await ensureFollowup();
    const row = await db.prepare("SELECT value FROM owner_prefs WHERE owner_id = ? AND key = 'dentalNumbering'").bind(personalIdOf(user)).first<{ value: string }>();
    return json({ numbering: isDentalNumbering(row?.value) ? row.value : DEFAULT_DENTAL_NUMBERING });
  } catch { return json({ error: "No se pudo leer la preferencia." }, 500); }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { numbering?: unknown } | null;
  if (!isDentalNumbering(body?.numbering)) return json({ error: "Elige nomenclatura chilena o FDI." }, 400);
  try {
    const db = await ensureFollowup(), owner = personalIdOf(user);
    await db.prepare("INSERT INTO owner_prefs (owner_id, key, value, updated_at) VALUES (?, 'dentalNumbering', ?, ?) ON CONFLICT(owner_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .bind(owner, body.numbering, new Date().toISOString()).run();
    const saved = await db.prepare("SELECT value FROM owner_prefs WHERE owner_id = ? AND key = 'dentalNumbering'").bind(owner).first<{ value: string }>();
    if (saved?.value !== body.numbering) return json({ error: "No se pudo verificar la preferencia." }, 500);
    return json({ numbering: saved.value });
  } catch { return json({ error: "No se pudo guardar la preferencia." }, 500); }
}

import { SPACE_ADMIN_ONLY, getChatGPTUser, managesSpace, spaceRoleOf } from "@/app/chatgpt-auth";
import { digestWhatsAppText, getDigest, saveDigest, sendDigest, sendDigestTest } from "@/app/agenda-digest";
import { getSender, mailDb } from "@/app/appointment-mail-db";
import { listMembers, type TeamDb } from "@/app/clinic-team-db";
import { digestSendDenied } from "@/lib/agenda-recipient";
import { isValidEmail } from "@/lib/appointment-mail";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;

async function view(ownerId: string) {
  const [sender, digest] = await Promise.all([getSender(ownerId), getDigest(ownerId)]);
  return { mailConnected: Boolean(sender), from: sender?.google_email ?? "", enabled: digest?.enabled === 1, toEmail: digest?.to_email ?? "", sendHour: digest?.send_hour ?? 18, abbreviate: digest?.abbreviate === 1, lastSentAt: digest?.last_sent_at ?? null, lastResult: digest?.last_result ?? null };
}

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  // ?formato=whatsapp: solo el texto, para abrirlo en WhatsApp con el número que escriba el clínico (nada se envía desde el servidor).
  if (new URL(request.url).searchParams.get("formato") === "whatsapp") {
    try { return json({ text: await digestWhatsAppText(user.userId) }); } catch { return json({ error: "No se pudo preparar la agenda." }, 500); }
  }
  try { return json({ digest: await view(user.userId) }); } catch { return json({ error: "No se pudo leer la configuración." }, 500); }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  if (!managesSpace(user)) return json({ error: SPACE_ADMIN_ONLY }, 403);
  const body = await request.json().catch(() => null) as { enabled?: unknown; toEmail?: unknown; sendHour?: unknown; abbreviate?: unknown } | null;
  if (!body) return json({ error: "Solicitud inválida." }, 400);
  const settings: { enabled?: boolean; toEmail?: string; sendHour?: number; abbreviate?: boolean } = {};
  if (body.toEmail !== undefined) {
    const email = typeof body.toEmail === "string" ? body.toEmail.trim() : "";
    if (email && !isValidEmail(email)) return json({ error: "Escribe un correo válido." }, 400);
    settings.toEmail = email;
  }
  if (typeof body.abbreviate === "boolean") settings.abbreviate = body.abbreviate;
  if (body.sendHour !== undefined) {
    const hour = Number(body.sendHour);
    if (!Number.isInteger(hour) || hour < 7 || hour > 18) return json({ error: "La hora debe estar entre las 7 y las 18." }, 400);
    settings.sendHour = hour;
  }
  if (typeof body.enabled === "boolean") {
    if (body.enabled) {
      if (!(await getSender(user.userId))) return json({ error: "Primero conecta el correo de envío." }, 400);
      const current = await getDigest(user.userId);
      const email = settings.toEmail ?? current?.to_email ?? "";
      if (!isValidEmail(email)) return json({ error: "Escribe el correo de quien recibirá la agenda." }, 400);
    }
    settings.enabled = body.enabled;
  }
  try { await saveDigest(user.userId, settings); return json({ digest: await view(user.userId) }); } catch { return json({ error: "No se pudo guardar." }, 500); }
}

/** {accion:"prueba"}: llega al correo de envío del clínico. {accion:"enviar", toEmail?}: la envía ya, a ese correo o a quien la recibe. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => ({})) as { accion?: unknown; toEmail?: unknown };
  const to = typeof body.toEmail === "string" ? body.toEmail.trim() : "";
  if (body.accion === "enviar" && to && !isValidEmail(to)) return json({ error: "Escribe un correo válido." }, 400);
  if (!managesSpace(user)) {
    // Un dentista de la clínica puede enviarla dentro del equipo; la prueba y otros correos siguen siendo del administrador.
    if (body.accion !== "enviar") return json({ error: SPACE_ADMIN_ONLY }, 403);
    try {
      const [digest, members] = await Promise.all([getDigest(user.userId), listMembers(mailDb() as unknown as TeamDb, user.userId)]);
      const denied = digestSendDenied({ manages: false, role: spaceRoleOf(user), to, configured: digest?.to_email ?? "", members });
      if (denied) return json({ error: denied }, 403);
    } catch { return json({ error: "No se pudo comprobar el equipo. No se envió la agenda." }, 409); }
  }
  try {
    const detail = body.accion === "enviar" ? await sendDigest(user.userId, to ? { to } : {}) : await sendDigestTest(user.userId);
    return json({ ok: true, detail, digest: await view(user.userId) });
  } catch (error) { return json({ error: error instanceof Error ? error.message : "No se pudo enviar." }, 502); }
}

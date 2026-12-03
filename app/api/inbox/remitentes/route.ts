import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { sendSystemMail } from "@/app/login-code-mail";
import { normalizeEmail } from "@/lib/email-login";
import { SENDERS_MAX, SENDER_CODE_MINUTES, SENDER_CODE_RESEND_SECONDS, judgeSenderCode, senderCodeEmail, type SenderRow } from "@/lib/inbox-senders";
import { newLoginCode, sha256Hex } from "@/lib/session-store";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });
const codeHash = (id: number, code: string) => sha256Hex(`speakdent-sender:${id}:${code}`);
type Row = { id: number; email: string; verified_at: string };

/** Correos desde los que esta cuenta reenvía informes: el de ingreso (siempre) y los adicionales confirmados o por confirmar. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (!env.DB) return Response.json({ primary: user.email, senders: [] });
  const rows = await env.DB.prepare("SELECT id, email, verified_at FROM report_inbox_senders WHERE owner_id = ? ORDER BY id").bind(user.personalId ?? user.userId).all<Row>();
  return Response.json({ primary: user.email, senders: rows.results.map(row => ({ id: row.id, email: row.email, verified: row.verified_at !== "" })) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const ownerId = user.personalId ?? user.userId;
  const body = await request.json().catch(() => null) as { action?: string; email?: string; id?: number; code?: string } | null;
  if (!body) return fail("Solicitud no válida.");

  if (body.action === "add") {
    const email = normalizeEmail(body.email);
    if (!email) return fail("Escribe un correo válido.");
    if (email === normalizeEmail(user.email)) return fail("Ese ya es tu correo de ingreso: siempre puede reenviar.");
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM report_inbox_senders WHERE owner_id = ?").bind(ownerId).first<{ n: number }>();
    const mine = await env.DB.prepare("SELECT id, verified_at, code_expires_at FROM report_inbox_senders WHERE owner_id = ? AND email = ?").bind(ownerId, email).first<{ id: number; verified_at: string; code_expires_at: string }>();
    if (!mine && (count?.n ?? 0) >= SENDERS_MAX) return fail(`Puedes tener hasta ${SENDERS_MAX} correos adicionales.`);
    if (mine?.verified_at) return fail("Ese correo ya está confirmado.");
    const taken = await env.DB.prepare("SELECT 1 AS ok FROM report_inbox_senders WHERE email = ? AND verified_at <> '' LIMIT 1").bind(email).first();
    if (taken) return fail("Ese correo ya está en uso en otra cuenta.", 409);
    const now = new Date();
    // Un código nuevo como mucho cada minuto: el vencimiento guarda la hora de emisión.
    if (mine?.code_expires_at && new Date(mine.code_expires_at).getTime() - SENDER_CODE_MINUTES * 60_000 + SENDER_CODE_RESEND_SECONDS * 1000 > now.getTime()) return fail("Espera un minuto antes de pedir otro código.", 429);
    let id = mine?.id;
    if (!id) {
      const created = await env.DB.prepare("INSERT INTO report_inbox_senders (owner_id, email, created_at) VALUES (?, ?, ?)").bind(ownerId, email, now.toISOString()).run();
      id = created.meta.last_row_id;
    }
    const code = newLoginCode();
    await env.DB.prepare("UPDATE report_inbox_senders SET code_hash = ?, code_expires_at = ?, attempts = 0 WHERE id = ? AND owner_id = ?")
      .bind(await codeHash(id, code), new Date(now.getTime() + SENDER_CODE_MINUTES * 60_000).toISOString(), id, ownerId).run();
    const sent = await sendSystemMail(email, senderCodeEmail(code, user.email), []);
    if (sent.status !== "sent") return fail("No se pudo enviar el código a ese correo. Revisa la dirección e intenta otra vez.", 502);
    return Response.json({ ok: true, id });
  }

  if (body.action === "confirm") {
    const id = Number(body.id), typed = String(body.code ?? "").replace(/\D/g, "");
    if (!Number.isSafeInteger(id) || typed.length !== 6) return fail("Escribe el código de 6 dígitos.");
    const row = await env.DB.prepare("SELECT code_hash, code_expires_at, attempts, verified_at FROM report_inbox_senders WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<SenderRow & { verified_at: string }>();
    if (!row) return fail("Correo no encontrado.", 404);
    if (row.verified_at) return Response.json({ ok: true });
    const verdict = judgeSenderCode(row, await codeHash(id, typed), new Date());
    if (verdict === "expirado") return fail("El código venció. Pide uno nuevo.");
    if (verdict === "intentos") return fail("Demasiados intentos. Pide un código nuevo.", 429);
    if (verdict === "incorrecto") {
      await env.DB.prepare("UPDATE report_inbox_senders SET attempts = attempts + 1 WHERE id = ? AND owner_id = ?").bind(id, ownerId).run();
      return fail("Código incorrecto.");
    }
    try {
      await env.DB.prepare("UPDATE report_inbox_senders SET verified_at = ?, code_hash = '', code_expires_at = '', attempts = 0 WHERE id = ? AND owner_id = ?").bind(new Date().toISOString(), id, ownerId).run();
    } catch { return fail("Ese correo ya está en uso en otra cuenta.", 409); }
    return Response.json({ ok: true });
  }
  return fail("Acción no válida.");
}

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return fail("Correo no válido.");
  await env.DB.prepare("DELETE FROM report_inbox_senders WHERE id = ? AND owner_id = ?").bind(id, user.personalId ?? user.userId).run();
  return Response.json({ ok: true });
}

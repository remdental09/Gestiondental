// Correos a informes@speakdent.cl: el informe adjunto queda en la bandeja de la cuenta cuyo correo lo envió.
// La IA lee el archivo y el texto del correo al llegar; el profesional confirma a qué paciente va cada uno.
import PostalMime from "postal-mime";
import { normalizeEmail } from "@/lib/email-login";
import { resolveOwnerWithRegistration, type OwnerConfig } from "@/app/access-owners";
import { checkUploadQuota, type QuotaDb } from "@/lib/space-quota";
import { MAIL_BODY_MAX } from "@/lib/report-reading";
import { readInboxItem, type InboxReadEnv } from "@/app/inbox-reading";
import { wordAttachmentsAsPdf } from "@/lib/word-report";
import { INBOX_ADDRESS, INBOX_MAX_PENDING, INBOX_MAX_RAW_BYTES, pickInboxFiles, senderLooksForged } from "@/lib/inbound-mail";

export type InboundEnv = OwnerConfig & InboxReadEnv;

export async function handleInboundEmail(message: ForwardableEmailMessage, env: InboundEnv, context: ExecutionContext): Promise<void> {
  const reject = (code: string, reason: string) => {
    console.warn("inbound-email-rejected", { code });
    message.setReject(reason);
  };
  const to = message.to.trim().toLowerCase();
  if (to !== INBOX_ADDRESS) { reject("recipient", "Dirección no válida."); return; }
  const sender = normalizeEmail(message.from);
  // Primero los correos adicionales que el profesional confirmó en «Imagenología recibida»; si no, el correo con que ingresa.
  const alias = sender ? await env.DB.prepare("SELECT owner_id FROM report_inbox_senders WHERE email = ? AND verified_at <> '' LIMIT 1").bind(sender).first<{ owner_id: string }>() : null;
  const owner = alias ? { ok: true as const, owner: { ownerId: alias.owner_id, name: "" } } : sender ? await resolveOwnerWithRegistration(sender, env) : null;
  if (!sender || !owner?.ok) { reject("sender_not_allowed", "Esta dirección solo recibe informes de cuentas de SpeakDent. Envía desde el correo con que ingresas o desde uno autorizado en «Imagenología recibida»."); return; }
  if (senderLooksForged(message.headers.get("authentication-results"))) { reject("sender_authentication", "No se pudo verificar el remitente."); return; }
  const ownerId = owner.owner.ownerId;
  // Solo cuentas con uso real: con registro abierto cualquier correo tiene un espacio posible, pero no debe llenar el almacenamiento.
  const known = await env.DB.prepare("SELECT 1 AS ok FROM patients WHERE owner_id = ? LIMIT 1").bind(ownerId).first();
  if (!known) { reject("owner_without_patients", "Esta cuenta aún no tiene pacientes en SpeakDent."); return; }
  if (message.rawSize > INBOX_MAX_RAW_BYTES) { reject("raw_message_too_large", "El correo es demasiado grande."); return; }
  const parsed = await PostalMime.parse(await new Response(message.raw).arrayBuffer());
  // Los informes en Word (.doc, .docx) se pasan a PDF antes de elegir: la bandeja guarda PDF, JPG o PNG.
  const files = pickInboxFiles(await wordAttachmentsAsPdf(parsed.attachments), { skipSignatureImages: true });
  if (!files.length) { reject("no_supported_attachments", "No encontré un informe adjunto de hasta 10 MB en PDF, Word, LibreOffice, RTF, JPG, PNG o WebP. Las fotos HEIC del iPhone súbelas desde la app."); return; }
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM report_inbox WHERE owner_id = ?").bind(ownerId).first<{ n: number }>();
  if ((pending?.n ?? 0) + files.length > INBOX_MAX_PENDING) { reject("pending_limit", "Tienes muchos informes sin asignar. Asigna o descarta algunos desde la ficha."); return; }
  if (await checkUploadQuota(env.DB as unknown as QuotaDb, ownerId, files.reduce((sum, file) => sum + file.bytes.length, 0))) { reject("storage_quota", "No hay espacio de almacenamiento disponible en tu cuenta."); return; }
  const subject = (parsed.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const mailBody = (parsed.text ?? (parsed.html ?? "").replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")).replace(/\r/g, "").trim().slice(0, MAIL_BODY_MAX);
  const sent = parsed.date ? new Date(parsed.date) : null;
  const mailDate = sent && !Number.isNaN(sent.getTime()) && sent.getTime() < Date.now() + 86_400_000 ? sent.toISOString().slice(0, 10) : "";
  const saved: number[] = [];
  const messageId = crypto.randomUUID();
  const storedKeys: string[] = [];
  try {
    for (const file of files) {
      const key = `inbox/${ownerId}/${crypto.randomUUID()}`;
      await env.BUCKET.put(key, file.bytes, { httpMetadata: { contentType: file.contentType } });
      storedKeys.push(key);
      const result = await env.DB.prepare("INSERT INTO report_inbox (owner_id, message_id, from_email, subject, object_key, name, content_type, size, received_at, mail_body, mail_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(ownerId, messageId, sender, subject, key, file.name, file.contentType, file.bytes.length, new Date().toISOString(), mailBody, mailDate).run();
      if (!result.meta.last_row_id) throw new Error("El archivo no quedó registrado en la bandeja.");
      saved.push(result.meta.last_row_id);
    }
  } catch (error) {
    // Si falla un adjunto, no dejamos medio correo en la bandeja ni objetos huérfanos en R2.
    await Promise.allSettled([
      env.DB.prepare("DELETE FROM report_inbox WHERE owner_id = ? AND message_id = ?").bind(ownerId, messageId).run(),
      ...storedKeys.map(key => env.BUCKET.delete(key)),
    ]);
    throw error;
  }
  console.info("inbound-email-accepted", { attachmentCount: saved.length });
  // La tabla se llena sola: la lectura corre después de aceptar el correo, sin hacer esperar al remitente.
  context.waitUntil(Promise.all(saved.map(id => readInboxItem(env, ownerId, id, sender).catch(() => false))));
}

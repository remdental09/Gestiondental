import { and, eq } from "drizzle-orm";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { getSender } from "@/app/appointment-mail-db";
import { sendMailWithSender } from "@/app/drive-oauth";
import { loadProfile } from "@/app/clinician-profile-db";
import { buildRawMessage, isValidEmail } from "@/lib/appointment-mail";
import { formatPaymentAmount, normalizeMercadoPagoUrl, normalizeTransbankUrl, paymentLinkMessage, paymentProviderLabel, type PaymentProvider } from "@/lib/payment-link";
import { getDb } from "@/db";
import { budgets, patients, professionalPaymentLinks } from "@/db/schema";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: noStore });
const fail = (message: string, status = 400) => json({ error: message }, status);
const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  try {
    const [row] = await getDb().select({ paymentUrl: professionalPaymentLinks.paymentUrl, transbankPaymentUrl: professionalPaymentLinks.transbankPaymentUrl })
      .from(professionalPaymentLinks)
      .where(eq(professionalPaymentLinks.professionalId, personalIdOf(user)))
      .limit(1);
    return json({ paymentUrl: row?.paymentUrl ?? "", mercadoPagoUrl: row?.paymentUrl ?? "", transbankUrl: row?.transbankPaymentUrl ?? "" });
  } catch {
    return fail("No se pudo leer el link de pago.", 500);
  }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { paymentUrl?: unknown; provider?: unknown } | null;
  if (!body || typeof body.paymentUrl !== "string") return fail("Pega el enlace de pago que quieres guardar.");

  const provider: PaymentProvider = body.provider === "transbank" ? "transbank" : "mercadopago";
  if (body.provider !== undefined && body.provider !== provider) return fail("El medio de pago seleccionado no es válido.");
  const input = body.paymentUrl.trim();
  if (input.length > 2048) return fail("El enlace es demasiado largo.");
  const normalizeUrl = provider === "transbank" ? normalizeTransbankUrl : normalizeMercadoPagoUrl;
  const providerName = paymentProviderLabel(provider);
  const normalizedUrl = input ? (normalizeUrl(input) ?? "") : "";
  if (input && !normalizedUrl) return fail(`Usa un enlace HTTPS oficial de ${providerName}.`);

  try {
    const db = getDb();
    const professionalId = personalIdOf(user);
    const updatedAt = new Date().toISOString();
    if (provider === "transbank") {
      await db.insert(professionalPaymentLinks).values({ professionalId, paymentUrl: "", transbankPaymentUrl: normalizedUrl, updatedAt })
        .onConflictDoUpdate({ target: professionalPaymentLinks.professionalId, set: { transbankPaymentUrl: normalizedUrl, updatedAt } });
      return json({ paymentUrl: normalizedUrl, transbankUrl: normalizedUrl });
    }
    await db.insert(professionalPaymentLinks).values({ professionalId, paymentUrl: normalizedUrl, transbankPaymentUrl: "", updatedAt })
      .onConflictDoUpdate({ target: professionalPaymentLinks.professionalId, set: { paymentUrl: normalizedUrl, updatedAt } });
    return json({ paymentUrl: normalizedUrl, mercadoPagoUrl: normalizedUrl });
  } catch {
    return fail("No se pudo guardar el link de pago.", 500);
  }
}

/** Envía el enlace guardado al paciente de la ficha abierta. No registra el pago ni modifica el presupuesto. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { patientId?: unknown; amount?: unknown; budgetId?: unknown; provider?: unknown; expectedPaymentUrl?: unknown; expectedRecipient?: unknown } | null;
  const provider: PaymentProvider = body?.provider === "transbank" ? "transbank" : "mercadopago";
  if (body?.provider !== undefined && body.provider !== provider) return fail("El medio de pago seleccionado no es válido.");
  const providerName = paymentProviderLabel(provider);
  const patientId = Number(body?.patientId);
  if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("La ficha activa no es válida.");

  let amount: number | null = null;
  if (body?.amount !== undefined && body.amount !== null && body.amount !== "") {
    amount = Number(body.amount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) return fail("Revisa el monto en pesos chilenos.");
  }
  let budgetId: number | null = null;
  if (body?.budgetId !== undefined && body.budgetId !== null && body.budgetId !== "") {
    budgetId = Number(body.budgetId);
    if (!Number.isSafeInteger(budgetId) || budgetId < 1) return fail("Selecciona un presupuesto válido.");
  }

  try {
    const db = getDb();
    const [patient, savedLink] = await Promise.all([
      db.select({ id: patients.id, name: patients.name, email: patients.email }).from(patients)
        .where(and(eq(patients.id, patientId), eq(patients.ownerId, user.userId))).limit(1).then(rows => rows[0]),
      db.select({ paymentUrl: professionalPaymentLinks.paymentUrl, transbankPaymentUrl: professionalPaymentLinks.transbankPaymentUrl }).from(professionalPaymentLinks)
        .where(eq(professionalPaymentLinks.professionalId, personalIdOf(user))).limit(1).then(rows => rows[0]),
    ]);
    if (!patient) return fail("No encontré esa ficha en esta clínica.", 404);
    let linkedBudget: { id: number; title: string } | null = null;
    if (budgetId !== null) {
      const [row] = await db.select({ id: budgets.id, title: budgets.title }).from(budgets)
        .where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, user.userId))).limit(1);
      if (!row) return fail("El presupuesto seleccionado no corresponde a la ficha activa.", 404);
      linkedBudget = row;
    }
    if (!isValidEmail(patient.email)) return fail(`La ficha de ${patient.name} no tiene un correo válido. Agrégalo en «Editar datos».`, 409);
    const paymentUrl = provider === "transbank"
      ? normalizeTransbankUrl(savedLink?.transbankPaymentUrl)
      : normalizeMercadoPagoUrl(savedLink?.paymentUrl);
    if ((body?.expectedPaymentUrl !== undefined && body.expectedPaymentUrl !== paymentUrl) ||
        (body?.expectedRecipient !== undefined && body.expectedRecipient !== patient.email.trim()))
      return fail("El enlace o el destinatario cambió. Prepara el envío otra vez.", 409);
    if (!paymentUrl) return fail(`Guarda primero tu link de ${providerName}.`, 409);
    const sender = await getSender(user.userId).catch(() => null);
    if (!sender) return fail("Conecta el correo de envío en Agenda → Calendarios, correos y envío de la agenda.", 409);

    const profile = await loadProfile(personalIdOf(user)).catch(() => null);
    const spaceProfile = personalIdOf(user) === user.userId ? profile : await loadProfile(user.userId).catch(() => null);
    const clinicName = profile?.clinicName?.trim() || spaceProfile?.clinicName?.trim() || "SpeakDent";
    const text = paymentLinkMessage(patient.name, clinicName, paymentUrl, amount, linkedBudget, provider);
    const firstName = patient.name.trim().split(/\s+/)[0] || "";
    const amountNote = amount ? ` por ${formatPaymentAmount(amount)}` : "";
    const safeUrl = escapeHtml(paymentUrl);
    const budgetNote = linkedBudget ? `<p>Presupuesto asociado: <strong>N° ${linkedBudget.id} · ${escapeHtml(linkedBudget.title)}</strong></p>` : "";
    const html = `<!doctype html><html lang="es"><body style="font-family:Arial,Helvetica,sans-serif;color:#37353e"><div style="max-width:520px;margin:24px auto;padding:24px;border:1px solid #efe9e3;border-radius:12px"><p>Hola ${escapeHtml(firstName)}.</p><p>${escapeHtml(clinicName)} te comparte su enlace de pago${escapeHtml(amountNote)} mediante ${escapeHtml(providerName)}.</p>${budgetNote}<p><a href="${safeUrl}" style="display:inline-block;background:#594775;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">Ir a ${escapeHtml(providerName)}</a></p><p style="font-size:13px;color:#6e6b7b">El pago se completa en ${escapeHtml(providerName)}. Si ya pagaste, puedes enviar el comprobante o avisarnos respondiendo este correo.</p></div></body></html>`;
    await sendMailWithSender(sender, buildRawMessage({
      from: sender.google_email,
      fromName: clinicName,
      to: patient.email.trim(),
      replyTo: sender.google_email,
      subject: `Enlace de pago de ${clinicName} · ${providerName}${linkedBudget ? ` · presupuesto N° ${linkedBudget.id}` : ""}`,
      text,
      html,
    }));
    return json({ ok: true, to: patient.email.trim(), from: sender.google_email });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "No se pudo enviar el correo.", 502);
  }
}

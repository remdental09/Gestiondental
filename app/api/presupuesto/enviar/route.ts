import { getChatGPTUser } from "@/app/chatgpt-auth";
import { renderBudgetPdf, previewBudgetMail, sendBudgetPdf, reconcileBudgetMail } from "@/app/budget-mail";
import { BudgetDeliveryPending, BudgetResendChanged, BudgetResendRequired } from "@/app/budget-delivery-db";
import { budgetPdfDigest, BudgetDocumentChanged, readSendConfirmation } from "@/lib/budget-document-proof";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;
const MODES = new Set(["detailed", "total", "no-prices"]);

/** GET ?budgetId=: a quién se enviaría (para confirmar antes). */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  const budgetId = Number(new URL(request.url).searchParams.get("budgetId"));
  if (!Number.isSafeInteger(budgetId) || budgetId < 1) return json({ error: "Presupuesto inválido." }, 400);
  try { return json({ preview: await previewBudgetMail(user.userId, budgetId) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "No se pudo preparar el correo.",uncertain:error instanceof BudgetDeliveryPending,...(error instanceof BudgetDeliveryPending?{pending:error.pending}:{}) }, 409); }
}

/** POST {budgetId, mode}: genera el PDF y lo envía ya al correo registrado del paciente. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { op?:unknown; patientId?:unknown; reviewId?:unknown; budgetId?: unknown; mode?: unknown; confirmation?: unknown; resendOf?:unknown;resolveReceipt?:unknown;resolution?:unknown;verifiedManually?:unknown } | null;
  const budgetId = Number(body?.budgetId);
  if(body?.resolveReceipt!==undefined){
    if(!Number.isSafeInteger(budgetId)||budgetId<1||typeof body.resolveReceipt!=="string"||!/^[0-9a-f-]{36}$/.test(body.resolveReceipt)||(body.resolution!=="sent"&&body.resolution!=="not_sent")||body.verifiedManually!==true)return json({error:"Confirma primero la revisión manual en Gmail."},400);
    try{return json(await reconcileBudgetMail(user.userId,budgetId,body.resolveReceipt,user.personalId??user.userId,body.resolution));}catch(e){return json({error:e instanceof Error?e.message:"No se pudo reconciliar el envío."},409);}
  }
  const mode = typeof body?.mode === "string" && MODES.has(body.mode) ? body.mode as "detailed" | "total" | "no-prices" : null;
  if(body?.op==="prepare"){
    if(!mode||!Number.isSafeInteger(budgetId)||budgetId<1||!Number.isSafeInteger(body.patientId))return json({error:"Revisa el folio y la ficha."},400);
    try{
      const [pdf,preview]=await Promise.all([renderBudgetPdf(user.userId,budgetId,mode),previewBudgetMail(user.userId,budgetId)]);
      if(pdf.patient.id!==body.patientId||preview.to!==pdf.patient.email.trim()||preview.from!==pdf.sender?.google_email)
        throw new BudgetDocumentChanged();
      return json({prepared:true,sent:false,patientId:body.patientId,budgetId,mode,
        proof:{issuedAt:pdf.issuedAt,digest:await budgetPdfDigest(pdf.bytes)},preview:{to:preview.to,from:preview.from}});
    }catch(error){return json({error:"No se pudo confirmar el PDF y el destinatario.",uncertain:error instanceof BudgetDeliveryPending},409);}
  }
  if(body?.patientId!==undefined&&(!Number.isSafeInteger(body.patientId)||Number(body.patientId)<1))return json({error:"Ficha inválida."},400);
  const confirmation = readSendConfirmation(body?.confirmation);
  if (!mode || !confirmation) return json({ error: "Revisa el PDF y confirma el destinatario antes de enviar." }, 400);
  if (!Number.isSafeInteger(budgetId) || budgetId < 1) return json({ error: "Presupuesto inválido." }, 400);
  const resendOf=body?.resendOf;
  if(resendOf!==undefined&&(typeof resendOf!=="string"||!/^[0-9a-f-]{36}$/.test(resendOf)))return json({error:"Autorización de reenvío inválida."},400);
  try { return json({ ok: true, ...(await sendBudgetPdf(user.userId, budgetId, mode, confirmation, resendOf, body?.patientId as number|undefined)) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "No se pudo enviar el correo.",uncertain:error instanceof BudgetDeliveryPending,...(error instanceof BudgetDeliveryPending?{pending:error.pending}:{}),...(error instanceof BudgetResendRequired?{resendRequired:error.receiptId}:{}) }, error instanceof BudgetDocumentChanged || error instanceof BudgetResendChanged || error instanceof BudgetResendRequired || error instanceof BudgetDeliveryPending ? 409 : 502); }
}

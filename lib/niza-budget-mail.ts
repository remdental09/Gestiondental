import { matchesMailReceipt } from "./niza-receipts.ts";
import { verifyBudgetDocument, readDocumentProof, type BudgetDocumentProof } from "./budget-document-proof.ts";
import { readEmailAloud } from "./spoken-email.ts";

type Mode = "detailed" | "no-prices";
type Review = {
  id: string; scope: string; patientId: number; budgetId: number; mode: Mode;
  proof: BudgetDocumentProof; to: string; from: string; expires: number;
};
type Dependencies = {
  request: typeof fetch;
  central?: boolean;
  active: () => boolean;
  scope: string;
  patientId: number;
  budgetId: number;
  mode: Mode;
};

/** Prepara el mismo PDF y destinatario sin montar la vista previa. */
export class NizaBudgetMail {
  private review: Review | null = null;
  private busy = false;
  private uncertain = new Set<string>();

  async run(name: string, args: Record<string, unknown>, approved: boolean, deps: Dependencies): Promise<Record<string, unknown>> {
    const { request, active, scope, patientId, budgetId, mode } = deps;
    const key = JSON.stringify([scope, patientId, budgetId]);
    const fail = (message: string, uncertain = false) => ({ ok: false, sent: false, message, uncertain });
    if (!active()) return fail("Cambió la clínica. No se envió el correo.");
    if (this.uncertain.has(key)) return fail("Hay un envío sin verificar. Revisa el correo antes de repetir.", true);
    if (this.busy) return fail("Hay una operación de correo en curso.");
    if (name === "prepare_budget_email") {
      this.review = null;
      this.busy = true;
      try {
        let proof:BudgetDocumentProof|null=null;
        if(!deps.central){
          const pdf=await request("/api/presupuesto/pdf",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({budgetId,mode})});
          if(!pdf.ok)return fail("No se pudo preparar el PDF del presupuesto.");
          proof=readDocumentProof({issuedAt:pdf.headers.get("X-Budget-Issued-At"),digest:pdf.headers.get("X-Budget-Digest")});
          if(!proof||!await verifyBudgetDocument(proof,new Uint8Array(await pdf.arrayBuffer())))return fail("No se pudo verificar el PDF.");
        }
        const response=deps.central?await request("/api/presupuesto/enviar",{method:"POST",credentials:"same-origin",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"prepare",patientId,budgetId,mode})}):
          await request("/api/presupuesto/enviar?budgetId="+budgetId,{cache:"no-store",credentials:"same-origin"});
        const data=await response.json() as {patientId?:number;budgetId?:number;mode?:string;prepared?:boolean;proof?:unknown;preview?:{to?:string;from?:string};error?:string;uncertain?:boolean};
        if(deps.central&&data.prepared&&data.patientId===patientId&&data.budgetId===budgetId&&data.mode===mode)
          proof=readDocumentProof(data.proof);
        if (data.uncertain) { this.uncertain.add(key); return fail(data.error || "Revisa el envío anterior.", true); }
        if (!response.ok || !proof || typeof data.preview?.to !== "string" || !data.preview.to.trim() || typeof data.preview.from !== "string" || !data.preview.from.trim()) return fail(data.error || "No se pudo verificar el destinatario.");
        if (!active()) return fail("Cambió la clínica. No se envió el correo.");
        const review = { id: crypto.randomUUID(), scope, patientId, budgetId, mode, proof, to: data.preview.to, from: data.preview.from, expires: Date.now() + 120000 };
        this.review = review;
        return { ok: true, prepared: true, sent: false, patientId, budgetId, reviewId: review.id, to: review.to, from: review.from };
      } catch {
        return fail("No se pudo preparar el correo. No se envió.");
      } finally { this.busy = false; }
    }
    const review = this.review;
    if (name !== "send_budget_email" || !review || review.id !== args.reviewId || review.scope !== scope ||
      review.patientId !== patientId || review.budgetId !== budgetId || review.mode !== mode || review.expires <= Date.now())
      return fail("La revisión venció o cambió el presupuesto. Prepara de nuevo el correo.");
    if (!approved) return { sent: false, question: `¿Envío el presupuesto número ${budgetId} al correo ${readEmailAloud(review.to)}?` };
    this.review = null;
    this.busy = true;
    try {
      const response = await request("/api/presupuesto/enviar", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId,budgetId,reviewId:review.id, mode, confirmation: { ...review.proof, to: review.to, from: review.from } }),
      });
      const data = await response.json() as { receiptId?: string; digest?: string; issuedAt?: string; from?: string; ok?: boolean; to?: string; error?: string; uncertain?: boolean; replayed?: boolean; manualVerified?: boolean };
      if (!response.ok) {
        const uncertain = data.uncertain === true || response.status >= 500;
        if (uncertain) this.uncertain.add(key);
        return fail(data.error || "No se pudo enviar el correo.", uncertain);
      }
      if (!active() || !matchesMailReceipt(data,{...review.proof,to:review.to,from:review.from})) {
        this.uncertain.add(key);
        return fail("No se pudo verificar el comprobante del correo. Revisa Enviados antes de repetir.", true);
      }
      return { ok: true, sent: !data.manualVerified && !data.replayed, receiptVerified: true, receiptId: data.receiptId, replayed: data.replayed === true, previouslyVerified: data.replayed === true || data.manualVerified === true, to: data.to, budgetId,
        message: data.replayed || data.manualVerified ? "El envío anterior está verificado. No se envió otra copia." : "Correo aceptado por el proveedor para " + data.to + "." };
    } catch {
      this.uncertain.add(key);
      return fail("No se pudo verificar el envío. Revisa el correo enviado antes de repetir.", true);
    } finally { this.busy = false; }
  }
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Camera, ImagePlus, ClipboardPaste } from "lucide-react";
import { prepareImageUpload, convertReceiptImage } from "@/lib/image-compress";
import { budgetTotals } from "@/lib/budget-plans";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from "@/lib/dictation/spoken";
import { santiagoDateISO } from "@/app/agenda-week";
import type { BudgetPlan } from "@/components/budget-plan";
import { cartola, splitAcross, type Allocation, type AllocPayment } from "@/lib/payment-allocation";
import { ITEM_STATUS_LABEL, itemStatus } from "@/lib/budget-plans";

// Only image bytes are accepted from the clipboard; never read text, HTML or links.
const clipboardImageTypes = ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"];
function clipboardReceiptFile(blob: Blob): File {
  const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1];
  return new File([blob], "captura-comprobante."+extension, {type:blob.type});
}

export type ManualPaymentInput = {
  budgetId: number;
  amount: number;
  method: PaymentMethod;
  concept: string;
  paidOn: string;
  requestId: string;
  receiptDraftId?: number;
  receiptDuplicateAcknowledged?: boolean;
  receiptReviewAcknowledged?: boolean;
  /** Ítems a los que se aplica; vacío = abono libre (se aplica a lo realizado más antiguo). */
  allocations?: Allocation[];
};

export function BudgetPaymentDialog({
  open, budget, paid, onOpenChange, onSave, payments = [], preselect = [],
}: {
  open: boolean;
  budget: BudgetPlan | null;
  paid: number;
  /** Abonos de este presupuesto (para el saldo por ítem). */
  payments?: AllocPayment[];
  /** Ítems ya marcados al abrir (p. ej. «Cobrar» desde el árbol). */
  preselect?: number[];
  onOpenChange: (open: boolean) => void;
  onSave: (payment: ManualPaymentInput) => Promise<void>;
}) {
  const [amountText, setAmountText] = useState("");
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [concept, setConcept] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [receipt, setReceipt] = useState<{provider:string;operation:string;draftId:number;possibleDuplicate:boolean;reviewRequired:boolean;amount:number|null;method:PaymentMethod|null;date:string|null}|null>(null);
  const [duplicateAcknowledged,setDuplicateAcknowledged] = useState(false);
  const [reviewAcknowledged,setReviewAcknowledged] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File|null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  useEffect(() => { if (!receiptFile) { setPreviewUrl(""); return; } const url = URL.createObjectURL(receiptFile); setPreviewUrl(url); return () => URL.revokeObjectURL(url); }, [receiptFile]);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const scanVersion = useRef(0);
  const scanAbort = useRef<AbortController|null>(null);
  const clipboardPending = useRef(false);
  const [pasting, setPasting] = useState(false);
  const [showPasteTarget, setShowPasteTarget] = useState(false);
  const [pasteHint, setPasteHint] = useState("");
  const pasteTargetRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (showPasteTarget && !pasting) pasteTargetRef.current?.focus(); }, [showPasteTarget,pasting]);
  const [mode, setMode] = useState<"libre" | "items">("libre");
  const [selected, setSelected] = useState<number[]>([]);
  const current = budget ? cartola(budget.items, payments) : null;
  const savingRef = useRef(false);
  const today = santiagoDateISO(new Date());
  const total = budget ? budgetTotals(budget.items).total : 0;
  const balance = Math.max(0, total - paid);
  const amount = amountText.trim() ? Number(amountText) : 0;
  const validAmount = Number.isSafeInteger(amount) && amount > 0 && amount <= 1_000_000_000;
  const exceedsBalance = amount > balance;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) && paidOn <= today;
  const validMethod = PAYMENT_METHODS.includes(method as PaymentMethod);

  useEffect(() => {
    if (!open || !budget) return;
    setReceipt(null);
    setDuplicateAcknowledged(false); setReviewAcknowledged(false);
    setReceiptFile(null);
    setReading(false); clipboardPending.current=false; setPasting(false); setShowPasteTarget(false); setPasteHint("");
    setAmountText("");
    setMethod("");
    setConcept("");
    setPaidOn(santiagoDateISO(new Date()));
    setRequestId(crypto.randomUUID());
    setError("");
    const pre = preselect.filter(index => (budget.items[index] ? true : false));
    setSelected(pre);
    setMode(pre.length ? "items" : "libre");
    if (pre.length) {
      const c = cartola(budget.items, payments);
      const due = pre.reduce((sum, index) => sum + Math.max(0, c.items[index]?.saldo ?? 0), 0);
      if (due > 0) setAmountText(String(due));
    }
    return () => { scanVersion.current++; scanAbort.current?.abort(); scanAbort.current=null; clipboardPending.current=false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, budget?.id]);

  const scan = async (file?: File) => {
    if (!file || !budget || savingRef.current || scanAbort.current || clipboardPending.current) return;
    setShowPasteTarget(false); setPasteHint("");
    const version = ++scanVersion.current;
    const controller = new AbortController();
    scanAbort.current = controller;
    // A replacement scan must never leave the prior receipt selected if reading fails.
    setReceipt(null); setReceiptFile(null); setDuplicateAcknowledged(false); setReviewAcknowledged(false);
    setAmountText(""); setMethod(""); setConcept(""); setPaidOn(today); setRequestId(crypto.randomUUID());
    setReading(true); setError("");
    try {
      const compatible = await convertReceiptImage(file).catch(()=>{throw new Error("Este dispositivo no puede leer HEIC. Usa la cámara de SpeakDent o una captura JPG/PNG.");});
      const prepared = await prepareImageUpload(compatible, 2200);
      if (version !== scanVersion.current) return;
      const form = new FormData();
      form.set("file",prepared.file); form.set("patientId",String(budget.patientId)); form.set("budgetId",String(budget.id));
      const response = await fetch("/api/payment-receipts",{method:"POST",body:form,signal:controller.signal});
      const data = await response.json() as {error?:string;amount:number|null;method:PaymentMethod|null;date:string|null;provider:string;operation:string;requestId:string;draftId:number;possibleDuplicate:boolean;reviewRequired?:boolean};
      if (version !== scanVersion.current) return;
      if (!response.ok) throw new Error(data.error || "No se pudo leer el comprobante.");
      const partial=data.reviewRequired===true;
      const validReadAmount=typeof data.amount==="number" && Number.isSafeInteger(data.amount) && data.amount>=1 && data.amount<=1_000_000_000;
      const validReadMethod=data.method!==null && PAYMENT_METHODS.includes(data.method);
      const validReadDate=typeof data.date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(data.date);
      if ((!validReadAmount && !(partial&&data.amount===null)) || (!validReadMethod && !(partial&&data.method===null)) || (!validReadDate && !(partial&&data.date===null)) || !/^voucher-[a-f0-9]{64}$/.test(data.requestId) || !Number.isSafeInteger(data.draftId) || data.draftId<1) throw new Error("Respuesta del comprobante inválida.");
      setAmountText(data.amount===null?"":String(data.amount)); setMethod(data.method??""); setPaidOn(data.date??"");
      setConcept([data.provider,data.operation ? "Operación "+data.operation : ""].filter(Boolean).join(" · ").slice(0,240));
      setRequestId(data.requestId); setDuplicateAcknowledged(false); setReceipt({provider:data.provider,operation:data.operation,draftId:data.draftId,possibleDuplicate:data.possibleDuplicate,reviewRequired:partial,amount:data.amount,method:data.method,date:data.date}); setReceiptFile(prepared.file);
    } catch (caught) { if (version === scanVersion.current) setError(caught instanceof Error ? caught.message : "No se pudo leer el comprobante."); }
    finally { if (version === scanVersion.current) { scanAbort.current=null; setReading(false); } }
  };

  const pasteReceipt = async () => {
    if (!open || !budget || savingRef.current || scanAbort.current || clipboardPending.current) return;
    const version=scanVersion.current;
    clipboardPending.current=true; setPasting(true); setPasteHint("");
    let file:File|undefined;
    try {
      // Invoke read directly from the button gesture (Safari permission rules).
      if (typeof navigator.clipboard?.read !== "function") throw new Error("manual");
      const entries=await navigator.clipboard.read();
      const images=entries.flatMap(entry=>{
        const mime=clipboardImageTypes.find(type=>entry.types.includes(type));
        return mime?[{entry,mime}]:[];
      });
      if(images.length!==1) {
        if(version===scanVersion.current) setPasteHint(images.length>1?"Copia un solo comprobante a la vez.":"No hay una imagen compatible copiada. Copia una captura e inténtalo nuevamente.");
      } else {
        const {entry,mime}=images[0];
        const blob=await entry.getType(mime);
        if(blob.size && clipboardImageTypes.includes(blob.type)) file=clipboardReceiptFile(blob);
      }
    } catch {
      if(version===scanVersion.current) setPasteHint("Tu navegador requiere pegar la imagen manualmente.");
    } finally {
      if(version===scanVersion.current) {
        clipboardPending.current=false; setPasting(false);
        if(file) void scan(file);
        else setShowPasteTarget(true);
      }
    }
  };

  const handleReceiptPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    // A paste with text only remains a normal paste into the amount/concept fields.
    const files=Array.from(event.clipboardData.files).filter(file=>clipboardImageTypes.includes(file.type));
    const items=Array.from(event.clipboardData.items).filter(item=>item.kind==="file"&&clipboardImageTypes.includes(item.type));
    const images=files.length?files:items.map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));
    if(!images.length) return;
    event.preventDefault();
    if(!open || savingRef.current || scanAbort.current || clipboardPending.current) return;
    if(images.length!==1) {setPasteHint("Copia un solo comprobante a la vez.");setShowPasteTarget(true);return;}
    void scan(clipboardReceiptFile(images[0]));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current || scanAbort.current || clipboardPending.current || !budget || ((receipt?.possibleDuplicate || receipt?.reviewRequired) && !duplicateAcknowledged) || (receipt?.reviewRequired && !reviewAcknowledged)) return;
    if (!validAmount) { setError("Ingresa un monto entero mayor que cero."); return; }
    if (exceedsBalance) { setError("El monto supera el saldo pendiente de este tratamiento."); return; }
    if (!validMethod) { setError("Selecciona el medio de pago."); return; }
    if (!validDate) { setError("Revisa la fecha del pago."); return; }
    if (!requestId) { setError("Espera un momento y vuelve a guardar."); return; }
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const allocations = mode === "items" && current ? splitAcross(amount, selected, budget.items, current) : [];
      if (mode === "items" && !allocations.length) { setError("Marca al menos un ítem con saldo, o usa abono libre."); return; }
      await onSave({ budgetId: budget.id, amount, method: method as PaymentMethod, concept: concept.trim(), paidOn, requestId, ...(receipt ? {receiptDraftId:receipt.draftId,receiptDuplicateAcknowledged:duplicateAcknowledged,receiptReviewAcknowledged:reviewAcknowledged} : {}), ...(allocations.length ? { allocations } : {}) });
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo registrar el pago.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return <Dialog open={open && Boolean(budget)} onOpenChange={next => { if (!next && !saving) onOpenChange(false); }}>
    <DialogContent data-live-human-only onPaste={handleReceiptPaste} className="max-h-[90vh] overflow-y-auto border-[#e9e0d8] bg-white sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>Registrar pago o abono</DialogTitle>
        <DialogDescription>Se asociará a este tratamiento y actualizará su saldo pendiente. La evolución conserva lo dictado, pero no registra un pago automáticamente.</DialogDescription>
      </DialogHeader>
      {budget && <form onSubmit={submit} className="space-y-4">
        <div className="rounded-xl border border-[#efe8e2] bg-[#fbf8f5] p-4">
          <p className="text-xs text-[#6e6b7b]">Folio N° {budget.id}</p><p className="font-semibold text-[#594775]">{budget.title}</p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <p><span className="block text-xs text-[#6e6b7b]">Total</span><strong>${total.toLocaleString("es-CL")}</strong></p>
            <p><span className="block text-xs text-[#6e6b7b]">Abonado</span><strong>${paid.toLocaleString("es-CL")}</strong></p>
            <p><span className="block text-xs text-[#6e6b7b]">Saldo</span><strong>${balance.toLocaleString("es-CL")}</strong></p>
          </div>
        </div>
        <section className="space-y-2 rounded-xl border border-[#efe8e2] p-3" aria-label="Escanear comprobante de pago">
          <p className="text-sm font-semibold text-[#594775]">Escanear comprobante de pago</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Button type="button" variant="outline" disabled={reading || saving || pasting} onClick={()=>cameraRef.current?.click()}><Camera className="size-4" aria-hidden="true"/> Fotografiar</Button><Button type="button" variant="outline" disabled={reading || saving || pasting} onClick={()=>galleryRef.current?.click()}><ImagePlus className="size-4" aria-hidden="true"/> Subir archivo</Button><Button type="button" variant="outline" className="col-span-2 sm:col-span-1" disabled={reading || saving || pasting} onClick={()=>void pasteReceipt()}><ClipboardPaste className="size-4" aria-hidden="true"/> {pasting?"Abriendo portapapeles…":"Pegar captura"}</Button></div>
          {showPasteTarget && <div className="space-y-1 rounded-lg border border-dashed border-[#b6a6cd] p-2"><p role="status" className="text-xs">{pasteHint || "Copia una imagen del comprobante."} Usa Ctrl+V / Cmd+V o mantén pulsado el campo y elige Pegar.</p><textarea ref={pasteTargetRef} aria-label="Pegar imagen del comprobante" rows={2} value="" onChange={()=>setPasteHint("Se necesita una imagen, no texto.")} placeholder="Pega aquí la captura" className="w-full rounded-md border border-input p-2 text-base" /></div>}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e=>{void scan(e.target.files?.[0]); e.target.value="";}}/>
          <input ref={galleryRef} type="file" accept="image/*,application/pdf,.heic,.heif" className="hidden" onChange={e=>{void scan(e.target.files?.[0]); e.target.value="";}}/>
          <p className="text-xs text-[#6e6b7b]">Tarjetas y transferencias (foto, captura o PDF). Puedes pegar una imagen con Ctrl+V o Cmd+V dentro de este diálogo. El archivo se envía al servicio de lectura con IA. No fotografíes tarjetas, claves ni datos completos de tarjeta. La lectura no verifica que el dinero haya llegado.</p>
          {reading && <p role="status" className="text-sm">Leyendo comprobante…</p>}
          {receipt && <div className="space-y-2 text-sm"><p role="status">{receipt.reviewRequired?"Comprobante recibido. Completa los campos que faltan y verifica el ingreso en tu cuenta bancaria.":"Comprobante leído. Revisa monto, medio y fecha antes de confirmar. Si la lectura no coincide, vuelve a fotografiar o quita el comprobante para ingresar el pago manualmente."}</p>{previewUrl && (receiptFile?.type==="application/pdf" ? <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="underline">Revisar comprobante PDF</a> : <img src={previewUrl} alt="Vista previa del comprobante" className="max-h-48 w-full rounded-md object-contain"/>)}<p>{[receipt.provider,receipt.operation].filter(Boolean).join(" · ")}</p>{receipt.reviewRequired && <label className="flex items-start gap-2 rounded-md border border-amber-300 p-2 text-sm"><input type="checkbox" checked={reviewAcknowledged} onChange={e=>setReviewAcknowledged(e.target.checked)}/>Verifiqué que el pago está efectivamente abonado en mi cuenta y confirmé los datos del comprobante.</label>}{(receipt.possibleDuplicate || receipt.reviewRequired) && <label className="flex items-start gap-2 rounded-md border border-amber-300 p-2 text-sm"><input type="checkbox" checked={duplicateAcknowledged} onChange={e=>setDuplicateAcknowledged(e.target.checked)}/>{receipt.possibleDuplicate?"Ya existe un abono por el mismo monto y fecha. Confirmo que se trata de otro pago distinto.":"Revisé la cartola de SpeakDent y confirmo que este pago no está registrado."}</label>}<Button type="button" size="sm" variant="outline" disabled={reading||saving||pasting} onClick={()=>{setReceipt(null);setReceiptFile(null);setReviewAcknowledged(false);setDuplicateAcknowledged(false);setRequestId(crypto.randomUUID());setAmountText("");setMethod("");setConcept("");setPaidOn(today);}}>Quitar comprobante</Button></div>}
        </section>
        <label className="block space-y-1 text-sm font-medium">Monto del pago (CLP)
          <Input autoFocus type="number" inputMode="numeric" min="1" max={Math.min(1_000_000_000, balance)} step="1" value={amountText} readOnly={Boolean(receipt && receipt.amount!==null)} onChange={event => {setReviewAcknowledged(false);setDuplicateAcknowledged(false);setAmountText(event.target.value);}} placeholder="50000" aria-invalid={Boolean(amountText) && (!validAmount || exceedsBalance)} required/>
        </label>
        {current && budget.items.length > 1 && <fieldset className="space-y-2 rounded-xl border border-[#efe8e2] p-3 text-sm" data-testid="payment-apply">
          <legend className="px-1 text-sm font-medium">Aplicar a</legend>
          <div className="flex gap-2">
            <button type="button" aria-pressed={mode === "libre"} className={`h-10 flex-1 rounded-md border text-sm font-medium ${mode === "libre" ? "border-[#594775] bg-[#594775] text-white" : "bg-white text-[#594775]"}`} onClick={() => setMode("libre")}>Abono libre</button>
            <button type="button" aria-pressed={mode === "items"} className={`h-10 flex-1 rounded-md border text-sm font-medium ${mode === "items" ? "border-[#594775] bg-[#594775] text-white" : "bg-white text-[#594775]"}`} onClick={() => setMode("items")}>Ítems marcados</button>
          </div>
          {mode === "libre" ? <p className="text-xs text-[#6e6b7b]">Se aplica solo: primero a lo realizado más antiguo, luego a lo iniciado y al final a lo pendiente.</p>
            : <ul className="max-h-56 space-y-1 overflow-y-auto">{budget.items.map((item, index) => {
              const money = current.items[index];
              if (!money || money.saldo <= 0) return null;
              const on = selected.includes(index);
              return <li key={index}><label className="flex min-h-10 items-center gap-2 rounded-md px-1 hover:bg-[#fbf8f5]">
                <input type="checkbox" className="size-5" checked={on} onChange={() => {
                  const next = on ? selected.filter(i => i !== index) : [...selected, index];
                  setSelected(next);
                  const due = next.reduce((sum, i) => sum + Math.max(0, current.items[i]?.saldo ?? 0), 0);
                  if (!receipt) setAmountText(due > 0 ? String(Math.min(due, balance)) : "");
                }} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="shrink-0 text-xs text-[#6e6b7b]">{ITEM_STATUS_LABEL[itemStatus(item)]} · saldo ${money.saldo.toLocaleString("es-CL")}</span>
              </label></li>;
            })}</ul>}
        </fieldset>}
        <label className="block space-y-1 text-sm font-medium">Medio de pago
          <select className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={method} disabled={Boolean(receipt && receipt.method!==null)} onChange={event => {setReviewAcknowledged(false);setDuplicateAcknowledged(false);setMethod(event.target.value as PaymentMethod | "");}} required>
            <option value="">Seleccionar…</option>
            {PAYMENT_METHODS.map(value => <option key={value} value={value}>{PAYMENT_METHOD_LABEL[value]}</option>)}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">Fecha del pago
          <Input type="date" value={paidOn} readOnly={Boolean(receipt && receipt.date!==null)} max={today} onChange={event => {setReviewAcknowledged(false);setDuplicateAcknowledged(false);setPaidOn(event.target.value);}} required/>
        </label>
        <label className="block space-y-1 text-sm font-medium">Concepto (opcional)
          <Input maxLength={240} value={concept} onChange={event => setConcept(event.target.value)} placeholder="Abono de tratamiento"/>
        </label>
        {amount > 0 && validAmount && !exceedsBalance && <p className="rounded-lg bg-[#f7f1eb] p-3 text-sm">Saldo después de registrar: <strong>${(balance - amount).toLocaleString("es-CL")}</strong></p>}
        {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button type="submit" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={saving || reading || pasting || ((receipt?.possibleDuplicate || receipt?.reviewRequired) && !duplicateAcknowledged) || (receipt?.reviewRequired && !reviewAcknowledged) || !budget || !validAmount || exceedsBalance || !validMethod || !validDate || !requestId}>{saving ? "Guardando…" : "Confirmar y registrar"}</Button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}

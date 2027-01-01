"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Mail, Printer, Save, Share2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BudgetFormatEditor } from "@/components/budget-format-editor";
import { PdfPages } from "@/components/pdf-pages";
import { embeddedPdfWorks } from "@/lib/pdf-embed";
import { checkBudgetFormat, previewActions, type BudgetClinicData, type BudgetFormat } from "@/lib/budget-format";
import type { BudgetPlan } from "@/components/budget-plan";
import { readDocumentProof, type BudgetDocumentProof } from "@/lib/budget-document-proof";
import { matchesMailReceipt } from "@/lib/niza-receipts";
import { matchesBudgetMailReview, registerBudgetDelivery, type BudgetVoiceMailReview } from "@/lib/live-budget-delivery";
import { previewWindow, watchWindow } from "@/lib/niza-window-proof";
import { printBudgetLocally } from "@/lib/live-local-print";
import { readEmailAloud } from "@/lib/spoken-email";

type PrintMode = "detailed" | "total" | "no-prices";

const modes: Array<{ value: PrintMode; title: string; description: string }> = [
  { value: "detailed", title: "Completo", description: "Prestaciones, fases y valores." },
  { value: "total", title: "Solo total", description: "No muestra el detalle de prestaciones." },
  { value: "no-prices", title: "Sin valores", description: "Muestra prestaciones, sin montos." },
];

/**
 * Vista previa del presupuesto: es el PDF real (el mismo código que la descarga y el correo), no una maqueta.
 * Lo que se ve aquí es exactamente lo que recibe el paciente, y el profesional puede cambiar el diseño ahí mismo.
 */
export function BudgetPrintDialog({ open, onOpenChange, budget, patientName }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  budget: BudgetPlan | null;
  patientName: string;
  /** Se conservan por compatibilidad: el PDF toma el nombre y la clínica del perfil en el servidor. */
  professionalName?: string;
  clinicName?: string;
}) {
  return <Dialog open={open && Boolean(budget)} onOpenChange={onOpenChange}>
    <DialogContent data-budget-print-dialog data-budget-id={budget?.id} className="max-h-[92vh] w-[calc(100vw-2rem)] max-w-6xl overflow-x-hidden overflow-y-auto sm:max-w-6xl">
      {budget && <BudgetPrintBody key={budget.id} budget={budget} patientName={patientName} onClose={() => onOpenChange(false)}/>}
    </DialogContent>
  </Dialog>;
}

/** Existe solo mientras el diálogo está abierto: cada apertura parte con el estado limpio. */
function BudgetPrintBody({ budget, patientName, onClose }: { budget: BudgetPlan; patientName: string; onClose: () => void }) {
  const allUndefined = budget.items.length > 0 && budget.items.every(item => item.amount === 0);
  const [mode, setMode] = useState<PrintMode>(allUndefined ? "no-prices" : "detailed");
  const [busy, setBusy] = useState<"" | "preview" | "send" | "save" | "share">("");
  const [target, setTargetState] = useState<{ to: string; from: string } | null>(null);
  const targetRef=useRef<{to:string;from:string}|null>(null);
  const preparing=useRef(false);
  const [resend,setResend]=useState<{receiptId:string;token:number;digest:string;to:string;from:string}|null>(null);
  const setTarget=(next:{to:string;from:string}|null)=>{targetRef.current=next;setTargetState(next);};
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // Diseño: el guardado (lo que usa el correo) y el borrador que se está viendo.
  const [saved, setSaved] = useState<BudgetFormat | null>(null);
  const [draft, setDraft] = useState<BudgetFormat | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [logo, setLogo] = useState({ has: false, embeddable: false });
  const [profileClinic, setProfileClinic] = useState<BudgetClinicData | null>(null);
  // null hasta que el servidor dice si este profesional es el autor: hasta entonces no se ofrece el editor.
  const [editable, setEditable] = useState<boolean | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [documentProof, setDocumentProof] = useState<BudgetDocumentProof | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [refresh, setRefresh] = useState(0);
  const sending = useRef(false);
  const voiceReview=useRef<BudgetVoiceMailReview|null>(null);
  const uncertainDelivery=useRef(false);
  const [pendingDelivery,setPendingDelivery]=useState<{receiptId:string;state:string;createdAt:string;canReconcile:boolean}|null>(null);
  const [deliveryUncertain,setDeliveryUncertain]=useState(false);
  const markUncertain=(pending?:{receiptId:string;state:string;createdAt:string;canReconcile:boolean})=>{uncertainDelivery.current=true;setDeliveryUncertain(true);if(pending)setPendingDelivery(pending);};
  const closingPreview=useRef(false);
  const [renderedKey, setRenderedKey] = useState("");
  const requestToken = useRef(0);
  const [problem, setProblem] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const printSession = useRef({});
  const printing = useRef(false);
  const currentPdf = useRef<File | null>(null);
  currentPdf.current = pdfFile;
  // URL que el iframe terminó de cargar: imprimir antes de eso imprimiría la hoja anterior o una en blanco.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [embedded] = useState(() => typeof navigator === "undefined" || embeddedPdfWorks(navigator));
  const [undrawnUrl, setUndrawnUrl] = useState<string | null>(null);
  const budgetId = budget.id;

  // La incertidumbre vive en el servidor, no en la ventana: recuperarla al volver a abrir.
  useEffect(() => {
    const controller=new AbortController(),token=requestToken.current;
    fetch(`/api/presupuesto/enviar?budgetId=${budgetId}`,{cache:"no-store",signal:controller.signal})
      .then(r=>r.json() as Promise<{uncertain?:boolean;pending?:{receiptId:string;state:string;createdAt:string;canReconcile:boolean};error?:string}>)
      .then(result=>{if(!controller.signal.aborted&&token===requestToken.current&&result.uncertain){markUncertain(result.pending);setNotice({kind:"error",text:result.error||"Hay un envío pendiente de comprobar."});}})
      .catch(()=>{/* Preparar/enviar vuelve a consultar el servidor; no asumir un envío. */});
    return ()=>controller.abort();
  },[budgetId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    fetch("/api/presupuesto/formato").then(r => r.ok ? r.json() as Promise<{ format: BudgetFormat; hasLogo: boolean; logoEmbeddable: boolean; profileClinic?: BudgetClinicData | null }> : Promise.reject(new Error("formato")))
      .then(data => { if (!live) return; setSaved(data.format); setDraft(data.format); setLogo({ has: data.hasLogo, embeddable: data.logoEmbeddable }); setProfileClinic(data.profileClinic ?? null); })
      .catch(() => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, []);
  // Al cambiar el formato se pide confirmar de nuevo el envío.
  const chooseMode = (next: PrintMode) => { requestToken.current++; setMode(next); setTarget(null); };
  const changeDraft = (next: BudgetFormat) => { requestToken.current++; setDraft(next); setTarget(null); setNotice(null); };

  const formatReady = Boolean(draft) || loadFailed;
  const checked = draft ? checkBudgetFormat(draft) : null;
  const draftFormat = checked?.ok ? checked.format : null;
  const formatError = checked && !checked.ok ? checked.error : null;
  const draftKey = draftFormat ? JSON.stringify(draftFormat) : "";
  const savedKey = saved ? JSON.stringify(saved) : "";
  // Un diseño inválido cuenta como cambio sin guardar: la vista quedaría desactualizada respecto de lo que se edita.
  const dirty = Boolean(draft && saved) && (Boolean(formatError) || draftKey !== savedKey);
  const wantedKey = mode + "|" + draftKey + "|" + refresh;
  const inSync = renderedKey === wantedKey;
  const rendering = !inSync && !formatError && !problem && formatReady;
  const canEdit = editable === true && Boolean(draft) && !loadFailed;
  // Donde las páginas las dibuja la app, nada se habilita mientras siga a la vista la hoja anterior.
  const drawing = !embedded && Boolean(pdfUrl) && loadedUrl !== pdfUrl;
  const undrawn = !embedded && Boolean(pdfUrl) && undrawnUrl === pdfUrl;
  const allowed = previewActions({ inSync: inSync && !drawing, hasPdf: Boolean(pdfUrl), problem: Boolean(problem), canEdit, dirty, invalid: Boolean(formatError) });
  // Sin vista previa no se envía al paciente; descargar sirve para revisarlo.
  const actions = { canDownload: allowed.canDownload, canSend: allowed.canSend && !undrawn && Boolean(documentProof) };

  // El PDF se vuelve a armar con cada cambio de modo o de diseño (con una pausa corta para no pedir uno por tecla).
  useEffect(() => {
    if (!formatReady || (draft && !draftKey)) return;
    const controller = new AbortController();
    const key = mode + "|" + draftKey + "|" + refresh;
    const timer = setTimeout(async () => {
      setProblem(null);
      try {
        const response = await fetch("/api/presupuesto/pdf", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
          body: JSON.stringify({ budgetId, mode, ...(draftKey ? { format: JSON.parse(draftKey) } : {}) }),
        });
        if (!response.ok) { const result = await response.json().catch(() => ({})) as { error?: string }; throw new Error(result.error ?? "No se pudo generar el PDF."); }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url; setPdfUrl(url);
        setDocumentProof(readDocumentProof({issuedAt:response.headers.get("X-Budget-Issued-At"),digest:response.headers.get("X-Budget-Digest")}));
        setPdfFile(new File([blob], `${budget.isAlternative ? "Alternativa-de-tratamiento" : "Presupuesto-de-tratamiento"}-${budgetId}.pdf`, {type:"application/pdf"}));
        setEditable(response.headers.get("X-Format-Editable") !== "0"); setRenderedKey(key);
      } catch (error) {
        if (controller.signal.aborted) return;
        setProblem(error instanceof Error ? error.message : "No se pudo generar el PDF.");
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [budgetId, mode, formatReady, draftKey, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  /** Descarga exactamente el PDF que se está viendo. */
  const refreshPreview = () => { requestToken.current++; setTarget(null); setDocumentProof(null); setProblem(null); setRefresh(n=>n+1); };
  const canShare = actions.canDownload && loadedUrl === pdfUrl && !undrawn && Boolean(pdfFile);
  const sharePdf = async () => {
    if (!canShare || !pdfFile || busy !== "") return;
    const shareData = {files:[pdfFile]};
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || !navigator.canShare(shareData)) {
      setNotice({kind:"ok",text:"Este navegador no permite compartir el archivo directamente. Descarga el PDF y adjúntalo en WhatsApp."});
      return;
    }
    setBusy("share"); setNotice(null);
    try { await navigator.share(shareData); setNotice({kind:"ok",text:"PDF entregado al menú de compartir. Comprueba el destinatario y el envío en la aplicación elegida."}); }
    catch(error) { if (!(error instanceof Error && error.name === "AbortError")) setNotice({kind:"error",text:"No se pudo compartir el archivo. Puedes descargarlo y adjuntarlo manualmente."}); }
    finally {setBusy("");}
  };
  const downloadPdf = () => {
    if (!pdfUrl || !actions.canDownload) return false;
    const link = document.createElement("a");
    link.href = pdfUrl; link.download = `${budget.isAlternative ? "Alternativa-de-tratamiento" : "Presupuesto-de-tratamiento"}-${budget.id}.pdf`;
    document.body.appendChild(link); link.click(); link.remove();
    setNotice({ kind: "ok", text: "Descarga del PDF solicitada. Revisa tus descargas." });
    return true;
  };
  /**
   * Imprime exactamente el PDF que se está viendo. Safari y los teléfonos no imprimen un PDF incrustado (salen hojas en blanco
   * sin avisar), así que ahí se abre el PDF en otra pestaña para imprimirlo con el visor del sistema.
   */
  const canPrint = actions.canDownload && loadedUrl === pdfUrl;
  const printPdf = async () => {
    if (!pdfUrl || !canPrint) return {ok:false,printRequested:false,message:"La vista del PDF no está lista."};
    if(printing.current||!pdfFile)return {ok:false,message:"Hay una impresión en curso."};
    printing.current=true;
    try {
      const file=pdfFile;
      const local=await printBudgetLocally(file, pdfUrl,{conversation:printSession.current,active:()=>currentPdf.current===file&&!closingPreview.current});
      if(!local.unavailable){
        setNotice({kind:local.ok?"ok":"error",text:String(local.message??"No se pudo imprimir.")});
        return local;
      }
      if(currentPdf.current!==file||closingPreview.current)return {ok:false,message:"Cambió la vista. No se imprimió."};
    } finally {printing.current=false;}
    const ua = navigator.userAgent;
    const embeddedPrintWorks = !/iPhone|iPad|iPod|Android|Mobile/i.test(ua) && !(/Safari/i.test(ua) && !/Chrome|Chromium|Edg|CriOS|FxiOS/i.test(ua));
    try {
      const frame = frameRef.current?.contentWindow;
      if (!embeddedPrintWorks || !frame) throw new Error("abrir aparte");
      frame.focus(); frame.print();
      return {ok:true,printRequested:true,message:"Impresión solicitada al dispositivo. Elige la impresora local en el diálogo."};
    } catch {
      const tab = window.open(pdfUrl, "_blank");
      setNotice(tab ? { kind: "ok", text: "Abrí el PDF en otra pestaña: imprímelo desde ahí (botón compartir o imprimir)." } : { kind: "error", text: "El navegador bloqueó la ventana. Usa «Abrir el PDF en una pestaña nueva» e imprime desde ahí." });
      return {ok:!!tab,printRequested:false,viewerOpened:!!tab,message:tab?"PDF abierto en el visor. Selecciona Imprimir.":"El navegador bloqueó la ventana. Usa el enlace Abrir el PDF en una pestaña nueva."};
    }
  };
  const saveFormat = async () => {
    if (!draftFormat || loadFailed) return;
    setBusy("save"); setNotice(null);
    try {
      const response = await fetch("/api/presupuesto/formato", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "guardar", format: draftFormat }) });
      const result = await response.json().catch(() => ({})) as { format?: BudgetFormat; error?: string };
      if (!response.ok || !result.format) throw new Error(result.error ?? "No se pudo guardar el diseño.");
      setSaved(result.format); setDraft(result.format);
      setNotice({ kind: "ok", text: "Diseño guardado. Tus próximos presupuestos saldrán así." });
    } catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "No se pudo guardar el diseño." }); }
    finally { setBusy(""); }
  };
  const prepareSend = async () => {
    if (!actions.canSend || sending.current || preparing.current || uncertainDelivery.current) return null;
    preparing.current=true;
    voiceReview.current=null;
    const token = requestToken.current;
    setBusy("preview"); setNotice(null);
    try {
      const response = await fetch(`/api/presupuesto/enviar?budgetId=${budget.id}`);
      const result = await response.json().catch(() => ({})) as { preview?: { to: string; from: string }; error?: string;uncertain?:boolean;pending?:{receiptId:string;state:string;createdAt:string;canReconcile:boolean} };
      if (!response.ok || !result.preview){if(result.uncertain)markUncertain(result.pending);setNotice({ kind: "error", text: result.error ?? "No se pudo preparar el correo." });}
      else if (token === requestToken.current) { const next={to:result.preview.to,from:result.preview.from}; setTarget(next); return next; } // si cambió el modo o el diseño mientras tanto, se descarta
    } catch { setNotice({ kind: "error", text: "Sin conexión. Intenta de nuevo." }); }
    finally { preparing.current=false;setBusy(""); }
    return null;
  };
  const sendNow = async (deliberate?:{receiptId:string;to:string;from:string;token:number;digest:string},request:typeof fetch=fetch,reviewId?:unknown):Promise<Record<string,unknown>> => {
    const target=deliberate??targetRef.current;
    if(deliberate&&(deliberate.token!==requestToken.current||deliberate.digest!==documentProof?.digest))return {sent:false,message:"La vista cambió. Prepara otra vez el envío."};
    if (!actions.canSend || !target || !documentProof || sending.current || preparing.current || uncertainDelivery.current) return {sent:false,message:"El envío no está disponible o hay un envío pendiente de verificar."};
    voiceReview.current=null;
    setResend(null);
    sending.current = true;
    setBusy("send"); setNotice(null);
    try {
      const response = await request("/api/presupuesto/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ budgetId: budget.id,patientId:budget.patientId,reviewId, mode, confirmation:{...documentProof,to:target.to,from:target.from},...(deliberate?{resendOf:deliberate.receiptId}:{}) }) });
      const result = await response.json().catch(() => ({})) as { ok?:boolean; to?: string; error?: string;uncertain?:boolean;receiptId?:string;replayed?:boolean;manualVerified?:boolean;resendRequired?:string;pending?:{receiptId:string;state:string;createdAt:string;canReconcile:boolean} };
      if (!response.ok) { const uncertain=result.uncertain===true||response.status>=500; if (response.status === 409&&!uncertain&&!result.resendRequired) refreshPreview(); if(uncertain)markUncertain(result.pending); if(result.resendRequired)setResend({receiptId:result.resendRequired,token:requestToken.current,digest:documentProof.digest,to:target.to,from:target.from}); setNotice({ kind: "error", text: result.error ?? "No se pudo enviar el correo." }); setTarget(null); return {sent:false,uncertain,message:result.error??"No se pudo enviar el correo."}; }
      if(!matchesMailReceipt(result,{...documentProof,to:target.to,from:target.from})){markUncertain();setTarget(null);return {sent:false,uncertain:true,message:"No se pudo verificar el destinatario del envío. Revisa el correo enviado."};}
      if(result.receiptId)setResend({receiptId:result.receiptId,token:requestToken.current,digest:documentProof.digest,to:target.to,from:target.from});
      const message=result.manualVerified?`Envío anterior a ${result.to} verificado por el profesional. No se envió otra copia.`:result.replayed?`Este documento ya estaba enviado a ${result.to}. No se envió otro correo.`:`Correo aceptado por el proveedor para ${result.to}.`;
      setNotice({ kind: "ok", text: message }); setTarget(null); return {sent:!result.manualVerified&&!result.replayed,receiptVerified:true,receiptId:result.receiptId,previouslyVerified:result.manualVerified===true||result.replayed===true,replayed:result.replayed===true,to:result.to,budgetId:budget.id,message};
    } catch { markUncertain();setNotice({ kind: "error", text: "Se perdió la conexión. No puedo confirmar si se envió. Revisa el correo enviado antes de reintentar." }); setTarget(null);return {sent:false,uncertain:true,message:"No se pudo verificar el envío. No lo repitas; revisa el correo enviado."}; }
    finally { sending.current = false; setBusy(""); }
  };
  const checkDelivery=async()=>{
    if(sending.current||preparing.current)return;preparing.current=true;setBusy("preview");
    try{const response=await fetch(`/api/presupuesto/enviar?budgetId=${budget.id}`,{cache:"no-store"});const result=await response.json() as {uncertain?:boolean;pending?:{receiptId:string;state:string;createdAt:string;canReconcile:boolean};error?:string};
      if(result.uncertain){markUncertain(result.pending);setNotice({kind:"error",text:result.error||"Hay un envío pendiente de comprobar."});}
      else if(response.ok){uncertainDelivery.current=false;setDeliveryUncertain(false);setPendingDelivery(null);setNotice({kind:"ok",text:"No hay una reserva incierta. Si el PDF ya se envió, el servidor no repetirá el envío automáticamente."});}
      else setNotice({kind:"error",text:result.error||"No se pudo comprobar el estado."});
    }catch{setNotice({kind:"error",text:"No se pudo verificar el estado; conserva la solicitud anterior."});}finally{preparing.current=false;setBusy("");}
  };
  const reconcileDelivery=async(resolution:"sent"|"not_sent")=>{
    if(!pendingDelivery?.canReconcile||sending.current||preparing.current)return;
    if(!window.confirm(resolution==="sent"?"¿Verificaste en Gmail que este presupuesto fue enviado? Se registrará tu comprobación, sin reenviar.":"¿Verificaste en Gmail que este presupuesto NO fue enviado? Se registrará tu comprobación. Para enviarlo tendrás que confirmar una nueva copia."))return;
    preparing.current=true;setBusy("preview");
    try{const response=await fetch("/api/presupuesto/enviar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({budgetId:budget.id,resolveReceipt:pendingDelivery.receiptId,resolution,verifiedManually:true})});const result=await response.json() as {resolved?:boolean;error?:string};if(!response.ok||!result.resolved)throw new Error(result.error||"No se pudo registrar la comprobación.");
      uncertainDelivery.current=false;setDeliveryUncertain(false);setPendingDelivery(null);voiceReview.current=null;requestToken.current++;setTarget(null);setResend(null);setNotice({kind:"ok",text:resolution==="sent"?"Comprobación del envío registrada. No se envió otra copia.":"Comprobación registrada. Si deseas enviar una copia, vuelve a revisar el PDF y confirma el reenvío deliberado."});
    }catch(e){setNotice({kind:"error",text:e instanceof Error?e.message:"No se pudo comprobar el envío."});}finally{preparing.current=false;setBusy("");}
  };
  useEffect(()=>registerBudgetDelivery({patientId:budget.patientId,budgetId,run:async(name,args,approved,request)=>{
    if(args.patientId!==budget.patientId||args.budgetId!==budgetId)return {ok:false,message:"La vista abierta no corresponde al presupuesto."};
    if(closingPreview.current)return {ok:false,sent:false,message:"La vista previa se está cerrando."};
    if(name==="close_budget_preview"){
      if(preparing.current||sending.current||busy==="save"||busy==="share")return {ok:false,pending:true,closed:false,message:"Hay una operación en curso; espera a que termine antes de cerrar."};
       if(dirty)return {ok:false,closed:false,message:"Hay cambios de diseño sin guardar; revísalos antes de cerrar."};
      const box=previewWindow(budgetId);
      if(!box)return {ok:false,closed:false,visualVerified:false,reason:"preview_missing",message:"No pude identificar en pantalla la vista previa de ese folio."};
      const disappeared=watchWindow(box);
      const uncertain=uncertainDelivery.current;
      closingPreview.current=true;voiceReview.current=null;requestToken.current++;setTarget(null);setResend(null);onClose();
      if(!await disappeared()){
        closingPreview.current=false;
        return {ok:false,closed:false,visualVerified:false,uncertain,reason:"preview_still_open",message:"No pude verificar el cierre del PDF. No reenvíes el presupuesto."};
      }
      return {ok:true,closed:true,budgetId,uncertain,visualVerified:true,message:uncertain?"Vista previa cerrada sin reenviar. El envío sigue pendiente de verificar; puedes continuar trabajando.":"Vista previa cerrada. La autorización anterior quedó invalidada."};
    }
    if(name==="preview_budget_pdf"){
      if(args.mode!=="detailed"&&args.mode!=="total"&&args.mode!=="no-prices")return {ok:false,message:"Elige un formato válido."};
      if(allUndefined&&args.mode!=="no-prices")return {ok:false,message:"Todas las prestaciones están sin precio. Usa el formato sin valores."};
      if(args.mode!==mode){if(preparing.current||sending.current||busy==="save"||busy==="share")return {pending:true,message:"Hay una operación en curso."};voiceReview.current=null;chooseMode(args.mode);return {pending:true,message:"Preparando el formato solicitado."};}
      return {shown:!!pdfUrl&&loadedUrl===pdfUrl&&inSync&&!undrawn&&!problem,pending:!problem&&(!pdfUrl||loadedUrl!==pdfUrl||!inSync),budgetId,mode,message:problem??(undrawn?"No se pudo dibujar el PDF.": "Consulta el estado de la vista previa antes de enviar.")};
    }
    if(name==="output_budget_pdf"){
      if(args.mode!==mode||!["printer","pdf"].includes(String(args.destination)))return {ok:false,message:"Comprueba el formato y destino del PDF exacto."};
      if(!actions.canDownload||!pdfUrl||loadedUrl!==pdfUrl||!inSync||undrawn||problem||busy!==""||dirty)return {ok:false,message:"La vista exacta no está lista o tiene cambios de diseño sin guardar. Revisa el PDF antes de imprimir."};
      if(args.destination==="printer")return printPdf();
      try{const requested=downloadPdf();return {ok:requested,downloadRequested:requested,budgetId,mode,message:requested?"PDF generado. Descarga solicitada.":"No se pudo solicitar la descarga."};}catch{return {ok:false,downloadRequested:false,message:"El navegador no permitió la descarga."};}
    }
    if(uncertainDelivery.current)return {sent:false,uncertain:true,message:"Hay un envío sin confirmar. Revisa el correo enviado antes de volver a enviarlo."};
    // The review is consumed synchronously before the POST. A replay must not wait for React to render.
    if(name==="send_budget_email"&&(!voiceReview.current||!targetRef.current||voiceReview.current.id!==args.reviewId))return {ok:false,sent:false,message:"La autorización ya fue utilizada o no está vigente. No se envió otro correo."};
    if(dirty||formatError)return {ok:false,sent:false,message:"Guarda el diseño antes de enviar el PDF que estás viendo."};
    if(problem||undrawn)return {ok:false,sent:false,message:problem??"No se pudo mostrar el PDF para revisarlo."};
    if(!actions.canSend||!documentProof||loadedUrl!==pdfUrl||preparing.current||sending.current||busy==="save"||busy==="share"){
      const pending=!formatReady||!pdfUrl||loadedUrl!==pdfUrl||!inSync||rendering||drawing||preparing.current||sending.current||busy==="save"||busy==="share";
      return {ok:false,sent:false,pending,message:pending?"La vista previa todavía se está preparando.":"No se pudo verificar el PDF para enviar."};
    }
    if(name==="prepare_budget_email"){
      const token=requestToken.current;
      const prepared=await prepareSend();
      if(!prepared||token!==requestToken.current)return {ok:false,sent:false,uncertain:uncertainDelivery.current,message:uncertainDelivery.current?"Hay un envío anterior sin confirmar. Verifica Gmail; no reenvíes.":"No se pudo verificar el destinatario. Revisa el correo de la ficha."};
      const review={id:crypto.randomUUID(),mode,digest:documentProof.digest,issuedAt:documentProof.issuedAt,...prepared,requestToken:token,expires:Date.now()+120000};
      voiceReview.current=review;
      return {ok:true,prepared:true,sent:false,reviewId:review.id,budgetId,mode,to:review.to,from:review.from,message:"Destinatario y PDF preparados; usa send_budget_email con este reviewId."};
    }
    const target=targetRef.current;
    if(name!=="send_budget_email"||!target||!matchesBudgetMailReview(voiceReview.current,{id:args.reviewId,mode,...documentProof,...target,requestToken:requestToken.current}))return {sent:false,message:"Cambió el PDF o venció la revisión. Prepara nuevamente el correo."};
    if(!approved)return {sent:false,question:`¿Envío el presupuesto número ${budgetId}, formato ${modes.find(m=>m.value===mode)?.title}, al correo ${readEmailAloud(target.to)}?`};
    return sendNow(undefined,request,args.reviewId);
  }}),[budgetId,budget.patientId,mode,pdfUrl,loadedUrl,inSync,undrawn,problem,actions.canSend,actions.canDownload,canPrint,documentProof,busy,rendering,drawing,target,allUndefined,dirty,onClose]);
  const blockSend = canEdit && dirty;

  return <>
      <DialogHeader>
        <DialogTitle>Previsualizar presupuesto</DialogTitle>
        <DialogDescription>Este es el PDF que puedes entregar a {patientName || "el paciente"}; el envío por correo comprueba que coincide con la versión revisada. Cambia aquí el diseño y la vista se actualiza; puedes imprimirlo, descargarlo o enviarlo al correo registrado.</DialogDescription>
      </DialogHeader>
      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-label="Vista previa del PDF" className="min-w-0">
          <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-xl border border-[#e9e0d8] bg-[#f8f2ed]" data-testid="budget-pdf-preview">
            {pdfUrl && (embedded ? <iframe ref={frameRef} onLoad={() => setLoadedUrl(pdfUrl)} title="Vista previa del presupuesto en PDF" src={pdfUrl} className="size-full bg-white"/>
              : <PdfPages url={pdfUrl} title="Vista previa del presupuesto en PDF" onReady={(url, drawn) => { setLoadedUrl(url); setUndrawnUrl(drawn ? null : url); }} className="size-full"/>)}
            {(rendering || (drawing && !problem) || (!pdfUrl && !problem && !formatError)) && <p role="status" className="absolute left-3 top-3 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-[#534f61] shadow">Armando el PDF…</p>}
            {formatError && !problem && <p role="status" className="absolute inset-x-3 top-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">La vista no se actualiza hasta que corrijas el diseño: {formatError}</p>}
            {problem && <p role="alert" className="absolute inset-x-3 top-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{problem}</p>}
          </div>
          {pdfUrl && <a href={pdfUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-[#594775] underline"><ExternalLink className="size-3"/>Abrir el PDF en una pestaña nueva</a>}
        </section>

        <aside className="min-w-0 space-y-4" aria-label="Opciones del presupuesto">
          <div role="radiogroup" aria-label="Formato del presupuesto" className="grid gap-2">
            {modes.map(option => <button key={option.value} type="button" role="radio" aria-checked={mode === option.value} disabled={allUndefined && option.value !== "no-prices"} onClick={() => chooseMode(option.value)}
              className={"rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 " + (mode === option.value ? "border-[#594775] bg-[#f7f1eb]" : "border-[#e9e0d8] bg-white hover:border-[#bcb7d0]")}>
              <span className="block font-semibold">{option.title}</span>
              <span className="mt-1 block text-xs text-[#646072]">{option.description}</span>
            </button>)}
          </div>
          {canEdit && draft ? <details className="rounded-xl border border-[#e9e0d8] bg-white p-3" open data-testid="budget-design-editor">
            <summary className="cursor-pointer text-sm font-semibold text-[#37353e]">Diseño del PDF (colores, firma, condiciones)</summary>
            <div className="mt-4">
              <fieldset disabled={busy === "save"} className="min-w-0 border-0 p-0"><BudgetFormatEditor format={draft} onChange={changeDraft} logo={logo} profileClinic={profileClinic}/></fieldset>
              {formatError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{formatError}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" disabled={busy !== "" || !dirty || Boolean(formatError)} onClick={() => void saveFormat()} className="bg-[#594775] text-white hover:bg-[#4b3b62]"><Save className="mr-2 size-4"/>{busy === "save" ? "Guardando…" : "Guardar como mi diseño"}</Button>
                <span className="text-xs text-[#6e6b7b]">{dirty ? "Cambios sin guardar: se ven aquí y en la descarga, pero el correo usa el diseño guardado." : "Es tu diseño guardado."}</span>
              </div>
            </div>
          </details> : <p className="rounded-xl border border-[#e9e0d8] bg-[#fbf8f5] p-3 text-xs text-[#646072]">
            {loadFailed ? "No se pudo cargar tu diseño guardado; el PDF sale con el diseño guardado. Recarga la página para editarlo." : editable === null ? "Cargando tu diseño…" : "Este presupuesto lo armó otro profesional del equipo, así que sale con su diseño. Cada uno ajusta el suyo desde sus propios presupuestos."}
          </p>}
        </aside>
      </div>

      <div className="space-y-3">
        {target && <div role="region" aria-label="Confirmar envío" className="rounded-xl border border-[#bcb7d0] bg-[#fbf8f5] p-3 text-sm">
          <p>Se enviará el PDF a <strong>{target.to}</strong> desde <strong>{target.from}</strong>.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={busy !== "" || !actions.canSend} onClick={() => void sendNow()}>{busy === "send" ? "Enviando…" : "Enviar ahora"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy === "send"} onClick={() => {voiceReview.current=null;requestToken.current++;setTarget(null);}}>Cancelar</Button>
          </div>
        </div>}
        {undrawn && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Como no se pudo mostrar la vista previa, el envío queda desactivado. Descarga el PDF para revisarlo.</p>}
        {(blockSend || formatError) && <p role="status" className="rounded-lg bg-[#fbf8f5] p-3 text-sm text-[#534f61]">Para enviar el PDF con estos cambios, primero guarda el diseño: así el paciente recibe exactamente lo que ves.</p>}
        {deliveryUncertain&&<div role="region" aria-label="Verificar envío incierto" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Comprueba el folio en la carpeta Enviados de Gmail. Nisa no repetirá el correo por su cuenta.</p><div className="mt-2 flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy!==""} onClick={()=>void checkDelivery()}>Consultar estado del envío</Button>{pendingDelivery?.canReconcile&&<><Button type="button" variant="outline" disabled={busy!==""} onClick={()=>void reconcileDelivery("sent")}>Verifiqué que se envió</Button><Button type="button" variant="outline" disabled={busy!==""} onClick={()=>void reconcileDelivery("not_sent")}>Verifiqué que no se envió</Button></>}</div></div>}
        {resend&&resend.token===requestToken.current&&resend.digest===documentProof?.digest&&!uncertainDelivery.current&&<Button type="button" variant="outline" disabled={busy!==""||!actions.canSend} onClick={()=>{if(window.confirm("¿Reenviar deliberadamente este PDF a "+resend.to+"? Se enviará una nueva copia."))void sendNow(resend);}}>Reenviar copia deliberadamente</Button>}
        {notice && <p role={notice.kind === "error" ? "alert" : "status"} className={"rounded-lg p-3 text-sm " + (notice.kind === "error" ? "bg-amber-50 text-amber-950" : "bg-emerald-50 text-emerald-900")}>{notice.text}</p>}
        <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
          <div className="flex flex-col flex-wrap gap-2 sm:flex-row">
            <Button type="button" variant="outline" disabled={busy !== "" || rendering} onClick={refreshPreview}><RefreshCw className="mr-2 size-4"/>Actualizar PDF</Button>
            <Button type="button" variant="outline" disabled={busy !== "" || !canShare} onClick={() => void sharePdf()}><Share2 className="mr-2 size-4"/>Compartir PDF / WhatsApp</Button>
            <Button type="button" variant="outline" disabled={busy !== "" || !actions.canSend} onClick={() => void prepareSend()}><Mail className="mr-2 size-4"/>{busy === "preview" ? "Preparando…" : "Enviar al correo del paciente"}</Button>
            <Button type="button" variant="outline" disabled={busy !== "" || !canPrint} onClick={printPdf} data-testid="budget-print"><Printer className="mr-2 size-4"/>Imprimir</Button>
            <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={busy !== "" || !actions.canDownload} onClick={downloadPdf}><Download className="mr-2 size-4"/>Descargar PDF</Button>
          </div>
        </DialogFooter>
      </div>
  </>;
}

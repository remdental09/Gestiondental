"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Calculator, CheckCircle2, PenLine, Mail, FileDown, Search, ArrowLeft, ChevronRight, ClipboardCheck, ClipboardList, FlaskConical, Pill, FileCheck2, FilePlus2, FileText, LoaderCircle, Pencil, Printer, ScrollText, ShieldCheck, Trash2 } from "lucide-react";
import Image from "next/image";
import qrcode from "qrcode-generator";
import { ageFromBirthDate, parseMedications, MEDICATION_MAX, VIAS, VIAS_FRECUENTES, DOSE_UNITS, DOSE_UNIT_KEYS, TIME_UNITS, TIME_UNIT_KEYS, autoQuantityText, medicationDosis, medicationLine, type Medication, splitPrescriptionLines, isPrescriptionKind, requiresHabilitacionQr, habilitacionNoun, CLINICAL_DOCUMENT_KINDS, CLINICAL_DOCUMENT_LABEL, type ClinicalDocumentContent, type ClinicalDocumentKind } from "@/lib/clinical-documents";
import { shortCode, verificationUrl } from "@/lib/document-verification";
import { RECENT_DOCUMENT_FILTERS, groupRecentByDay, recentEntryKey, recentSummaryText, recentTime, type RecentDocumentFilter, type RecentSource } from "@/lib/recent-documents";
import { documentFolio, describeDocumentFolio, selectDocumentByFolio } from "@/lib/document-folio";
import { prepareLiveDocumentDelivery } from "@/lib/live-document-delivery";
import { MedicationNameInput } from "@/components/medication-search";
import { PharmacologyReviewCard } from "@/components/pharmacology-review-card";
import { PharmacologyTransferCard } from "@/components/pharmacology-transfer-card";
import { blankPrescription } from "@/lib/pharmacology-transfer";
import { controlNotice, type MedicationSuggestion } from "@/lib/medication-catalog";
import { consentDeliveryMode, requestConsentSignature } from "@/lib/live-consent-delivery";
import { ConsentSigningCard, PatientSignatureImage } from "@/components/consent-signing";
import { ConsentTemplatePicker } from "@/components/consent-template-picker";
import { SIGNER_ROLE_LABEL, SIGN_METHOD_LABEL, isSignMethod, isSignerRole, signatureListMark, type SignatureView } from "@/lib/consent-signature";
import { formatAddress, type PatientAddress } from "@/lib/patient-address";
import { isSignatureMoved, isStampMoved, stampCssBox, type PrintableStampLayout } from "@/lib/stamp-layout";
import { registrationLine, type PublicRegistration } from "@/lib/prestador-certificate";
import { formatChileanRut, isValidChileanRut } from "@/lib/patient-document";
import { asProfessionalTitle, withTitle } from "@/lib/clinician-profile";
import { qrCaption } from "@/lib/prestador-qr";
import { PrestadorCard, usePrestador } from "@/components/prestador-card";
import { useTrimmedMark } from "@/components/signature-editor";
import { mountPrintCopy, printNode, PRINT_CLASS, downloadClinicalPdf } from "@/lib/print-node";
import { scrollBelowHeader } from "@/lib/scroll-below-header";
import { DictateDocumentButton, RewriteDocumentButton } from "@/components/document-dictation";
import { isDictatableDocumentKind, mergeDictation } from "@/lib/document-dictation";
import { consentTemplateProblem, newDocumentConflict, applyLiveDocument, isLiveDocumentKind, missingMedicationParts, liveDocumentNext, liveDocumentReady, liveDocumentSummary, briefPrescription, liveDocumentSavePrompt } from "@/lib/live-document";
import { writeDraftOnce, type DraftWrite } from "@/lib/live-document-write";
import { DIRECT_DOCUMENT_EVENT } from "@/lib/live-document-direct";
import { clearLiveDocumentHandler, setLiveDocumentHandler, visibleMedicalAlerts, type LiveDocumentHandler } from "@/lib/live-document-bridge";

type Patient = { id: number; name: string; birthDate: string; rut: string; phone: string; email: string; address?: PatientAddress };
type SavedDocument = { id: number; patientId: number; kind: ClinicalDocumentKind; title: string; content: string; status: string; createdBy: string; createdByName: string; authorTitle?: string | null; createdAt: string; documentMark: string; stampMark?: string; stampLayout?: PrintableStampLayout | null; verifyToken?: string | null; contentHash?: string; issuedAt?: string; revokedAt?: string; revokedReason?: string; replacesId?: number | null; registration?: PublicRegistration | null; signature?: SignatureView | null };
type RecentDocument = { source?: RecentSource; id: number; patientId: number; patientName: string; title: string; kind: ClinicalDocumentKind | "presupuesto"; issuedAt: string; createdByName: string; budgetTitle?: string };
type RecentResponse = { documents?: RecentDocument[]; hasMore?: boolean; counts?: Record<RecentDocumentFilter, number> | null; days?: number; error?: string };
const RECENT_KIND_ICON: Record<ClinicalDocumentKind | "presupuesto", typeof FileText> = { receta: Pill, receta_magistral: FlaskConical, orden: ClipboardList, certificado: FileCheck2, consentimiento: ClipboardCheck, presupuesto: Calculator };
/** Presupuestos con fecha de atención pasada se guardan a las 12:00 UTC: esa hora no es real y no se muestra. */
const recentShownTime = (doc: RecentDocument) => doc.source === "presupuesto" && doc.issuedAt.endsWith("T12:00:00.000Z") ? "" : recentTime(doc.issuedAt);
type ClinicInfo = { clinicName: string; address: string; city: string; phone: string; email: string; logo: string };
type Field = { key: string; label: string; hint: string; rows?: number };
const fields: Record<ClinicalDocumentKind, Field[]> = {
  receta: [
    { key: "prescripcion", label: "Otras prescripciones en texto libre (opcional)", hint: "Una por línea: medicamento — pauta", rows: 3 },
    { key: "instrucciones", label: "Instrucciones al paciente", hint: "Indicaciones complementarias", rows: 3 },
  ],
  receta_magistral: [
    { key: "prescripcion", label: "Fórmula magistral", hint: "Componentes, concentración, forma farmacéutica y cantidad total", rows: 5 },
    { key: "instrucciones", label: "Instrucciones al paciente", hint: "Modo de uso, frecuencia y duración", rows: 3 },
  ],
  orden: [
    { key: "diagnostico", label: "Diagnóstico o justificación clínica", hint: "Motivo por el que se solicita" },
    { key: "examenes", label: "Exámenes o procedimientos solicitados", hint: "Uno por línea (p. ej. radiografía panorámica)", rows: 5 },
    { key: "observaciones", label: "Observaciones", hint: "Indicaciones para quien realiza el examen", rows: 3 },
  ],
  certificado: [
    { key: "motivo", label: "Motivo del certificado", hint: "Escribe el motivo que corresponde certificar" },
    { key: "observaciones", label: "Observaciones", hint: "Antecedentes que el profesional deja consignados", rows: 4 },
    { key: "vigencia", label: "Fecha o vigencia", hint: "Solo si corresponde" },
  ],
  consentimiento: [
    { key: "procedimiento", label: "Procedimiento propuesto", hint: "Nombre del tratamiento que se explicará" },
    { key: "descripcion", label: "Descripción y alcance", hint: "Qué se realizará y qué queda fuera", rows: 4 },
    { key: "riesgos", label: "Riesgos y posibles complicaciones", hint: "Completar individualmente y explicar al paciente", rows: 4 },
    { key: "alternativas", label: "Alternativas y consecuencias de no tratar", hint: "Completar según el caso", rows: 3 },
    { key: "declaracion", label: "Declaraciones o acuerdos específicos", hint: "Preguntas, dudas o acuerdos que se quieran dejar escritos", rows: 3 },
  ],
};
const blankContent = (): ClinicalDocumentContent => ({ medicamentos: "", diagnostico: "", examenes: "", indicacion: "", prescripcion: "", instrucciones: "", motivo: "", observaciones: "", vigencia: "", procedimiento: "", descripcion: "", riesgos: "", alternativas: "", declaracion: "" });
const KIND_MENU: Record<ClinicalDocumentKind, { icon: typeof Pill; bar: string; tint: string; color: string }> = {
  receta: { icon: Pill, bar: "bg-[#63b7e8]", tint: "bg-[#dff0fc]", color: "text-[#4aa3d8]" },
  receta_magistral: { icon: FlaskConical, bar: "bg-[#9be8fc]", tint: "bg-[#e6f9fe]", color: "text-[#6cd3ee]" },
  orden: { icon: ClipboardList, bar: "bg-[#413580]", tint: "bg-[#e6dcd3]", color: "text-[#413580]" },
  certificado: { icon: ClipboardCheck, bar: "bg-[#8171d5]", tint: "bg-[#f1ebe5]", color: "text-[#8171d5]" },
  consentimiento: { icon: ScrollText, bar: "bg-[#e9a23b]", tint: "bg-[#fbeed5]", color: "text-[#d68a1c]" },
};
const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.\-\s]+/g, " ").trim();
const compactRut = (value: string) => value.replace(/[^0-9kK]/g, "").toLowerCase();
function searchPatients(list: Patient[], query: string): Patient[] {
  const text = normalizeSearch(query);
  const rut = compactRut(query);
  if (!text) return [];
  const words = text.split(" ");
  return list.filter(item => {
    const name = normalizeSearch(item.name);
    return words.every(word => name.includes(word)) || (rut.length >= 3 && compactRut(item.rut).includes(rut));
  }).slice(0, 8);
}
const cardClass = "rounded-xl border border-[#efe9e3] bg-white p-4";
const inputClass = "mt-1 min-h-11 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 py-2 text-sm text-[#37353e] outline-none focus:border-[#7e6b98] focus:ring-2 focus:ring-[#594775]/15";
const formatDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Fecha sin registrar" : new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" }).format(date);
};

const SHARE_NOUN: Record<ClinicalDocumentKind, string> = { receta: "receta médica", receta_magistral: "receta magistral", orden: "orden médica", certificado: "certificado médico", consentimiento: "consentimiento informado" };
/** Logo de WhatsApp (burbuja con auricular) para reconocer el botón de un vistazo. */
const WhatsAppIcon = () => <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true" data-testid="whatsapp-icon"><path fill="#25d366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z"/><path fill="#fff" d="M16.9 14.3c-.2-.1-1.4-.7-1.6-.8s-.4-.1-.5.1-.6.8-.8.9-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.300.1-.1 0-.3 0-.4l-.7-1.700c-.2-.4-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.800 2.800 0 0 0-.9 2.100 4.900 4.900 0 0 0 1 2.600 11.200 11.200 0 0 0 4.300 3.800c1.600.700 2.200.700 3 .600a2.500 2.500 0 0 0 1.700-1.200 2 2 0 0 0 .1-1.200c-.1-.1-.2-.2-.5-.3Z"/></svg>;
const STATUS_LABEL: Record<string, string> = { borrador: "Borrador", emitido: "Emitido", anulado: "Anulado", reemplazado: "Reemplazado" };
const isIssued = (doc: { status: string }) => doc.status !== "borrador";
/** Tratamiento del autor: el que eligió en su perfil (authorTitle) o, si no llega, el del nombre guardado. */
const doctorTitle = (doc: { createdByName: string; authorTitle?: string | null }) => asProfessionalTitle(doc.authorTitle ?? /^(Dr\(a\)\.|Dra\.|Dr\.)/.exec(doc.createdByName)?.[1]);
const authorName = (doc: { createdByName: string; authorTitle?: string | null }) => doc.createdByName ? withTitle(doc.createdByName, doctorTitle(doc)) : "";
const qrSvg = (url: string) => { const qr = qrcode(0, "M"); qr.addData(url); qr.make(); return qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); };

/** Documento nuevo abierto desde otra pantalla (riel de la evolución): paciente, tipo y datos iniciales. Se monta con `key` = nonce. */
export type DocumentStart = { patientId: number; kind: ClinicalDocumentKind; content?: Partial<ClinicalDocumentContent>; nonce: number };

type DocumentationProps = {
  patients: Patient[];
  budgetCounts: Record<number, number>;
  onOpenBudgets: (patientId: number) => void;
  /** Cuando se indica, el panel vive dentro de la ficha de ese paciente y no muestra selector. */
  embeddedPatientId?: number;
  start?: DocumentStart | null;
};
export function DocumentationPanel(props:DocumentationProps) {
  // Una ficha incrustada nueva no puede reutilizar campos, revisiones ni respuestas del editor anterior.
  return <PatientDocuments key={props.embeddedPatientId??"selector"} {...props}/>;
}
function PatientDocuments({ patients, budgetCounts, onOpenBudgets, embeddedPatientId, start }:DocumentationProps) {
  const embedded = embeddedPatientId !== undefined;
  const [requestedPatientId, setPatientId] = useState(start?.patientId ?? embeddedPatientId ?? 0);
  const patientId = embedded ? (patients.some(item => item.id === embeddedPatientId) ? embeddedPatientId : 0) : patients.some(item => item.id === requestedPatientId) ? requestedPatientId : 0;
  const [query, setQuery] = useState("");
  const searchResults = useMemo(() => searchPatients(patients, query), [patients, query]);
  const patient = patients.find(item => item.id === patientId) ?? null;
  const [kind, setKind] = useState<ClinicalDocumentKind>(start?.kind ?? "receta");
  const [composing, setComposing] = useState(Boolean(start));
  const composeRef = useRef<HTMLElement | null>(null);
  // Abierto desde el riel: se lleva la vista al formulario (en iPhone queda debajo de la búsqueda de paciente).
  useEffect(() => { if (!start) return; const timer = window.setTimeout(() => scrollBelowHeader(composeRef.current), 80); return () => window.clearTimeout(timer); }, [start]);
  const previewRef = useRef<HTMLElement | null>(null);
  const [content, setContent] = useState<ClinicalDocumentContent>(() => ({ ...blankContent(), ...Object.fromEntries(Object.entries(start?.content ?? {}).filter(([, v]) => typeof v === "string")) as ClinicalDocumentContent }));
  const [documentsState, setDocumentsState] = useState<{ patientId: number; documents: SavedDocument[]; error: string }>({ patientId: 0, documents: [], error: "" });
  const [activeDocumentId, setActiveDocumentId] = useState<number | null>(null);
  const [recentDocuments, setRecentDocuments] = useState<RecentDocument[] | null>(null);
  const [recentError, setRecentError] = useState("");
  const [recentReload, setRecentReload] = useState(0);
  const [recentFilter, setRecentFilter] = useState<RecentDocumentFilter>("todos");
  const [recentHasMore, setRecentHasMore] = useState(false);
  const [recentLoadingMore, setRecentLoadingMore] = useState(false);
  const [recentMoreError, setRecentMoreError] = useState("");
  const [recentCounts, setRecentCounts] = useState<{ counts: Record<RecentDocumentFilter, number>; days: number } | null>(null);
  const recentTargetRef = useRef<{ patientId: number; id: number } | null>(null);
  const [clinic, setClinic] = useState<ClinicInfo | null>(null);
  const [documentMark, setDocumentMark] = useState("");
  const [saving, setSaving] = useState(false);
  const [replacingId, setReplacingId] = useState<number | null>(null);
  // Borrador que se está editando: al guardar se corrige ese mismo borrador (no se crea otro).
  const [editingDraftId, setEditingDraftId] = useState<number | null>(null);
  // Al salir del formulario (volver, cambiar de paciente, abrir otro tipo) se deja de editar ese borrador: nada queda enganchado.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!composing) setEditingDraftId(null); }, [composing]);
  const prestador = usePrestador();
  const registration = prestador.registration;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const documents = documentsState.patientId === patientId ? documentsState.documents : [];
  const activeDocument = documents.find(item => item.id === activeDocumentId) ?? null;
  const printableMark = useTrimmedMark(activeDocument?.documentMark ?? "");
  const printableStamp = useTrimmedMark(activeDocument?.stampMark ?? "");
  // Pieza firma+timbre unida (si el profesional la pidió): posición respecto del recuadro de la firma.
  const mergedPiece = activeDocument?.stampLayout?.merged && activeDocument.stampLayout.mergedMark ? stampCssBox(activeDocument.stampLayout, { width: 5, height: 2.5 }).merged : null;
  // Cmd+P o Compartir → Imprimir con un documento abierto: también se imprime solo el documento (no la app entera).
  useEffect(() => {
    if (!activeDocument) return;
    const before = () => { if (!document.documentElement.classList.contains(PRINT_CLASS)) mountPrintCopy(document.getElementById("documentation-print")); };
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [activeDocument]);
  const documentLoading = Boolean(patientId) && documentsState.patientId !== patientId;
  const documentLoadError = documentsState.patientId === patientId ? documentsState.error : "";

  useEffect(() => {
    let active = true;
    void fetch("/api/clinica", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { clinic?: ClinicInfo; error?: string };
      if (!response.ok || !data.clinic) throw new Error(data.error || "No se cargó el perfil de la clínica.");
      if (active) setClinic(data.clinic);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "No se cargó el perfil de la clínica."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/documentos/imagen", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { documentMark?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer tu imagen de firma o timbre.");
      if (active) setDocumentMark(data.documentMark ?? "");
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "No se pudo leer tu imagen de firma o timbre."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (embedded || patientId) return;
    const controller = new AbortController();
    void fetch(`/api/documentos?recientes=1&tipo=${recentFilter}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json() as RecentResponse;
      if (!response.ok || !data.documents) throw new Error(data.error || "No se pudieron cargar los documentos recientes.");
      if (controller.signal.aborted) return;
      setRecentDocuments(data.documents); setRecentHasMore(Boolean(data.hasMore)); setRecentError("");
      if (data.counts) setRecentCounts({ counts: data.counts, days: data.days ?? 30 });
    }).catch(reason => { if (!controller.signal.aborted) setRecentError(reason instanceof Error ? reason.message : "No se pudieron cargar los documentos recientes."); });
    return () => controller.abort();
  }, [embedded, patientId, recentReload, recentFilter]);

  // Cada cambio de filtro o «Actualizar» sube la generación: una página que llega tarde se descarta.
  const recentGenerationRef = useRef(0);
  const loadMoreRecent = () => {
    if (!recentDocuments || recentLoadingMore) return;
    const generation = recentGenerationRef.current;
    setRecentLoadingMore(true); setRecentMoreError("");
    void fetch(`/api/documentos?recientes=1&tipo=${recentFilter}&desde=${recentDocuments.length}`, { cache: "no-store" }).then(async response => {
      const data = await response.json() as RecentResponse;
      if (!response.ok || !data.documents) throw new Error(data.error || "No se pudieron cargar más documentos.");
      if (generation !== recentGenerationRef.current) return;
      setRecentDocuments(previous => previous ? [...previous, ...data.documents!.filter(doc => !previous.some(item => recentEntryKey(item) === recentEntryKey(doc)))] : data.documents!);
      setRecentHasMore(Boolean(data.hasMore));
    }).catch(reason => { if (generation === recentGenerationRef.current) setRecentMoreError(reason instanceof Error ? reason.message : "No se pudieron cargar más documentos."); })
      .finally(() => { if (generation === recentGenerationRef.current) setRecentLoadingMore(false); });
  };
  const resetRecent = () => { recentGenerationRef.current += 1; setRecentDocuments(null); setRecentHasMore(false); setRecentLoadingMore(false); setRecentMoreError(""); setRecentError(""); };
  const chooseRecentFilter = (filter: RecentDocumentFilter) => { if (filter === recentFilter) return; resetRecent(); setRecentFilter(filter); };

  useEffect(() => {
    if (!patientId) return;
    const target = recentTargetRef.current?.patientId === patientId ? recentTargetRef.current : null;
    const controller = new AbortController();
    void fetch(`/api/documentos?patientId=${patientId}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json() as { documents?: SavedDocument[]; error?: string };
      if (!response.ok || !data.documents) throw new Error(data.error || "No se pudieron cargar los documentos.");
      let rows = data.documents;
      if (target && !rows.some(item => item.id === target.id)) {
        // La receta puede ser antigua aunque se haya emitido recientemente; consulta por ID exacto.
        const exact = await fetch(`/api/documentos?patientId=${patientId}&id=${target.id}`, { cache: "no-store", signal: controller.signal });
        const detail = await exact.json() as { documents?: SavedDocument[] };
        if (!exact.ok || !detail.documents) throw new Error("No se pudo abrir el documento seleccionado.");
        const found = detail.documents.find(item => item.id === target.id && item.patientId === patientId);
        if (found) rows = [found, ...rows];
      }
      if (controller.signal.aborted) return;
      setDocumentsState({ patientId, documents: rows, error: "" });
      if (target && recentTargetRef.current === target) {
        recentTargetRef.current = null;
        const selected = rows.find(item => item.id === target.id && item.patientId === patientId && item.status === "emitido");
        if (!selected) { setError("Ese documento ya no está emitido o no está disponible. Revisa el historial de la ficha."); return; }
        setActiveDocumentId(selected.id);
        window.setTimeout(() => { if (!controller.signal.aborted) previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, 150);
      }
    }).catch(reason => { if (!controller.signal.aborted) setDocumentsState({ patientId, documents: [], error: reason instanceof Error ? reason.message : "No se pudieron cargar los documentos." }); });
    return () => controller.abort();
  }, [patientId]);


  const openRecentDocument = (doc: RecentDocument) => {
    if (!patients.some(item => item.id === doc.patientId)) { setRecentError("La ficha no está disponible en la lista actual. Actualiza la página e inténtalo de nuevo."); return; }
    // Un presupuesto se abre en la pestaña Presupuestos de su ficha.
    if (doc.source === "presupuesto") { onOpenBudgets(doc.patientId); return; }
    recentTargetRef.current = { patientId: doc.patientId, id: doc.id };
    setPatientId(doc.patientId); setQuery(""); setActiveDocumentId(null); setContent(blankContent()); setComposing(false); setReplacingId(null); setEditingDraftId(null); setError(""); setNotice("");
  };

  const patchDocument = (updated: SavedDocument, previousId?: number | null) => setDocumentsState(previous => ({ ...previous, documents: previous.documents.map(item => item.id === updated.id ? { ...item, ...updated, documentMark: item.documentMark } : item.id === previousId ? { ...item, status: "reemplazado", revokedReason: "reemplazado", revokedAt: updated.issuedAt ?? "" } : item) }));
  const patchSignature = (documentId: number, signature: SignatureView | null) => setDocumentsState(previous => ({ ...previous, documents: previous.documents.map(item => item.id === documentId ? { ...item, signature } : item) }));
  // Mientras el paciente firma desde su teléfono, se vuelve a leer la ficha para ver la firma apenas llega.
  const refreshDocuments = useCallback(() => {
    if (!patientId) return;
    void fetch(`/api/documentos?patientId=${patientId}`, { cache: "no-store" }).then(async response => {
      const data = await response.json() as { documents?: SavedDocument[] };
      if (response.ok && data.documents) setDocumentsState({ patientId, documents: data.documents, error: "" });
    }).catch(() => undefined);
  }, [patientId]);
  // Niza preparó, emitió o envió un documento de este paciente sin pantalla: la lista abierta se actualiza sola.
  useEffect(() => {
    const listen = (event: Event) => { if ((event as CustomEvent<{ patientId?: number }>).detail?.patientId === patientId) refreshDocuments(); };
    window.addEventListener(DIRECT_DOCUMENT_EVENT, listen);
    return () => window.removeEventListener(DIRECT_DOCUMENT_EVENT, listen);
  }, [patientId, refreshDocuments]);
  const act = async (path: string, doc: SavedDocument, done: string) => {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id }) });
      const data = await response.json() as { document?: SavedDocument; replacedId?: number | null; error?: string };
      if (!response.ok || !data.document) throw new Error(data.error || "No se pudo completar la acción.");
      patchDocument(data.document, data.replacedId); setNotice(done); return true;
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo completar la acción."); return false; }
    finally { setBusy(false); }
  };
  /** WhatsApp: abre el menú de compartir del teléfono con el PDF adjunto (elige el chat del paciente); si no se puede adjuntar, descarga el PDF y abre el chat con el mensaje. */
  const shareDocumentPdf = async (doc: SavedDocument) => {
    if (!patient || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/documentos/pdf?id=${doc.id}`, { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json().catch(() => null) as { error?: string } | null)?.error || "No se pudo generar el PDF.");
      const blob = await response.blob();
      const noun = SHARE_NOUN[doc.kind];
      const file = new File([blob], `${doc.kind.replace(/_/g, "-")}-${String(doc.id).padStart(5, "0")}.pdf`, { type: "application/pdf" });
      const message = `Hola ${patient.name.trim().split(/\s+/)[0] ?? ""}, te enviamos${clinic?.clinicName ? ` desde ${clinic.clinicName}` : ""} tu ${noun} en PDF.`;
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], text: message }); setNotice(`Elige WhatsApp y luego el chat de ${patient.name}.`); }
        catch (shareError) { if ((shareError as Error)?.name !== "AbortError") throw shareError; }
      } else {
        const url = URL.createObjectURL(blob);
        const link = window.document.createElement("a"); link.href = url; link.download = file.name; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
        window.open(`https://wa.me/?text=${encodeURIComponent(`${message} Te lo adjunto en este chat.`)}`, "_blank", "noopener");
        setNotice(`El PDF se descargó. En WhatsApp elige el chat de ${patient.name} y adjunta el archivo.`);
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "No se pudo preparar el PDF."); }
    finally { setBusy(false); }
  };
  /** Correo: el servidor arma el PDF y lo envía desde el correo conectado del profesional, previa confirmación. */
  const emailDocumentPdf = async (doc: SavedDocument, confirmed = false, expectedTo?: string, fetch:typeof globalThis.fetch=globalThis.fetch): Promise<{ sent: boolean; to?: string; message: string }> => {
    if (busy) return { sent: false, message: "La pantalla está ocupada; intenta de nuevo en un momento." };
    setBusy(true); setError(""); setNotice("");
    try {
      const preview = await fetch(`/api/documentos/enviar?id=${doc.id}`, { cache: "no-store" });
      const previewData = await preview.json().catch(() => null) as { preview?: { patientName: string; to: string; from: string }; error?: string } | null;
      if (!preview.ok || !previewData?.preview) throw new Error(previewData?.error || "No se pudo preparar el correo.");
      if (expectedTo !== undefined && previewData.preview.to !== expectedTo) throw new Error("El correo del paciente cambió durante el envío. No se envió; revisa el destinatario.");
      // Por voz (Niza) el «sí» ya fue hablado: no aparece ninguna ventana que obligue a tocar la pantalla.
      if (!confirmed && !window.confirm(`¿Enviar ${doc.title}, folio ${documentFolio(doc.id)}, a ${previewData.preview.patientName} (${previewData.preview.to}) desde ${previewData.preview.from}?`)) return { sent: false, message: "Envío cancelado." };
      const response = await fetch("/api/documentos/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id, expectedTo: previewData.preview.to }) });
      const data = await response.json().catch(() => null) as { to?: string; error?: string } | null;
      if (!response.ok) throw new Error(data?.error || "No se pudo enviar el correo.");
      const to = data?.to ?? previewData.preview.to;
      setNotice(`Folio ${documentFolio(doc.id)}: PDF enviado a ${to}.`);
      return { sent: true, to, message: `Folio ${documentFolio(doc.id)}: PDF enviado a ${to}.` };
    } catch (failure) { const message = failure instanceof Error ? failure.message : "No se pudo enviar el correo."; setError(message); return { sent: false, message }; }
    finally { setBusy(false); }
  };
  const issue = (doc: SavedDocument) => { if (window.confirm("¿Desea emitir este documento? Quedará bloqueado y con un QR de verificación. Para cambiarlo deberá crear una versión nueva.")) void act("/api/documentos/emitir", doc, "Documento emitido con QR de verificación. Ya puedes imprimirlo."); };
  const canIssueReceta = registration?.status === "aprobado";
  // Receta: borrador solo si el profesional está habilitado; emitida solo si trae el QR de habilitación (obligatorio).
  const printBlocked = (doc: SavedDocument) => requiresHabilitacionQr(doc.kind) && (doc.status === "borrador" ? !canIssueReceta : !doc.registration?.qrUrl);
  // Imprimir y «Generar certificado en PDF» usan el mismo diálogo de impresión del dispositivo (allí se elige «Guardar como PDF»).
  // Un borrador se emite primero (con confirmación) para que el documento impreso lleve su QR de verificación.
  const printDocument = async (doc: SavedDocument) => {
    if (printBlocked(doc)) { setError(`${habilitacionNoun(doc.kind).esta} no se puede imprimir sin el QR de habilitación de la Superintendencia de Salud.`); return; }
    if (doc.status === "emitido") { printNode(document.getElementById("documentation-print")); return; }
    if (doc.status !== "borrador" || busy) return;
    if (!window.confirm("Para imprimir o guardar en PDF el documento se emite primero: quedará bloqueado y con un QR de verificación. ¿Desea continuar?")) return;
    if (await act("/api/documentos/emitir", doc, "Documento emitido con QR de verificación.")) window.setTimeout(() => printNode(document.getElementById("documentation-print")), 400);
  };
  const removeDraft = async (doc: SavedDocument) => {
    if (busy || doc.status !== "borrador") return;
    if (!window.confirm("¿Desea borrar este borrador? Se eliminará definitivamente. Los documentos emitidos no se borran, solo se anulan.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/documentos/borrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id }) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo borrar el borrador.");
      setDocumentsState(previous => ({ ...previous, documents: previous.documents.filter(item => item.id !== doc.id) }));
      setActiveDocumentId(null); setNotice("Borrador borrado.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo borrar el borrador."); }
    finally { setBusy(false); }
  };
  const annul = (doc: SavedDocument) => { if (window.confirm("¿Desea anular este documento? Nunca se borra, pero la verificación por QR lo mostrará como anulado y no podrá deshacerse.")) void act("/api/documentos/anular", doc, "Documento anulado. La verificación por QR lo muestra como anulado."); };

  const contentHas = (k: ClinicalDocumentKind, c: ClinicalDocumentContent) => fields[k].some(field => c[field.key]?.trim()) || (k === "receta" && parseMedications(c.medicamentos).length > 0);
  const hasContent = contentHas(kind, content);
  const savingRef = useRef(false);
  const writeRef=useRef<DraftWrite>({});
  useEffect(()=>{writeRef.current={};},[patientId,composing,editingDraftId,replacingId,kind]);
  /** Guarda el borrador y abre su vista de impresión. Niza pasa el contenido y el tipo que acaba de escribir (el estado aún no se dibuja). */
  const saveDraft = async (voice?: { kind: ClinicalDocumentKind; content: ClinicalDocumentContent }, fetch:typeof globalThis.fetch=globalThis.fetch): Promise<{ document?: SavedDocument; error?: string; reason?:string }> => {
    const docKind = voice?.kind ?? kind, docContent = voice?.content ?? content;
    if (!patient || !contentHas(docKind, docContent) || savingRef.current) return { error: !patient ? "No hay paciente elegido." : savingRef.current ? "Ya se está guardando." : "El documento está vacío." };
    savingRef.current = true;
    setSaving(true); setError(""); setNotice("");
    try {
      const lock=writeRef.current;
      const data=await writeDraftOnce<SavedDocument>(lock,fetch,{patientId:patient.id,kind:docKind,content:docContent,
        replacesId: replacingId, ...(editingDraftId ? { draftId: editingDraftId } : {})});
      if(lock!==writeRef.current)return {reason:"doc_unknown",error:"Cambió el formulario. Verifica la ficha original antes de continuar."};
      if(!data.document){setError(data.error??"No se pudo guardar.");return data;}
      const saved=data.document;
      const wasEditing = editingDraftId !== null;
      setDocumentsState(previous => {
        const others = previous.patientId === patient.id ? previous.documents : [];
        return { patientId: patient.id, documents: wasEditing ? others.map(item => item.id === saved.id ? saved : item) : [saved, ...others], error: "" };
      });
      setActiveDocumentId(saved.id);
      setContent(blankContent()); setReplacingId(null); setEditingDraftId(null); setComposing(false);
      window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
      setNotice(wasEditing ? "Borrador actualizado. Revísalo; puedes emitirlo con QR, guardarlo en PDF o imprimirlo." : "Borrador guardado. Revísalo; puedes emitirlo con QR, guardarlo en PDF o imprimirlo.");
      return { document: saved };
    } catch (reason) { const message = reason instanceof Error ? reason.message : "No se pudo guardar el borrador."; setError(message); return { error: message }; }
    finally { savingRef.current = false; setSaving(false); }
  };

  // Niza (voz, con guantes): abre la receta o el certificado de esta ficha, escribe lo dictado, dice qué falta y guarda.
  const contentRef = useRef(content);
  const kindRef = useRef(kind);
  const composingRef = useRef(composing);
  const voiceRef = useRef({ skipped: [] as string[], revision: 0, key: "" });
  const runVoiceRef = useRef<LiveDocumentHandler["run"]>(async () => ({}));
  const runVoice: LiveDocumentHandler["run"] = async (args,fetch=globalThis.fetch) => {
    if (!patient) return { done: false, message: "Abre primero la ficha del paciente (find_patient y open_patient_record)." };
    if(args.patientId!==undefined&&args.patientId!==patient.id)return {done:false,blocked:true,reason:"patient_mismatch",message:"Verifica la ficha del documento."};
    if (!isLiveDocumentKind(args.kind)) return { done: false, message: "Indica el tipo de documento: receta, receta magistral, orden, certificado o consentimiento." };
    const docKind = args.kind;
    const templateProblem = consentTemplateProblem(args);
    if (templateProblem) return { done: false, message: templateProblem };
    if(newDocumentConflict(args))return {done:false,message:"Abrir un documento nuevo no autoriza consultar folios, guardar, emitir ni enviar."};
    const voice = voiceRef.current;
    if (args.save === true && (args.emit === true || args.email === true || args.print === true || args.downloadPdf === true || args.list === true)) return {saved:false,emitted:false,emailed:false,message:"Guarda primero el borrador; emisión, impresión y envío requieren una operación separada."};
    // Consultar documentos guardados de esta ficha; no confiar en una selección antigua de pantalla.
    if (args.list === true || args.emit === true || args.print === true || args.downloadPdf === true || args.email === true) {
      const params = new URLSearchParams({ patientId: String(patient.id), kind: docKind });
      if (args.list !== true && args.documentId !== undefined) params.set("id", String(args.documentId));
      let known: SavedDocument[];
      try {
        const response = await fetch(`/api/documentos?${params}`, { cache: "no-store" });
        const data = await response.json() as { documents?: SavedDocument[]; error?: string };
        if (!response.ok || !data.documents) throw new Error(data.error || "No se pudieron consultar los documentos.");
        known = data.documents;
      } catch (failure) { return { done: false, message: failure instanceof Error ? failure.message : "No se pudieron consultar los documentos." }; }
      const selection = selectDocumentByFolio(known, patient.id, docKind, args.list === true ? undefined : args.documentId);
      const candidates = selection.candidates.map(describeDocumentFolio);
      if (args.list === true) return { done: true, patient: patient.name, email: patient.email, candidates, message: candidates.length ? "Lee los folios, fechas y resúmenes; pregunta cuál quiere. No se ha emitido ni enviado nada." : "No hay documentos vigentes de este tipo en esta ficha." };
      const saved = selection.selected;
      if (!saved) return { done: false, emitted: false, emailed: false, candidates, message: selection.specified ? "Ese folio no está disponible para este paciente y tipo, o está anulado o reemplazado. Consulta list=true; no se envió nada." : candidates.length > 1 ? "Hay varios documentos. Lee los folios, fechas y resúmenes; pregunta cuál quiere y confirma el envío de ese folio antes de repetir con documentId. No se envió nada." : "No hay un documento disponible de este tipo. No se envió nada." };
      const preparation=await prepareLiveDocumentDelivery(args,saved,patient,fetch);
      if(!preparation.ok)return preparation.result;
      const {confirmedTo}=preparation;
      // Un folio antiguo puede no estar en la lista inicial: incorporar la lectura fresca antes de abrir o imprimir.
      setDocumentsState(previous => ({ patientId: patient.id, error: "", documents: [saved, ...(previous.patientId === patient.id ? previous.documents.filter(item => item.id !== saved.id) : [])].sort((a, b) => b.id - a.id) }));
      let doc = saved;
      if (doc.status === "borrador") {
        if (requiresHabilitacionQr(doc.kind) && !canIssueReceta) return { done: false, emitted: false, message: `${habilitacionNoun(doc.kind).esta} no se puede emitir sin el QR de habilitación de la Superintendencia de Salud. Pide al profesional subir su certificado en «Habilitación para emitir recetas»; el borrador sigue guardado.` };
        // Enviar implica emitir: el «sí» a «¿Emito y envío…?» ya cubre las dos cosas; no se vuelve a preguntar.
        if (args.emit !== true && args.email !== true && args.print !== true && args.downloadPdf !== true) return { done: false, emitted: false, message: "Para imprimir o enviar, el borrador se emite primero (queda bloqueado y con QR). Pregunta «¿lo emito con QR y lo imprimo?»; con su sí repite con emit=true y print=true." };
        try {
          const response = await fetch("/api/documentos/emitir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id }) });
          const data = await response.json() as { document?: SavedDocument; replacedId?: number | null; error?: string };
          if (!response.ok || !data.document || data.document.id !== doc.id || data.document.status !== "emitido" || !data.document.verifyToken) throw new Error(data.error || "No se pudo confirmar la emisión del documento.");
          doc = data.document;
          if (args.email === true && briefPrescription(doc.kind) && (doc.patientId !== saved.patientId || doc.kind !== saved.kind || doc.content !== saved.content)) return { done:false, emitted:true, emailed:false, documentId:doc.id, message:"La receta cambió durante la emisión. No se envió; revisa el documento." };
          patchDocument(doc, data.replacedId); setActiveDocumentId(doc.id); setNotice("Documento emitido con QR de verificación.");
        } catch (failure) { const message = failure instanceof Error ? failure.message : "No se pudo emitir el documento."; setError(message); return { done: false, emitted: false, message }; }
      }
      if (args.email === true) {
        if (!patient.email) return { done: false, emitted: doc.status === "emitido", emailed: false, documentId: doc.id, message: "El paciente no tiene correo registrado. Pregunta si se lo agregas (update_patient_contact) o si prefieres imprimirlo." };
        if (printBlocked(doc)) return { done: false, emitted: true, emailed: false, documentId: doc.id, message: `${habilitacionNoun(doc.kind).esta} no se puede enviar sin el QR de habilitación de la Superintendencia de Salud.` };
        if (consentDeliveryMode(doc) === "signature") {
          const result = await requestConsentSignature(doc.id, confirmedTo, fetch);
          if (result.sent && result.signature) {
            patchSignature(doc.id, result.signature); setActiveDocumentId(doc.id); setNotice(result.message);
          } else { setError(result.message); refreshDocuments(); }
          return { done: result.sent, emitted: true, emailed: result.sent, signatureRequested: result.sent, signed: false, documentId: doc.id, folio: documentFolio(doc.id), message: result.message };
        }
        const sent = await emailDocumentPdf(doc, true, confirmedTo, fetch);
        return { done: sent.sent, emitted: true, emailed: sent.sent, documentId: doc.id, folio: documentFolio(doc.id), message: sent.sent && briefPrescription(doc.kind) ? "Receta enviada." : sent.sent ? "Documento enviado por correo." : sent.message };
      }
      if (args.downloadPdf === true) {
        if (printBlocked(doc)) return {done:false,emitted:true,downloadRequested:false,message:"Falta el QR de habilitación del documento."};
        try { await downloadClinicalPdf(doc.id,doc.kind,fetch); return {done:true,emitted:true,downloadRequested:true,documentId:doc.id,message:"PDF generado. Se solicitó la descarga en este dispositivo; revisa Descargas."}; }
        catch(failure){return {done:false,emitted:true,downloadRequested:false,documentId:doc.id,message:failure instanceof Error?failure.message:"No se pudo descargar el PDF."};}
      }
      if (args.print !== true) return { done: true, emitted: true, documentId: doc.id, message: "Documento emitido con QR de verificación. Si lo pide, imprímelo con print=true o envíalo por correo con email=true." };
      if (printBlocked(doc)) return { done: false, emitted: true, printed: false, documentId: doc.id, message: `${habilitacionNoun(doc.kind).esta} no se puede imprimir sin el QR de habilitación de la Superintendencia de Salud.` };
      setActiveDocumentId(doc.id);
      // Wait for the exact emitted document, never print an old folio or the whole application.
      let node: HTMLElement | null = null;
      for(let attempt=0;attempt<40;attempt++){
        const current=document.getElementById("documentation-print");
        if(current?.dataset.documentId===String(doc.id)&&current.dataset.patientId===String(patient.id)){node=current;break;}
        await new Promise(resolve=>window.setTimeout(resolve,100));
      }
      if(!node)return {done:false,emitted:true,printed:false,documentId:doc.id,message:"No se pudo comprobar la vista del documento. No se solicitó impresión; puedes descargar el PDF."};
      try{
        printNode(node);
        return {done:true,emitted:true,printRequested:true,documentId:doc.id,message:"Impresión solicitada. Selecciona la impresora local o Guardar como PDF en el diálogo del dispositivo; no puedo verificar la salida de papel."};
      }catch(failure){return {done:false,emitted:true,printed:false,documentId:doc.id,message:failure instanceof Error?failure.message:"No se pudo abrir la impresión. Descarga el PDF."};}
    }
    let base = contentRef.current;
    if(args.newDraft===true && (savingRef.current || composingRef.current && (editingDraftId!==null || replacingId!==null || contentHas(kindRef.current,contentRef.current))))return {done:false,blocked:true,message:"Hay un documento en edición. Guarda o cierra el borrador antes de abrir otro."};
    if(savingRef.current)return {done:false,blocked:true,reason:"doc_busy",message:"Ya se está guardando el documento."};
    if(composingRef.current&&kindRef.current!==docKind&&(editingDraftId!==null||replacingId!==null||contentHas(kindRef.current,contentRef.current)))
      return {done:false,blocked:true,reason:"doc_conflict",message:"Hay otro borrador en curso. Guárdalo o ciérralo antes de cambiar de tipo."};
    const opening = args.newDraft===true || !composingRef.current || kindRef.current !== docKind;
    if (opening && args.save === true) return {saved:false,blocked:true,reason:"doc_missing",message:"No hay un borrador abierto de ese tipo. Lee el contenido antes de confirmar."};
    if (opening) {
      base = blankContent(); voice.skipped = []; voice.key = "";
    }
    const change = applyLiveDocument(docKind, base, args, voice.skipped);
    const key = JSON.stringify([patient.id, docKind, change.content, change.skipped]);
    // Una petición de guardado obsoleta no debe editar ni abrir un borrador.
    if (args.save === true && (Number(args.expectedRevision) !== voice.revision || key !== voice.key)) {
      return {saved:false,reason:"revision",revision:voice.revision,summary:liveDocumentSummary(docKind,base,patient.name),message:briefPrescription(docKind) ? "La receta cambió. Verifica que esté completa antes de continuar." : "El documento cambió desde la última lectura. Consulta el borrador y vuelve a confirmar."};
    }
    voice.skipped = change.skipped;
    contentRef.current = change.content; kindRef.current = docKind; composingRef.current = true;
    // El puente de voz es externo a React. Antes de responder, sincroniza el formulario
    // para que una llamada inmediata no lea el render anterior desde el efecto.
    flushSync(() => {
      if (opening) { setKind(docKind); setComposing(true); setReplacingId(null); setEditingDraftId(null); setActiveDocumentId(null); setError(""); setNotice(""); }
      setContent(change.content);
    });
    if (opening) window.setTimeout(() => scrollBelowHeader(composeRef.current), 120);
    if (key !== voice.key) { voice.key = key; voice.revision += 1; }
    const next = liveDocumentNext(docKind, change.content, change.skipped);
    const ready = liveDocumentReady(docKind, change.content, change.skipped);
    const summary = liveDocumentSummary(docKind, change.content, patient.name);
    const info = { kind: docKind, patient: patient.name, opened: opening, written: change.written, patientAlerts: visibleMedicalAlerts(), revision: voice.revision, ready, summary, canSaveDraft: contentHas(docKind, change.content) };
    if (change.problems.length) return { ...info, saved: false, problems: change.problems, nextQuestion: change.problems[0], message: "Pregunta: " + change.problems[0] };
    if (args.save === true) {
      if (!ready && args.allowIncompleteDraft !== true) return { ...info, saved: false, reason:"doc_incomplete", nextQuestion: next?.question, message: "Falta completar: " + (next?.question ?? "el documento") + ". Si el profesional prefiere guardar el borrador para editar después, confirma que está pendiente y usa allowIncompleteDraft=true." };
      if (Number(args.expectedRevision) !== voice.revision) return { ...info, saved: false, summary, message: briefPrescription(docKind) ? "La receta cambió. Verifica los campos y confirma de nuevo." : "El documento cambió desde la última lectura. Lee este summary completo y pregunta de nuevo antes de guardar." };
      if (!ready && !info.canSaveDraft) return { ...info, saved: false, reason:"doc_empty", message: "El documento está vacío; dicta al menos un dato." };
      const result = await saveDraft({ kind: docKind, content: change.content }, fetch);
      if (!result.document) return { ...info, saved: false, reason:result.reason, uncertain:result.reason==="doc_unknown", message: result.error ?? "No se pudo guardar." };
      voice.key = ""; voice.skipped = []; voice.revision += 1;
      contentRef.current = blankContent(); composingRef.current = false;
      if (!ready) return { ...info, saved: true, incompleteDraft: true, contentSent: change.content, documentId: result.document.id, folio: documentFolio(result.document.id), message: "Borrador pendiente guardado. Puedes completarlo y editarlo después. No se emitió ni se envió." };
      return { ...info, saved: true, contentSent: change.content, message: briefPrescription(docKind) ? "Receta completa guardada. Si ya pidió enviarla, solicita email=true con el documentId devuelto sin repetir la prescripción." : `${CLINICAL_DOCUMENT_LABEL[docKind]}: borrador guardado y abierto en la vista de impresión. Si solicita emitir o enviar, usa el documentId devuelto con emit=true y email=true o print=true según su pedido. La herramienta pedirá la confirmación necesaria.`, documentId: result.document.id, folio: documentFolio(result.document.id) };
    }
    return next
      ? { ...info, nextQuestion: next.question, field: next.field, ...(next.medication ? { medication: next.medication } : {}), message: "Escrito en pantalla. Pregunta solo: " + next.question }
      : { ...info, summary, message: liveDocumentSavePrompt(docKind, ready) + " Si autoriza guardar, llama save=true con expectedRevision " + voice.revision + "." + (briefPrescription(docKind) ? " Si ya pidió enviar, guarda sin otra pregunta y solicita email=true con el documentId devuelto. No recites el resumen." : "") };
  };
  useEffect(() => {
    if(!composing){voiceRef.current.key="";voiceRef.current.skipped=[];}
  },[composing]);
  // Identidad opaca del contenido, incluso antes de la primera lectura de voz.
  const editorVersion=useRef({});
  useLayoutEffect(()=>{editorVersion.current={};},[content,patientId,kind,composing,editingDraftId,replacingId]);
  useLayoutEffect(() => { contentRef.current = content; kindRef.current = kind; composingRef.current = composing; runVoiceRef.current = runVoice; });
  useEffect(() => {
    if (!patient) return;
    const handler: LiveDocumentHandler = { patientId: patient.id, draft:()=>{
      if(!composingRef.current)return;
      const voice=voiceRef.current;
      return {version:editorVersion.current,kind:kindRef.current,revision:voice.revision,current:voice.key===JSON.stringify([patient.id,kindRef.current,contentRef.current,voice.skipped])};
    }, run: (args,request) => runVoiceRef.current(args,request) };
    setLiveDocumentHandler(handler);
    return () => clearLiveDocumentHandler(handler);
  }, [patient?.id]);

  const activeContent = useMemo(() => {
    if (!activeDocument) return null;
    try { return JSON.parse(activeDocument.content) as ClinicalDocumentContent; } catch { return {}; }
  }, [activeDocument]);
  const prescriptionLines = useMemo(() => splitPrescriptionLines(activeContent?.prescripcion ?? ""), [activeContent]);
  const patientAge = patient ? ageFromBirthDate(patient.birthDate) : null;

  return <div className="space-y-6" data-testid="documentation-panel">
    {!embedded && <section className="surface">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-[#37353e]">Documentos del paciente</h2><p className="mt-1 max-w-3xl text-sm text-[#646072]">Prepara recetas, certificados y consentimientos editables. Se guardan como borradores en la ficha elegida; puedes revisarlos e imprimirlos.</p></div>
        {patient && <button type="button" onClick={() => onOpenBudgets(patient.id)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#bbb6c9] px-3 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef]"><FileText className="size-4"/>Presupuestos ({budgetCounts[patient.id] ?? 0})</button>}
      </div>
      <div className="mt-5 max-w-xl text-sm font-semibold text-[#37353e]">
        <label htmlFor="documentation-patient-search">Buscar paciente por nombre o RUT</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 mt-0.5 size-4 -translate-y-1/2 text-[#6e6b7b]"/>
          <input id="documentation-patient-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Ej.: Ana Pérez o 12.345.678-5" autoComplete="off" className={inputClass + " pl-9"} data-testid="documentation-patient-search"/>
        </div>
        {patient && !query.trim() && <p className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-[#f9f4ef] px-3 py-2 font-normal text-[#594775]"><span>Paciente: <strong className="font-semibold">{patient.name}</strong>{patient.rut ? ` · ${patient.rut}` : ""}</span><button type="button" onClick={() => { recentTargetRef.current = null; setPatientId(0); setActiveDocumentId(null); setContent(blankContent()); setComposing(false); setNotice(""); }} className="font-semibold underline">Cambiar</button></p>}
        {query.trim() && <ul className="mt-2 max-h-72 divide-y divide-[#f6ede6] overflow-auto rounded-lg border border-[#efe9e3] bg-white font-normal" role="listbox" aria-label="Resultados">
          {searchResults.map(item => <li key={item.id}><button type="button" role="option" aria-selected={item.id === patientId} onClick={() => { recentTargetRef.current = null; setPatientId(item.id); setQuery(""); setActiveDocumentId(null); setContent(blankContent()); setComposing(false); setNotice(""); }} className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left hover:bg-[#fbf8f5]"><span className="font-semibold text-[#37353e]">{item.name}</span><span className="text-xs text-[#6e6b7b]">{item.rut || "Sin RUT"}</span></button></li>)}
          {!searchResults.length && <li className="px-3 py-3 text-[#6e6b7b]">Sin resultados para esa búsqueda.</li>}
        </ul>}
      </div>
      {!patients.length && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Registra o importa un paciente para crear documentos en su ficha.</p>}
      {!!patients.length && !patient && !query.trim() && <p className="mt-3 text-sm text-[#646072]">Escribe el nombre o el RUT para abrir los documentos del paciente.</p>}
    </section>}

    {!embedded && !patient && <section className="surface" aria-label="Últimos documentos emitidos" data-testid="documentation-recent">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2"><ScrollText className="size-5 shrink-0 text-[#594775]"/><h2 className="text-lg font-semibold text-[#37353e]">Últimos documentos emitidos</h2></div>
        <button type="button" onClick={() => { resetRecent(); setRecentReload(value => value + 1); }} className="min-h-10 px-2 text-sm font-semibold text-[#594775] underline">Actualizar</button>
      </div>
      <p className="mt-1 text-sm text-[#646072]">Recetas, certificados, presupuestos y demás documentos de todos tus pacientes, del más nuevo al más antiguo. Toca uno para abrirlo.</p>
      {recentCounts && <p className="mt-2 text-xs font-semibold text-[#594775]" data-testid="documentation-recent-summary">{recentSummaryText(recentCounts.counts, recentCounts.days)}</p>}
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por tipo">
        {RECENT_DOCUMENT_FILTERS.map(item => <button key={item.value} type="button" aria-pressed={recentFilter === item.value} data-testid={`documentation-recent-filter-${item.value}`} onClick={() => chooseRecentFilter(item.value)} className={`min-h-10 rounded-full border px-3 text-sm font-semibold ${recentFilter === item.value ? "border-[#594775] bg-[#594775] text-white" : "border-[#dfd8d2] bg-white text-[#594775] hover:bg-[#f9f4ef]"}`}>{item.label}</button>)}
      </div>
      {recentError ? <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{recentError}</p> : recentDocuments === null ? <p role="status" className="mt-3 text-sm text-[#646072]">Cargando documentos recientes…</p> : recentDocuments.length === 0 ? <p className="mt-3 rounded-lg bg-[#fbf8f5] p-3 text-sm text-[#646072]">{recentFilter === "todos" ? "Todavía no hay documentos emitidos." : "No hay documentos emitidos de este tipo."}</p> : <div className="mt-2">
        {groupRecentByDay(recentDocuments).map(group => <Fragment key={group.label}>
          <h3 className="mt-3 border-b border-[#efe9e3] pb-1 text-xs font-bold uppercase tracking-wide text-[#736289]">{group.label}</h3>
          <ul className="divide-y divide-[#efe9e3]">
            {group.items.map(doc => { const KindIcon = RECENT_KIND_ICON[doc.kind] ?? FileText; const time = recentShownTime(doc); const isBudget = doc.source === "presupuesto"; return <li key={recentEntryKey(doc)}><button type="button" data-testid="documentation-recent-open" onClick={() => openRecentDocument(doc)} className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-[#fbf8f5]">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f3eef8] text-[#594775]"><KindIcon className="size-5" aria-hidden="true"/></span>
              <span className="min-w-0 flex-1 break-words"><strong className="block text-sm text-[#37353e]">{doc.patientName}</strong><span className="block text-sm text-[#594775]">{doc.title} · {isBudget ? `Folio N° ${doc.id}` : `Folio ${documentFolio(doc.id)}`}</span><span className="block text-xs text-[#646072]">{[time, isBudget ? doc.budgetTitle : doc.createdByName].filter(Boolean).join(" · ") || formatDate(doc.issuedAt)}</span></span>
              <ChevronRight className="size-4 shrink-0 text-[#594775]" aria-hidden="true"/>
            </button></li>; })}
          </ul>
        </Fragment>)}
        {recentMoreError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{recentMoreError}</p>}
        {recentHasMore && <button type="button" onClick={loadMoreRecent} disabled={recentLoadingMore} data-testid="documentation-recent-more" className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#bbb6c9] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:opacity-60 sm:w-auto">{recentLoadingMore && <LoaderCircle className="size-4 animate-spin"/>}Ver más</button>}
      </div>}
    </section>}

    {patient && activeDocument && activeContent && <section className="surface" aria-label="Vista previa del documento" ref={previewRef}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden"><div><p className="text-xs font-semibold uppercase tracking-wide text-[#736289]">Vista previa · {(STATUS_LABEL[activeDocument.status] ?? activeDocument.status).toLowerCase()}</p><h2 className="mt-1 text-lg font-semibold">{activeDocument.title} · Folio {documentFolio(activeDocument.id)}</h2></div><div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setKind(activeDocument.kind); setComposing(true); setContent({ ...blankContent(), ...activeContent }); setReplacingId(activeDocument.status === "emitido" ? activeDocument.id : null); setEditingDraftId(activeDocument.status === "borrador" ? activeDocument.id : null); setNotice(activeDocument.status === "emitido" ? "Se cargó el texto para crear una versión nueva. Al emitirla, la versión anterior quedará como reemplazada." : "Editando este borrador: al guardar se actualiza el mismo borrador, no se crea otro."); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#bbb6c9] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef]"><Pencil className="size-4"/>{isIssued(activeDocument) ? "Crear versión nueva" : "Editar borrador"}</button>
        {(activeDocument.status === "borrador" || activeDocument.status === "emitido") && <>
          {activeDocument.status === "borrador" && <button type="button" disabled={busy || (requiresHabilitacionQr(activeDocument.kind) && !canIssueReceta)} title={requiresHabilitacionQr(activeDocument.kind) && !canIssueReceta ? `Sube y espera la aprobación de tu certificado de inscripción para emitir ${habilitacionNoun(activeDocument.kind).emitir}` : undefined} onClick={() => issue(activeDocument)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#594775] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:opacity-50">{busy ? <LoaderCircle className="size-4 animate-spin"/> : <ShieldCheck className="size-4"/>}Emitir con QR</button>}
          <button type="button" data-testid="documentation-save-pdf" disabled={busy || printBlocked(activeDocument)} onClick={() => void printDocument(activeDocument)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50"><FileDown className="size-4"/>Generar certificado en PDF</button>
          <button type="button" data-testid="documentation-print-button" disabled={busy || printBlocked(activeDocument)} onClick={() => void printDocument(activeDocument)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50"><Printer className="size-4"/>Imprimir</button>
          {activeDocument.status === "emitido" && !printBlocked(activeDocument) && (() => {
            const doc = activeDocument;
            const buttonClass = "inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#bbb6c9] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:cursor-not-allowed disabled:opacity-50";
            const noun = SHARE_NOUN[doc.kind];
            return <>
              <button type="button" data-testid="documentation-send-whatsapp" disabled={busy} onClick={() => void shareDocumentPdf(doc)} className={buttonClass}><WhatsAppIcon/>Enviar PDF por WhatsApp</button>
              <button type="button" data-testid="documentation-send-email" disabled={busy || !patient.email} title={patient.email ? undefined : "Agrega un correo al paciente"} onClick={() => void emailDocumentPdf(doc)} className={buttonClass}><Mail className="size-5" aria-hidden="true"/>{doc.kind === "consentimiento" && doc.signature?.status !== "firmado" ? "Enviar PDF sin firma" : "Enviar PDF por correo"}</button>
              {!patient.email && <p className="basis-full text-xs text-[#646072]" data-testid="documentation-send-missing">{`Agrega el correo del paciente para enviar el ${noun} por correo.`}</p>}
            </>;
          })()}
          {activeDocument.status === "borrador" && <button type="button" data-testid="documentation-delete-draft" disabled={busy} onClick={() => void removeDraft(activeDocument)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-rose-300 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="size-4"/>Borrar</button>}
          {activeDocument.status === "emitido" && <button type="button" disabled={busy} onClick={() => annul(activeDocument)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-rose-300 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="size-4"/>Anular</button>}
        </>}
      </div></div>
      {(error || notice) && <p role={error ? "alert" : "status"} className={`mb-4 rounded-lg p-3 text-sm print:hidden ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-900"}`}>{error || notice}</p>}
      {activeDocument.status === "borrador" && <p className="mb-4 rounded-lg bg-[#f9f4ef] p-3 text-sm text-[#594775] print:hidden">Este documento es un borrador. Al imprimir o guardar en PDF se emite primero con su código de verificación QR (o pulsa «Emitir con QR»).{requiresHabilitacionQr(activeDocument.kind) && !canIssueReceta && ` Para emitir ${habilitacionNoun(activeDocument.kind).emitir} primero debes subir tu certificado de inscripción (tarjeta «Habilitación para emitir recetas») y esperar su aprobación.`}</p>}
      {activeDocument.kind === "consentimiento" && patient && (activeDocument.status === "borrador" || activeDocument.status === "emitido" || activeDocument.signature) && <div className="mb-4 print:hidden">
        <ConsentSigningCard key={activeDocument.id} documentId={activeDocument.id} issued={activeDocument.status === "emitido" || Boolean(activeDocument.signature?.status === "firmado")} signature={activeDocument.signature} patient={{ name: patient.name, phone: patient.phone, email: patient.email }}
          onChange={next => patchSignature(activeDocument.id, next)} onRefresh={refreshDocuments}/>
      </div>}
      {(() => {
        const doc = activeDocument;
        const prescription = isPrescriptionKind(doc.kind);
        // Emitido: solo la habilitación que trae el documento. Borrador: vista previa con la propia, si está habilitado.
        const reg: PublicRegistration | null = doc.registration ?? (doc.status === "borrador" && registration?.status === "aprobado" ? registration : null);
        // La receta lleva SIEMPRE el QR de habilitación de la Superintendencia: sin él no se imprime (no hay opción para ocultarlo).
        const missingQr = requiresHabilitacionQr(doc.kind) && !reg?.qrUrl;
        const doctorName = reg?.fullName ? `${doctorTitle(doc)} ${reg.fullName}` : authorName(doc) || "Profesional";
        const doctorRut = reg?.run ? formatChileanRut(reg.run) : "";
        const professionLine = reg ? `${reg.profession} (${registrationLine(reg)})` : "";
        const clinicAddress = [clinic?.address, clinic?.city].filter(Boolean).join(", ");
        const contact = [clinic?.phone, clinic?.email].filter(Boolean).join(" · ");
        const medications = doc.kind === "receta" ? parseMedications(activeContent.medicamentos) : [];
        const patientDocument = patient.rut ? (isValidChileanRut(patient.rut) ? formatChileanRut(patient.rut) : patient.rut) : "Sin registrar";
        const patientAddress = formatAddress(patient.address);
        const signature = <div className="flex w-[7cm] max-w-full flex-col items-center justify-end text-center [break-inside:avoid]" data-testid="signature-block">
          <div className="relative flex h-[2.8cm] w-[6.5cm] max-w-full items-end justify-center" data-testid="signature-box">{mergedPiece
            // Firma y timbre unidos en una sola pieza: se muestra ella sola, tal como se imprime.
            ? <div className="absolute z-10" data-testid="merged-mark" style={mergedPiece}><Image src={activeDocument!.stampLayout!.mergedMark!} alt="Firma y timbre del profesional" width={900} height={400} unoptimized className="h-full w-full object-contain"/></div>
            : <>{printableMark && <Image src={printableMark} alt="Firma o timbre del profesional" width={900} height={400} unoptimized className={isSignatureMoved(activeDocument?.stampLayout) ? "h-full w-full object-contain" : "h-full w-full object-contain object-bottom"} style={isSignatureMoved(activeDocument?.stampLayout) ? stampCssBox(activeDocument?.stampLayout, { width: 5, height: 2.5 }).signature : undefined}/>}{printableStamp && activeDocument?.stampLayout?.onSignature && <div className="absolute z-10" data-testid="stamp-on-signature" style={stampCssBox(activeDocument.stampLayout, { width: 5, height: 2.5 }).overSignature}><Image src={printableStamp} alt="Timbre del profesional" width={900} height={400} unoptimized className="h-full w-full object-contain"/></div>}</>}</div>
          <div className="mt-1 w-full border-t border-[#555] pt-1.5 text-[12px] leading-snug text-[#2b2735]" data-testid="signature-name"><p className="font-semibold">{doctorName}</p>{doctorRut && <p>RUT {doctorRut}</p>}{reg && <p>{professionLine}</p>}</div>
          {printableStamp && !mergedPiece && !activeDocument?.stampLayout?.onSignature && (isStampMoved(activeDocument?.stampLayout)
            // Movido: el timbre flota desde su lugar de siempre (no ocupa espacio bajo la firma) y se imprime donde el profesional lo dejó.
            ? <div className="relative h-0 w-full" data-testid="stamp-box" data-stamp-moved="true"><div className="absolute z-10" style={stampCssBox(activeDocument?.stampLayout, { width: 5, height: 2.5 }).float}><Image src={printableStamp} alt="Timbre del profesional" width={900} height={400} unoptimized className="h-full w-full object-contain object-top"/></div></div>
            : <div className="mt-1.5 flex max-w-full items-start justify-center" data-testid="stamp-box" style={stampCssBox(activeDocument?.stampLayout, { width: 5, height: 2.5 }).flow}><Image src={printableStamp} alt="Timbre del profesional" width={900} height={400} unoptimized className="h-full w-full object-contain object-top"/></div>)}
        </div>;
        const verificacion = doc.verifyToken && doc.contentHash && <div className="flex items-center gap-2 text-left [break-inside:avoid]" data-testid="verificacion-row">
          <div className="size-[1.6cm] shrink-0 bg-white [&_svg]:size-full" role="img" aria-label="Código QR de verificación del documento" dangerouslySetInnerHTML={{ __html: qrSvg(verificationUrl(window.location.origin, doc.verifyToken)) }}/>
          <div className="min-w-0 text-[9.5px] leading-snug text-[#595568]"><p className="font-semibold uppercase tracking-wider text-[#594775]">Verificación de documento</p><p>Escanee para confirmar que fue emitido desde Gestión Dental y está vigente. Código <span className="font-mono font-semibold">{shortCode(doc.contentHash)}</span> · {formatDate(doc.issuedAt || doc.createdAt)}.{!prescription && " No es firma electrónica avanzada."}</p></div>
        </div>;
        return <article id="documentation-print" className="mx-auto max-w-[800px] overflow-hidden rounded-xl border border-[#efe9e3] bg-white px-4 py-5 text-[#2b2735] shadow-sm sm:px-8 sm:py-7 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" data-kind={doc.kind} data-document-id={doc.id} data-patient-id={doc.patientId} data-print-sheet="">
          <header className="flex flex-col gap-3 border-b-2 border-[#594775] pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-5 print:flex-row print:items-start print:justify-between print:gap-5" data-testid="document-header">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                {clinic?.logo && <Image src={clinic.logo} alt="Logo de la clínica" width={200} height={200} unoptimized className="max-h-12 max-w-20 object-contain"/>}
                <p className="text-xl font-bold uppercase tracking-wide text-[#594775]" data-testid="document-clinic">{clinic?.clinicName || "Consulta odontológica"}</p>
              </div>
              <p className="mt-1.5 text-lg font-bold leading-tight" data-testid="document-doctor">{doctorName}</p>
              <div className="mt-0.5 text-[12px] leading-snug text-[#3f3b4e]" data-testid="document-doctor-details">
                {doctorRut && <p>RUT {doctorRut}</p>}
                {reg && <p>{professionLine}</p>}
                {!!reg?.specialties.length && <p>{reg.specialties.join(" · ")}</p>}
                {clinicAddress && <p>{clinicAddress}</p>}
                {contact && <p>{contact}</p>}
              </div>
            </div>
            {reg?.qrUrl && <div className="flex w-full max-w-[5cm] shrink-0 items-center gap-2 rounded-lg sm:w-[5cm] print:w-[5cm] border border-[#ddd5ce] p-1.5 [break-inside:avoid]" data-testid="habilitacion-row" title={qrCaption(reg.regSis)}>
              <div className="size-[1.1cm] shrink-0 bg-white [&_svg]:size-full" role="img" aria-label="Código QR de habilitación del profesional (Superintendencia de Salud)" data-testid="habilitacion-qr" dangerouslySetInnerHTML={{ __html: qrSvg(reg.qrUrl) }}/>
              <div className="min-w-0 text-[8.5px] leading-tight text-[#3f3b4e]"><p className="font-semibold text-[#2b2735]">Verifique la habilitación del profesional</p><p>Superintendencia de Salud</p><p className="mt-0.5 font-semibold text-[#2b2735]">REG-SIS N° {reg.regSis}</p>{reg.validationCode && <p className="mt-0.5">Código <span className="font-mono">{reg.validationCode}</span></p>}</div>
            </div>}
          </header>
          {missingQr ? <div className="mt-6 rounded-lg border-2 border-rose-300 bg-rose-50 p-5 text-center text-sm text-rose-900" data-testid={prescription ? "receta-sin-qr" : "consent-sin-qr"} role="alert"><p className="font-bold">{habilitacionNoun(doc.kind).esta} no se puede imprimir sin el QR de habilitación de la Superintendencia de Salud.</p><p className="mt-1">Sube tu certificado de inscripción (PDF) en «Habilitación para emitir recetas» y vuelve a abrir {prescription ? "la receta" : "el consentimiento"}.</p></div> : <>
          <div className="mt-3 grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-baseline sm:grid-cols-[6rem_minmax(0,1fr)_6rem] print:grid-cols-[6rem_minmax(0,1fr)_6rem]">
            <span/>
            <h2 className="text-center text-[15px] font-semibold uppercase tracking-[0.12em] text-[#594775] sm:tracking-[0.25em] print:tracking-[0.25em]" data-testid="document-title">{doc.title}</h2>
            <span className="text-right text-[11px] text-[#6e6b7b]">N° {documentFolio(doc.id)}</span>
          </div>
          {doc.status === "anulado" && <p className="mt-2 bg-rose-100 py-1.5 text-center text-sm font-bold uppercase tracking-widest text-rose-900">Documento anulado</p>}
          {doc.status === "reemplazado" && <p className="mt-2 bg-orange-100 py-1.5 text-center text-sm font-bold uppercase tracking-widest text-orange-900">Documento reemplazado por una versión nueva</p>}
          {doc.status === "borrador" && <p className="mt-2 bg-[#f9f4ef] py-1.5 text-center text-xs font-semibold uppercase tracking-widest text-[#646072]">Borrador · sin verificación</p>}
          <section className="mt-3 grid gap-x-6 border-b sm:grid-cols-[minmax(0,1fr)_auto] print:grid-cols-[minmax(0,1fr)_auto] border-[#ddd5ce] pb-3 text-[13px] leading-relaxed" data-testid="document-patient">
            <div className="min-w-0">
              <p><span className="font-semibold">Paciente:</span> {patient.name}</p>
              <p><span className="font-semibold">Nro. de documento:</span> {patientDocument}</p>
              <p><span className="font-semibold">Edad:</span> {patientAge === null ? "Sin registrar" : `${patientAge} años`}</p>
              {patientAddress && <p><span className="font-semibold">Dirección:</span> {patientAddress}</p>}
            </div>
            <p className="sm:text-right print:text-right"><span className="font-semibold">Fecha emisión:</span><br className="hidden sm:inline print:inline"/> {formatDate(doc.issuedAt || doc.createdAt)}</p>
          </section>
          {prescription ? <div className="mt-3 space-y-3 text-[13px] leading-relaxed">
            <section data-testid="prescription">
              <h3 className="font-serif text-2xl italic leading-none text-[#594775]">Rp.</h3>
              {medications.length + prescriptionLines.length ? <ol className="mt-2 space-y-2.5">
                {medications.map((item, index) => <li key={`m${index}`} className="[break-inside:avoid]" data-testid="medication">
                  <p className="text-[14px] font-bold">{index + 1}. {item.nombre}</p>
                  {medicationLine(item) && <p data-testid="medication-line">{medicationLine(item)}</p>}
                  {item.indicaciones && <p className="whitespace-pre-line">{item.indicaciones}</p>}
                  {item.cantidad && <p>Cantidad a dispensar: {item.cantidad}</p>}
                </li>)}
                {prescriptionLines.map((line, index) => <li key={`l${index}`} className="[break-inside:avoid]"><p className="text-[14px] font-bold">{medications.length + index + 1}. {line.name}</p>{line.detail && <p>{line.detail}</p>}</li>)}
              </ol> : <p className="mt-2 text-[#646072]">—</p>}
            </section>
            {activeContent.instrucciones?.trim() && <section><h3 className="font-semibold">Indicaciones al paciente</h3><p className="whitespace-pre-wrap">{activeContent.instrucciones.trim()}</p></section>}
          </div> : <div className="mt-3 space-y-3 print:space-y-2">{fields[doc.kind].filter(field => !(doc.kind === "certificado" && field.key === "vigencia" && !activeContent.vigencia?.trim())).map(field => <section key={field.key}><h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#736289]">{field.label}</h3><p className="mt-1 min-h-5 whitespace-pre-wrap text-sm leading-relaxed">{activeContent[field.key]?.trim() || "—"}</p></section>)}</div>}
          {doc.kind === "consentimiento" && <p className="mt-4 rounded-lg border border-[#e9e0d8] p-3 text-sm leading-relaxed print:p-2 print:text-xs">Borrador para revisión clínica. Este texto no sustituye la conversación con el paciente ni la verificación del contenido aplicable al procedimiento y sus circunstancias.</p>}
          {/* Firma, timbre y verificación: al imprimir quedan al pie de la hoja. */}
          <div data-print-foot="">{doc.kind === "consentimiento" ? <>
            <footer className="mt-12 grid gap-10 text-center text-xs sm:grid-cols-2 print:mt-6 print:grid-cols-2 [break-inside:avoid]">
              <div className="flex justify-center">{signature}</div>
              <div className="flex min-h-[3.4cm] flex-col justify-end [break-inside:avoid]" data-testid="patient-signature-block">
                {doc.signature?.status === "firmado" && <div className="mx-auto mb-1 h-[2.4cm] w-[6cm] max-w-full"><PatientSignatureImage signature={doc.signature}/></div>}
                <div className="w-full border-t border-[#555] pt-1.5 text-[12px]"><span className="font-semibold">{doc.signature?.status === "firmado" ? doc.signature.signerName : patient.name}</span><br/>Firma del paciente
                  {doc.signature?.status === "firmado" && <span className="block text-[10px] leading-snug text-[#595568]" data-testid="patient-signature-note">{doc.signature.signerRole === "representante" ? `${doc.signature.signerRelation ? `${doc.signature.signerRelation}, ` : ""}${isSignerRole(doc.signature.signerRole) ? SIGNER_ROLE_LABEL[doc.signature.signerRole].toLowerCase() : "representante"} de ${patient.name}. ` : ""}Firmado electrónicamente el {formatDate(doc.signature.signedAt)}{isSignMethod(doc.signature.method) ? ` (${SIGN_METHOD_LABEL[doc.signature.method]})` : ""}. Firma electrónica simple.</span>}
                </div></div>
            </footer>
            {verificacion && <div className="mt-4" data-testid="qr-strip">{verificacion}</div>}
          </> : <footer className="mt-10 grid items-end gap-6 sm:grid-cols-[minmax(0,1fr)_7cm] print:mt-6 print:grid-cols-[minmax(0,1fr)_7cm] [break-inside:avoid]">
            <div className="order-2 sm:order-1 print:order-1" data-testid="qr-strip">{verificacion}</div>
            <div className="order-1 justify-self-center sm:order-2 sm:justify-self-end print:order-2 print:justify-self-end">{signature}</div>
          </footer>}</div>
          </>}
        </article>;
      })()}
    </section>}

    {patient && <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,.82fr)]">
      <section ref={composeRef} className="surface min-w-0" data-testid="documentation-compose">
        {!composing ? <div data-testid="documentation-menu">
          <h2 className="text-lg font-semibold">Nuevo documento</h2>
          <p className="text-sm text-[#646072]">Elige el tipo de documento que necesitas para este paciente.</p>
          <ul className="mt-4 space-y-3">
            {CLINICAL_DOCUMENT_KINDS.map(value => { const meta = KIND_MENU[value]; const Icon = meta.icon; return <li key={value}>
              <button type="button" onClick={() => { setKind(value); setComposing(true); setNotice(""); setError(""); }} data-testid={`documentation-kind-${value}`} className="flex min-h-20 w-full items-center gap-4 overflow-hidden rounded-xl bg-white pr-4 text-left shadow-[0_2px_10px_rgba(0,0,0,.08)] hover:bg-[#fdfaf8]">
                <span className={`self-stretch w-2 shrink-0 ${meta.bar}`}/>
                <span className={`flex size-12 shrink-0 items-center justify-center rounded-full ${meta.tint} ${meta.color}`}><Icon className="size-6"/></span>
                <span className="flex-1 text-base font-semibold text-[#282438]">{CLINICAL_DOCUMENT_LABEL[value]}</span>
                <ChevronRight className="size-5 text-[#484458]"/>
              </button>
            </li>; })}
          </ul>
        </div> : <>
        <div className="flex items-center gap-3"><button type="button" onClick={() => { setComposing(false); setReplacingId(null); setEditingDraftId(null); setError(""); }} aria-label="Volver a tipos de documento" className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-[#f9f4ef]"><ArrowLeft className="size-5"/></button><div><h2 className="text-lg font-semibold">{CLINICAL_DOCUMENT_LABEL[kind]}</h2><p className="text-sm font-semibold text-[#594775]" data-testid="documentation-compose-patient">Paciente: {patient.name}</p><p className="text-sm text-[#646072]">Completa solo los datos que correspondan y guarda para abrir la vista de impresión.</p></div></div>
        {kind === "consentimiento" && <ConsentTemplatePicker onPick={template => {
          if (fields.consentimiento.some(field => content[field.key]?.trim()) && !window.confirm("¿Desea reemplazar lo que ya escribiste por esta plantilla?")) return;
          setContent(previous => ({ ...previous, ...template }));
        }}/>}
        {isDictatableDocumentKind(kind) && <div className="mt-4"><DictateDocumentButton kind={kind} label={`Dictar ${CLINICAL_DOCUMENT_LABEL[kind].toLowerCase()}`} onFill={filled => setContent(previous => mergeDictation(previous, filled) as ClinicalDocumentContent)}/></div>}
        <div className="mt-4 space-y-3">
          {fields[kind].map(field => <Fragment key={field.key}>{kind === "receta" && field.key === "prescripcion" && <MedicationEditor value={content.medicamentos ?? ""} onChange={next => setContent(previous => ({ ...previous, medicamentos: next }))}/>}<label className="block text-sm font-semibold text-[#37353e]">{field.label}
            {field.rows ? <textarea rows={field.rows} value={content[field.key] ?? ""} onChange={event => setContent(previous => ({ ...previous, [field.key]: event.target.value }))} placeholder={field.hint} className={inputClass + " resize-y"}/> : <input id={kind === "consentimiento" ? `consent-${field.key}` : undefined} value={content[field.key] ?? ""} onChange={event => setContent(previous => ({ ...previous, [field.key]: event.target.value }))} placeholder={field.hint} className={inputClass}/>}
          </label></Fragment>)}
        </div>
        {kind === "receta" && <PharmacologyTransferCard key={JSON.stringify([patient.id,content])} patientId={patient.id} content={content} onApply={(med,expected)=>setContent(previous=>previous===expected&&blankPrescription(previous)?{...previous,medicamentos:JSON.stringify([med])}:previous)}/>}
        {kind === "receta" && <PharmacologyReviewCard key={patient.id} patientId={patient.id} content={content}/>}
        {kind === "certificado" && isDictatableDocumentKind(kind) && <RewriteDocumentButton key={`${patient.id}-${kind}-${editingDraftId ?? 0}`} kind={kind} content={content} onApply={next => setContent(previous => ({ ...previous, ...next }))}/>}
        {kind === "consentimiento" && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Borrador editable. Revisa riesgos y alternativas con el paciente, adapta el contenido al procedimiento y explícalo al paciente. La aplicación no valida legalmente el texto. Al emitirlo, el paciente puede firmarlo en pantalla o desde un enlace, sin costo.</p>}
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {notice && !error && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
        {kind === "receta" && (() => { const incomplete = editableMedications(content.medicamentos ?? "").filter(row => missingMedicationParts(row).length).length; return incomplete > 0 ? <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800 ring-1 ring-rose-300" role="alert" data-testid="medication-incomplete">{incomplete === 1 ? "Hay 1 medicamento con datos por completar (marcado en rojo)." : `Hay ${incomplete} medicamentos con datos por completar (marcados en rojo).`} Complétalos antes de guardar la receta.</p> : null; })()}
        <button type="button" data-niza-document-save="" onClick={() => void saveDraft()} disabled={!hasContent || saving} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <LoaderCircle className="size-4 animate-spin"/> : <FileCheck2 className="size-4"/>}{saving ? "Guardando…" : editingDraftId ? "Guardar cambios del borrador" : "Guardar borrador"}
        </button>
        </>}
      </section>

      <div className="min-w-0 space-y-6">
        <section className={cardClass}>
          <div className="flex items-center gap-2"><ScrollText className="size-5 text-[#594775]"/><h2 className="font-semibold">Documentos guardados</h2></div>
          {documentLoading ? <p className="mt-3 text-sm text-[#646072]" role="status">Cargando documentos…</p> : documentLoadError ? <p role="alert" className="mt-3 text-sm text-rose-800">{documentLoadError}</p> : documents.length ? <ul className="mt-3 space-y-2">{documents.map(document => <li key={document.id}><button type="button" onClick={() => { setActiveDocumentId(document.id); setNotice(""); }} aria-pressed={activeDocument?.id === document.id} className={`w-full rounded-lg border p-3 text-left ${activeDocument?.id === document.id ? "border-[#9e94b2] bg-[#f9f4f0]" : "border-[#efe9e3] bg-white hover:bg-[#fbf8f6]"}`}><span className="flex items-center justify-between gap-2"><strong className="text-sm">{document.title} · Folio {documentFolio(document.id)}</strong><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${document.status === "emitido" ? "bg-emerald-100 text-emerald-900" : document.status === "anulado" ? "bg-rose-100 text-rose-900" : document.status === "reemplazado" ? "bg-orange-100 text-orange-900" : "bg-[#f6efe8] text-[#594775]"}`}>{STATUS_LABEL[document.status] ?? document.status}</span></span><span className="mt-1 block text-xs text-[#646072]">{formatDate(document.issuedAt || document.createdAt)}{document.createdByName ? ` · ${authorName(document)}` : ""}</span>{describeDocumentFolio(document).summary && <span className="mt-1 block break-words text-xs text-[#646072]">{describeDocumentFolio(document).summary}</span>}{(() => { const mark = signatureListMark(document.kind, document.status, document.signature); return mark ? <span data-testid={`document-signature-${mark.tone}`} className={`mt-2 flex items-center gap-1.5 text-xs font-semibold ${mark.tone === "firmado" ? "text-emerald-800" : "text-amber-800"}`}>{mark.tone === "firmado" ? <CheckCircle2 className="size-4"/> : <PenLine className="size-4"/>}{mark.text}{mark.tone === "firmado" && document.signature?.signedAt ? ` · ${formatDate(document.signature.signedAt)}` : ""}</span> : null; })()}</button></li>)}</ul> : <p className="mt-3 rounded-lg bg-[#fbf8f5] p-3 text-sm text-[#646072]">Todavía no hay documentos en esta ficha.</p>}
        </section>

        <PrestadorCard state={prestador}/>

        <section className={cardClass} data-testid="signature-pointer">
          <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#f6efe8] text-[#594775]"><Pencil className="size-4"/></span><div><h2 className="font-semibold">Mi firma o timbre</h2><p className="mt-1 text-sm text-[#646072]">Tu firma ahora vive en tu identificación profesional: <strong>Configuración → Profesionales</strong>. Se usa sola en certificados, recetas, consentimientos y presupuestos.</p></div></div>
          {documentMark ? <div className="mt-3 flex h-20 items-center justify-center rounded-lg border border-[#efe9e3] bg-white p-2"><Image src={documentMark} alt="Tu firma guardada" width={900} height={400} unoptimized className="h-full w-auto max-w-full object-contain"/></div> : <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Aún no tienes firma guardada.</p>}
        </section>
      </div>
    </div>}


  </div>;
}


const PENDING_LABEL: Record<string, string> = { nombre: "el medicamento", dosis: "la dosis (cantidad y unidad)", cada: "cada cuánto", duracion: "la duración", via: "la vía" };
const blankMedication = (): Medication => ({ nombre: "", dosis: "", via: "", cantidad: "", posologia: "1", unidad: "comprimido", cada: "", cadaUnidad: "hora", duracion: "", duracionUnidad: "día", indicaciones: "" });
const MED_KEYS = ["nombre", "dosis", "via", "cantidad", "posologia", "unidad", "cada", "cadaUnidad", "duracion", "duracionUnidad", "indicaciones"] as const;
/** Filas tal como se escriben (sin descartar las vacías); al guardar, el servidor limpia y descarta las sin nombre.
 *  Las recetas antiguas (pauta en texto libre, sin unidad) conservan su texto hasta que se complete la posología estructurada. */
function editableMedications(value: string): Medication[] {
  try {
    const list = JSON.parse(value || "[]") as unknown;
    if (Array.isArray(list) && list.length) return list.map(item => {
      const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const legacy = !("unidad" in row) && Boolean(String(row.dosis ?? "").trim());
      const base = legacy ? { ...blankMedication(), posologia: "", unidad: "" } : blankMedication();
      return Object.fromEntries(MED_KEYS.map(key => [key, row[key] === undefined ? base[key] ?? "" : String(row[key] ?? "")])) as Medication;
    });
  } catch { /* texto antiguo o vacío */ }
  return [blankMedication()];
}

/** Medicamentos de la receta, uno por tarjeta, como el «Detalle tratamiento» de MekiDoc: medicamento, posología (cantidad + unidad),
 *  cada, duración, vía, indicaciones y cantidad a dispensar (calculada cuando se puede, editable). */
function MedicationEditor({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const rows = editableMedications(value);
  const emit = (next: Medication[]) => onChange(JSON.stringify(next));
  const update = (index: number, key: keyof Medication, text: string) => emit(rows.map((row, i) => {
    if (i !== index) return row;
    const next: Medication = { ...row, [key]: text };
    if (key !== "cantidad" && key !== "nombre" && key !== "via" && key !== "indicaciones") {
      // La cantidad a dispensar sigue al cálculo mientras no se haya escrito a mano.
      const previousAuto = autoQuantityText(row);
      if (!row.cantidad || row.cantidad === previousAuto) next.cantidad = autoQuantityText(next);
      if (next.unidad) next.dosis = medicationDosis(next);
    }
    return next;
  }));
  // Al elegir del catálogo ISP: nombre y, si la forma farmacéutica es clara, unidad y vía. La dosis, la frecuencia y la duración las decide el profesional.
  const [controlNotes, setControlNotes] = useState<Record<string, string>>({});
  const pick = (index: number, suggestion: MedicationSuggestion) => {
    const notice = controlNotice(suggestion.control);
    setControlNotes(previous => { const { [suggestion.nombre]: _removed, ...rest } = previous; return notice ? { ...rest, [suggestion.nombre]: notice } : rest; });
    emit(rows.map((row, i) => {
      if (i !== index) return row;
      const next: Medication = { ...row, nombre: suggestion.nombre, via: row.via || suggestion.forma.via };
      if (suggestion.forma.unidad && suggestion.forma.unidad !== row.unidad) {
        const previousAuto = autoQuantityText(row);
        next.unidad = suggestion.forma.unidad;
        if (!row.cantidad || row.cantidad === previousAuto) next.cantidad = autoQuantityText(next);
        next.dosis = medicationDosis(next);
      }
      return next;
    }));
  };
  const field = "mt-1 min-h-11 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 py-2 text-base text-[#37353e] outline-none focus:border-[#7e6b98] focus:ring-2 focus:ring-[#594775]/15";
  const label = "block text-sm font-semibold text-[#37353e]";
  const number = (index: number, key: "posologia" | "cada" | "duracion", value: string, testId: string, aria: string) =>
    <input className={field} type="text" inputMode="decimal" pattern="[0-9]*[.,]?[0-9]*" autoComplete="off" value={value} aria-label={aria} placeholder={key === "posologia" ? "1" : "Ej. 8"}
      onChange={event => update(index, key, event.target.value.replace(/[^0-9.,]/g, "").slice(0, 7))} data-testid={testId}/>;
  const timeSelect = (index: number, key: "cadaUnidad" | "duracionUnidad", value: string, testId: string, aria: string) =>
    <select className={field} value={value} aria-label={aria} onChange={event => update(index, key, event.target.value)} data-testid={testId}>
      {TIME_UNIT_KEYS.map(unit => <option key={unit} value={unit}>{TIME_UNITS[unit].singular}</option>)}
    </select>;
  return <fieldset className="space-y-3" data-testid="medication-editor">
    <legend className="text-sm font-semibold text-[#37353e]">Medicamentos</legend>
    {rows.map((row, index) => {
      const auto = autoQuantityText(row);
      const legacy = !row.unidad && row.dosis.trim();
      const line = medicationLine({ ...row, dosis: row.unidad ? medicationDosis(row) : row.dosis });
      const missing = missingMedicationParts(row);
      const red = (key: string) => missing.includes(key) ? " rounded-lg bg-rose-50 p-2 ring-2 ring-rose-400" : "";
      return <div key={index} className="space-y-3 rounded-xl border border-[#efe9e3] bg-[#fdfaf8] p-3 sm:p-4" data-testid="medication-row">
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wider text-[#736289]">Medicamento {index + 1}</p>{missing.length > 0 && <p className="text-sm font-bold text-rose-700" role="alert" data-testid="medication-missing">Te faltó: {missing.map(key => PENDING_LABEL[key]).join(", ")}</p>}{rows.length > 1 && <button type="button" onClick={() => emit(rows.filter((_, i) => i !== index))} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-rose-800 hover:bg-rose-50" aria-label={`Quitar medicamento ${index + 1}`}><Trash2 className="size-4"/>Quitar</button>}</div>
        <div className={red("nombre")}><p className={label}>Medicamento</p>
          <MedicationNameInput value={row.nombre} className={field} onChange={text => update(index, "nombre", text)} onPick={suggestion => pick(index, suggestion)}/>
          {controlNotes[row.nombre] && <p className="mt-1 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200" role="note" data-testid="medication-control">{controlNotes[row.nombre]}</p>}</div>
        <div className={red("dosis")}><p className={label} id={`pos-${index}`}>Posología</p>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2" role="group" aria-labelledby={`pos-${index}`}>
            {number(index, "posologia", row.posologia ?? "", "medication-posologia", "Cantidad por toma")}
            <select className={field} value={row.unidad ?? ""} aria-label="Unidad" onChange={event => update(index, "unidad", event.target.value)} data-testid="medication-unidad">
              {!row.unidad && <option value="">Seleccionar</option>}
              {DOSE_UNIT_KEYS.map(unit => <option key={unit} value={unit}>{DOSE_UNITS[unit].label ?? unit}</option>)}
            </select>
          </div></div>
        <div className={red("cada")}><p className={label} id={`cada-${index}`}>Cada</p>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2" role="group" aria-labelledby={`cada-${index}`}>
            {number(index, "cada", row.cada ?? "", "medication-cada", "Cada cuánto")}
            {timeSelect(index, "cadaUnidad", row.cadaUnidad || "hora", "medication-cada-unidad", "Unidad de frecuencia")}
          </div></div>
        <div className={red("duracion")}><p className={label} id={`dur-${index}`}>Duración</p>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2" role="group" aria-labelledby={`dur-${index}`}>
            {number(index, "duracion", row.duracion ?? "", "medication-duracion", "Duración")}
            {timeSelect(index, "duracionUnidad", row.duracionUnidad || "día", "medication-duracion-unidad", "Unidad de duración")}
          </div></div>
        <label className={label + red("via")}>Vía
          <select className={field} value={row.via} onChange={event => update(index, "via", event.target.value)} data-testid="medication-via">
            <option value="">Seleccionar</option>
            {row.via && !VIAS.includes(row.via) && <option value={row.via}>{row.via}</option>}
            <optgroup label="Frecuentes en odontología">{VIAS_FRECUENTES.map(via => <option key={`f-${via}`} value={via}>{via}</option>)}</optgroup>
            <optgroup label="Todas (A–Z)">{VIAS.map(via => <option key={via} value={via}>{via}</option>)}</optgroup>
          </select></label>
        <label className={label}>Indicaciones <span className="font-normal text-[#646072]">(Opcional)</span>
          <textarea className={`${field} min-h-20`} rows={2} value={row.indicaciones ?? ""} onChange={event => update(index, "indicaciones", event.target.value)} placeholder="Ej. Tomar después de las comidas" data-testid="medication-indicaciones"/></label>
        <label className={label}>Cantidad a dispensar
          <input className={field} value={row.cantidad} onChange={event => update(index, "cantidad", event.target.value)} placeholder={auto || "Ej. 1 frasco"} autoComplete="off" data-testid="medication-cantidad"/>
          {auto && row.cantidad === auto && <span className="mt-1 block text-xs font-normal text-[#646072]">Calculada automáticamente; puedes cambiarla.</span>}
          {auto && row.cantidad && row.cantidad !== auto && <button type="button" onClick={() => update(index, "cantidad", auto)} className="mt-1 block min-h-9 text-left text-sm font-semibold text-[#594775] underline">Usar cálculo: {auto}</button>}
        </label>
        {legacy && <label className={label}>Pauta escrita (receta anterior)<input className={field} value={row.dosis} onChange={event => update(index, "dosis", event.target.value)} data-testid="medication-dosis"/><span className="mt-1 block text-xs font-normal text-[#646072]">Se reemplaza al elegir la unidad de posología.</span></label>}
        {(line || row.cantidad) && <div className="rounded-lg bg-white p-2.5 text-sm text-[#37353e] ring-1 ring-[#efe9e3]" data-testid="medication-preview"><p className="text-xs font-bold uppercase tracking-wider text-[#736289]">Así se imprimirá</p>{line && <p>{line}</p>}{row.indicaciones?.trim() && <p className="whitespace-pre-line">{row.indicaciones.trim()}</p>}{row.cantidad && <p>Cantidad a dispensar: {row.cantidad}</p>}</div>}
      </div>;
    })}
    {rows.length < MEDICATION_MAX && <button type="button" onClick={() => emit([...rows, blankMedication()])} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#bbb6c9] bg-white px-3 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef]" data-testid="medication-add"><FilePlus2 className="size-4"/>Agregar medicamento</button>}
  </fieldset>;
}

"use client";

import { assertPatientLoad } from "@/lib/patient-load";
import { useKeepAwake } from "@/components/use-keep-awake";
import { dxStartsChecked, reviewableDiagnoses, withoutAutoProposal } from "@/lib/dictation/diagnosis-review";
import { icd10For } from "@/lib/icd10";
import { chileDay } from "@/lib/chile-day";
import { formatRut, validRut } from "@/lib/clinician-profile";
import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SCROLL_KEYS, isEditingElement, reviewScrollOptions, shouldScrollToReview } from "@/lib/dictation/review-scroll";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatFdi, type ClinicalImage, type OdontogramData, type PerioExam } from "@/app/clinical-data";
import { attentionTimeLine, validAttentionTime, withAttentionTime } from "@/lib/attention-time";
import { createAudioTranscription, AUDIO_DICTATION_NOTICE, hasLivePreview, MAX_DICTATION_MS } from "@/lib/dictation/audio-transcription";
import { checkPatientMentions, patientVariantNote, patientWarning } from "@/lib/dictation/patient-check";
import { reviewRecovery, reviewDetailMatches } from "@/lib/mobile-review-chart";
import { writeReviewNote } from "@/lib/niza-review-write";
import { readReviewSnapshot, checkReviewRequest, checkReread, reviewBlock, ReviewRevision, chartReviewState, type VoiceReviewPlan, type VoiceChartRequest, type VoiceSaveRequest } from "@/lib/live-review-revision";
import { compareExpression, reviewDigest } from "@/lib/dictation/expression";
import { completeReviewReceipt, completeNoteOnlyReceipt, exactReviewNote, reviewStatusOutput, voiceSavedClosesWindow, type ReviewReceipt } from "@/lib/live-review-receipt";
import { announceEvolutionMic } from "@/lib/live-evolution-mic";
import { liveDictationBridge, type LiveAmendRequest, type LiveDictationRequest, type LiveDictationResult } from "@/lib/live-dictation-bridge";
import type { PendingReview } from "@/lib/live-evolution-flow";
import { ageFrom, inferSexFromName } from "@/lib/dictation/clinical-items";
import { WordDiffView } from "@/components/text-correction";
import { VoiceCommandCard, type AnnulHandler } from "@/components/evolution-annul";
import { EvolutionChangesSheet, type ChangesDecision } from "@/components/evolution-changes-sheet";
import { applyAcceptedChanges, cardsFromChanges, type ChangeCard, withCrownMaterials } from "@/lib/evolution-changes";
import { chileTodayIso, parseVoiceCommand, type CommandNote } from "@/lib/dictation/voice-command";
import { parseControlFromText, type ControlSuggestion } from "@/lib/next-control";
import { saveControl, WeekendHint } from "@/components/next-controls";
import {
  answerLines,
  buildDictatedPerio,
  CARIES_DEPTHS,
  CARIES_DEPTH_SHORT,
  cariesDetail,
  cariesDiagnoses,
  cariesIcd11,
  clinicalContradictions,
  diagnosisLabel,
  icd11Label,
  isRootCaries,
  type DiagnosisItem,
  finalizeEvolution,
  withAnswers,
  SITE_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
  PERIO_SITES,
  type AppointmentChange,
  type MobilityChange,
  type PerioClassificationChange,
  type RecessionChange,
  type PaymentChange,
  type PaymentMethod,
  type PerioSite,
  type TranscriptCorrection,
  parseDisplayedFdi,
  planFichaUpdate,
  planChartWrites,
  reviewIssue,
  verifyDictationSave,
  type BudgetChange,
  type CrownMaterial,
  type FichaChange,
  type ItemOrigin,
  type OdontogramChange,
  type OdontogramSurface,
  type StructureOutcome,
  type SurfaceFinding,
  type ToothStatus,
  CROWN_MATERIALS,
  ODONTOGRAM_SURFACES,
  TOOTH_STATUSES,
  missingData,
} from "@/lib/dictation/proposal";
import { searchDiagnoses } from "@/lib/icd11";
import { prestacionName, withPrestacionesSection, type PrestacionItem } from "@/lib/dictation/prestaciones";
import { mergeIntoSession, sessionLabel } from "@/lib/dictation/session-merge";
import { searchPrestaciones } from "@/lib/prestaciones-catalog";
import { procedureSessions } from "@/lib/tooth-evolution-milestones";
import { treatmentAdvances, type PlannedLink } from "@/lib/tooth-treatments";
import { sameDiagnosisTags, sanitizeDiagnosisTags, type EvolutionDiagnosisTag } from "@/lib/evolution-diagnoses";
import { evolutionNotices, type EvolutionNoticeKey } from "@/lib/dictation/evolution-notices";
import { chartStep, chartWriteFailure, type ChartStep } from "@/lib/niza-review-chart";
import { FIDELITY_LABEL, noteFidelity } from "@/lib/dictation/note-fidelity";
import { buildFeedback, type ReviewGroup } from "@/lib/dictation/feedback";
import { teachPersonalGlossary } from "@/lib/dictation/personal-glossary-client";
import { spokenAlerts } from "@/lib/dictation/spoken-alerts";
import { toothMismatch } from "@/lib/dictation/tooth-mismatch";
import { speakPhrases, unlockSpeech } from "@/lib/dictation/speech";
import { optionalRestorationQuestions, performedFaces, restorationReview } from "@/lib/dictation/restoration-review";
import { budgetItemsFor, buildEvolutionLines, formatTooth, pieceChips, STATUS_WORD, type EvolutionLine, type OpenBudget } from "@/lib/evolution-lines";
import { EvolutionLinesBlock } from "@/components/evolution-lines";
import { budgetVersionData } from "@/lib/budget-plans";

type Reload = {
  /** Lectura de una sola ficha. Sin este campo, los datos son de toda la clínica. */
  onlyPatient?: number;
  patients: { id: number; name: string; birthDate: string; rut: string; phone: string; email: string; reason: string; status: string; allergies: string; history: string }[];
  notes: { id: number; patientId: number; date: string; clinicalDate?: string; status?: string; title: string; body: string; backupStatus?: string; sourceDocumentId?: string | null; recordedAt?: string; diagnoses?: (EvolutionDiagnosisTag & { id?: number })[] }[];
  budgets: { id: number; patientId: number; title: string; items: { label: string; amount: number }[]; status: string; date: string; isAlternative: boolean; parentBudgetId: number | null }[];
  appointments: { id: number; patientId: number; day: string; time: string; reason: string }[];
  calendarEvents: { id: number; title: string; startAt: string; endAt: string; sourceTimeZone: string; htmlLink: string | null; status: string; allDay: boolean; patientId: number | null }[];
  calendarSnapshotAt?: string | null;
  periodontalExams: Record<number, PerioExam[]>;
  toothStatuses: Record<number, OdontogramData>;
  clinicalImages: ClinicalImage[];
  payments?: { id: number; patientId: number; amount: number; method: string; concept: string; paidOn: string; date: string; budgetId: number | null }[];
};

type ReviewTooth = OdontogramChange & { decision: "accepted" | "rejected"; toothText: string; incompleteCaries?: boolean };
type ReviewFicha = FichaChange & { decision: "accepted" | "rejected" };
type Decided = "accepted" | "rejected";
type ReviewPriorEndo = { id: string; tooth: number; year: string; evidence: string; decision: Decided };
type ReviewPerio = { id: string; toothText: string; site: PerioSite | ""; depthText: string; bleeding: boolean; suppuration: boolean; decision: Decided; evidence?: string; origin?: ItemOrigin; pending: boolean };
type ReviewMobility = MobilityChange & { decision: Decided; toothText: string };
type ReviewRecession = RecessionChange & { decision: Decided; toothText: string; mmText: string };
type ReviewPayment = PaymentChange & { decision: Decided; amountText: string; methodValue: PaymentMethod | ""; budgetId: string };
const normalizeBudgetMatch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function suggestedPaymentBudget(
  payment: PaymentChange,
  proposed: ReviewBudget[],
  existing: { id: number; title: string }[],
): string {
  const byId = proposed.find((budget) => budget.id === payment.budgetRef && budget.decision === "accepted");
  if (byId) return "proposal:" + byId.id;

  const concepts = normalizeBudgetMatch(payment.concept).split(/[^a-z0-9]+/).filter((word) => word.length > 3 && !["presupuesto", "tratamiento"].includes(word));
  const proposedCandidates = proposed.filter((budget) => budget.decision === "accepted");
  if (payment.baseAmount) {
    const exact = proposedCandidates.filter((budget) => budget.amount === payment.baseAmount);
    if (exact.length === 1) return "proposal:" + exact[0].id;
    if (exact.length > 1 && concepts.length) {
      const matched = exact.filter((budget) => concepts.some((word) => normalizeBudgetMatch(budget.title + " " + budget.label).includes(word)));
      if (matched.length === 1) return "proposal:" + matched[0].id;
    }
  }

  if (concepts.length) {
    const candidates = [
      ...proposedCandidates.map((budget) => ({ value: "proposal:" + budget.id, text: budget.title + " " + budget.label })),
      ...existing.map((budget) => ({ value: "existing:" + budget.id, text: budget.title })),
    ].filter((budget) => concepts.some((word) => normalizeBudgetMatch(budget.text).includes(word)));
    if (candidates.length === 1) return candidates[0].value;
    if (candidates.length > 1) return "";
    const onlyAvailable = [
      ...proposedCandidates.map((budget) => "proposal:" + budget.id),
      ...existing.map((budget) => "existing:" + budget.id),
    ];
    return onlyAvailable.length === 1 ? onlyAvailable[0] : "";
  }

  const all = [
    ...proposedCandidates.map((budget) => "proposal:" + budget.id),
    ...existing.map((budget) => "existing:" + budget.id),
  ];
  return all.length === 1 ? all[0] : "";
}

type ReviewAppointment = AppointmentChange & { decision: Decided; dayValue: string; timeValue: string };
/** Etiqueta de diagnóstico en revisión: la sugerida (AAE o caries pulpar) parte sin aceptar. */
type ReviewDiagnosis = DiagnosisItem & { decision: Decided; toothText: string; findingsText: string; codeSearch: string };
type PatientFicha = { name: string; rut: string; phone: string; email: string; allergies: string; history: string; birthDate?: string };

const originLabel: Record<ItemOrigin, string> = { ia: "IA", reglas: "Reglas", "ia+reglas": "IA + reglas" };
const fichaLabel: Record<FichaChange["field"], string> = { allergies: "Alergias", history: "Antecedentes", medications: "Medicamentos" };

function OriginBadge({ origin, conflict }: { origin?: ItemOrigin; conflict?: boolean }) {
  if (!origin && !conflict) return null;
  return <span className="ml-2 inline-flex gap-1 align-middle">
    {origin && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${origin === "ia+reglas" ? "bg-emerald-100 text-emerald-900" : origin === "ia" ? "bg-sky-100 text-sky-900" : "bg-slate-100 text-slate-700"}`}>{originLabel[origin]}</span>}
    {conflict && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">IA y reglas no coinciden</span>}
  </span>;
}

function Evidence({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="mt-1 text-xs text-[#6e6b7b]"><span className="font-medium">Dicho: </span>«{text}»</p>;
}
type ReviewBudget = BudgetChange & { decision: "accepted" | "rejected"; amountText: string };

const EXAMPLE = "El paciente refiere dolor al frío. Se observa caries en la cara oclusal de la pieza FDI 3.6, de dentina profunda. Pieza 2.6 con pulpitis. Pieza 12 con obturación oclusal. Niega alergia a penicilina. Presupuesto de corona de zirconio, 350000 pesos. Sondaje de 4 mm en mesial vestibular de FDI 1.6.";

const surfaceLabel: Record<OdontogramSurface, string> = {
  V: "Vestibular",
  P: "Lingual / palatina",
  M: "Mesial",
  D: "Distal",
  O: "Oclusal / incisal",
};
const conditionLabel: Record<SurfaceFinding["condition"], string> = {
  not_examined: "Sin examinar",
  sound: "Sin lesión visible",
  caries: "Lesión de caries",
  restored: "Obturación",
  sealant: "Sellante",
  other_restoration: "Otra restauración",
};
const DEPTH_QUESTION = /¿profundidad de la caries/i;

function findingText(finding?: { condition: SurfaceFinding["condition"]; depth?: SurfaceFinding["depth"]; icdas?: SurfaceFinding["icdas"]; activity?: SurfaceFinding["activity"] }): string {
  if (!finding) return "Sin registrar";
  if (finding.condition !== "caries") return conditionLabel[finding.condition];
  // Profundidad (o el ICDAS de un registro anterior) y su código CIE-11.
  return `${conditionLabel.caries} · ${cariesDetail(finding)} · CIE-11 ${cariesIcd11(finding.depth).code}`;
}

function ChangeHighlight({ current, next }: { current: string; next: string }) {
  if (current === next) return <span>{current}</span>;
  return <span className="inline-flex flex-wrap items-center gap-2">
    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-950 line-through">{current}</span>
    <span aria-hidden="true">→</span>
    <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-950">{next}</span>
  </span>;
}

/** Tras un guardado limpio, la hoja del dictado se cierra sola pasado este tiempo (ms). */
const AUTO_CLOSE_MS = 2500;
/** Tras guardar por voz, lo justo para que se vea el «guardada» antes de cerrar la ventana. */
const VOICE_SAVED_CLOSE_MS = 1200;

export function ClinicalDictation({
  professionalScope,
  patientId,
  patientName,
  odontogram,
  latestNote,
  patient,
  persist: persistClinical,
  onApplied,
  onPriorEndo,
  budgetOptions = [],
  plannedItems = [],
  openBudgets = [],
  request = null,
  notes = [],
  onAnnul,
  prominent = false,
}: {
  professionalScope?: string;
  patientId: number;
  patientName: string;
  odontogram: OdontogramData;
  latestNote: { title: string; body: string } | null;
  patient?: PatientFicha | null;
  persist: (input: Record<string, unknown>) => Promise<{ note?: { id: number; title: string; body: string; clinicalDate?: string }; budget?: { id: number }; payment?: { id: number }; appointment?: { id: number }; exam?: { id: number } }>;
  budgetOptions?: { id: number; title: string }[];
  /** Prestaciones del plan con pieza, para enlazar la evolución con el tratamiento que avanza. */
  plannedItems?: (PlannedLink & { tooth: number })[];
  /** Presupuestos abiertos con sus ítems, para que cada línea por pieza avance el ítem que corresponde. */
  openBudgets?: (OpenBudget & { version?: string })[];
  onApplied: (data: Reload) => void;
  /** Guarda en el endograma las endodoncias previas confirmadas (caso «Previamente tratado»). Sin esto, la propuesta no se muestra. */
  onPriorEndo?: (items: { tooth: number; year: string }[]) => Promise<void>;
  /** Abre el dictado desde otro lugar (p. ej. «Nueva evolución») con un texto ya escrito o dictado, y lo corrige con IA. */
  request?: { nonce: number; text: string; ignoreCommand?: boolean; incorporate?: boolean } | null;
  /** Evoluciones del paciente, para resolver órdenes dictadas («elimina el último dictado…»). */
  notes?: (CommandNote & { diagnoses?: (Omit<Partial<EvolutionDiagnosisTag>, "suggestedFrom"> & { suggestedFrom?: string | null })[] })[];
  onAnnul?: AnnulHandler;
  /** Botón grande «Dictar en esta ficha» (barra fija de la ficha abierta). */
  prominent?: boolean;
}) {
  const engine = useRef(createAudioTranscription());
  const linkKey = (link: PlannedLink) => `${link.budgetId}:${link.index}`;
  const answerEngine = useRef(createAudioTranscription());
  const requestId = useRef("");
  const session = useRef("");
  // Avisos ya dichos en voz alta en este dictado: no se repiten al volver a procesar tras tus correcciones.
  const spokenBefore = useRef(new Set<string>());
  // Tras guardar, el próximo dictado parte en blanco (no arrastra el texto ni la propuesta ya guardada).
  const savedSinceOpen = useRef(false);
  // Lo que propuso el sistema, para registrar después qué corrigió el profesional.
  // La primera interpretación sobrevive a "Volver a proponer" y a las aclaraciones por voz.
  const firstReading = useRef<{ patientId:number; source:string; input:string; initial:string; latest:string } | null>(null);
  const demoReading = useRef(false);
  const guidanceUsed = useRef(false);
  const originalProposal = useRef<{ text: string; proposal: StructureOutcome["proposal"] } | null>(null);
  // Lo ya guardado en este dictado no se repite si hay que reintentar tras un error.
  const savedOnce = useRef(new Map<string, number>());
  const [open, setOpen] = useState(false);
  const [voiceBackground, setVoiceBackground] = useState(false);
  // Atención (sesión) que se está rectificando: lo dictado se SUMA a ella en vez de crear un registro nuevo.
  const [amend, setAmend] = useState<{ id: number; title: string; body: string; clinicalDate?: string; label: string } | null>(null);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const [supported, setSupported] = useState(true);
  const [unsupportedMessage, setUnsupportedMessage] = useState("");
  const [listening, setListening] = useState(false);
  // Mientras este micrófono graba, Niza deja de escuchar (no toma el dictado como una orden para ella).
  useEffect(() => {
    if (!listening) return;
    announceEvolutionMic(true);
    return () => announceEvolutionMic(false);
  }, [listening]);
  const [transcribing, setTranscribing] = useState(false);
  const [audioRetry, setAudioRetry] = useState<"main" | "answer" | null>(null);
  const [speechError, setSpeechError] = useState("");
  const [transcript, setTranscript] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [interim, setInterim] = useState("");
  const [previewStatus, setPreviewStatus] = useState<"connecting" | "live" | "unavailable">("connecting");
  const [previewProblem, setPreviewProblem] = useState("");
  const [structuring, setStructuring] = useState(false);
  const structureBusyRef = useRef(false);
  // La respuesta HTTP puede llegar antes de que React publique la propuesta.
  // Mientras no coincidan, una consulta no puede ofrecer el texto de la pasada anterior.
  const correctionAttempt = useRef(0);
  const [publishedAttempt, setPublishedAttempt] = useState(0);
  const voiceOriginRef = useRef(false);
  // El servidor compara este identificador opaco con propietario y profesional autenticados.
  const voiceCommitContext=useRef<(()=>boolean)|undefined>(undefined);
  const persist:typeof persistClinical=input=>{
    if(voiceCommitContext.current&&!voiceCommitContext.current())
      throw new Error("La propuesta ya no pertenece a esta sesión. Comprueba la ficha antes de continuar.");
    if(!voiceOriginRef.current&&input.expectedBudgetScope===undefined)return persistClinical(input);
    if(!professionalScope||!/^[a-f0-9]{64}$/.test(professionalScope)||input.patientId!==patientId||
       input.expectedBudgetScope!==undefined&&input.expectedBudgetScope!==professionalScope)
      throw new Error("La ficha o el espacio cambiaron. Vuelve a verificar la propuesta.");
    return persistClinical({...input,expectedBudgetScope:professionalScope});
  };
  /** Atención guardada a la que Niza está sumando, o null si es una evolución nueva. */
  const voiceTargetRef = useRef<typeof amend>(null);
  const mobileVoiceReview = useRef(false);
  const voiceReceiptRef = useRef<ReviewReceipt | null>(null);
  const voiceRevisionRef = useRef(new ReviewRevision());
  const saveInFlightRef = useRef(false);
  const noteOnlyAttempt = useRef(false);
  const updateVoiceReceipt = (stage: ReviewReceipt["stage"], message: string) => {
    if (!voiceOriginRef.current || !voiceReceiptRef.current) return;
    voiceReceiptRef.current = {...voiceReceiptRef.current,stage,saved:false,verified:false,message};
  };
  // Revisión de la IA: «básica» (por defecto) solo detecta diagnóstico, procedimientos y plan; «completa» agrega la segunda opinión y todos los avisos.
  const [reviewLevel, setReviewLevel] = useState<"basic" | "full">("basic");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { if (window.localStorage.getItem("dictation.reviewLevel") === "full") setReviewLevel("full"); } catch { /* sin almacenamiento */ } }, []);
  const toggleReviewLevel = () => {
    const next = reviewLevel === "basic" ? "full" : "basic";
    setReviewLevel(next);
    try { window.localStorage.setItem("dictation.reviewLevel", next); } catch { /* sin almacenamiento */ }
  };
  const [outcome, setOutcome] = useState<StructureOutcome | null>(null);
  const [evolutionTitle, setEvolutionTitle] = useState("");
  const [attentionDate, setAttentionDate] = useState("");
  // Hora dictada a Niza: no tiene campo propio, va en el texto (lib/attention-time.ts).
  const [attentionTime, setAttentionTime] = useState("");
  const attentionTimeRef = useRef("");
  const keepAttentionTime = (time: string) => { attentionTimeRef.current = time; setAttentionTime(time); };
  const [evolutionBody, setEvolutionBody] = useState("");
  // Prestaciones del plan que NO se marcarán como realizadas aunque la evolución las cierre (el profesional las destildó).
  const [keepPending, setKeepPending] = useState<Set<string>>(new Set());
  const [teeth, setTeeth] = useState<ReviewTooth[]>([]);
  // Revisión simple por defecto (evolución + odontograma); el detalle completo se abre a pedido y entonces se aplica lo que se acepte allí.
  const [detail, setDetail] = useState(false);
  const detailRef = useRef(false);
  const toggleDetail = (value: boolean) => { detailRef.current = value; setDetail(value); };
  const [budgets, setBudgets] = useState<ReviewBudget[]>([]);
  const [fichaItems, setFichaItems] = useState<ReviewFicha[]>([]);
  const [notRecorded, setNotRecorded] = useState<string[]>([]);
  const [workingText, setWorkingText] = useState("");
  const [corrections, setCorrections] = useState<TranscriptCorrection[]>([]);
  const [perioItems, setPerioItems] = useState<ReviewPerio[]>([]);
  const [mobilityItems, setMobilityItems] = useState<ReviewMobility[]>([]);
  const [recessionItems, setRecessionItems] = useState<ReviewRecession[]>([]);
  const [classItem, setClassItem] = useState<(PerioClassificationChange & { decision: Decided }) | null>(null);
  const [paymentItems, setPaymentItems] = useState<ReviewPayment[]>([]);
  const [appointmentItems, setAppointmentItems] = useState<ReviewAppointment[]>([]);
  // «Control en 6 meses», «citar en 2 semanas»: se sugiere sin marcar; el profesional lo confirma en la revisión.
  const [controlItem, setControlItem] = useState<(ControlSuggestion & { note: string; decision: "accepted" | "rejected" }) | null>(null);
  const [priorEndoItems, setPriorEndoItems] = useState<ReviewPriorEndo[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [answering, setAnswering] = useState<string | null>(null);
  useKeepAwake(listening || answering !== null);
  // Respuesta dictada: el micrófono se detiene solo (60 s como máximo, u 8 s de silencio después de hablar). Aplicar las respuestas es decisión del dentista.
  const answerLimit = useRef<{ hard?: ReturnType<typeof setTimeout>; quiet?: ReturnType<typeof setTimeout> }>({});
  const clearAnswerLimit = () => { clearTimeout(answerLimit.current.hard); clearTimeout(answerLimit.current.quiet); answerLimit.current = {}; };
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [result, setResult] = useState<{ ok: boolean; messages: string[] } | null>(null);
  const [patientConfirmed, setPatientConfirmed] = useState(false);
  const [dxItems, setDxItems] = useState<ReviewDiagnosis[]>([]);
  // Líneas por pieza al pie de la evolución (qué se presupuesta y en qué presupuesto).
  const [lines, setLines] = useState<EvolutionLine[]>([]);
  const [lineSelected, setLineSelected] = useState<Set<string>>(new Set());
  const [lineTarget, setLineTarget] = useState("new");
  const [arancel, setArancel] = useState<Record<string, number> | null>(null);
  const [prestItems, setPrestItems] = useState<Array<PrestacionItem & { decision: Decided }>>([]);
  const [prestSearch, setPrestSearch] = useState("");
  const [dxSearch, setDxSearch] = useState("");
  // Preguntas de diagnóstico ya respondidas (por id) en esta revisión.
  const [answeredDxPrompts, setAnsweredDxPrompts] = useState<string[]>([]);
  // Avisos descartados con «No es necesario ahora»: valen solo para esta evolución.
  const [dismissedNotices, setDismissedNotices] = useState<Set<EvolutionNoticeKey>>(new Set());
  // Al terminar un dictado (Detener, corte de Safari o error) se corrige solo con IA, una vez por dictado.
  const autoPending = useRef(false);
  const heard = useRef({ text: "", interim: "" });
  const transcriptBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const [lastStructured, setLastStructured] = useState("");
  /** Un dictado = una cuenta para el glosario personal; se renueva al empezar uno nuevo. */
  const glossaryScope = useRef(crypto.randomUUID());
  const [literalFallback, setLiteralFallback] = useState(false);
  const literalWarning = "Falló la corrección de este dictado. Se conserva el dictado visible revisado por el profesional, sin validación de IA ni cambios estructurados.";
  const stopFallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Una orden dictada (anular/reemplazar una evolución) no se corrige como nota: se muestra su tarjeta.
  const [commandIgnored, setCommandIgnored] = useState(false);
  const isCommand = (text: string) => !!onAnnul && !!parseVoiceCommand(text, chileTodayIso());
  useEffect(() => {
    if (!listening) { setElapsed(0); return; }
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsed(Math.min(MAX_DICTATION_MS, Date.now() - startedAt)), 500);
    return () => clearInterval(timer);
  }, [listening]);
  const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  const command = useMemo(() => listening || commandIgnored || !onAnnul ? null : parseVoiceCommand(transcript, chileTodayIso()), [transcript, listening, commandIgnored, onAnnul]);
  // Chequeo de paciente en el navegador: el nombre y el RUT de la ficha no viajan a la IA.
  const patientCheck = outcome || literalFallback ? checkPatientMentions(literalFallback ? transcript : [transcript, workingText].filter(Boolean).join("\n"), { name: patientName, rut: patient?.rut }) : null;
  const patientWarnings = patientCheck ? patientWarning(patientCheck, patientName, patient?.rut) : [];
  const patientBlocked = patientWarnings.length > 0 && !patientConfirmed;
  const patientVariants = patientCheck ? patientVariantNote(patientCheck, patientName) : [];

  useEffect(() => {
    const transcription = engine.current;
    const answerTranscription = answerEngine.current;
    setSupported(transcription.isSupported());
    setUnsupportedMessage(transcription.unsupportedMessage());
    return () => { transcription.abort(); answerTranscription.abort(); };
  }, []);

  const resetReview = () => {
    if (voiceOriginRef.current) {
      voiceRevisionRef.current.clear();
      updateVoiceReceipt("awaiting_review", "Dictado modificado; falta volver a corregir el texto.");
    }
    setOutcome(null);
    setLiteralFallback(false);
    setPatientConfirmed(false);
    setTeeth([]);
    setLines([]);
    setLineSelected(new Set());
    setBudgets([]);
    setFichaItems([]);
    setNotRecorded([]);
    setWorkingText("");
    glossaryScope.current = crypto.randomUUID();
    setCorrections([]);
    setPerioItems([]);
    setMobilityItems([]);
    setClassItem(null);
    setRecessionItems([]);
    setPaymentItems([]);
    setAppointmentItems([]);
    setControlItem(null);
    setPriorEndoItems([]);
    setDxItems([]);
    setDxSearch("");
    setAnsweredDxPrompts([]);
    setPrestItems([]);
    setPrestSearch("");
    setDismissedNotices(new Set());
    setAnswers({});
    setResult(null);
    setFormError("");
  };

  const close = () => {
    if (saveInFlightRef.current) return;
    // Una propuesta de Niza sin guardar conserva la atención a la que se suma: al retomarla no puede volverse una evolución aparte.
    if (!voiceOriginRef.current || savedSinceOpen.current || !transcript.trim()) setAmend(null);
    spokenBefore.current.clear();
    autoPending.current = false;
    if (stopFallback.current) { clearTimeout(stopFallback.current); stopFallback.current = null; }
    engine.current.abort();
    answerEngine.current.abort();
    setAnswering(null);
    setListening(false);
    setInterim("");
    setTranscribing(false);
    setAudioRetry(null);
    if (savedSinceOpen.current) {
      voiceOriginRef.current = false;
      savedSinceOpen.current = false;
      setTranscript("");
      firstReading.current = null;
      demoReading.current = false;
      noteOnlyAttempt.current = false;
      setEvolutionTitle("");
      setEvolutionBody("");
      setAttentionDate("");
      keepAttentionTime("");
      resetReview();
    }
    setOpen(false);
    setVoiceBackground(false);
  };

  const start = async () => {
    unlockSpeech();
    if (transcribing || answering || saveInFlightRef.current || noteOnlyAttempt.current || savedSinceOpen.current) return;
    setSpeechError("");
    setResult(null);
    if (!engine.current.isSupported()) {
      setSupported(false);
      setSpeechError(engine.current.unsupportedMessage());
      return;
    }

    setListening(true);
    autoPending.current = true;
    heard.current = { text: transcript, interim: "" };
    engine.current.start(transcript, {
      onPreviewStatus: (status, reason) => { setPreviewStatus(status); setPreviewProblem(status === "unavailable" ? reason ?? "" : ""); },
      onStatus: (status) => { if (status === "starting") { setPreviewStatus("connecting"); setPreviewProblem(""); } setTranscribing(status === "transcribing"); setListening(status === "starting" || status === "recording"); if (status !== "error") setAudioRetry(null); },
      onTranscript: (text, spokenInterim) => {
        heard.current = { text, interim: spokenInterim };
        setTranscript(text);
        setInterim(spokenInterim);
        resetReview();
      },
      onError: (message) => {
        setSpeechError(message);
        setAudioRetry(engine.current.hasPendingAudio?.() ? "main" : null);
        setListening(false);
        setInterim("");
      },
      onEnd: () => {
        setListening(false);
        setInterim("");
        correctAfterDictation();
      },
    });
  };

  const dictateAnswer = async (question: string) => {
    if (transcribing || listening) return;
    if (answering === question) {
      answerEngine.current.stop();
      setAnswering(null);
      return;
    }
    answerEngine.current.abort();
    if (listening) stop();
    autoPending.current = false;
    setSpeechError("");
    if (!answerEngine.current.isSupported()) {
      setSpeechError(answerEngine.current.unsupportedMessage());
      return;
    }

    setAnswering(question);
    clearAnswerLimit();
    const finish = () => { clearAnswerLimit(); answerEngine.current.stop(); };
    answerLimit.current.hard = setTimeout(finish, 60_000);
    answerEngine.current.start(answers[question] ?? "", {
      onStatus: (status) => { setTranscribing(status === "transcribing"); if (status !== "error") setAudioRetry(null); },
      onTranscript: (text, spoken) => {
        setAnswers((current) => ({ ...current, [question]: spoken ? `${text} ${spoken}`.trim() : text }));
        if (`${text} ${spoken ?? ""}`.trim()) { clearTimeout(answerLimit.current.quiet); answerLimit.current.quiet = setTimeout(finish, 8_000); }
      },
      onError: (message) => { clearAnswerLimit(); setSpeechError(message); setAudioRetry(answerEngine.current.hasPendingAudio?.() ? "answer" : null); setAnswering(null); },
      onEnd: () => { clearAnswerLimit(); setAnswering(null); },
      // El silencio se mide en el audio: en el teléfono no hay texto en vivo que avise.
    }, { stopOnSilenceMs: 8_000 });
  };

  // sessionBody: lo ya guardado de la atención a la que se suma (Niza abre «Sumar a esta sesión» antes de que el estado `amend` se actualice).
  const structure = async (text = transcript, newVoice = false, current:()=>boolean=()=>true, onAccepted?:()=>void, sessionBody?: string): Promise<StructureOutcome | "correction_failed" | null> => {
    if (transcribing || answering || structureBusyRef.current || saveInFlightRef.current || savedSinceOpen.current || noteOnlyAttempt.current) return null;
    structureBusyRef.current = true;
    const attempt = ++correctionAttempt.current;
    updateVoiceReceipt("processing","El motor clínico está preparando la revisión.");
    setFormError("");
    setResult(null);
    if (answering) { answerEngine.current.stop(); setAnswering(null); }
    // Glosario personal: si el usuario corrigió a mano lo que la app le mostró (transcripción o texto corregido), su dictado lo aprende.
    {
      const shown = outcome?.proposal.corrected?.text && text === workingText ? outcome.proposal.corrected.text : lastStructured;
      if (shown && shown !== text) teachPersonalGlossary(shown, text, patientName, glossaryScope.current);
    }
    setLastStructured(text);
    setLiteralFallback(false);
    setStructuring(true);
    setPatientConfirmed(false);
    // La evidencia pertenece a esta solicitud. Una espera, un rechazo de acceso o
    // un corte sin respuesta no habilitan el guardado literal por voz.
    // Incluso un 503 puede ser la lectura de nomenclatura antes de la IA.
    let correctionFailed = false;
    try {
      const pendingResponse = fetch("/api/dictation/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: text,
          sensitivity: reviewLevel,
          // Revisión abierta por Niza: el servidor prioriza una respuesta rápida (pasada única del motor).
          ...(voiceOriginRef.current ? { origin: "voice" } : {}),
          // Solo sexo (deducido del nombre, si es claro) y edad: la identidad no sale de la ficha.
          patient: { sex: inferSexFromName(patientName), age: ageFrom(patient?.birthDate, chileTodayIso()) },
          ...(sessionBody ? { sessionContext: sessionBody.slice(0, 6000) } : !newVoice && amend ? { sessionContext: amend.body.slice(0, 6000) } : {}),
          chart: Object.entries(odontogram.teeth).map(([tooth, status]) => ({ tooth: Number(tooth), status, ...(odontogram.crowns?.[Number(tooth)]?.foundation ? { foundation: odontogram.crowns[Number(tooth)]!.foundation } : {}), ...(odontogram.extras?.[Number(tooth)]?.length ? { extras: odontogram.extras[Number(tooth)] } : {}) })),
        }),
      });
      onAccepted?.(); // La solicitud al motor ya fue enviada, nunca si salió antes por ocupado.
      const response=await pendingResponse;
      const data = await response.json() as StructureOutcome & { error?: string; expressionGuided?:boolean };
      if (!current()) return null; // La ficha original ya no está disponible: no aplicar una respuesta tardía.
      if (!response.ok || data.error) throw new Error(data.error || "No se pudo corregir el dictado.");
      if (voiceOriginRef.current && data.aiError) {
        correctionFailed = typeof data.aiError === "string" && !!data.aiError.trim();
        throw new Error("Falló la corrección de este dictado.");
      }
      // Antes de mostrarla: así la hora es parte de la propuesta y no parece una corrección a mano.
      if (voiceOriginRef.current && data.proposal.evolution) data.proposal.evolution.body = withAttentionTime(data.proposal.evolution.body ?? "", attentionTimeRef.current);
      setOutcome(data);
      const prior = firstReading.current;
      if (!demoReading.current && !data.aiError && data.model && data.proposal.evolution?.body) {
        if (!prior?.initial) {
          const source = prior?.source || text;
          firstReading.current = { patientId,source,input:text,initial:data.proposal.evolution.body,latest:source };
        } else if (text !== originalProposal.current?.proposal.corrected?.text) {
          // Volver a proponer el texto automático sin editarlo no es una corrección del profesional.
          prior.latest = text === prior.input ? prior.source : text;
        }
      }
      originalProposal.current = { text, proposal: data.proposal };
      guidanceUsed.current = data.expressionGuided === true;
      setEvolutionTitle(data.proposal.evolution?.title ?? "");
      setEvolutionBody(data.proposal.evolution?.body ?? "");
      // Lo que IA y reglas no comparten, o un hallazgo incompleto, parte rechazado. La caries sin profundidad sí se propone.
      setTeeth([
        // Un cambio con advertencia (p. ej. volver a marcar un implante en un control) también parte sin aceptar.
        ...data.proposal.odontogram.map((item) => ({ ...item, decision: item.conflict || item.advisory ? "rejected" as const : "accepted" as const, toothText: formatFdi(item.tooth) })),
        ...(data.proposal.incomplete ?? []).map((item) => ({ ...item, decision: "rejected" as const, toothText: formatFdi(item.tooth), incompleteCaries: true })),
      ]);
      // El presupuesto lo arma el dentista: el dictado no crea presupuestos.
      setBudgets([]);
      {
        const built = buildEvolutionLines({ items: data.proposal.items ?? [], perio: data.proposal.perio ?? [], budgets: openBudgets });
        setLines(built);
        setLineSelected(new Set());
        { const editable = openBudgets.filter((b) => b.editable !== false); setLineTarget(editable.length ? String(editable[0].id) : "new"); }
      }
      setFichaItems((data.proposal.ficha ?? []).map((item) => ({ ...item, decision: patient && detailRef.current ? "accepted" : "rejected" })));
      setPriorEndoItems(onPriorEndo ? (data.proposal.priorEndo ?? []).map((item) => ({ id: item.id, tooth: item.tooth, year: item.year, evidence: item.evidence, decision: detailRef.current ? "accepted" as const : "rejected" as const })) : []);
      setNotRecorded([]);
      requestId.current = "";
      session.current = crypto.randomUUID();
      savedOnce.current.clear();
      setWorkingText(data.proposal.corrected?.text ?? text);
      setCorrections(data.proposal.corrected?.corrections ?? []);
      setAnswers({});
      setPerioItems([
        ...data.proposal.perio.map((item) => ({ id: item.id, toothText: formatFdi(item.tooth), site: item.site, depthText: String(item.depth), bleeding: item.bleeding ?? false, suppuration: item.suppuration ?? false, decision: "accepted" as const, evidence: item.evidence ?? item.sourceText, origin: item.origin, pending: false })),
        ...(data.proposal.perioPending ?? []).map((item) => ({ id: item.id, toothText: formatFdi(item.tooth), site: item.site ?? "" as const, depthText: item.depth === null ? "" : String(item.depth), bleeding: item.bleeding, suppuration: item.suppuration, decision: "rejected" as const, evidence: item.evidence, origin: item.origin, pending: true })),
      ]);
      setRecessionItems((data.proposal.recession ?? []).map((item) => ({ ...item, decision: "accepted" as const, toothText: formatFdi(item.tooth), mmText: String(item.mm) })));
      setClassItem(data.proposal.perioClassification ? { ...data.proposal.perioClassification, decision: "accepted" } : null);
      setMobilityItems((data.proposal.mobility ?? []).map((item) => ({ ...item, decision: "accepted", toothText: formatFdi(item.tooth) })));
      setPaymentItems((data.proposal.payments ?? []).map((item) => ({
        ...item,
        decision: !voiceOriginRef.current && detailRef.current ? "accepted" : "rejected",
        amountText: String(item.amount),
        methodValue: item.method ?? "",
        budgetId: suggestedPaymentBudget(item, [], budgetOptions),
      })));
      // Las caries se derivan en vivo de lo aceptado en el odontograma; el resto se revisa una por una.
      setPrestItems((data.proposal.prestaciones ?? []).map((item) => ({ ...item, decision: item.advisory ? "rejected" as const : "accepted" as const })));
      const optionalDx=optionalRestorationQuestions(data.proposal);
      // El sí por voz confirma la restauración, no un diagnóstico inespecífico generado por ausencia de etiología.
      const reviewedDx=reviewableDiagnoses(data.proposal.diagnoses ?? [], data.proposal.odontogram)
        .filter(item=>!(voiceOriginRef.current && item.id.startsWith("dx-respaldo-") && item.suggested?.from==="nota" && optionalDx.some(q=>q.tooth===item.tooth)));
      setDxItems(reviewedDx.map((item) => ({ ...item, decision: dxStartsChecked(item) ? "accepted" as const : "rejected" as const, toothText: item.tooth ? formatFdi(item.tooth) : "", findingsText: item.findings ?? "", codeSearch: "" })));
      setDxSearch("");
    setAnsweredDxPrompts([]);
      setDismissedNotices(new Set());
      setAppointmentItems((data.proposal.appointments ?? []).map((item) => ({ ...item, decision: !voiceOriginRef.current && detailRef.current && item.day && item.time && !item.timeDoubt ? "accepted" : "rejected", dayValue: item.day ?? "", timeValue: item.time ?? "" })));
      const control = parseControlFromText(text, chileTodayIso());
      setControlItem(control ? { ...control, note: "", decision: "rejected" } : null);
      setLiteralFallback(Boolean(data.aiError));
      updateVoiceReceipt("proposal", data.aiError ? "Corrección no disponible; ofrece revisar y guardar el dictado literal sin cambios estructurados." : "Propuesta preparada; falta revisar y confirmar.");
      return data;
    } catch (cause) {
      if (!current()) return null;
      updateVoiceReceipt(correctionFailed ? "proposal" : "correction_pending",correctionFailed
        ? "Falló la corrección de esta solicitud. Revisa el texto literal antes de confirmar."
        : "Sin resultado confirmado. Conserva el relato y reintenta la corrección en esta revisión.");
      setOutcome(null);
      setLiteralFallback(!voiceOriginRef.current || correctionFailed);
      requestId.current = "";
      setFormError(`No se pudo corregir con IA: ${cause instanceof Error && !/failed to fetch|load failed|network/i.test(cause.message) ? cause.message : "sin conexión con el servidor"}. Nada se guardó.`);
      return correctionFailed ? "correction_failed" : null;
    } finally {
      structureBusyRef.current = false;
      setStructuring(false);
      setPublishedAttempt(attempt);
      // La llamada se cortó mientras el motor trabajaba: el relato queda y se vuelve a ordenar solo, en vez de quedar «procesando» para siempre.
      if (!current() && voiceReceiptRef.current?.stage === "processing") updateVoiceReceipt("awaiting_review", "La conversación se cortó; se vuelve a preparar el mismo relato.");
    }
  };

  /** Corrige con IA lo dictado apenas termina el dictado, sin esperar a «Preparar propuesta». */
  const correctAfterDictation = () => {
    if (stopFallback.current) { clearTimeout(stopFallback.current); stopFallback.current = null; }
    if (!autoPending.current) return;
    autoPending.current = false;
    const text = [heard.current.text, heard.current.interim].filter(Boolean).join(" ").trim();
    heard.current = { text, interim: "" };
    if (text.length < 3) return;
    setTranscript(text);
    if (!commandIgnored && isCommand(text)) return;
    void structure(text);
  };

  const stop = () => {
    unlockSpeech();
    setTranscribing(true);
    setListening(false);
    engine.current.stop();
  };

  /** Escribir a mano o cargar el ejemplo detiene el dictado sin corregir solo. */
  const stopWithoutCorrecting = () => {
    autoPending.current = false;
    if (stopFallback.current) { clearTimeout(stopFallback.current); stopFallback.current = null; }
    engine.current.abort();
    setTranscribing(false);
    setAudioRetry(null);
    setListening(false);
    setInterim("");
  };

  const lastRequest = useRef(0);
  useEffect(() => {
    if (!request || request.nonce === lastRequest.current) return;
    // Diferido para no encadenar renders dentro del efecto (y sobrevivir al doble efecto de StrictMode).
    const pending = setTimeout(() => {
      lastRequest.current = request.nonce;
      setOpen(true);
      const text = request.text.trim();
      firstReading.current = null;
      demoReading.current = text === EXAMPLE;
      if (text.length >= 3) {
        setTranscript(text);
        setInterim("");
        resetReview();
        setCommandIgnored(!!request.ignoreCommand);
        if (request.ignoreCommand || !isCommand(text)) void structure(text);
      }
    }, 0);
    return () => clearTimeout(pending);
    // structure depende del estado actual del odontograma; solo se dispara con cada pedido nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  useEffect(() => () => clearAnswerLimit(), []);

  /** Responde una aclaración por voz: el texto dictado llena su campo. */
  const applyAnswers = () => {
    if (!outcome) return;
    const lines = answerLines(outcome.proposal.clarifications.map((question) => ({ question, answer: answers[question] ?? "" })));
    if (!lines.length) {
      setFormError("Escribe o dicta al menos una respuesta.");
      return;
    }
    const next = withAnswers(workingText || outcome.proposal.corrected?.text || transcript, lines);
    setTranscript(next);
    void structure(next);
  };

  // Por voz se relee solo esta ficha: esperar a toda la clínica sumaba varios segundos a cada guardado (27-dic-2026).
  const reload = async (onScopeChange?:()=>void, everything = !voiceOriginRef.current,
    expectedScope = voiceOriginRef.current ? professionalScope ?? "" : undefined) => {
    const response = await fetch(everything ? "/api/clinical" : "/api/clinical?paciente=" + patientId, { cache: "no-store" });
    if(expectedScope!==undefined&&(response.status===401||response.status===403||response.status===409)){
      onScopeChange?.();
      throw new Error("Vuelve a verificar el acceso a la ficha de origen.");
    }
    const data = await response.json() as Reload & { error?: string; viewer?:{budgetCreationScope?:string} };
    if (!response.ok) throw new Error(data.error || "No se pudo releer la ficha.");
    if(expectedScope!==undefined&&(!expectedScope||expectedScope!==professionalScope||data.viewer?.budgetCreationScope!==expectedScope)){
      onScopeChange?.();
      throw new Error("Cambió el profesional o el espacio. Verifica la ficha de origen.");
    }
    assertPatientLoad(data, patientId);
    return data;
  };

  const [changesAsk, setChangesAsk] = useState<{ cards: ChangeCard[]; resolve: (decision: ChangesDecision) => void } | null>(null);
  const askChanges = (cards: ChangeCard[]) => new Promise<ChangesDecision>((resolve) => setChangesAsk({ cards, resolve: (decision) => { setChangesAsk(null); resolve(decision); } }));
  // Solo tras confirmar y verificar el guardado. Un fallo del aprendizaje jamás reintenta la operación clínica.
  const learnReview = async (evolutionId:number | undefined,date:string,title:string,body:string) => {
    try {
      const first = firstReading.current;
      const last = originalProposal.current;
      const request = requestId.current;
      if (!first || first.patientId!==patientId || !last?.proposal.evolution || !request || !evolutionId ||
          !outcome?.model || outcome.aiError || amend || literalFallback || demoReading.current || first.source.trim()===EXAMPLE) return;
      const proposed = last.proposal.evolution.body;
      const clinicalChange = proposed !== evolutionBody &&
        (noteFidelity(proposed,[evolutionBody]).length > 0 || noteFidelity(evolutionBody,[proposed]).length > 0);
      const signal = compareExpression({
        source:first.source, initial:first.initial, latest:first.latest,
        proposed, reviewed:evolutionBody, guided:guidanceUsed.current,
      }, clinicalChange);
      if (!signal) return;
      const digest = await reviewDigest(title,body);
      await fetch("/api/dictation/expression", {
        method:"POST", keepalive:true, headers:{"Content-Type":"application/json"},
        body:JSON.stringify({evolutionId,patientId,date,requestId:request,digest,signal}),
      });
    } catch { /* El registro clínico es independiente. */ }
  };

  // `chartLater`: Niza guarda la evolución y pregunta aparte por el odontograma; aquí no se escribe ninguna pieza.
  const confirm = async (budgetize = true, approvedIds?: Set<string>, materials?: Record<number, string>, mobileVoiceCurrent?:()=>boolean, onMarks?:VoiceSaveRequest["onMarks"], chartLater = false) => {
    if (!outcome || outcome.aiError || literalFallback || saving || saveInFlightRef.current || result?.ok || noteOnlyAttempt.current || savedSinceOpen.current || structuring) return;
    if (patientBlocked) {
      updateVoiceReceipt("awaiting_review","Confirma la identidad del paciente antes de guardar.");
      setFormError(`El dictado nombra a otra persona o a otro RUT. Confirma que corresponde a ${patientName} antes de guardar.`);
      return;
    }
    // Una contradicción con el odontograma ya no frena Guardar (Luis, 15-dic-2026: «eliminemos tantas advertencias de las
    // evoluciones… solo que transcriba bien y deje guardar»): queda a la vista y la hoja de cambios de abajo decide el odontograma.
    // La misma hoja que al escribir la evolución: antes de tocar el odontograma siempre se pregunta, también con el detalle abierto
    // (allí se ofrece solo lo que quedó aceptado, con la pieza que se haya corregido a mano).
    if (!approvedIds) {
      const offered = detail
        ? teeth.filter((item) => item.decision === "accepted").map((item) => ({ ...item, tooth: parseDisplayedFdi(item.toothText) ?? item.tooth }))
        : teeth.filter((item) => !item.incompleteCaries);
      // Dos cosas distintas en la misma cara no se escriben: se avisa en la hoja en vez de prometer el cambio.
      const twice = new Set(offered.filter((item) => item.kind === "surface" && item.surface && offered.some((other) => other !== item && other.kind === "surface" && other.tooth === item.tooth && other.surface === item.surface)).map((item) => item.tooth));
      const cards = cardsFromChanges(offered, odontogram as never).map((card) => twice.has(card.tooth)
        ? { ...card, review: true, note: "Se dictaron dos cosas distintas en la misma cara (por ejemplo, caries y obturación). Esa cara no se marcará: aclara si la restauración ya se hizo." }
        : card);
      if (cards.length) {
        updateVoiceReceipt("awaiting_review","Falta revisar y confirmar los cambios del odontograma; no se guardó.");
        const decision = await askChanges(cards);
        if (decision.action === "cancel") { updateVoiceReceipt("proposal","Se canceló la revisión de cambios; no se guardó."); return; }
        void confirm(budgetize, new Set(decision.action === "apply" ? decision.ids : []), decision.action === "apply" ? decision.materials : undefined);
        return;
      }
    }
    const reviewWarnings: string[] = [];
    let acceptedTeeth: OdontogramChange[] = [];
    for (const item of teeth) {
      if (approvedIds ? !approvedIds.has(item.id) : item.decision !== "accepted") continue;
      const tooth = parseDisplayedFdi(item.toothText);
      if (!tooth) {
        reviewWarnings.push(`${item.numberingLabel}: la pieza no está en nomenclatura FDI válida; no se actualizó el odontograma.`);
        continue;
      }
      const next = { ...item, tooth, numberingLabel: tooth === item.tooth ? item.numberingLabel : `FDI ${formatFdi(tooth)}`, numbering: tooth === item.tooth ? item.numbering : "FDI" as const };
      const issue = reviewIssue(next);
      if (issue) {
        reviewWarnings.push(`${item.numberingLabel}: ${issue} El hallazgo quedó fuera del odontograma.`);
        continue;
      }
      acceptedTeeth.push(next);
    }
    acceptedTeeth = withCrownMaterials(acceptedTeeth, materials);
    const targets = new Map<string, OdontogramChange[]>();
    for (const item of acceptedTeeth) {
      const target = item.kind === "surface" && item.surface
        ? `surface:${item.tooth}:${item.surface}`
        : `${item.kind}:${item.tooth}`;
      targets.set(target, [...(targets.get(target) ?? []), item]);
    }
    const duplicateTargets = new Set([...targets].filter(([, items]) => items.length > 1).map(([target]) => target));
    if (duplicateTargets.size) {
      reviewWarnings.push("Hay propuestas duplicadas para una pieza o superficie. Se omitieron del odontograma para evitar conflictos.");
      acceptedTeeth = acceptedTeeth.filter((item) => {
        const target = item.kind === "surface" && item.surface
          ? `surface:${item.tooth}:${item.surface}`
          : `${item.kind}:${item.tooth}`;
        return !duplicateTargets.has(target);
      });
    }
    const acceptedBudgets: BudgetChange[] = [];
    for (const item of budgets) {
      if (voiceOriginRef.current || item.decision !== "accepted") continue;
      const amount = Number(item.amountText);
      if (!item.label.trim() || !Number.isSafeInteger(amount) || amount < 1) {
        reviewWarnings.push(`Presupuesto «${item.label || "sin prestación"}»: revisa prestación y monto en pesos; no se registró.`);
        continue;
      }
      acceptedBudgets.push({ ...item, label: item.label.trim(), amount });
    }
    const acceptedPayments: { key: string; amount: number; method: PaymentMethod; concept: string; budgetSelection: string }[] = [];
    for (const item of paymentItems) {
      if (voiceOriginRef.current || item.decision !== "accepted") continue;
      const amount = Number(item.amountText.replace(/\./g, ""));
      const method = item.methodValue;
      if (!Number.isSafeInteger(amount) || amount < 1) {
        reviewWarnings.push("Un abono dictado necesita un monto válido; quedó pendiente de revisión.");
        continue;
      }
      if (!method) {
        reviewWarnings.push(`Abono de $${amount.toLocaleString("es-CL")}: falta confirmar el medio de pago; quedó pendiente y no detiene la evolución.`);
        continue;
      }
      let budgetSelection = item.budgetId;
      const proposalMatch = /^proposal:(.+)$/.exec(budgetSelection);
      if (proposalMatch && !acceptedBudgets.some((budget) => budget.id === proposalMatch[1])) {
        reviewWarnings.push(`Abono de $${amount.toLocaleString("es-CL")}: se guardará sin vincular a un presupuesto que no fue aceptado.`);
        budgetSelection = "";
      }
      const existingMatch = /^existing:(\d+)$/.exec(budgetSelection);
      if (existingMatch && !budgetOptions.some((budget) => budget.id === Number(existingMatch[1]))) {
        reviewWarnings.push(`Abono de $${amount.toLocaleString("es-CL")}: el presupuesto vinculado ya no está disponible; se guardará sin vínculo.`);
        budgetSelection = "";
      }
      acceptedPayments.push({ key: "pay:" + item.id + ":" + amount + ":" + method + ":" + budgetSelection, amount, method, concept: item.concept.trim(), budgetSelection });
    }
    const acceptedAppointments: { key: string; day: string; time: string; reason: string }[] = [];
    for (const item of appointmentItems) {
      if (voiceOriginRef.current || item.decision !== "accepted") continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dayValue) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.timeValue) || !item.reason.trim()) {
        reviewWarnings.push(`Próxima cita «${item.said || item.evidence}»: revisa fecha, hora y motivo; no se agendó.`);
        continue;
      }
      acceptedAppointments.push({ key: `cita:${item.id}:${item.dayValue}:${item.timeValue}`, day: item.dayValue, time: item.timeValue, reason: item.reason.trim() });
    }
    let acceptedControl: { dueOn: string; reason: string; note: string } | null = null;
    if (!voiceOriginRef.current && controlItem?.decision === "accepted") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(controlItem.dueOn)) reviewWarnings.push(`Próximo control «${controlItem.said}»: revisa la fecha; no se programó.`);
      else acceptedControl = { dueOn: controlItem.dueOn, reason: controlItem.reason.trim() || "Control", note: controlItem.note.trim() };
    }
    const perioReadings: { tooth: number; site: PerioSite; depth: number; bleeding: boolean; suppuration: boolean }[] = [];
    for (const item of perioItems) {
      if (item.decision !== "accepted") continue;
      const tooth = parseDisplayedFdi(item.toothText), depth = Number(item.depthText);
      if (!tooth || !item.site || item.depthText.trim() === "" || !Number.isInteger(depth) || depth < 0 || depth > 20) {
        reviewWarnings.push(`Sondaje FDI ${item.toothText || "sin pieza"}: revisa pieza, sitio y profundidad; no se incorporó al periodontograma.`);
        continue;
      }
      if (perioReadings.some((reading) => reading.tooth === tooth && reading.site === item.site)) {
        reviewWarnings.push(`El sitio ${item.site} de FDI ${formatFdi(tooth)} está repetido; se omitió el dato duplicado.`);
        continue;
      }
      perioReadings.push({ tooth, site: item.site, depth, bleeding: item.bleeding, suppuration: item.suppuration });
    }
    const perioMobility: { tooth: number; grade: string; kind?: "furcacion" }[] = [];
    for (const item of mobilityItems) {
      if (item.decision !== "accepted") continue;
      const tooth = parseDisplayedFdi(item.toothText);
      if (!tooth) {
        reviewWarnings.push(`Movilidad «${item.toothText}»: revisa la pieza FDI; no se incorporó al periodontograma.`);
        continue;
      }
      perioMobility.push({ tooth, grade: item.grade, ...(item.kind ? { kind: item.kind } : {}) });
    }
    const perioRecessions: { tooth: number; site: PerioSite; mm: number }[] = [];
    for (const item of recessionItems) {
      if (item.decision !== "accepted") continue;
      const tooth = parseDisplayedFdi(item.toothText), mm = Number(item.mmText);
      if (!tooth || !Number.isInteger(mm) || mm < 1 || mm > 10) {
        reviewWarnings.push(`Recesión «${item.toothText} ${item.mmText}»: revisa la pieza y los milímetros (1 a 10); no se incorporó al periodontograma.`);
        continue;
      }
      perioRecessions.push({ tooth, site: item.site, mm });
    }
    const perioClassification = classItem && classItem.decision === "accepted" && (classItem.stage || classItem.grade) ? { system: "AAP-EFP 2017" as const, ...(classItem.stage ? { stage: classItem.stage } : {}), ...(classItem.grade ? { grade: classItem.grade } : {}), ...(classItem.extent ? { extent: classItem.extent } : {}) } : null;
    const savePerio = perioReadings.length > 0 || perioMobility.length > 0 || perioRecessions.length > 0 || perioClassification !== null;
    const diagnosis = diagnosisPlan(acceptedTeeth);
    const dxPlan = "error" in diagnosis ? null : diagnosis;
    if (!dxPlan) reviewWarnings.push((diagnosis as { error: string }).error + " Los datos estructurados de diagnóstico quedaron pendientes; la nota clínica se guarda.");
    const acceptedPriorEndo = priorEndoItems.filter((item) => item.decision === "accepted" && /^(\d{4})?$/.test(item.year.trim()));
    const acceptedFicha = fichaItems.filter((item) => item.decision === "accepted");
    const fichaUpdate = patient ? planFichaUpdate(patient, acceptedFicha) : null;
    const saveEvolution = evolutionBody.trim().length > 0;
    const finalBody = saveEvolution ? withPrestacionesSection(finalizeEvolution(evolutionBody, acceptedTeeth, dxPlan?.items.length ? dxPlan.items : undefined), prestItems.filter((item) => item.decision === "accepted")) : "";
    const dxTags = saveEvolution ? dxPlan?.tags ?? [] : [];
    if (!saveEvolution && !acceptedTeeth.length && !acceptedBudgets.length && !fichaUpdate && !acceptedPayments.length && !acceptedAppointments.length && !acceptedPriorEndo.length && !savePerio) {
      setFormError("No hay una evolución ni cambios estructurados listos para guardar. Revisa la nota o los campos opcionales.");
      return;
    }
    const logFeedback = async () => {
      // Registro de correcciones: nunca debe interferir con el guardado clínico.
      try {
        const original = originalProposal.current;
        if (!original) return;
        const p = original.proposal;
        const groups: ReviewGroup[] = [
          { category: "odontograma", proposed: [...p.odontogram, ...(p.incomplete ?? [])] as ReviewGroup["proposed"], final: teeth as ReviewGroup["final"], uncheckedByDefault: (item) => Boolean(item.conflict || item.advisory) },
          { category: "presupuesto", proposed: p.budget as ReviewGroup["proposed"], final: budgets.map((item) => ({ ...item, amount: Number(item.amountText) || 0 })) as ReviewGroup["final"] },
          { category: "ficha", proposed: (p.ficha ?? []) as ReviewGroup["proposed"], final: fichaItems as ReviewGroup["final"] },
          { category: "periodontal", proposed: [...p.perio, ...(p.perioPending ?? [])].map((item) => ({ id: item.id, site: item.site ?? "", depth: item.depth ?? null, bleeding: Boolean(item.bleeding), suppuration: Boolean(item.suppuration), origin: item.origin })), final: perioItems.map((item) => ({ id: item.id, decision: item.decision, site: item.site, depth: item.depthText === "" ? null : Number(item.depthText), bleeding: item.bleeding, suppuration: item.suppuration, origin: item.origin })) },
          { category: "movilidad", proposed: (p.mobility ?? []) as ReviewGroup["proposed"], final: mobilityItems as ReviewGroup["final"] },
          { category: "pago", proposed: (p.payments ?? []) as ReviewGroup["proposed"], final: paymentItems.map((item) => ({ ...item, amount: Number(item.amountText) || 0, method: item.methodValue })) as ReviewGroup["final"] },
          { category: "cita", proposed: (p.appointments ?? []) as ReviewGroup["proposed"], final: appointmentItems.map((item) => ({ ...item, day: item.dayValue, time: item.timeValue })) as ReviewGroup["final"], uncheckedByDefault: (item) => !(item.day && item.time && !item.timeDoubt) },
          { category: "diagnostico", proposed: reviewableDiagnoses(p.diagnoses ?? [], p.odontogram) as ReviewGroup["proposed"], final: dxItems as ReviewGroup["final"], uncheckedByDefault: (item) => !dxStartsChecked(item as { code: string }) },
          // Prestaciones del arancel: cuáles quitó o agregó el profesional (incluye las objetadas por el revisor, marcadas con «objetada»).
          { category: "prestacion", proposed: (p.prestaciones ?? []).map((item) => ({ id: item.id, code: item.code, name: item.name, tooth: item.tooth, objetada: Boolean(item.advisory) })) as ReviewGroup["proposed"], final: prestItems.map((item) => ({ id: item.id, code: item.code, name: item.name, tooth: item.tooth, objetada: Boolean(item.advisory), decision: item.decision })) as ReviewGroup["final"], uncheckedByDefault: (item) => Boolean(item.objetada) },
        ];
        const entries = buildFeedback(groups);
        if (!entries.length) return;
        await fetch("/api/dictation/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId, session: session.current, transcript: original.text, correctedText: workingText, entries }),
        });
      } catch { /* el registro es opcional */ }
    };
    saveInFlightRef.current = true;
    const expectedReviewDate = attentionDate || chileTodayIso();
    updateVoiceReceipt("saving","SpeakDent está guardando y releyendo la ficha; todavía no hay resultado final.");
    setSaving(true);
    setFormError("");
    setResult(null);
    const before = odontogram;
    let after = odontogram;
    let readBack: Reload | undefined;
    let savedNote: { id?: number; title: string; body: string; clinicalDate?: string } | null = null;
    const savedBudgetByProposal = new Map<string, number>();
    // Lo que el odontograma rechazó se informa aunque falle un paso posterior del guardado.
    const chartFailures: string[] = [];
    const savedPayments: { amount: number; method: string; savedId?: number }[] = [];
    const savedAppointments: { day: string; time: string; reason: string; savedId?: number }[] = [];
    let examId: number | undefined;
    const lineMessages: string[] = [];
    let lineBudgetFailed = false;
    // Carry forward only versions acknowledged by our own writes, never silently accept an external edit.
    const budgetVersions = new Map(openBudgets.map(b => [b.id, b.version]));
    const advanceBudget = async (budgetId: number, action: Record<string, unknown>) => {
      const expected = budgetVersions.get(budgetId);
      if (!expected) throw new Error("No se pudo confirmar la versión de la prestación. Revisa el presupuesto.");
      const saved = await persist({ ...action, patientId, budgetId, expectedBudgetVersion: expected });
      const updated = saved.budget as Reload["budgets"][number] | undefined;
      if (!updated || updated.id !== budgetId || updated.patientId !== patientId || !Array.isArray(updated.items) || typeof updated.title !== "string" || typeof updated.status !== "string") {
        budgetVersions.delete(budgetId);
        throw new Error("No se pudo confirmar la nueva versión del presupuesto.");
      }
      budgetVersions.set(budgetId, budgetVersionData(updated));
      return 1;
    };
    const once = async (key: string, run: () => Promise<number | undefined>) => {
      const known = savedOnce.current.get(key);
      if (known !== undefined) return known;
      const id = await run();
      if (id !== undefined) savedOnce.current.set(key, id);
      return id;
    };
    try {
      if (saveEvolution) {
        requestId.current ||= crypto.randomUUID();
        if (amend) {
          // Rectificar la misma sesión: lo dictado se suma al texto ya guardado (nunca lo reemplaza); el servidor guarda el texto anterior en su historial.
          const merged = mergeIntoSession(amend.body, finalBody);
          await persist({ action: "updateEvolution", patientId, evolutionId: amend.id, title: amend.title, body: merged, expectedBody:amend.body });
          savedNote = { id: amend.id, title: amend.title, body: merged, clinicalDate: amend.clinicalDate };
          if (dxTags.length) {
            // «setEvolutionDiagnoses» reemplaza las etiquetas: se conservan las que la atención ya tenía y se suman las nuevas.
            const previous = (notes.find((item) => item.id === amend.id)?.diagnoses ?? []) as Array<Record<string, unknown>>;
            const tagKey = (tag: Record<string, unknown>) => `${String(tag.code ?? "")}|${String(tag.tooth ?? "")}|${String(tag.title ?? "").toLowerCase()}`;
            const known = new Set(previous.map(tagKey));
            const tags = [...previous, ...dxTags.filter((tag) => !known.has(tagKey(tag as unknown as Record<string, unknown>)))];
            await persist({ action: "setEvolutionDiagnoses", patientId, evolutionId: amend.id, tags });
          }
        } else {
          const title=evolutionTitle.trim()||"Evolución dictada";
          const saved = voiceOriginRef.current
            ? await writeReviewNote({patientId,title,body:finalBody,requestId:requestId.current,clinicalDate:expectedReviewDate,...(chartLater&&acceptedTeeth.length?{noteOnly:true}:{})},professionalScope??"",persist)
            : await persist({action:"addNote",patientId,title,body:finalBody,requestId:requestId.current,...(attentionDate?{clinicalDate:attentionDate}:{})});
          savedNote = { id: saved.note?.id, title: evolutionTitle.trim() || "Evolución dictada", body: saved.note?.body ?? finalBody, clinicalDate: saved.note?.clinicalDate };
          if (saved.note?.id && dxTags.length) await persist({ action: "setEvolutionDiagnoses", patientId, evolutionId: saved.note.id, tags: dxTags });
        }
        if (savedNote?.id && lines.length) await persist({ action: "saveEvolutionPieces", patientId, evolutionId: savedNote.id, pieces: pieceChips(lines) }).catch(() => undefined);
        readBack = await reload();
        after = readBack.toothStatuses[patientId] ?? before;
        onApplied(readBack);
      }
      // Cada cambio del odontograma se intenta por separado: uno rechazado no deja sin guardar lo demás del dictado.
      const writtenTeeth = chartLater ? [] : acceptedTeeth;
      const chartPlan = planChartWrites(patientId, before, after, writtenTeeth);
      onMarks?.(writtenTeeth.length,null);
      for (const [index, action] of chartPlan.entries()) {
        if (mobileVoiceCurrent && !mobileVoiceCurrent()) {
          chartFailures.push("La sesión cambió. Verifica las piezas pendientes sin repetir la evolución.");
          break;
        }
        const linkedAction = savedNote?.id
          ? { ...action, sourceEvolutionId: savedNote.id, sourceActionId: (savedNote.id + ":" + (action.sourceActionId || "chart-" + index)).slice(0, 180) }
          : action;
        try { await persist(linkedAction); }
        catch (chartError) {
          if (mobileVoiceCurrent?.() && savedNote?.id && (chartError instanceof TypeError || (chartError instanceof Error && /failed to fetch|network|conexión|red interrumpida/i.test(chartError.message)))) {
            try {
              const snapshot = await reload();
              const noteId = exactReviewNote(savedNote,expectedReviewDate,patientId,snapshot.notes);
              if (noteId === savedNote.id && mobileVoiceCurrent()) {
                const recovery = reviewRecovery(linkedAction,after,snapshot.toothStatuses[patientId] ?? {teeth:{},surfaces:{}});
                if (recovery === "received") continue;
                if (recovery === "retry") { await persist(linkedAction); continue; }
              }
            } catch { /* La relectura final conserva el resultado parcial. */ }
          }
          chartFailures.push(`Odontograma FDI ${formatFdi(action.tooth)}: ${chartError instanceof Error ? chartError.message : "no se pudo guardar"}`);
        }
      }
      // Lo que la evolución da por terminado y sigue pendiente en el presupuesto se marca realizado (salvo lo que el profesional destildó).
      for (const advance of detail && !voiceOriginRef.current ? advances : []) {
        const link = advance.closable;
        if (!link || keepPending.has(linkKey(link))) continue;
        try {
          await once("plan-done:" + linkKey(link), () => advanceBudget(link.budgetId, { action: "setBudgetItemDone", index: link.index, done: true, doneOn: attentionDate || chileTodayIso() }));
        } catch (lineError) { lineBudgetFailed = true; lineMessages.push(`No se pudo confirmar el avance del plan N° ${link.budgetId}: ${lineError instanceof Error ? lineError.message : "error"}`); }
      }
      // Líneas por pieza: lo realizado avanza su ítem (Iniciada/Terminada); nunca lo diagnosticado o planificado.
      const closedByAdvances = new Set(advances.flatMap((advance) => advance.closable && !keepPending.has(linkKey(advance.closable)) ? [linkKey(advance.closable)] : []));
      const lineDate = attentionDate || chileTodayIso();
      for (const line of detail && !voiceOriginRef.current ? lines : []) {
        // En la revisión simultánea el presupuesto es solo una referencia.
        if (simultaneousLine(line)) continue;
        const match = line.match;
        if (line.kind !== "realizado" || !match || match.to === match.from || closedByAdvances.has(`${match.budgetId}:${match.index}`)) continue;
        try {
          await once(`line-status:${match.budgetId}:${match.index}:${match.to}`, () => advanceBudget(match.budgetId, { action: "setBudgetItemStatus", index: match.index, status: match.to, date: lineDate }));
          lineMessages.push(`«${match.label}» quedó ${STATUS_WORD[match.to]}.`);
        } catch (lineError) { lineBudgetFailed = true; lineMessages.push(`No se pudo avanzar «${match.label}»: ${lineError instanceof Error ? lineError.message : "error"}`); }
      }
      const toBudget = budgetize && !voiceOriginRef.current ? lines.filter((line) => line.canBudget && lineSelected.has(line.id)) : [];
      if (toBudget.length) {
        const prices = arancel ?? await fetch("/api/aranceles", { credentials: "same-origin" }).then((r) => r.ok ? r.json() as Promise<{ prices?: Record<string, number> }> : { prices: {} }).then((d) => d.prices ?? {}).catch(() => ({}));
        const items = toBudget.flatMap((line) => budgetItemsFor(line, prices, lineDate));
        const selectedBudget = lineTarget === "new" ? null : openBudgets.find((b) => String(b.id) === lineTarget);
        const target = selectedBudget?.id ?? null;
        try {
          const appendVersion = target === null ? undefined : budgetVersions.get(target);
          if (lineTarget !== "new" && (!selectedBudget || selectedBudget.editable === false || !appendVersion)) throw new Error("El presupuesto seleccionado ya no está disponible para editar. Revisa el plan antes de añadir prestaciones.");
          const savedId = await once(`line-budget:${target ?? "new"}:${items.map((i) => i.label).join("|")}`, async () => (await persist({ action: "addBudgetItems", patientId, budgetId: target, items, title: `Presupuesto ${lineDate.split("-").reverse().join("-")}`, clinicalDate: lineDate, ...(selectedBudget ? { expectedBudgetVersion: appendVersion } : {}) })).budget?.id);
          if (!savedId || (target !== null && savedId !== target)) throw new Error("No se pudo confirmar el folio de las prestaciones añadidas.");
          const noPrice = items.filter((i) => !i.amount).length;
          lineMessages.push(`${items.length} prestación(es) presupuestada(s) ${target ? `en «${openBudgets.find((b) => b.id === target)?.title}»` : "en un presupuesto nuevo"}${noPrice ? `; ${noPrice} sin valor en tu arancel (complétalo en el presupuesto)` : ""}.`);
        } catch (lineError) { lineBudgetFailed = true; lineMessages.push(`No se pudo presupuestar: ${lineError instanceof Error ? lineError.message : "error"}`); }
      }
      // Un plan por opción dictada (la primera es el principal, las demás son alternativas), con todas sus prestaciones y fases.
      const budgetGroups = new Map<string, typeof acceptedBudgets>();
      for (const item of acceptedBudgets) budgetGroups.set(item.option ?? "", [...(budgetGroups.get(item.option ?? "") ?? []), item]);
      let mainBudgetId: number | undefined;
      for (const [option, group] of budgetGroups) {
        const items = group.map((entry) => ({ label: entry.label, amount: entry.amount, ...(entry.phase ? { phase: entry.phase } : {}), ...(entry.catalogCode ? { code: entry.catalogCode } : {}) }));
        const title = option ? `${group[0].title} · Opción ${option}` : group[0].title;
        const parentBudgetId = mainBudgetId;
        const id = await once("budget:" + option + ":" + group.map((entry) => entry.id + ":" + entry.label + ":" + entry.amount).join("|"), async () => (await persist({ action: "addBudget", patientId, title, items, ...(attentionDate ? { clinicalDate: attentionDate } : {}), ...(parentBudgetId ? { parentBudgetId } : {}) })).budget?.id);
        if (id) {
          if (!mainBudgetId) mainBudgetId = id;
          for (const entry of group) savedBudgetByProposal.set(entry.id, id);
        }
      }
      for (const item of acceptedPayments) {
        const proposalMatch = /^proposal:(.+)$/.exec(item.budgetSelection);
        const existingMatch = /^existing:(\d+)$/.exec(item.budgetSelection);
        const budgetId = proposalMatch ? savedBudgetByProposal.get(proposalMatch[1]) ?? null : existingMatch ? Number(existingMatch[1]) : null;
        const savedId = await once(item.key, async () => (await persist({ action: "addPayment", patientId, amount: item.amount, method: item.method, concept: item.concept, budgetId, requestId: (session.current + ":" + item.key).slice(0, 80) })).payment?.id);
        savedPayments.push({ amount: item.amount, method: item.method, savedId });
      }
      for (const item of acceptedAppointments) {
        const savedId = await once(item.key, async () => (await persist({ action: "addAppointment", patientId, day: item.day, time: item.time, reason: item.reason })).appointment?.id);
        savedAppointments.push({ day: item.day, time: item.time, reason: item.reason, savedId });
      }
      let controlId: number | undefined;
      if (acceptedControl) {
        const control = acceptedControl;
        controlId = await once(`control:${control.dueOn}:${control.reason}`, async () => (await saveControl({ patientId, dueOn: control.dueOn, reason: control.reason, note: control.note, evolutionId: savedNote?.id ?? null })).id);
      }
      if (acceptedPriorEndo.length && onPriorEndo) {
        if(voiceCommitContext.current&&!voiceCommitContext.current())throw new Error("Cambió la ficha antes de registrar la endodoncia previa.");
        await once(`endo-previa:${acceptedPriorEndo.map((item) => `${item.tooth}/${item.year.trim()}`).join(",")}`, async () => { await onPriorEndo(acceptedPriorEndo.map((item) => ({ tooth: item.tooth, year: item.year.trim() }))); return undefined; });
      }
      if (savePerio) {
        const key = `perio:${JSON.stringify(perioReadings)}:${JSON.stringify(perioMobility)}:${JSON.stringify(perioRecessions)}:${JSON.stringify(perioClassification)}`;
        examId = await once(key, async () => (await persist({ action: "savePerio", patientId, ...(savedNote?.id ? { evolutionId: savedNote.id } : {}), teeth: buildDictatedPerio(perioReadings, perioMobility, perioRecessions), ...(perioClassification ? { classification: perioClassification } : {}), ...(attentionDate ? { clinicalDate: attentionDate } : {}) })).exam?.id);
      }
      if (fichaUpdate && patient) {
        // Solo alergias y antecedentes: la identidad (nombre, RUT, teléfono, correo) no se reenvía ni se revalida desde el dictado.
        await persist({ action: "updatePatient", patientId, allergies: fichaUpdate.allergies, history: fichaUpdate.history });
      }
      // Solo la nota: la relectura hecha después de escribirla ya la comprueba. Otra descarga completa sumaba unos 3 segundos por voz.
      const onlyNote = !!voiceOriginRef.current && !chartPlan.length && !acceptedBudgets.length && !acceptedPayments.length && !acceptedAppointments.length &&
        !acceptedControl && !acceptedPriorEndo.length && !savePerio && !fichaUpdate;
      // Una cita o un control también cambian la agenda: ahí sí se relee todo.
      const finalRead = onlyNote && readBack ? readBack : await reload(undefined, !voiceOriginRef.current || acceptedAppointments.length > 0 || !!acceptedControl);
      const noteConfirmed = !!savedNote && finalRead.notes.some((note) => note.patientId === patientId && (savedNote?.id ? note.id === savedNote.id : note.title === savedNote?.title) && note.body === savedNote?.body);
      let check = verifyDictationSave({
        patientId,
        before,
        note: savedNote,
        accepted: writtenTeeth,
        budgets: acceptedBudgets,
        savedBudgetIds: acceptedBudgets.map((entry) => savedBudgetByProposal.get(entry.id)),
        payments: savedPayments,
        appointments: savedAppointments,
        perio: savePerio ? { examId, readings: perioReadings, mobility: perioMobility, recessions: perioRecessions } : null,
      }, {
        notes: finalRead.notes,
        budgets: finalRead.budgets,
        toothStatuses: finalRead.toothStatuses,
        payments: finalRead.payments ?? [],
        appointments: finalRead.appointments,
        periodontalExams: finalRead.periodontalExams,
      });
      if (savedNote?.id && dxTags.length) {
        const rereadNote = finalRead.notes.find((entry) => entry.id === savedNote?.id);
        if (!rereadNote || !sameDiagnosisTags(dxTags, rereadNote.diagnoses ?? [])) check = { ok: false, messages: [...check.messages, "Los diagnósticos releídos de la evolución no coinciden con los aceptados."] };
        else check = { ...check, messages: [...check.messages, `${dxTags.length} diagnóstico(s) de la evolución guardados y releídos.`] };
      }
      if (fichaUpdate) {
        const reread = finalRead.patients.find((entry) => entry.id === patientId);
        if (!reread || reread.allergies !== fichaUpdate.allergies || reread.history !== fichaUpdate.history) check = { ok: false, messages: [...check.messages, "Alergias o antecedentes releídos no coinciden con lo aceptado."] };
        else check = { ...check, messages: [...check.messages, "Alergias y antecedentes de la ficha actualizados y releídos."] };
      }
      if (acceptedControl) check = controlId
        ? { ...check, messages: [...check.messages, `Próximo control programado y agendado para el ${acceptedControl.dueOn.split("-").reverse().join("-")} a las 09:00 (${acceptedControl.reason}).`] }
        : { ok: false, messages: [...check.messages, "No se pudo confirmar el próximo control."] };
      if (mobileVoiceCurrent) {
        for (const step of chartPlan) {
          if (!reviewDetailMatches(step,finalRead.toothStatuses[patientId] ?? {teeth:{},surfaces:{}}))
            chartFailures.push("Falta comprobar el detalle de FDI " + formatFdi(step.tooth) + (step.action==="setToothSurface" ? " cara " + step.surface : "") + ".");
        }
      }
      // Un comprobante parcial puede deberse a otra sección. Verificar el conjunto dental por separado.
      if(onMarks && writtenTeeth.length){
        try {
          const dental=verifyDictationSave({patientId,before,note:null,accepted:writtenTeeth,budgets:[]},
            {notes:[],budgets:[],toothStatuses:finalRead.toothStatuses});
          const complete=dental.ok && !chartFailures.length && chartPlan.every(step=>
            reviewDetailMatches(step,finalRead.toothStatuses[patientId] ?? {teeth:{},surfaces:{}}));
          onMarks(writtenTeeth.length,complete?writtenTeeth.length:null);
        }catch{/* La medición no condiciona el guardado. */}
      }
      if (chartFailures.length) check = { ok: false, messages: [...check.messages, ...chartFailures] };
      if (lineMessages.length) check = { ...check, ok: check.ok && !lineBudgetFailed, messages: [...check.messages, ...lineMessages] };
      if (reviewWarnings.length) check = { ...check, messages: [...check.messages, `${saveEvolution ? "La evolución" : "La ficha"} quedó guardada; algunos campos opcionales siguen pendientes de revisión.`] };
      onApplied(finalRead);
      savedSinceOpen.current = true;
      setResult(check);
      if (check.ok && savedNote && savedNote.body === finalBody) {
        void learnReview(exactReviewNote(savedNote,expectedReviewDate,patientId,finalRead.notes),expectedReviewDate,savedNote.title,finalBody);
      }
      void logFeedback();
      { const shown = originalProposal.current?.proposal.corrected?.text; if (shown && workingText && shown !== workingText) teachPersonalGlossary(shown, workingText, patientName, glossaryScope.current); }
      // Solo lo que de verdad quedó sin guardar. Lo que el profesional rechazó a propósito y las preguntas que ya
      // se mostraron antes de guardar no se repiten aquí: demasiadas alertas le suman carga (principio de diseño 1).
      const pendingReviewItems = [
        ...reviewWarnings,
        ...(chartLater ? [] : teeth).filter((item) => item.decision !== "accepted" && item.incompleteCaries).map((item) => `${item.numberingLabel}${item.surface ? ` · ${surfaceLabel[item.surface]}` : ""}: ${item.kind === "surface" ? findingText(item.finding) : item.kind === "crown" ? "Corona" : item.status} — incompleto.`),
        ...fichaItems.filter((item) => item.decision === "accepted" && !patient).map((item) => `${fichaLabel[item.field]}: ${item.text} — no se pasó a la ficha.`),
        ...perioItems.filter((item) => item.decision !== "accepted" && item.pending).map((item) => `Sondaje FDI ${item.toothText}${item.site ? ` ${item.site}` : ""}${item.depthText ? ` ${item.depthText} mm` : ""} — incompleto, no se guardó.`),
        ...(!saveEvolution && dxPlan?.tags.length ? ["Los diagnósticos aceptados no se guardaron porque no se generó evolución."] : []),
        ...(!saveEvolution ? ["El dictado no generó texto de evolución; los campos estructurados aceptados se guardaron por separado."] : []),
      ];
      setNotRecorded(pendingReviewItems);
      if (voiceOriginRef.current && voiceReceiptRef.current) {
        const exactId = exactReviewNote(savedNote,expectedReviewDate,patientId,finalRead.notes);
        const confirmedClass = !perioClassification || !!examId && (finalRead.periodontalExams[patientId] ?? []).some(exam=>exam.id===examId && exam.classification?.system===perioClassification.system && exam.classification?.stage===perioClassification.stage && exam.classification?.grade===perioClassification.grade && exam.classification?.extent===perioClassification.extent);
        const pendingCount = pendingReviewItems.length + (confirmedClass ? 0 : 1) + acceptedPriorEndo.length;
        voiceReceiptRef.current = completeReviewReceipt(voiceReceiptRef.current.reviewId,exactId,check.ok && confirmedClass && acceptedPriorEndo.length===0,pendingCount);
        if (mobileVoiceCurrent && chartFailures.length && voiceReceiptRef.current.stage==="partial")
          voiceReceiptRef.current.message += " No repitas la nota. " + chartFailures.join(" ");
        if(voiceReceiptRef.current.verified){
          const checked:NonNullable<ReviewReceipt["checkedSteps"]>=[];
          if(writtenTeeth.length)checked.push("odontograma");
          if(savedPayments.length&&savedPayments.every(row=>row.savedId))checked.push("pago");
          if(savedAppointments.length&&savedAppointments.every(row=>row.savedId))checked.push("cita");
          if(acceptedBudgets.length&&acceptedBudgets.every(row=>savedBudgetByProposal.get(row.id)))checked.push("presupuesto");
          voiceReceiptRef.current.checkedSteps=checked;
        }
      }
      if (!check.ok) setFormError(noteConfirmed ? "La evolución se guardó y se releyó. Revisa las diferencias en los campos opcionales." : "La relectura no confirmó todo lo aceptado. Revisa el estado detallado antes de volver a guardar.");
    } catch (cause) {
      const errorMessage = cause instanceof Error ? cause.message : "No se pudo completar el guardado.";
      let recovered: Awaited<ReturnType<typeof reload>> | null = null;
      try { recovered = await reload(); onApplied(recovered); } catch { /* la ficha visible puede seguir en el estado anterior */ }
      const noteRecovered = !!savedNote && !!recovered?.notes.some((note) => note.patientId === patientId && (savedNote?.id ? note.id === savedNote.id : note.title === savedNote?.title) && note.body === savedNote?.body);
      if (voiceOriginRef.current && voiceReceiptRef.current) {
        const exactId = exactReviewNote(savedNote,expectedReviewDate,patientId,recovered?.notes ?? []);
        voiceReceiptRef.current = completeReviewReceipt(voiceReceiptRef.current.reviewId,exactId,false,Math.max(1,reviewWarnings.length));
      }
      if (noteRecovered) {
        savedSinceOpen.current = true;
        setResult({ ok: false, messages: ["La evolución clínica se guardó y se releyó; algunos datos opcionales no se completaron.", ...chartFailures, errorMessage] });
        setNotRecorded([...reviewWarnings, "Hay campos estructurados pendientes. Revisa la ficha antes de volver a guardar."]);
        setFormError("");
      } else {
        setFormError([...chartFailures, errorMessage].join(" "));
      }
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const proposal = literalFallback ? undefined : outcome?.proposal;
  const restorativeIds = new Set(proposal ? performedFaces(proposal).map(i=>i.id) : []);
  const restored = teeth.filter(item=>restorativeIds.has(item.id) && item.finding?.condition==="restored");
  const reviewRestorations = restorationReview(restored.flatMap(item=>{
    const tooth=parseDisplayedFdi(item.toothText);
    return tooth && item.decision==="accepted" && !item.advisory && !item.conflict ? [{...item,tooth}]:[];
  }),openBudgets);
  const simultaneousLine=(line:EvolutionLine)=>line.kind==="realizado"&&line.category==="obturacion"&&restored.some(item=>item.tooth===line.tooth);
  const otherLines=lines.filter(line=>!simultaneousLine(line));
  const anestheticLine=evolutionBody.match(/(?:^|\n)Anestesia[ \t]*[:.]?[ \t]*\n?([^\n]+)/iu)?.[1];
  const budgetableSelected = lines.filter((line) => line.canBudget && lineSelected.has(line.id)).length;
  // El riel de herramientas de cada evolución abre este dictado («Dictar»).
  useEffect(() => {
    if (!prominent) return;
    const openFromRail = (event: Event) => {
      const evolutionId = Number((event as CustomEvent<{ evolutionId?: number }>).detail?.evolutionId);
      const note = Number.isSafeInteger(evolutionId) ? notesRef.current.find((item) => item.id === evolutionId && item.status !== "anulada") : undefined;
      setAmend(note ? { id: note.id, title: note.title, body: note.body, clinicalDate: note.clinicalDate, label: sessionLabel(note) } : null);
      setOpen(true);
    };
    window.addEventListener("gd-open-dictation", openFromRail);
    return () => window.removeEventListener("gd-open-dictation", openFromRail);
  }, [prominent]);
  // El orquestador llama al mismo revisor de la ficha. Una sola ejecución con edad, odontograma y sensibilidad.
  // Nunca sustituir una revisión abierta, ni confirmar que el motor terminó antes de su respuesta.
  const voiceReviewOpenRef = useRef(false);
  voiceReviewOpenRef.current = open || saving || structuring || listening || transcribing || !!answering || !!changesAsk || (Boolean(transcript.trim()) && !savedSinceOpen.current);
  const prepareVoiceReviewRef = useRef<(request: LiveDictationRequest) => Promise<LiveDictationResult>>(async () => ({prepared:false,shown:false,saved:false,message:"Revisor no disponible."}));
  prepareVoiceReviewRef.current = async request => {
    if (request.patientId !== patientId || !request.isCurrent() || voiceReviewOpenRef.current || structureBusyRef.current || saveInFlightRef.current || savedSinceOpen.current || noteOnlyAttempt.current) return {prepared:false,shown:false,saved:false,message:"Hay una revisión pendiente o cambió la ficha; no se procesó otro relato."};
    // «Sumar a esta sesión» por voz: la misma atención guardada, el mismo motor y el mismo guardado que la ventana a mano.
    const sessionNote = request.evolutionId === undefined ? undefined : notesRef.current.find(item => item.id === request.evolutionId && item.status !== "anulada");
    if (request.evolutionId !== undefined && !sessionNote) return {prepared:false,shown:false,saved:false,message:"No encontré esa evolución vigente en esta ficha. Busca el ID con list_patient_evolutions; no se procesó el relato."};
    const source = request.originalTranscript || request.transcript;
    firstReading.current = { patientId,source,input:request.transcript,initial:"",latest:source };
    demoReading.current = source.trim()===EXAMPLE;
    voiceReviewOpenRef.current = true;
    voiceOriginRef.current = true;
    mobileVoiceReview.current = request.mobileHandsFree === true;
    setVoiceBackground(request.mobileBackground === true);
    voiceRevisionRef.current.clear();
    voiceChartRef.current = null;
    const reviewId = crypto.randomUUID();
    voiceReceiptRef.current = {reviewId,stage:"processing",saved:false,verified:false,message:"El motor está preparando la revisión."};
    voiceTargetRef.current = sessionNote ? { id: sessionNote.id, title: sessionNote.title, body: sessionNote.body, clinicalDate: sessionNote.clinicalDate, label: sessionLabel(sessionNote) } : null;
    setAmend(voiceTargetRef.current);
    setTranscript(request.transcript);
    // Al sumar, la fecha es la de esa atención (así la relectura compara la misma fecha).
    setAttentionDate((sessionNote ? sessionNote.clinicalDate ?? sessionNote.date : request.clinicalDate) ?? "");
    // Al sumar a una atención guardada, su texto conserva la hora que ya tenga.
    keepAttentionTime(!sessionNote && validAttentionTime(request.clinicalTime) ? request.clinicalTime : "");
    setOpen(true);
    const current=()=>request.isCurrent()&&voiceReceiptRef.current?.reviewId===reviewId;
    const data = await structure(request.transcript, true, current, request.onAccepted, sessionNote?.body);
    if(!current())return {prepared:false,shown:false,saved:false,message:"Cambió la ficha o la revisión; comprueba el dictado antes de repetirlo."};
    if (!data || data === "correction_failed") setTranscript(source);
    if (!data) return {reviewId,prepared:false,shown:!request.mobileBackground,saved:false,transcriptPreserved:true,reason:"dictation_unconfirmed",message:"Se conserva el relato en esta revisión. Sin resultado confirmado, no anuncies una caída ni guardes. Para reintentar, consulta get_clinical_review_plan y usa amend_clinical_review con el mismo reviewId y el relato íntegro."};
    if (data === "correction_failed") return {reviewId,prepared:true,shown:!request.mobileBackground,saved:false,motorFailed:true,handedToFicha:true,message:"El motor clínico no corrigió el texto. Consulta get_clinical_review_plan del mismo reviewId para ofrecer guardar el dictado literal con advertencia y confirmación profesional. No abras otro borrador ni apliques campos estructurados."};
    return {reviewId,prepared:true,shown:!request.mobileBackground,saved:false,handedToFicha:true,clinicalDate:(sessionNote ? sessionNote.clinicalDate ?? sessionNote.date : request.clinicalDate) ?? chileTodayIso(),...(sessionNote?{addsToEvolutionId:sessionNote.id,addsToSession:sessionLabel(sessionNote)}:{}),clarifications:data.proposal.clarifications ?? [],pendingStructuredChanges:{odontogram:data.proposal.odontogram.length,perio:data.proposal.perio.length,diagnoses:(data.proposal.diagnoses ?? []).length},diagnoses:(data.proposal.diagnoses ?? []).map(item=>({code:item.code,cie11:item.code,cie10:item.code ? icd10For(item.code) || null : null,title:item.title,tooth:item.tooth??null})),next:"get_clinical_review_plan",message:"Propuesta preparada una sola vez en el revisor clínico de la ficha. Lee get_clinical_review_plan con este reviewId: di en corto cómo quedó y pregunta de una vez si la guardas, con los avisos; no repases las dudas del motor. Con el sí, save_clinical_review con su saveOffer.confirmationId. Los pagos, presupuestos y citas no se ejecutan desde este dictado de voz. No se ha guardado nada."};
  };
  useEffect(() => {
    const showReview = () => { if (voiceOriginRef.current && voiceReviewOpenRef.current) setVoiceBackground(false); };
    window.addEventListener("gd-niza-show-clinical-review", showReview);
    return () => window.removeEventListener("gd-niza-show-clinical-review", showReview);
  }, []);
  // Una edición del relato en la revisión de Niza vuelve al mismo motor, no crea otro borrador.
  const voiceAmendNowRef = useRef(false);
  useEffect(() => {
    if (!open || !voiceOriginRef.current || voiceReceiptRef.current?.stage !== "awaiting_review" ||
        outcome || structuring || listening || transcribing || answering || saving || transcript.trim().length < 3) return;
    // Una corrección dictada a Niza llega entera: no hay que esperar a que termine de teclear.
    const timer = setTimeout(() => { voiceAmendNowRef.current = false; if (!structureBusyRef.current && !saveInFlightRef.current) void structure(transcript); }, voiceAmendNowRef.current ? 50 : 900);
    return () => clearTimeout(timer);
    // El motor usa el contexto vigente al cambiar el relato.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transcript, outcome, structuring, listening, transcribing, answering, saving]);
  // La decisión de guardar solo la nota queda en el mismo registro clínico, sin escrituras estructuradas.
  // Guarda solo la nota (sin odontograma ni campos estructurados). Desde el 15-dic-2026 el texto guardado es la evolución tal cual:
  // ya no se le agrega la «Constancia de revisión profesional» con la lista de avisos (Luis: «eliminemos tantas advertencias de las
  // evoluciones»). Los avisos se ven en la ventana antes de guardar; no quedan escritos en la evolución.
  const saveNoteWithWarnings = async (isCurrent: () => boolean = () => true, justRead?: Reload) => {
    const reviewedBody = literalFallback ? transcript.trim() : evolutionBody.trim();
    // Desde el 20-dic-2026 también sirve para «Sumar a esta sesión» abierta por Niza: lo nuevo se suma a esa misma evolución.
    if (!open || (!outcome && !literalFallback) || patientBlocked || (amend && !voiceOriginRef.current) || !reviewedBody ||
        saving || structuring || listening || transcribing || answering || changesAsk ||
        saveInFlightRef.current || savedSinceOpen.current || noteOnlyAttempt.current || !isCurrent()) return;
    saveInFlightRef.current = true;
    setSaving(true);
    setFormError("");
    const date = (amend ? amend.clinicalDate : undefined) || attentionDate || chileTodayIso();
    const title = amend ? amend.title : literalFallback ? "Evolución dictada" : evolutionTitle.trim() || "Evolución dictada";
    const body = amend ? mergeIntoSession(amend.body, reviewedBody) : reviewedBody;
    const reviewId = voiceOriginRef.current ? voiceReceiptRef.current?.reviewId : undefined;
    let attempted = false;
    try {
      // Por voz la ficha se acaba de releer justo antes (voiceSaveRef): no se repite esa lectura completa.
      const fresh = justRead ?? await reload();
      if (!isCurrent() || !fresh.patients.some(row => row.id === patientId)) throw new Error("La ficha cambió antes del guardado.");
      requestId.current ||= crypto.randomUUID();
      noteOnlyAttempt.current = true;
      attempted = true;
      updateVoiceReceipt("saving", "Guardando únicamente la evolución.");
      const saved = amend
        ? (await persist({action:"updateEvolution",patientId,evolutionId:amend.id,title,body,expectedBody:amend.body}), {note:{id:amend.id}})
        : reviewId ? await writeReviewNote({patientId,title,body,clinicalDate:date,requestId:requestId.current,noteOnly:true},professionalScope??"",persist)
        : await persist({action:"addNote",patientId,title,body,clinicalDate:date,requestId:requestId.current});
      const reread = await reload();
      onApplied(reread);
      const exactId = exactReviewNote(saved.note ? {...saved.note,title,body} : null,date,patientId,reread.notes);
      if (!exactId) throw new Error("No se pudo confirmar la nota por ID, fecha y texto.");
      void learnReview(exactId,date,title,body);
      savedSinceOpen.current = true;
      if (reviewId) voiceReceiptRef.current = completeNoteOnlyReceipt(reviewId,exactId);
      setResult({ok:true,messages:["Evolución guardada y releída. No se aplicaron cambios estructurados."]});
      setNotRecorded(["Los cambios estructurados quedaron pendientes por decisión del profesional."]);
    } catch (cause) {
      if (attempted) updateVoiceReceipt("uncertain","No se verificó la escritura; revisa la ficha antes de repetir.");
      setFormError((cause instanceof Error ? cause.message : "Error de guardado.") + (attempted ? " Revisa la ficha antes de repetir; puede haberse guardado." : ""));
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };
  const voiceChartRef = useRef<{patientId:number;professionalScope:string;evolutionId:number;items:ChartStep["items"];shown:typeof odontogram}|null>(null);
  useEffect(()=>{voiceChartRef.current=null;},[patientId,professionalScope]);
  const voicePlanRef = useRef<()=>VoiceReviewPlan>(()=>({found:false,ready:false,reviewId:"",message:"Sin revisión."}));
  const voiceSaveRef = useRef<(request:VoiceSaveRequest)=>Promise<Record<string,unknown>>>(async()=>({saved:false,message:"Sin revisión."}));
  const getVoicePlan = (): VoiceReviewPlan => {
    const receipt=voiceReceiptRef.current;
    if (!voiceOriginRef.current || !receipt || !open) return {found:false,ready:false,reviewId:receipt?.reviewId ?? "",message:"No hay una revisión de voz abierta."};
    if (publishedAttempt !== correctionAttempt.current || structureBusyRef.current || receipt.stage==="processing") {
      return {found:true,ready:false,inProgress:true,reviewId:receipt.reviewId,message:"Se está preparando la revisión. Vuelve a consultar get_clinical_review_plan con el mismo reviewId."};
    }
    if (literalFallback) {
      const blockedReasons:string[]=[];
      if (receipt.stage!=="proposal" || saving || saveInFlightRef.current || structuring || structureBusyRef.current || changesAsk || listening || transcribing || answering || noteOnlyAttempt.current || savedSinceOpen.current) blockedReasons.push("La revisión está ocupada o ya se guardó.");
      if (patientBlocked) blockedReasons.push("Confirma la identidad del paciente.");
      if (!transcript.trim()) blockedReasons.push("El dictado está vacío.");
      const clinicalDate=amend?.clinicalDate||attentionDate||chileTodayIso(), title=amend?.title||"Evolución dictada", body=transcript.trim(), warnings=[literalWarning];
      const revision=voiceRevisionRef.current.issue({professionalScope,reviewId:receipt.reviewId,patientId,clinicalDate,title,body,warnings,blockedReasons,patientConfirmed,literalFallback:true});
      return {found:true,ready:blockedReasons.length===0,reviewId:receipt.reviewId,revision,patientName,clinicalDate,...(amend?{addsToSession:amend.label||clinicalDate}:{}),transcript:transcript.trim(),title,body,changes:{noteOnly:true},noteOnly:true,literalFallback:true,warnings,blockedReasons,message:blockedReasons.length ? blockedReasons.join(" ") : "Ofrece reintentar o guardar el dictado literal; pide confirmación. No se aplican campos estructurados."};
    }
    if (!outcome) return {found:true,ready:false,inProgress:receipt.stage==="awaiting_review",reviewId:receipt.reviewId,transcript:transcript.trim(),
      message:receipt.stage==="awaiting_review" ? "Espera la actualización de la misma revisión." : "El relato se conserva sin resultado confirmado. Reintenta con amend_clinical_review y este mismo relato y reviewId. No abras otro borrador."};
    const blockedReasons:string[]=[];
    if (receipt.stage!=="proposal" || saving || saveInFlightRef.current || structuring || structureBusyRef.current || changesAsk || listening || transcribing || answering) blockedReasons.push("La revisión está ocupada, pendiente o ya fue guardada.");
    if (patientBlocked) blockedReasons.push("Confirma la identidad del paciente.");
    if (outcome.aiError || !evolutionBody.trim() || noteOnlyAttempt.current || savedSinceOpen.current) blockedReasons.push("No hay una evolución válida para guardar.");
    const hardBlockCount = blockedReasons.length;
    if (contradictions.length) blockedReasons.push("Hay contradicciones clínicas con el odontograma.");
    const optionalQuestions=optionalRestorationQuestions(outcome.proposal);
    // Avisos de la nota: se leen y se confirman, no son fallos técnicos ni autorización de receta.
    const warnings = [
      ...outcome.proposal.clarifications.filter(question=>!optionalQuestions.some(q=>q.question===question)).map(question => "Aclaración pendiente: " + question),
      ...fidelity.map(flag => "Fidelidad (" + flag.kind + "): " + flag.found),
      ...(outcome.proposal.itemWarnings ?? []),
    ];
    // Las decisiones estructuradas de diagnóstico conservan su revisión específica.
    if (outcome.proposal.diagnosisPrompts?.some(prompt=>!optionalQuestions.includes(prompt)&&!answeredDxPrompts.includes(prompt.id))) blockedReasons.push("Hay diagnósticos que requieren aclaración; revisa los campos estructurados.");
    const accepted = teeth.filter(item=>item.decision==="accepted");
    const corrected = accepted.flatMap(item=>{
      const tooth=parseDisplayedFdi(item.toothText);
      if (!tooth || item.incompleteCaries || item.conflict || item.advisory) {blockedReasons.push("Hay una pieza o hallazgo que requiere revisión.");return [];}
      const next={...item,tooth,numberingLabel:tooth===item.tooth?item.numberingLabel:`FDI ${formatFdi(tooth)}`,numbering:tooth===item.tooth?item.numbering:"FDI" as const};
      if (reviewIssue(next)) blockedReasons.push("Hay una superficie o procedimiento incompleto.");
      return [next];
    });
    const cards=cardsFromChanges(corrected,odontogram as never);
    if (cards.some(card=>card.review||card.askMaterial)) blockedReasons.push("El odontograma contiene advertencias o coronas sin material; no se aceptan automáticamente.");
    const targets=corrected.map(item=>item.kind==="surface"?`surface:${item.tooth}:${item.surface}`:`${item.kind}:${item.tooth}`);
    if (new Set(targets).size!==targets.length) blockedReasons.push("Hay cambios duplicados o incompatibles en una pieza.");
    const diagnoses=diagnosisPlan(corrected);
    if ("error" in diagnoses) blockedReasons.push(diagnoses.error);
    if (perioItems.some(item=>item.decision==="accepted"&&(!parseDisplayedFdi(item.toothText)||!item.site||item.depthText.trim()===""||!Number.isInteger(Number(item.depthText))||Number(item.depthText)<0||Number(item.depthText)>20))) blockedReasons.push("Hay sondajes incompletos.");
    // Las piezas no van en esta propuesta: se preguntan aparte cuando la evolución ya está guardada.
    const next=chartStep(teeth,odontogram as never,contradictions);
    const changes={odontogram:[],...(reviewRestorations.length?{restorations:reviewRestorations,budgetReadOnly:true}:{}),diagnoses:"error" in diagnoses?[]:diagnoses.tags,periodontal:perioItems.filter(item=>item.decision==="accepted"),mobility:mobilityItems.filter(item=>item.decision==="accepted"),recessions:recessionItems.filter(item=>item.decision==="accepted"),classification:classItem?.decision==="accepted"?classItem:null,ficha:fichaItems.filter(item=>item.decision==="accepted"),priorEndo:priorEndoItems.filter(item=>item.decision==="accepted"),prestaciones:prestItems.filter(item=>item.decision==="accepted"),excludedChart:teeth.filter(item=>item.decision!=="accepted").length};
    const clinicalDate=amend?.clinicalDate||attentionDate||chileTodayIso();
    const title=amend?.title||evolutionTitle.trim()||"Evolución dictada";
    const snapshot={professionalScope,reviewId:receipt.reviewId,patientId,clinicalDate,title,body:evolutionBody,changes,teeth,dxItems,perioItems,mobilityItems,recessionItems,classItem,fichaItems,priorEndoItems,prestItems,patientConfirmed,chart:chartReviewState(odontogram),history:patient?.history,allergies:patient?.allergies,blockedReasons,warnings};
    const noteOnly = hardBlockCount === 0 && (warnings.length > 0 || blockedReasons.length > 0);
    const allWarnings = noteOnly ? [...new Set([...warnings,...blockedReasons])] : warnings;
    const revision=voiceRevisionRef.current.issue({...snapshot,noteOnly,allWarnings});
    return {found:true,reviewId:receipt.reviewId,revision,ready:hardBlockCount===0,patientName,clinicalDate,...(attentionTime&&evolutionBody.includes(attentionTimeLine(attentionTime))?{clinicalTime:attentionTime}:{}),...(amend?{addsToSession:amend.label||clinicalDate}:{}),transcript:transcript.trim(),title,body:evolutionBody,changes:noteOnly?{noteOnly:true}:changes,noteOnly,...(next.question||next.needs.length?{chartNext:true}:{}),warnings:allWarnings,blockedReasons:hardBlockCount?blockedReasons.slice(0,hardBlockCount):[],message:hardBlockCount?"Hay un bloqueo de identidad, estado o validez.":noteOnly?"Lee la nota y los avisos. Ofrece corregir o guardar igualmente SOLO la evolución, sin aplicar campos estructurados.":"Lee la evolución; pide confirmación para esta revisión exacta. El odontograma se pregunta después."};
  };
  voicePlanRef.current=getVoicePlan;
  // Corrección por voz del relato de la revisión que abrió Niza: mismo reviewId, el motor la vuelve a ordenar (efecto de arriba).
  const voiceAmendRef = useRef<(request:LiveAmendRequest)=>Record<string,unknown>>(()=>({updated:false,message:"Sin revisión."}));
  voiceAmendRef.current=request=>{
    const receipt=voiceReceiptRef.current;
    if (request.patientId!==patientId || !voiceOriginRef.current || !open || !receipt || receipt.reviewId!==request.reviewId) return {updated:false,message:"No está abierta esa revisión exacta en la ficha; no se cambió nada ni se abrió otra."};
    if (saving || saveInFlightRef.current || structuring || structureBusyRef.current || listening || transcribing || !!answering || savedSinceOpen.current || noteOnlyAttempt.current || receipt.stage==="saving") return {updated:false,reviewId:receipt.reviewId,message:"La revisión está ocupada o ya se guardó; espera y vuelve a leer get_clinical_review_plan."};
    const newDate=request.clinicalDate!==undefined&&request.clinicalDate!==(attentionDate||chileTodayIso())?request.clinicalDate:undefined;
    if (newDate&&amend) return {updated:false,reviewId:receipt.reviewId,message:"Se está sumando a una atención ya guardada: conserva su fecha."};
    if (newDate) setAttentionDate(newDate);
    const newTime=!amend&&validAttentionTime(request.clinicalTime)&&request.clinicalTime!==attentionTimeRef.current;
    if (newTime) keepAttentionTime(request.clinicalTime!);
    if (newDate&&!newTime&&request.transcript===transcript.trim()) return {updated:true,reviewId:receipt.reviewId,saved:false,clinicalDate:newDate,message:"Fecha corregida en la misma revisión. Lee get_clinical_review_plan del mismo reviewId y ofrece guardar. No se guardó nada."};
    if (request.transcript===transcript.trim() && !outcome) {
      voiceRevisionRef.current.clear();
      void structure(transcript, false, () => voiceReceiptRef.current?.reviewId === receipt.reviewId);
      return {updated:true,reviewId:receipt.reviewId,saved:false,message:"Reintentando la corrección del mismo relato. Consulta get_clinical_review_plan de esta revisión."};
    }
    if (!newTime&&request.transcript===transcript.trim()) return {updated:false,reviewId:receipt.reviewId,message:"El relato corregido es igual al actual; no hay nada que volver a ordenar."};
    voiceAmendNowRef.current=true;
    setTranscript(request.transcript);
    resetReview();
    return {updated:true,reviewId:receipt.reviewId,saved:false,message:"Relato corregido en la misma revisión; el motor lo vuelve a ordenar. Lee get_clinical_review_plan del mismo reviewId (inProgress=true = sigue trabajando). No se guardó nada."};
  };
  voiceSaveRef.current=async request=>{
    const current=voicePlanRef.current();
    const initial=checkReviewRequest(request,current,patientId);
    if(initial)return reviewBlock(request,initial,"Cambió la propuesta o la ficha. Léela y vuelve a confirmar.");
    if(request.canCommit?.()===false)return reviewBlock(request,request.commitProblem?.()??"review_commit_turn","La orden ya no está vigente.");
    const before=chartReviewState(odontogram);
    let fresh:Reload;
    const started=performance.now();
    let scopeChanged=false;
    try {
      fresh=await readReviewSnapshot(()=>reload(()=>{scopeChanged=true;}),
        ()=>!scopeChanged&&request.isCurrent()&&request.canCommit?.()!==false,request.audit);
    }
    catch {return reviewBlock(request,scopeChanged?"review_read_scope":"review_read_failed","No se pudo releer la ficha antes de guardar. No se inició ninguna escritura.");}
    request.audit?.("review_pre_read","ok",performance.now()-started);
    // Voz nueva cuyas palabras aún no llegan puede ser un «no»: se espera un momento antes de escribir.
    await request.settle?.();
    const latest=voicePlanRef.current();
    const problem=checkReread(request,latest,patientId,fresh,before,patient?.history??"",patient?.allergies??"");
    if(problem)return reviewBlock(request,problem,"Cambió la ficha, la propuesta o la orden antes de guardar. Relee la revisión antes de confirmar.");
    request.audit?.("review_commit_check","ok");
    const next=literalFallback?null:chartStep(teeth,(fresh.toothStatuses[patientId]??odontogram) as never,contradictions);
    const shown=fresh.toothStatuses[patientId]??odontogram;
    voiceChartRef.current=null;
    const approvedIds=new Set(teeth.filter(item=>item.decision==="accepted").map(item=>item.id));
    // El mismo guardado clínico: IDs de la propuesta exacta ya confirmada, sin abrir la hoja de confirmación de odontograma.
    voiceCommitContext.current=request.isCurrent;
    try{
      if (latest.noteOnly) await saveNoteWithWarnings(request.isCurrent, fresh);
      else await confirm(false,approvedIds,undefined,mobileVoiceReview.current?request.isCurrent:undefined,request.onMarks,true);
    }finally{voiceCommitContext.current=undefined;}
    const receipt=voiceReceiptRef.current;
    if (!receipt || receipt.reviewId!==request.reviewId || !["verified","partial","uncertain","failed"].includes(receipt.stage)) return {...reviewBlock(request,"review_commit_receipt","No se confirmó el guardado. Lee el estado de la revisión antes de repetirlo."),verified:false,verificationFailed:true};
    if(receipt.stage==="failed"||receipt.stage==="uncertain")request.audit?.(receipt.stage==="failed"?"review_commit_failed":"review_commit_uncertain","blocked");
    // Segundo paso: las piezas dictadas quedan esperando su propia pregunta, ligadas a la evolución recién guardada.
    if(receipt.saved&&receipt.evolutionId&&next?.items.length&&professionalScope)
      voiceChartRef.current={patientId,professionalScope,evolutionId:receipt.evolutionId,items:next.items,shown};
    const output={...reviewStatusOutput(receipt),...(receipt.saved&&next&&(next.question||next.needs.length)?{chartNext:{question:next.question,needs:next.needs}}:{})};
    // Guardada por voz (aunque queden avisos o cambios pendientes, que Niza ya dice desde este comprobante): la ventana se cierra
    // sola para no tapar la ficha ni el micrófono (Luis, 14-dic-2026: «Niza no sabe cerrar ventanas emergentes después de guardar»).
    // El comprobante sigue disponible en get_clinical_review_status. Si no se pudo verificar, la ventana queda abierta para revisarla.
    if (!voiceSavedClosesWindow(receipt.stage)) return output;
    setTimeout(()=>closeRef.current(), VOICE_SAVED_CLOSE_MS);
    return {...output,windowClosed:true};
  };
  // El «sí» al segundo paso: escribe solo esas piezas, sin pisar las que cambiaron, y las relee.
  const voiceApplyChartRef = useRef<(request:VoiceChartRequest)=>Promise<Record<string,unknown>>>(async()=>({saved:false,message:"Sin cambios pendientes."}));
  voiceApplyChartRef.current=async request=>{
    const step=voiceChartRef.current;
    if(!step||step.evolutionId!==request.evolutionId||step.patientId!==request.patientId||step.patientId!==patientId||
       step.professionalScope!==professionalScope||!request.isCurrent())
      return {saved:false,verified:false,blocked:true,executed:false,message:"Esos cambios ya no están pendientes. Relee el odontograma antes de repetir."};
    // La ventana ya puede estar cerrada. Las dos lecturas y cada petición de
    // escritura siguen ligadas a la identidad que confirmó la evolución.
    const sameReview=()=>voiceChartRef.current===step&&request.isCurrent();
    const current=()=>sameReview()&&request.canCommit();
    const readChart=()=>reload(()=>{
      if(voiceChartRef.current===step)voiceChartRef.current=null;
    },false,step.professionalScope);
    let writeStarted=false;
    try{
      const fresh=await readChart();
      if(!current()||!fresh.notes.some(note=>note.id===step.evolutionId&&note.patientId===patientId&&note.status!=="anulada"))
        return {saved:false,verified:false,blocked:true,message:"La orden o la ficha cambió. No se marcó nada."};
      const before=fresh.toothStatuses[patientId]??odontogram;
      const result=await applyAcceptedChanges({patientId,noteId:step.evolutionId,shown:step.shown as never,chart:before as never,accepted:step.items,save:async action=>{
        if(!current())throw new Error("Se detuvo antes de marcar esta pieza.");
        writeStarted=true;
        await persist({...action,expectedBudgetScope:step.professionalScope});
        return {};
      }});
      const after=await readChart();
      if(!sameReview())return chartWriteFailure(writeStarted,current);
      onApplied(after);
      const accepted=step.items.filter(item=>result.applied.includes(item.tooth));
      const check=verifyDictationSave({patientId,before,note:null,accepted,budgets:[]},{notes:[],budgets:[],toothStatuses:after.toothStatuses});
      const done=accepted.length>0&&check.ok&&!result.pending.length;
      if(done)voiceChartRef.current=null;
      const teeth=[...new Set(step.items.map(item=>item.tooth))].length;
      return {saved:done,verified:done,patientId,evolutionId:step.evolutionId,total:teeth,applied:check.ok?result.applied.length:0,...(result.pending.length?{failed:result.pending}:{}),
        ...(!done&&writeStarted?{partial:true}:{}),
        message:done?"Odontograma marcado y releído, ligado a la evolución. Di en una frase qué piezas quedaron; no preguntes nada más."
          :result.pending.length?"No quedó todo marcado. Di qué pieza faltó y por qué: "+result.pending.join(" "):"No se pudo comprobar el odontograma. Reléelo antes de repetir."};
    }catch{
      return chartWriteFailure(writeStarted,current);
    }
  };
  // Propuesta de Niza sin guardar: aunque su ventana esté oculta o cerrada, su relato ocupa el revisor.
  const voicePendingRef = useRef<()=>PendingReview|null>(()=>null);
  voicePendingRef.current=()=>{
    const receipt=voiceReceiptRef.current;
    if (!voiceOriginRef.current || !receipt || !voiceReviewOpenRef.current || !["proposal","awaiting_review","correction_pending"].includes(receipt.stage) || saving || structuring || listening || transcribing || answering ||
        saveInFlightRef.current || structureBusyRef.current || savedSinceOpen.current || noteOnlyAttempt.current) return null;
    return {patientId,reviewId:receipt.reviewId,patientName,
      ...(receipt.stage==="correction_pending" ? {correctionPending:true} : literalFallback ? {literalFallback:true} : {})};
  };
  // Si cerraron la ventana sin guardar, el relato sigue ahí: se retoma la misma revisión, oculta en el teléfono, para poder guardarla.
  const voiceResumeRef = useRef<(background:boolean)=>void>(()=>undefined);
  voiceResumeRef.current=background=>{
    if (open || !voicePendingRef.current()) return;
    setAmend(voiceTargetRef.current);
    setVoiceBackground(background);
    setOpen(true);
  };
  const voiceDiscardRef = useRef<(reviewId:string)=>boolean>(()=>false);
  voiceDiscardRef.current=reviewId=>{
    if (voicePendingRef.current()?.reviewId!==reviewId) return false;
    // Mismo vaciado que al cerrar una revisión terminada.
    savedSinceOpen.current=true;
    close();
    voiceReceiptRef.current=null;
    return true;
  };
  useEffect(() => {
    if (!prominent) return;
    return liveDictationBridge.register({patientId, pending:()=>voicePendingRef.current(),discard:reviewId=>voiceDiscardRef.current(reviewId),resume:background=>voiceResumeRef.current(background),isOpen:()=>voiceReviewOpenRef.current, prepare:request=>prepareVoiceReviewRef.current(request),receipt:()=>voiceReceiptRef.current,plan:()=>voicePlanRef.current(),save:request=>voiceSaveRef.current(request),chart:request=>voiceApplyChartRef.current(request),amend:request=>voiceAmendRef.current(request)});
  }, [prominent, patientId]);
  // Guardado limpio (releído y sin avisos): la hoja se cierra sola tras unos segundos; así el profesional no tiene que pulsar «Cerrar»
  // (principio de diseño 2). Si quedó algo que revisar, la hoja sigue abierta. Cerrar a mano sigue funcionando igual.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || !result?.ok || notRecorded.length > 0) return;
    const timer = setTimeout(() => closeRef.current(), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open, result, notRecorded]);
  // Arancel propio (valores por código) para presupuestar las líneas: se lee una vez al aparecer líneas.
  useEffect(() => {
    if (!lines.some((line) => line.canBudget) || arancel) return;
    let alive = true;
    void fetch("/api/aranceles", { credentials: "same-origin" }).then((r) => r.ok ? r.json() as Promise<{ prices?: Record<string, number> }> : { prices: {} }).then((d) => { if (alive) setArancel(d.prices ?? {}); }).catch(() => undefined);
    return () => { alive = false; };
  }, [lines, arancel]);
  const missing = useMemo(() => proposal ? missingData(proposal) : [], [proposal]);
  // Fidelidad: datos de la nota (pieza, cara, cifra, material, fármaco, color, pasos) que no están en lo dicho.
  // Se recalcula mientras el profesional edita: si borra o corrige el dato, el aviso desaparece.
  const fidelity = useMemo(() => proposal?.evolution
    ? noteFidelity(evolutionBody, [proposal.transcript ?? "", proposal.corrected?.text ?? "", ...Object.values(answers), attentionTime ? attentionTimeLine(attentionTime) : ""])
    : [], [proposal, evolutionBody, answers, attentionTime]);
  // Tratamientos por pieza que esta evolución hace avanzar (según sus «Procedimientos realizados» y lo ya registrado).
  const advances = useMemo(() => {
    if (!evolutionBody.trim()) return [];
    const prior = notes.flatMap((note) => procedureSessions(note.body ?? "", (note as { clinicalDate?: string }).clinicalDate, note.id));
    return treatmentAdvances(prior, plannedItems, procedureSessions(evolutionBody, attentionDate || chileTodayIso()))
      .filter(a=>!a.key.endsWith(":obturacion") || !restored.some(item=>item.tooth===a.tooth));
  }, [evolutionBody, notes, plannedItems, attentionDate, restored]);
  // Corrección con voz: la app solo habla si el profesional lo autoriza. Guardado en este navegador; por defecto SIN voz.
  const [speakAlerts, setSpeakAlerts] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { if (window.localStorage.getItem("dictation.voiceCorrection") === "on") setSpeakAlerts(true); } catch { /* sin almacenamiento */ } }, []);
  const toggleSpeak = () => {
    const next = !speakAlerts;
    setSpeakAlerts(next);
    try { window.localStorage.setItem("dictation.voiceCorrection", next ? "on" : "off"); } catch { /* sin almacenamiento */ }
    if (!next && typeof window !== "undefined") window.speechSynthesis?.cancel();
  };
  const alertPhrases = useMemo(() => proposal ? spokenAlerts(proposal.clarifications, missing) : [], [proposal, missing]);
  const [speechBlocked, setSpeechBlocked] = useState(false);
  const speakNow = () => {
    setSpeechBlocked(false);
    speakPhrases(alertPhrases, () => setSpeechBlocked(true));
  };
  const announced = useRef<unknown>(null);
  useEffect(() => {
    // Si el relato vino de Niza, ella lee las dudas con su voz: la voz del navegador no habla encima (una sola voz).
    if (!speakAlerts || !proposal || listening || voiceOriginRef.current || announced.current === proposal) return;
    announced.current = proposal;
    const isTail = (phrase: string) => /^Y \d+ avisos? más en pantalla\.$/.test(phrase);
    const fresh = alertPhrases.filter((phrase) => !isTail(phrase) && !spokenBefore.current.has(phrase.toLowerCase()));
    if (!fresh.length) return;
    for (const phrase of fresh) spokenBefore.current.add(phrase.toLowerCase());
    setSpeechBlocked(false);
    speakPhrases([...fresh, ...alertPhrases.filter(isTail)], () => setSpeechBlocked(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal, speakAlerts, listening]);
  useEffect(() => () => { if (typeof window !== "undefined") window.speechSynthesis?.cancel(); }, []);
  // Diagnósticos de la última evolución vigente de la ficha: se pueden vincular sin volver a dictarlos.
  const currentChartDiagnoses = useMemo(
    () => (notes.find((note) => (note.diagnoses?.length ?? 0) > 0 && !/anul/i.test(note.status ?? ""))?.diagnoses ?? [])
      .filter((tag): tag is Partial<EvolutionDiagnosisTag> & { title: string } => typeof tag.title === "string" && tag.title.length > 0),
    [notes],
  );
  const noticeList = proposal ? evolutionNotices({
    procedures: proposal.procedures?.length ?? 0,
    acceptedTeeth: teeth.filter((item) => item.decision === "accepted").length,
    perio: perioItems.filter((item) => item.decision === "accepted").length,
    diagnoses: dxItems.filter((item) => item.decision === "accepted").length + cariesDiagnoses(teeth.filter((item) => item.decision === "accepted")).filter((item) => item.code.startsWith("DA08.0")).length,
    budget: proposal.budget.length,
    planInBody: /^Plan de tratamiento$/m.test(proposal.evolution?.body ?? ""),
    chartHasPlan: budgetOptions.length > 0,
    hasBody: Boolean(proposal.evolution?.body?.trim()),
  }, dismissedNotices) : [];
  const dismissNotice = (key: EvolutionNoticeKey) => setDismissedNotices((current) => new Set(current).add(key));
  const linkChartDiagnosis = (tag: Partial<EvolutionDiagnosisTag> & { title: string }) => {
    setDxItems((current) => current.some((entry) => entry.code === (tag.code ?? "") && entry.title === tag.title && entry.toothText === (tag.tooth ? formatFdi(tag.tooth) : ""))
      ? current
      : [...current, { id: `dx-ficha-${Date.now()}-${current.length}`, code: tag.code ?? "", title: tag.title, label: tag.title, evidence: "Diagnóstico vigente de la ficha", origin: "manual" as const, decision: "accepted" as const, tooth: tag.tooth ?? undefined, toothText: tag.tooth ? formatFdi(tag.tooth) : "", findings: tag.findings ?? "", findingsText: tag.findings ?? "", codeSearch: "" }]);
  };

  /** Diagnósticos aceptados: caries derivadas del odontograma aceptado + etiquetas revisadas. */
  function diagnosisPlan(acceptedTeeth: OdontogramChange[]): { items: DiagnosisItem[]; tags: EvolutionDiagnosisTag[] } | { error: string } {
    const caries = cariesDiagnoses(acceptedTeeth).filter((item) => item.code.startsWith("DA08.0"));
    const pulpTeeth = new Set(acceptedTeeth.filter((item) => item.finding?.condition === "caries" && item.finding.depth === "pulpar").map((item) => item.tooth));
    const reviewed: DiagnosisItem[] = [];
    for (const item of dxItems) {
      if (item.decision !== "accepted") continue;
      const tooth = item.toothText.trim() ? parseDisplayedFdi(item.toothText) : undefined;
      if (tooth === null || tooth === 0) return { error: `Revisa la pieza FDI del diagnóstico «${item.title}» (por ejemplo 2.6) o déjala vacía.` };
      // La sugerencia por caries pulpar solo vale si esa caries pulpar sigue aceptada.
      if (item.suggested?.from === "caries-pulpar" && (!tooth || !pulpTeeth.has(tooth))) continue;
      // These review-only fields are deliberately dropped from the persisted diagnosis.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { decision: _d, toothText: _t, findingsText, codeSearch: _c, ...rest } = item;
      reviewed.push({ ...rest, tooth, findings: findingsText.trim() });
    }
    const items = [...caries, ...reviewed].map((item) => ({ ...item, label: diagnosisLabel(item) }));
    const parsed = sanitizeDiagnosisTags(items.map((item) => ({ code: item.code, title: item.title, tooth: item.tooth ?? null, findings: item.findings ?? "", evidence: item.evidence ?? "", origin: item.origin ?? "manual", suggestedFrom: item.suggested?.from ?? null })));
    if ("error" in parsed) return parsed;
    return { items, tags: parsed.tags };
  }

  const addManualDiagnosis = (code: string, title: string, tooth?: number) => {
    setDxItems((current) => [...current, { id: `dx-manual-${Date.now()}`, code, title, label: title, evidence: "", origin: "manual", decision: "accepted", toothText: tooth ? formatFdi(tooth) : "", findingsText: "", codeSearch: "", ...(tooth ? { tooth } : {}) }]);
    setDxSearch("");
  };
  const answerDxPrompt = (promptId: string, code: string, title: string, tooth?: number) => {
    setDxItems((current) => withoutAutoProposal(current, tooth));
    addManualDiagnosis(code, title, tooth);
    setAnsweredDxPrompts((current) => [...current, promptId]);
  };
  const shownClarifications = proposal ? proposal.clarifications.filter((question) => !(proposal.diagnosisPrompts ?? []).some((prompt) => prompt.question === question)) : [];
  const contradictions = useMemo(() => (proposal ? clinicalContradictions(proposal, teeth) : []), [proposal, teeth]);
  const updateDx = (id: string, patch: Partial<ReviewDiagnosis>) => setDxItems((current) => current.map((entry) => entry.id === id ? { ...entry, ...patch } : entry));

  // Al llegar la corrección (botón o Niza), la ventana baja sola al marco verde de la nota redactada.
  const evolutionSectionRef = useRef<HTMLElement | null>(null);
  const userScrollAt = useRef<number | null>(null);
  const markUserScroll = () => { userScrollAt.current = Date.now(); };
  useEffect(() => {
    if (!open || !outcome?.proposal.evolution) return;
    const frame = requestAnimationFrame(() => {
      const target = evolutionSectionRef.current;
      if (!target) return;
      const sinceUserScrollMs = userScrollAt.current === null ? null : Date.now() - userScrollAt.current;
      if (!shouldScrollToReview({ hasEvolution: true, editing: isEditingElement(document.activeElement as HTMLInputElement | null), sinceUserScrollMs })) return;
      const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView(reviewScrollOptions(reduceMotion));
    });
    return () => cancelAnimationFrame(frame);
  }, [open, outcome]);

  useEffect(() => {
    if (!listening || !transcriptBoxRef.current) return;
    transcriptBoxRef.current.scrollTop = transcriptBoxRef.current.scrollHeight;
  }, [listening, transcript, interim]);

  return <>
    {prominent
      ? <Button type="button" size="lg" className="fx-shine fx-shine-hover h-auto min-h-14 shrink-0 whitespace-normal rounded-xl bg-gradient-to-br from-[#6c5883] via-[#594775] to-[#4b3b62] px-6 py-3 text-base font-bold shadow-[0_10px_30px_-12px_rgba(89,71,117,.7)] transition-all duration-300 hover:-translate-y-1 hover:from-[#725f89] hover:via-[#614e7c] hover:to-[#524167] hover:shadow-[0_18px_38px_-18px_rgba(89,71,117,.72)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#594775] sm:text-lg" onClick={() => { setAmend(null); setOpen(true); }} data-testid="dictation-open" aria-label={`Dictar una evolución nueva en la ficha de ${patientName}`}><Mic className="mr-2 size-6 max-sm:mr-0 max-sm:size-5" /><span className="max-sm:hidden">Dictar nueva evolución</span></Button>
      : <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="dictation-open"><Mic className="mr-2 size-4" />Dictar</Button>}
    <Dialog open={open && !voiceBackground} onOpenChange={(next) => { if (!next) close(); else setOpen(true); }}>
      <DialogContent data-live-saved={result?.ok ? "true" : undefined} data-mobile-voice-review={mobileVoiceReview.current && voiceOriginRef.current && !result?.ok ? "active" : undefined} onWheel={markUserScroll} onTouchMove={markUserScroll} onKeyDown={(event) => { if (SCROLL_KEYS.has(event.key) && !isEditingElement(event.target as HTMLInputElement)) markUserScroll(); }} data-back={listening || transcribing || answering !== null || audioRetry !== null ? "retener" : undefined} className="w-[min(96vw,1120px)] max-h-[94vh] supports-[height:1dvh]:max-h-[94dvh] overflow-y-auto overflow-x-hidden overscroll-contain bg-white pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-5xl lg:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{amend ? "Sumar a esta sesión" : "Dictado de una sesión nueva"}</DialogTitle>
          <DialogDescription>Nada se guarda hasta que aceptes cada cambio. El ingreso manual sigue disponible.</DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border-2 border-[#594775] bg-[#f3eef8] px-4 py-3 text-[#2d243d]" data-testid="dictation-patient-header">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#594775]">Evolucionando en la ficha de</p>
          <p className="text-xl font-bold leading-tight sm:text-2xl" data-testid="dictation-patient-name">{patientName}</p>
          {patient?.rut ? <p className="mt-0.5 text-sm font-semibold text-[#4b3f5e]" data-testid="dictation-patient-rut">{validRut(patient.rut) ? `RUT ${formatRut(patient.rut)}` : `Documento ${patient.rut}`}</p> : <p className="mt-0.5 text-sm text-[#646072]">Sin RUT registrado</p>}
        </div>
        {amend
          ? <div className="rounded-xl border-2 border-[#594775] bg-[#f6efe8] p-3 text-sm text-[#4b3f5e]" role="status" data-testid="dictation-amend-banner">
              <p className="font-semibold">Estás sumando a la atención{amend.label ? ` del ${amend.label}` : ""}.</p>
              <p className="mt-1 text-xs leading-5">Lo que dictes se agrega a esa misma sesión; lo ya guardado no se reemplaza y la IA evita repetirlo. Para registrar otra sesión, usa «Dictar nueva sesión».</p>
              <button type="button" className="mt-1 text-xs font-semibold underline" onClick={() => { if (!evolutionBody.trim() || window.confirm("¿Pasar a una sesión nueva? Se conserva lo dictado en pantalla.")) setAmend(null); }} data-testid="dictation-amend-switch">Mejor registrar una sesión nueva</button>
            </div>
          : <p className="rounded-xl bg-[#f7f4f4] px-3 py-2 text-xs text-[#646072]" data-testid="dictation-new-banner">Se registrará como una sesión nueva. Para sumar a una atención ya guardada, usa «Esta sesión» en su barra de herramientas.</p>}
        <div className="space-y-4 text-sm">
          {!supported && <p className="rounded-lg bg-[#f8f2ed] p-3 leading-6 text-[#4b3f5e]" role="status">{unsupportedMessage}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="lg" className={`h-16 w-full flex-1 whitespace-normal text-lg font-semibold shadow-md sm:min-w-64 ${listening ? "bg-[#594775] ring-4 ring-[#bcb7d0] hover:bg-[#4b3f5e]" : "bg-[#594775] hover:bg-[#4b3b62]"}`} disabled={transcribing || !!answering} onClick={listening ? stop : () => void start()} aria-pressed={listening} data-testid="dictation-mic">
              {listening ? <><span className="mr-3 size-3 shrink-0 animate-pulse rounded-full bg-[#ef895f]" aria-hidden="true" /><MicOff className="mr-2 size-6" />Detener · {clock(elapsed)} / {clock(MAX_DICTATION_MS)}</> : <><Mic className="mr-2 size-6" />{transcript.trim() ? "Añadir al dictado" : "Dictar"}</>}
            </Button>
            <Button type="button" variant="outline" onClick={() => { stopWithoutCorrecting(); firstReading.current = null; demoReading.current = true; setTranscript(EXAMPLE); setInterim(""); resetReview(); }} data-testid="dictation-example">Cargar ejemplo</Button>
            <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={transcribing || structuring || listening || transcript.trim().length < 3} onClick={() => void structure(transcript)} data-testid="dictation-structure"><Sparkles className="mr-2 size-4" aria-hidden="true" />{structuring ? "Corrigiendo texto…" : outcome ? "Volver a corregir texto" : "Corregir texto"}</Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Corrección del dictado" data-testid="dictation-correction-options">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#594775]">Corrección</span>
              <Button type="button" size="sm" variant="outline" className="bg-white" aria-pressed={speakAlerts} onClick={toggleSpeak} data-testid="dictation-voice-toggle">{speakAlerts ? "🔊 Con voz" : "🔇 Sin voz"}</Button>
              <Button type="button" size="sm" variant="outline" className="bg-white" aria-pressed={reviewLevel === "full"} onClick={toggleReviewLevel} data-testid="dictation-review-toggle" title={reviewLevel === "basic" ? "Solo detecta diagnóstico, procedimientos y plan" : "Segunda opinión de la IA y todos los avisos"}>{reviewLevel === "basic" ? "Revisión básica" : "Revisión completa"}</Button>
            </div>
            <details className="text-xs text-[#594775]">
              <summary className="cursor-pointer font-medium hover:underline">¿Cómo funciona el dictado? (máx. 4 min por toma)</summary>
              <p className="mt-2 max-w-xl rounded-lg bg-sky-50 p-3 leading-5 text-sky-950" role="note">{AUDIO_DICTATION_NOTICE} Dicta libre: «punto» o «punto aparte» separa frases.</p>
            </details>
          </div>
          {structuring && <div role="alert" aria-live="assertive" className="flex items-start gap-3 rounded-lg border-2 border-red-600 bg-red-600 p-3 text-white shadow-md" data-testid="dictation-correcting"><span className="mt-0.5 size-5 shrink-0 animate-spin rounded-full border-2 border-white border-t-transparent motion-reduce:animate-none" aria-hidden="true" /><div><p className="font-bold uppercase tracking-wide">La IA está corrigiendo</p><p className="mt-0.5 text-sm">Está rectificando y ordenando clínicamente tu dictado. No guardes todavía: espera a que termine y revisa la nota.</p></div></div>}
          {transcribing && <p role="status" aria-live="polite" className="rounded-lg bg-sky-50 p-3 text-base font-medium text-sky-950">Transcribiendo el audio con OpenAI… Espera que aparezca el texto definitivo antes de corregirlo.</p>}
          {previewProblem && !listening && <p role="status" data-testid="preview-problem" className="text-xs text-[#646072]">El texto en vivo no funcionó en este dictado (código: {previewProblem}). El texto final sale del audio completo.</p>}
          {audioRetry && <Button type="button" variant="outline" disabled={transcribing} onClick={() => { setSpeechError(""); (audioRetry === "answer" ? answerEngine.current : engine.current).retry?.(); }}>Reintentar la transcripción del audio</Button>}
          {speechError && <p role="alert" className="text-[#a43542]">{speechError}</p>}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="dictation-transcript-box" className="text-base font-semibold text-[#38304a]">Transcripción del dictado <span className="text-xs font-normal text-[#646072]">{literalFallback ? "(editable; este es el texto que se guardará)" : "(editable; se usa como referencia y no se incorpora tal cual a la evolución)"}</span></label>
              {listening && <span role="status" className="inline-flex items-center gap-2 rounded-full bg-[#f8f2ed] px-3 py-1 text-xs font-semibold text-[#594775]"><span className="size-2.5 animate-pulse rounded-full bg-[#ef895f]" aria-hidden="true" />Grabando · {previewStatus === "live" ? "texto en vivo" : previewStatus === "unavailable" || !hasLivePreview() ? "texto al detener" : "conectando vista previa"}</span>}
            </div>
            <Textarea id="dictation-transcript-box" ref={transcriptBoxRef} data-testid="dictation-transcript" disabled={structuring || saving || noteOnlyAttempt.current || savedSinceOpen.current} lang="es-CL" rows={7} className={`min-h-52 sm:min-h-64 max-h-[48vh] w-full min-w-0 max-w-full overflow-y-auto rounded-xl border-2 p-4 text-lg leading-relaxed font-medium text-[#2d243d] shadow-xs md:text-xl ${listening ? "border-[#594775] bg-[#fcf9f7]" : "border-[#dbd3cc] bg-[#fefcfb] focus-visible:border-[#594775] focus-visible:bg-white"}`} autoCapitalize="sentences" autoCorrect="off" spellCheck={false} value={interim ? `${transcript} ${interim}`.trim() : transcript} onChange={(event) => { if (listening || transcribing) stopWithoutCorrecting(); if (!event.target.value.trim()) { firstReading.current = null; demoReading.current = false; } setTranscript(event.target.value); setInterim(""); if (literalFallback) { setPatientConfirmed(false); voiceRevisionRef.current.clear(); updateVoiceReceipt("proposal","Dictado literal editado; lee y confirma el texto actualizado."); } else { resetReview(); } setCommandIgnored(false); }} placeholder={hasLivePreview() ? "Habla o escribe tu dictado aquí: verás tus palabras en letra grande mientras dictas y al detener OpenAI afinará los términos clínicos." : "Habla o escribe tu dictado aquí: al detener aparece el texto con los términos clínicos."} />
          </div>
          {command && onAnnul && !structuring && <VoiceCommandCard key={command.evidence} command={command} notes={notes} patientName={patientName} onConfirm={onAnnul} onDismiss={() => { setCommandIgnored(true); void structure(transcript); }} />}
          {formError && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-950" data-testid="dictation-error">
            <p>{formError}</p>
            {!outcome && !structuring && lastStructured.trim().length >= 3 && <Button type="button" size="sm" variant="outline" className="mt-2 bg-white" onClick={() => void structure(transcript)} data-testid="dictation-retry">Reintentar corrección</Button>}
          </div>}
          {literalFallback && patientWarnings.length > 0 && <label className="flex items-start gap-2 rounded-lg border border-rose-400 p-3 text-sm"><input type="checkbox" checked={patientConfirmed} onChange={(event)=>setPatientConfirmed(event.target.checked)} data-testid="dictation-literal-patient-confirm" /><span>Confirmo que este dictado corresponde a {patientName}. {patientWarnings.join(" ")}</span></label>}
          {literalFallback && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Puedes corregir el dictado en el cuadro de transcripción. Se guardará exactamente ese texto, con la constancia de revisión, sin aplicar cambios estructurados.</p>}
          {literalFallback && !amend && <label className="block text-xs text-[#6e6b7b]">Fecha de atención (opcional; vacío = hoy)<Input type="date" aria-label="Fecha de atención" value={attentionDate} max={chileDay(new Date().toISOString())} onChange={event=>setAttentionDate(event.target.value)} disabled={saving || noteOnlyAttempt.current || savedSinceOpen.current} /></label>}
          {outcome?.aiError && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950" data-testid="dictation-ai-failed">
            <p className="font-medium">La IA no corrigió este dictado: {outcome.aiError}.</p>
            <p className="mt-1 text-xs leading-5">El único texto editable para guardar es la transcripción de arriba. Revísala o reintenta la corrección.</p>
            <Button type="button" size="sm" variant="outline" className="mt-2 bg-white" disabled={transcribing || structuring} onClick={() => void structure(transcript)} data-testid="dictation-retry-ai">{structuring ? "Corrigiendo con IA…" : "Reintentar con IA"}</Button>
          </div>}
          {outcome && !outcome.aiError && outcome.aiNote && <p className="text-xs text-[#6e6b7b]" data-testid="dictation-ai-provider">{outcome.aiNote}</p>}
          {outcome && !outcome.aiError && <p className="rounded-lg bg-[#f8f2ed] p-3 leading-6 text-[#4b3f5e]" role="status">{outcome.notice ?? "Revisa la evolución clínica redactada. Los campos estructurados son opcionales y no detienen su guardado."}</p>}
          {proposal && <div className="space-y-4" data-testid="dictation-review">
            {patientVariants.length > 0 && patientWarnings.length === 0 && <p className="rounded-lg bg-[#f8f2ed] p-3 text-xs text-[#4b3f5e]" role="status" data-testid="dictation-patient-variant">{patientVariants.join(" ")}</p>}
            {patientWarnings.length > 0 && <section role="alert" className="rounded-xl border-2 border-rose-400 bg-rose-50 p-4 text-rose-950" data-testid="dictation-patient-warning">
              <h3 className="text-base font-semibold">¿Es el paciente correcto?</h3>
              <p className="mt-1 text-sm">La ficha abierta es de <strong>{patientName}</strong>{patient?.rut ? ` (${validRut(patient.rut) ? `RUT ${formatRut(patient.rut)}` : `documento ${patient.rut}`})` : ""}.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{patientWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              <label className="mt-3 flex items-start gap-2 text-sm font-medium">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={patientConfirmed} onChange={(event) => setPatientConfirmed(event.target.checked)} data-testid="dictation-patient-confirm" />
                <span>Confirmo que este dictado corresponde a {patientName}. Si no, cierra y abre la ficha correcta.</span>
              </label>
            </section>}
            <section ref={evolutionSectionRef} className="scroll-mt-4 rounded-xl border border-[#e9e0d8] p-4" data-testid="dictation-evolution">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Evolución clínica de hoy{proposal.evolutionKind ? <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900">{proposal.evolutionKind.label}</span> : null}</h3>
              </div>
              <p className="mt-1 text-xs leading-5 text-[#646072]">Revisa la redacción del diagnóstico, los procedimientos y el plan indicado. Las preguntas y los datos de pago o presupuesto quedan abajo y no bloquean el guardado.</p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-medium text-[#594775]">{amend ? "Ver lo ya guardado en esta sesión (no se reemplaza)" : "Ver última evolución guardada (no se reemplaza)"}</summary>
                <p className="mt-2 whitespace-pre-wrap rounded-lg bg-[#f7f4f4] p-3 text-sm text-[#6e6b7b]">{amend ? `${amend.title}\n${amend.body}` : latestNote ? `${latestNote.title}\n${latestNote.body}` : "Sin evoluciones registradas"}</p>
              </details>
              {proposal.evolution ? <>
                {restored.length>0 && <section data-testid="restoration-review" aria-label="Revisión de obturaciones" className="mt-3 min-w-0 space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm text-teal-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold">Evolución y odontograma</h4>
                    <button type="button" className="rounded-lg border border-teal-300 bg-white px-3 py-2 font-medium" disabled={saving||structuring||savedSinceOpen.current} onClick={()=>{
                      const box=transcriptBoxRef.current;
                      box?.scrollIntoView({block:"center"});box?.focus({preventScroll:true});
                    }}>Corregir dictado</button>
                  </div>
                  {anestheticLine&&<p className="text-sm [overflow-wrap:anywhere]">Anestesia · {anestheticLine}</p>}
                  {reviewRestorations.map(row=><div key={row.tooth} className="min-w-0 rounded-lg bg-white p-3 [overflow-wrap:anywhere]">
                    <p className="font-semibold">Pieza {row.chile} · FDI {row.fdi}</p>
                    <p className="mt-1">Obturación · {row.faces.join(" + ")}</p>
                    <p>Material · {row.materials.join(", ")}</p>
                    <div className="mt-2 border-t border-teal-100 pt-2 text-xs leading-5">
                      {row.matches.length ? <><p className="font-medium">{row.matches.length===1?"Posible prestación abierta":"Hay varias coincidencias"}</p>
                        {row.matches.map(m=><p key={m.folio+"-"+m.index}>N.º {m.folio} · {m.label} · {m.status}</p>)}
                        <p>El presupuesto queda sin cambios.</p></> : "Sin coincidencias abiertas en el presupuesto."}
                    </div>
                  </div>)}
                  {restored.some(i=>i.advisory||i.conflict||i.decision!=="accepted"||!parseDisplayedFdi(i.toothText))&&<p className="text-amber-900">Hay caras sin confirmar. Revisa los cambios antes de guardar.</p>}
                  {optionalRestorationQuestions(proposal).some(q=>!answeredDxPrompts.includes(q.id))&&<p className="text-xs">Diagnóstico pendiente de revisión. Puedes elegirlo debajo de la nota.</p>}
                  <p className="text-xs leading-5">Si cambias el dictado, vuelve a pulsar «Corregir texto».</p>
                </section>}
                <p className="mt-3 text-sm font-medium text-[#4b3f5e]">Nota clínica redactada · <span className="font-normal text-[#646072]">toca el texto y corrígelo libremente antes de guardar</span></p>
                <Input className="mt-1" aria-label="Título de la evolución" value={evolutionTitle} onChange={(event) => setEvolutionTitle(event.target.value)} />
                {!amend && <label className="mt-2 block text-xs text-[#6e6b7b]">Fecha de atención (opcional; vacío = hoy)
                  <Input className="mt-1 w-full min-w-0 max-w-full" type="date" aria-label="Fecha de atención" max={chileDay(new Date().toISOString())} value={attentionDate} onChange={(event) => setAttentionDate(event.target.value)} />
                </label>}
                <Textarea className="mt-2 min-h-56 w-full min-w-0 max-w-full cursor-text border-2 border-emerald-300 bg-emerald-50 p-4 text-base leading-relaxed focus-visible:border-[#594775] focus-visible:bg-white sm:min-h-64 md:text-lg" aria-label="Cuerpo de la evolución (editable)" spellCheck lang="es" rows={10} value={evolutionBody} onChange={(event) => setEvolutionBody(event.target.value)} data-testid="dictation-evolution-body" />
                {(() => { const mismatch = toothMismatch(evolutionTitle, evolutionBody); return mismatch && <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950" data-testid="dictation-tooth-mismatch">El título menciona la pieza {mismatch.title.join(", ")} pero el texto habla de la pieza {mismatch.body.join(", ")}. Corrige el que esté mal antes de guardar.</p>; })()}
                {fidelity.length > 0 && <section role="status" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="dictation-fidelity">
                  <p className="font-semibold">Revisa: {fidelity.length === 1 ? "1 dato de la nota no aparece" : `${fidelity.length} datos de la nota no aparecen`} en tu dictado</p>
                  <p className="mt-0.5 text-xs">La IA pudo agregarlo. Si es correcto, déjalo; si no, bórralo o corrígelo en el texto y el aviso desaparece.</p>
                  <ul className="mt-2 space-y-1.5">
                    {fidelity.map((flag) => {
                      const at = flag.sentence.indexOf(flag.found);
                      return <li key={`${flag.kind}-${flag.found}`} className="leading-5">
                        <span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide">{FIDELITY_LABEL[flag.kind]}</span>
                        {at >= 0 ? <>{flag.sentence.slice(0, at)}<mark className="rounded bg-amber-300 px-0.5 font-semibold text-amber-950">{flag.found}</mark>{flag.sentence.slice(at + flag.found.length)}</> : <><mark className="rounded bg-amber-300 px-0.5 font-semibold text-amber-950">{flag.found}</mark> · {flag.sentence}</>}
                      </li>;
                    })}
                  </ul>
                  {proposal.transcript && <details className="mt-2"><summary className="cursor-pointer text-xs font-medium text-[#594775]">Ver lo que dictaste</summary><p className="mt-1 whitespace-pre-wrap rounded bg-white p-2 text-xs text-[#4b3f5e]">{proposal.transcript}</p></details>}
                </section>}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#646072]"><span>Una vez guardada, la evolución queda cerrada: solo puede anularse y registrarse otra.</span>{proposal.evolution && (evolutionBody !== proposal.evolution.body || evolutionTitle !== proposal.evolution.title) && <button type="button" className="font-semibold text-[#594775] underline" onClick={() => { if (window.confirm("¿Descartar tus cambios y volver al texto propuesto?")) { setEvolutionTitle(proposal.evolution?.title ?? ""); setEvolutionBody(proposal.evolution?.body ?? ""); } }}>Volver al texto propuesto</button>}</div>
              </> : <p className="mt-3 text-[#6e6b7b]">El dictado no produjo una evolución.</p>}
              {contradictions.length > 0 && <section role="note" className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-950" data-testid="dictation-clinical-contradictions">
                <p className="font-medium">Revisa con el odontograma (no impide guardar):</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 leading-5">
                  {contradictions.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>}
            </section>
            {detail && <>
            {otherLines.length>0 && <EvolutionLinesBlock lines={otherLines} onChange={updated=>setLines([...updated,...lines.filter(simultaneousLine)])} budgets={openBudgets} selected={lineSelected} onToggle={(id) => setLineSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; })} target={lineTarget} onTarget={setLineTarget} disabled={saving || !!result?.ok} onRetooth={(from, to) => setTeeth((current) => current.map((entry) => entry.tooth === from ? { ...entry, tooth: to, toothText: formatFdi(to) } : entry))} />}
            {advances.length > 0 && <section className="rounded-xl border border-[#e9e0d8] p-4" data-testid="dictation-advances">
              <h3 className="font-semibold">Tratamientos que avanza esta evolución</h3>
              <p className="mt-1 text-xs text-[#646072]">Según los procedimientos realizados y lo ya registrado en cada pieza.</p>
              <ul className="mt-2 space-y-2 text-sm">{advances.map((item) => <li key={item.key} className="rounded-lg border border-[#f5ede6] px-3 py-2">
                <span className="font-medium">{item.name} · FDI {formatFdi(item.tooth)}</span>{" "}
                <span className="text-xs text-[#5b5769]">{item.from === "nuevo" ? "nuevo" : item.from} → <strong>{item.to}</strong></span>
                {item.next && <p className="mt-1 text-xs font-medium text-amber-900">{item.next}</p>}
                {item.closable && <label className="mt-2 flex items-start gap-2 text-xs text-[#4b3f5e]"><input type="checkbox" className="mt-0.5" checked={!keepPending.has(linkKey(item.closable))} onChange={(event) => { const key = linkKey(item.closable!); setKeepPending((previous) => { const next = new Set(previous); if (event.target.checked) next.delete(key); else next.add(key); return next; }); }} /><span>Marcar realizada en el presupuesto: «{item.closable.label}»</span></label>}
              </li>)}</ul>
            </section>}
            <section className="rounded-xl border border-[#e9e0d8] p-4" data-testid="dictation-prestaciones">
              <h3 className="font-semibold">Prestaciones realizadas (arancel)</h3>
              <p className="mt-1 text-xs text-[#646072]">Prestaciones del arancel que la app identificó en lo que dictaste hoy (sin montos). Se guardan en la nota. Quita las que no correspondan o agrega otra.</p>
              <ul className="mt-2 space-y-2">
                {prestItems.length === 0 && <li className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-xs text-[#6e6b7b]">No se detectó ninguna prestación; puedes agregarla abajo.</li>}
                {prestItems.map((item) => <li key={item.id} className={`rounded-lg border p-3 ${item.decision === "accepted" ? "border-emerald-200 bg-white" : "border-[#efe9e3] bg-[#fcfaf8] opacity-80"}`} data-testid="dictation-prestacion">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><p className="font-semibold">{prestacionName(item)}</p>{item.evidence && <Evidence text={item.evidence} />}{item.advisory && <p className="mt-1 rounded bg-rose-50 px-2 py-1 text-xs font-medium text-rose-800" data-testid="dictation-prestacion-advisory">Revisión clínica: {item.advisory} Márcala solo si de verdad corresponde.</p>}</div>
                    <div className="flex gap-2"><Decision value={item.decision} onChange={(decision) => setPrestItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, decision } : entry))} /><Button type="button" size="sm" variant="outline" onClick={() => setPrestItems((current) => current.filter((entry) => entry.id !== item.id))}>Quitar</Button></div>
                  </div>
                </li>)}
              </ul>
              <label className="mt-3 block space-y-1 text-xs">Agregar prestación (nombre o código)
                <input className="flex h-9 w-full rounded-md border px-3 text-sm" aria-label="Buscar prestación para agregar" value={prestSearch} onChange={(event) => setPrestSearch(event.target.value)} />
              </label>
              {prestSearch.trim().length >= 2 && <ul className="mt-2 space-y-1">{searchPrestaciones(prestSearch, 6).map((result) => <li key={result.code}><button type="button" className="w-full rounded-md border px-2 py-1 text-left text-xs hover:bg-emerald-50" onClick={() => { setPrestItems((current) => current.some((entry) => entry.code === result.code) ? current : [...current, { id: `pr-manual-${Date.now()}`, code: result.code, name: result.name, tooth: null, evidence: "", decision: "accepted" as const }]); setPrestSearch(""); }}>{result.code} · {result.name}</button></li>)}</ul>}
            </section>
            {((proposal.items ?? []).some((item) => item.tooth || item.kind === "realizado") || (proposal.itemWarnings ?? []).length > 0) && <section className="rounded-xl border border-[#e9e0d8] p-4" data-testid="dictation-items">
              <h3 className="font-semibold">Lista clínica: diagnóstico · plan · realizado</h3>
              <p className="mt-1 text-xs text-[#646072]">De aquí salen el odontograma, el arancel y los diagnósticos. Lo planificado no se marca como hecho.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">{(["diagnostico", "realizado", "plan"] as const).map((kind) => { const list = (proposal.items ?? []).filter((item) => item.kind === kind && (item.tooth || item.category !== "otro")); return <div key={kind} className={`rounded-lg border p-2 text-xs ${kind === "plan" ? "border-dashed border-[#bbb8c8]" : "border-[#f5ede6]"}`} data-testid={`dictation-items-${kind}`}>
                <p className="font-semibold">{kind === "diagnostico" ? "Diagnóstico / hallazgo" : kind === "plan" ? "Plan" : "Realizado hoy"}</p>
                {list.length === 0 ? <p className="mt-1 text-[#6e6b7b]">—</p> : <ul className="mt-1 space-y-1">{list.map((item) => <li key={item.id}>{item.tooth ? `FDI ${formatFdi(item.tooth)}${item.chile ? ` (${item.chile})` : ""} · ` : ""}{item.category === "otro" ? item.what.slice(0, 60) : item.category.replace("_", " ")}{item.grade ? ` grado ${item.grade}` : ""}{item.origin === "ia" ? <span className="text-amber-800"> · por confirmar</span> : null}</li>)}</ul>}
              </div>; })}</div>
              {(proposal.itemWarnings ?? []).length > 0 && <ul className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-950" data-testid="dictation-item-warnings">{(proposal.itemWarnings ?? []).map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            </section>}
            {missing.length > 0 && <section className="rounded-xl border border-[#e9e0d8] bg-white p-3 text-sm text-[#4b3f5e]" data-testid="dictation-missing">
              <p><strong>Falta (opcional):</strong> {missing.join(" · ")}</p>
              <p className="mt-1 text-xs text-[#646072]">No es obligatorio y no impide guardar la evolución. Puedes aclararlo después.</p>
            </section>}
            {noticeList.length > 0 && <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-950" data-testid="dictation-notices">
              <h3 className="font-semibold">Avisos (no impiden guardar)</h3>
              <ul className="mt-2 space-y-3">{noticeList.map((notice) => <li key={notice.key} data-testid={`dictation-notice-${notice.key}`}>
                <p>{notice.text}</p>
                {notice.key === "diagnostico" && currentChartDiagnoses.length > 0 && <div className="mt-2 space-y-1">
                  <p className="text-xs font-medium">Diagnóstico vigente en la ficha:</p>
                  <ul className="flex flex-wrap gap-2">{currentChartDiagnoses.map((tag, index) => <li key={`${tag.code ?? ""}|${tag.title}|${tag.tooth ?? ""}|${index}`}>
                    <Button type="button" size="sm" variant="outline" className="h-auto whitespace-normal bg-white text-left" onClick={() => { linkChartDiagnosis(tag); dismissNotice("diagnostico"); }}>
                      Vincular: {tag.tooth ? `FDI ${formatFdi(tag.tooth)} · ` : ""}{tag.title}{tag.code ? ` (${tag.code})` : ""}
                    </Button>
                  </li>)}</ul>
                </div>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {notice.key === "diagnostico" && <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => document.querySelector<HTMLInputElement>('input[aria-label="Buscar diagnóstico para agregar"]')?.focus()}>Agregarlo ahora</Button>}
                  <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => dismissNotice(notice.key)} data-testid={`dictation-notice-dismiss-${notice.key}`}>No es necesario ahora</Button>
                </div>
              </li>)}</ul>
            </section>}
            {(proposal.diagnosisPrompts ?? []).some((prompt) => !answeredDxPrompts.includes(prompt.id)) && <section className="space-y-2" data-testid="dictation-diagnosis-prompts">
                {(proposal.diagnosisPrompts ?? []).filter((prompt) => !answeredDxPrompts.includes(prompt.id)).map((prompt) => <div key={prompt.id} className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3" data-testid="dictation-diagnosis-prompt">
                  <p className="text-sm font-semibold text-amber-900">{prompt.question}</p>
                  <p className="mt-1 text-xs text-amber-800">Te propongo estos diagnósticos del CIE-11 según lo que describiste. Acepta uno, busca otro abajo u omítelo si no corresponde.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {prompt.options.map((option) => <Button key={option.code} type="button" size="sm" variant="outline" className="h-auto whitespace-normal bg-white text-left" onClick={() => answerDxPrompt(prompt.id, option.code, option.title, prompt.tooth)}><span className="mr-1 font-mono text-[11px]">{option.code}</span>{option.title}</Button>)}
                    <Button type="button" size="sm" variant="ghost" onClick={() => setAnsweredDxPrompts((current) => [...current, prompt.id])}>Omitir</Button>
                  </div>
                </div>)}
            </section>}
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="dictation-speak-alerts">
              {speakAlerts && alertPhrases.length > 0 && <Button type="button" size="sm" variant="outline" className="bg-white" onClick={speakNow}>Repetir avisos</Button>}
              {speechBlocked && <span className="text-xs text-amber-800">El móvil bloqueó el audio automático: toca «Repetir avisos».</span>}
            </div>
            {shownClarifications.length > 0 && <section className="rounded-xl bg-amber-50 p-4 text-amber-950" data-testid="dictation-clarifications">
              <h3 className="font-semibold">Aclaraciones opcionales ({shownClarifications.length})</h3>
              <p className="mt-1 text-xs leading-5">Responde las que quieras, escribiendo o con el micrófono (se apaga solo tras 8 s de silencio, o 1 minuto como máximo), y pulsa «Aplicar respuestas». Lo no respondido no se aplica.</p>
              <ul className="mt-3 space-y-3">{shownClarifications.map((question) => <li key={question}>
                <p className="text-sm">{question}</p>
                <div className="mt-1 flex gap-2">
                  <Input className="bg-white text-base sm:text-sm" disabled={transcribing || answering === question} aria-label={`Respuesta: ${question}`} value={answers[question] ?? ""} onChange={(event) => setAnswers((current) => ({ ...current, [question]: event.target.value }))} placeholder={answering === question ? "Escuchando… se detiene solo" : "Respuesta"} />
                  <Button type="button" variant={answering === question ? "default" : "outline"} size="icon" className={`shrink-0 ${answering === question ? "bg-[#594775] hover:bg-[#4b3b62]" : ""}`} disabled={transcribing || listening} aria-label={answering === question ? "Detener respuesta dictada" : "Dictar respuesta"} aria-pressed={answering === question} onClick={() => void dictateAnswer(question)}>{answering === question ? <MicOff className="size-4" /> : <Mic className="size-4" />}</Button>
                </div>
              </li>)}</ul>
              <Button type="button" className="mt-3 bg-[#594775] hover:bg-[#4b3b62]" disabled={transcribing || structuring || !Object.values(answers).some((value) => value.trim())} onClick={applyAnswers} data-testid="dictation-apply-answers">{structuring ? "Aplicando…" : "Aplicar respuestas"}</Button>
            </section>}
            <details className="rounded-xl border border-[#e9e0d8] bg-white p-3" data-testid="dictation-transcript-review">
              <summary className="cursor-pointer font-medium text-[#4b3f5e]">Ver transcripción y correcciones (opcional)</summary>
              <div className="mt-3">
            <section className="rounded-xl border border-sky-200 bg-sky-50/40 p-4" data-testid="dictation-corrected">
              <h3 className="font-semibold">Texto corregido</h3>
              <p className="mt-1 text-xs leading-5 text-[#646072]">Diccionario clínico e IA corrigen lo mal oído sin agregar datos. Cada cambio queda marcado; lo que la IA quiso cambiar sin respaldo se descarta. Puedes editarlo y volver a proponer.</p>
              {corrections.length > 0 ? <ul className="mt-2 flex flex-wrap gap-2 text-xs" aria-label="Correcciones">
                {corrections.map((item, index) => <li key={`${item.original}-${index}`} className={`rounded-lg px-2 py-1 ${item.applied ? "bg-white" : "bg-amber-50 text-amber-950"}`} title={item.reason}>
                  <span className="text-rose-800 line-through">{item.original}</span> → {item.corrected ? <span className={item.applied ? "font-medium text-emerald-900" : "text-amber-900"}>{item.corrected}</span> : <span className="italic text-[#646072]">omitido</span>}
                  <span className="ml-1 text-[10px] uppercase text-[#6e6b7b]">{item.origin === "ia" ? "IA" : item.origin === "aprendido" ? "tu glosario" : "diccionario"}{item.applied ? "" : " · no aplicado"}</span>
                  {!item.applied && item.reason && <span className="block text-[11px]">{item.reason}</span>}
                </li>)}
              </ul> : null}
              <div className="mt-2"><WordDiffView before={lastStructured || transcript} after={proposal.corrected?.text ?? workingText} testId="dictation-diff" /></div>
              <Textarea className="mt-2 bg-white text-base sm:text-sm" aria-label="Texto corregido (editable)" rows={4} value={workingText} onChange={(event) => setWorkingText(event.target.value)} data-testid="dictation-corrected-text" />
              <Button type="button" variant="outline" size="sm" className="mt-2" disabled={transcribing || structuring || workingText.trim().length < 3} onClick={() => void structure(workingText)}>Volver a proponer con este texto</Button>
              <p className="mt-1 text-[11px] text-[#6e6b7b]">Si editas la transcripción, vuelve a proponer antes de guardar.</p>
            </section>
              </div>
            </details>
            </>}
            <p className="rounded-xl bg-[#faf6f3] p-3 text-sm text-[#4b3f5e]" data-testid="dictation-odontogram-simple">{contradictions.length > 0 && teeth.filter((item) => !item.incompleteCaries).length === 0 ? "No se aplicarán cambios en el odontograma por la contradicción clínica detectada arriba." : "Al guardar verás, en una ventana, qué cambiará en el odontograma para aprobarlo."}</p>
            <section className="space-y-3">
              <h3 className="font-semibold">Periodontograma</h3>
              <p className="text-xs leading-5 text-[#646072]">Lo aceptado se guarda como un examen nuevo con solo los sitios dictados; no reemplaza el examen completo ni infiere margen, furcación, EPB ni clasificación.</p>
              {perioItems.length === 0 && mobilityItems.length === 0 && recessionItems.length === 0 && !classItem && <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-[#6e6b7b]">Sin sondaje en el dictado.</p>}
              {perioItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`} data-testid="dictation-perio">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">FDI {item.toothText} · {item.site ? SITE_LABEL[item.site] : "sitio pendiente"} · {item.depthText ? `${item.depthText} mm` : "mm pendientes"}{item.bleeding ? " · sangrado" : ""}{item.suppuration ? " · supuración" : ""}<OriginBadge origin={item.origin} /></p>
                    <Evidence text={item.evidence} />
                    {item.pending && <p className="mt-1 text-xs font-medium text-amber-800">Incompleto: completa sitio y milímetros (o responde la aclaración) para aceptarlo.</p>}
                  </div>
                  <Decision value={item.decision} onChange={(decision) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <label className="space-y-1">Pieza FDI<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.toothText} onChange={(event) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, toothText: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Sitio<select className="h-10 w-full rounded-md border px-2 text-base sm:h-9 sm:text-sm" value={item.site} onChange={(event) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, site: event.target.value as PerioSite | "" } : entry))}><option value="">Elegir…</option>{PERIO_SITES.map((site) => <option key={site} value={site}>{SITE_LABEL[site]}</option>)}</select></label>
                  <label className="space-y-1">mm<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" inputMode="numeric" value={item.depthText} onChange={(event) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, depthText: event.target.value } : entry))} /></label>
                  <label className="flex items-center gap-2 pt-6"><input type="checkbox" className="size-5" checked={item.bleeding} onChange={(event) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, bleeding: event.target.checked } : entry))} />Sangrado</label>
                  <label className="flex items-center gap-2 pt-6"><input type="checkbox" className="size-5" checked={item.suppuration} onChange={(event) => setPerioItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, suppuration: event.target.checked } : entry))} />Supuración</label>
                </div>}
              </article>)}
              {recessionItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-medium">Recesión FDI {item.toothText} {item.site}: {item.mmText} mm desde la LAC<OriginBadge origin={item.origin} /></p><Evidence text={item.evidence} /></div>
                  <Decision value={item.decision} onChange={(decision) => setRecessionItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="space-y-1">Pieza FDI<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.toothText} onChange={(event) => setRecessionItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, toothText: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Milímetros<input inputMode="numeric" className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.mmText} onChange={(event) => setRecessionItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, mmText: event.target.value } : entry))} /></label>
                </div>}
              </article>)}
              {classItem && <article className={`rounded-xl border p-4 ${classItem.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-medium">Clasificación periodontal AAP-EFP 2017{classItem.stage ? `: estadio ${classItem.stage}` : ""}{classItem.grade ? `, grado ${classItem.grade}` : ""}<OriginBadge origin={classItem.origin} /></p><Evidence text={classItem.evidence} /></div>
                  <Decision value={classItem.decision} onChange={(decision) => setClassItem((current) => current ? { ...current, decision } : current)} />
                </div>
              </article>}
              {mobilityItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-medium">{item.kind === "furcacion" ? "Furcación" : "Movilidad"} FDI {item.toothText}: grado {item.grade}<OriginBadge origin={item.origin} /></p><Evidence text={item.evidence} /></div>
                  <Decision value={item.decision} onChange={(decision) => setMobilityItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="space-y-1">Pieza FDI<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.toothText} onChange={(event) => setMobilityItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, toothText: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Grado<select className="h-10 w-full rounded-md border px-2 text-base sm:h-9 sm:text-sm" value={item.grade} onChange={(event) => setMobilityItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, grade: event.target.value as MobilityChange["grade"] } : entry))}>{(item.kind === "furcacion" ? ["I", "II", "III"] as const : ["0", "I", "II", "III"] as const).map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select></label>
                </div>}
              </article>)}
            </section>
            <button type="button" className="text-sm font-semibold text-[#594775] underline" onClick={() => toggleDetail(!detail)} data-testid="dictation-detail-toggle">{detail ? "Ocultar el detalle" : "Ver todo el detalle (presupuesto, pagos, citas, periodontograma…)"}</button>
            {detail && <details className="rounded-xl border border-[#e9e0d8] bg-white p-3" data-testid="dictation-structured-review">
              <summary className="cursor-pointer font-medium text-[#4b3f5e]">Revisar campos estructurados (opcional)</summary>
              <div className="mt-4 space-y-4">
            <section className="space-y-3">
              <h3 className="font-semibold">Odontograma</h3>
              {teeth.length === 0 && <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-[#6e6b7b]">Sin cambios de odontograma.</p>}
              {(proposal.policyNotes ?? []).map((note) => <p key={note} className="rounded-lg bg-sky-50 p-3 text-xs text-sky-950">{note}</p>)}
              {teeth.map((item, index) => {
                const currentStatus = odontogram.teeth[item.tooth] || "Sin hallazgos";
                const nextStatus = item.kind === "crown" ? "Corona" : item.status || currentStatus;
                return <article key={item.id} className={`rounded-xl border p-4 ${item.coherence === "incoherente" ? "border-rose-300 bg-rose-50/40" : item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`} data-testid="dictation-tooth">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{item.numberingLabel}<OriginBadge origin={item.origin} conflict={item.conflict} /></p>
                      <Evidence text={item.evidence ?? item.sourceText} />
                      {item.incompleteCaries && <p className="mt-1 text-xs font-medium text-amber-800">{item.kind === "surface" && !item.surface ? "No se dictó la cara: elígela para aceptarlo." : "Hallazgo incompleto: complétalo para aceptarlo."}</p>}
                      {item.advisory && <p className={`mt-1 rounded-md px-2 py-1 text-xs font-medium ${item.coherence === "incoherente" ? "border border-rose-300 bg-rose-50 text-rose-900" : "text-amber-800"}`} data-testid={item.coherence ? `coherence-${item.coherence}` : undefined}>{item.advisory}</p>}
                    </div>
                    <Decision value={item.decision} onChange={(decision) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                  </div>
                  {item.kind === "surface" ? <p className="mt-3"><span className="text-[#6e6b7b]">Cara {item.surface ? surfaceLabel[item.surface] : "sin registrar"}: </span><ChangeHighlight current={findingText(item.surface ? odontogram.surfaces[item.tooth]?.[item.surface] : undefined)} next={findingText(item.finding)} /></p>
                    : item.effect ? <p className="mt-3" data-testid="lesion-effect"><span className="text-[#6e6b7b]">Estado general: </span><span className="font-semibold">{nextStatus}</span><span className="mt-1 block rounded-md bg-sky-50 px-2 py-1 text-xs text-sky-950">{item.effect}</span></p>
                    : <p className="mt-3"><span className="text-[#6e6b7b]">Estado general: </span><ChangeHighlight current={currentStatus} next={nextStatus} /></p>}
                  {item.material && <p className="mt-2"><span className="text-[#6e6b7b]">Material: </span><ChangeHighlight current={odontogram.crowns?.[item.tooth]?.material || "Sin registrar"} next={`${item.material}${item.shade ? ` · color ${item.shade}` : ""}`} /></p>}
                  {item.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1">Pieza FDI<input className="flex h-9 w-full rounded-md border px-3" aria-label={`Pieza ${item.numberingLabel}`} value={item.toothText} onChange={(event) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, toothText: event.target.value } : entry))} /></label>
                    {item.kind === "surface" ? <>
                      <label className="space-y-1">Superficie<select className="h-9 w-full rounded-md border px-2" value={item.surface ?? ""} onChange={(event) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, surface: (event.target.value || undefined) as OdontogramSurface | undefined } : entry))}>{!item.surface && <option value="">Elige la cara</option>}{ODONTOGRAM_SURFACES.map((surface) => <option key={surface} value={surface}>{surfaceLabel[surface]}</option>)}</select></label>
                      <label className="space-y-1">Hallazgo<select className="h-9 w-full rounded-md border px-2" value={item.finding?.condition ?? "sound"} onChange={(event) => {
                        const condition = event.target.value as SurfaceFinding["condition"];
                        const finding: SurfaceFinding = condition === "caries"
                          ? { condition: "caries", depth: item.finding?.depth ?? null, icdas: item.finding?.icdas ?? null, activity: item.finding?.activity ?? null }
                          : { condition, depth: null, icdas: null, activity: null };
                        setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, finding } : entry));
                      }}>{Object.entries(conditionLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                      {item.finding?.condition === "caries" && <>
                        <label className="space-y-1">Profundidad (opcional)<select className="h-9 w-full rounded-md border px-2" value={item.finding.depth ?? ""} onChange={(event) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index && entry.finding?.condition === "caries" ? { ...entry, finding: { ...entry.finding, depth: (event.target.value || null) as SurfaceFinding["depth"] } } : entry))}><option value="">Sin dictar</option>{CARIES_DEPTHS.map((depth) => <option key={depth} value={depth}>{CARIES_DEPTH_SHORT[depth]}</option>)}</select></label>
                        <p className="self-end pb-2 text-xs text-[#646072]" data-testid="dictation-caries-icd11">{icd11Label(cariesIcd11(item.finding.depth, isRootCaries(item.sourceText)))}</p>
                      </>}
                    </> : <>
                      <label className="space-y-1">Estado<select className="h-9 w-full rounded-md border px-2" value={item.kind === "crown" ? "Corona" : item.status} onChange={(event) => {
                        const status = event.target.value as ToothStatus;
                        setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, kind: status === "Corona" ? "crown" : "status", status } : entry));
                      }}>{TOOTH_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
                      {(item.kind === "crown" || item.status === "Corona") && <>
                        <label className="space-y-1">Material<select className="h-9 w-full rounded-md border px-2" value={item.material ?? ""} onChange={(event) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, material: event.target.value as CrownMaterial } : entry))}><option value="">Sin registrar</option>{CROWN_MATERIALS.map((material) => <option key={material} value={material}>{material}</option>)}</select></label>
                        <label className="space-y-1">Color<input className="flex h-9 w-full rounded-md border px-3" value={item.shade ?? ""} placeholder="A2" onChange={(event) => setTeeth((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, shade: event.target.value } : entry))} /></label>
                      </>}
                    </>}
                  </div>}
                </article>;
              })}
            </section>
            <section className="rounded-xl border border-[#e9e0d8] p-4" data-testid="dictation-diagnoses">
              <h3 className="font-semibold">Diagnósticos de la evolución (CIE-11 OMS)</h3>
              <p className="mt-1 text-xs text-[#646072]">Etiquetas del catálogo CIE-11 verificado (MMS 2026-01). La pieza y los hallazgos se guardan aparte del código. Las equivalencias sugeridas (AAE, caries con compromiso pulpar) parten sin aceptar: confírmalas solo si corresponden. Las caries siguen lo aceptado en el odontograma.</p>
              <ul className="mt-2 space-y-2">
                {cariesDiagnoses(teeth.filter((item) => item.decision === "accepted")).filter((item) => item.code.startsWith("DA08.0")).map((item) => <li key={item.id} className="rounded-lg bg-[#f8f2ed] p-3" data-testid="dictation-diagnosis-caries">{item.label}<span className="ml-2 text-xs text-[#6e6b7b]">(desde el odontograma)</span><Evidence text={item.evidence} /></li>)}
                {dxItems.map((item) => {
                  const results = item.codeSearch.trim().length >= 2 ? searchDiagnoses(item.codeSearch, 6) : [];
                  return <li key={item.id} className={`rounded-lg border p-3 ${item.decision === "accepted" ? "border-emerald-200 bg-white" : "border-[#efe9e3] bg-[#fcfaf8] opacity-80"}`} data-testid="dictation-diagnosis">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{item.code ? <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{item.code}</span> : <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs">Sin código</span>}{item.title}
                          {item.origin && item.origin !== "manual" && <OriginBadge origin={item.origin} />}
                          {item.origin === "manual" && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">Agregado a mano</span>}
                        </p>
                        {item.suggested && <p className="mt-1 text-xs font-medium text-amber-800" data-testid="dictation-diagnosis-suggested">{item.suggested.from === "AAE" ? `Sugerido: equivalencia de «${item.suggested.term}» (AAE). Confírmalo si corresponde.` : item.suggested.from === "nota" ? `Propuesto a partir de lo que describiste («${item.suggested.term}»): no dictaste un diagnóstico. Queda marcado para no perderlo; cámbialo o desmárcalo si no corresponde.` : item.suggested.from === "aproximado" ? `Aproximado: «${item.suggested.term}» no figura tal cual en la CIE-11; este es el más cercano. Queda marcado; cámbialo o desmárcalo si no corresponde.` : "Sugerido por caries con compromiso pulpar: confirma o cambia el diagnóstico pulpar."}</p>}
                        <Evidence text={item.evidence} />
                      </div>
                      <div className="flex gap-2">
                        <Decision value={item.decision} onChange={(decision) => updateDx(item.id, { decision })} />
                        <Button type="button" size="sm" variant="outline" onClick={() => setDxItems((current) => current.filter((entry) => entry.id !== item.id))}>Quitar</Button>
                      </div>
                    </div>
                    {item.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <label className="space-y-1 text-xs">Pieza FDI (opcional)<input className="flex h-9 w-full rounded-md border px-3 text-sm" placeholder="2.6" aria-label={`Pieza del diagnóstico ${item.title}`} value={item.toothText} onChange={(event) => updateDx(item.id, { toothText: event.target.value })} /></label>
                      <label className="space-y-1 text-xs">Hallazgos (opcional)<input className="flex h-9 w-full rounded-md border px-3 text-sm" placeholder="p. ej. dolor a la percusión" aria-label={`Hallazgos del diagnóstico ${item.title}`} value={item.findingsText} onChange={(event) => updateDx(item.id, { findingsText: event.target.value })} /></label>
                      <label className="space-y-1 text-xs">Cambiar diagnóstico<input className="flex h-9 w-full rounded-md border px-3 text-sm" placeholder="Buscar: pulpitis, absceso…" aria-label={`Cambiar el diagnóstico ${item.title}`} value={item.codeSearch} onChange={(event) => updateDx(item.id, { codeSearch: event.target.value })} /></label>
                    </div>}
                    {results.length > 0 && <ul className="mt-2 space-y-1">{results.map((result) => <li key={`${result.code}|${result.title}`}><button type="button" className="w-full rounded-md border px-2 py-1 text-left text-xs hover:bg-emerald-50" onClick={() => updateDx(item.id, { code: result.code, title: result.title, label: result.title, suggested: undefined, term: undefined, origin: "manual", codeSearch: "" })}>{result.code || "Sin código"} · {result.title}{result.matched && result.matched !== result.title ? ` («${result.matched}»)` : ""}</button></li>)}</ul>}
                  </li>;
                })}
              </ul>
              <label className="mt-3 block space-y-1 text-xs">Agregar diagnóstico (sinónimos chilenos: «caries», «absceso», «muela del juicio», «bruxismo»…)
                <input className="flex h-9 w-full rounded-md border px-3 text-sm" aria-label="Buscar diagnóstico para agregar" value={dxSearch} onChange={(event) => setDxSearch(event.target.value)} />
              </label>
              {dxSearch.trim().length >= 2 && <ul className="mt-2 space-y-1" data-testid="dictation-diagnosis-search">{searchDiagnoses(dxSearch, 8).map((result) => <li key={`${result.code}|${result.title}`}><button type="button" className="w-full rounded-md border px-2 py-1 text-left text-xs hover:bg-emerald-50" onClick={() => addManualDiagnosis(result.code, result.title)}>{result.code || "Sin código"} · {result.title}{result.matched && result.matched !== result.title ? ` («${result.matched}»)` : ""}</button></li>)}</ul>}
            </section>
            {(proposal.procedures ?? []).length > 0 && <section className="rounded-xl border border-[#e9e0d8] p-4">
              <h3 className="font-semibold">Procedimientos realizados (según la IA)</h3>
              <p className="mt-1 text-xs text-[#646072]">Van en la nota; revísalos ahí.</p>
              <ul className="mt-2 space-y-2">{(proposal.procedures ?? []).map((item) => <li key={item.id} className="rounded-lg bg-[#f8f2ed] p-3">{item.text}{!item.verified && <span className="ml-2 text-xs font-medium text-amber-800">Sin cita literal en el dictado</span>}<Evidence text={item.verified ? item.evidence : undefined} /></li>)}</ul>
            </section>}
            {priorEndoItems.length > 0 && <section className="space-y-3" data-testid="dictation-prior-endo">
              <h3 className="font-semibold">Endodoncias previas</h3>
              <p className="text-xs text-[#6e6b7b]">La pieza ya venía con tratamiento de conductos. Se registra en el endograma como «Previamente tratado»; no es un procedimiento de hoy ni se cobra.</p>
              {priorEndoItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm"><span className="text-[#6e6b7b]">Pieza </span><span className="font-medium">FDI {formatFdi(item.tooth)}</span></p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant={item.decision === "accepted" ? "default" : "outline"} onClick={() => setPriorEndoItems((current) => current.map((entry, i) => i === index ? { ...entry, decision: "accepted" } : entry))}>Registrar</Button>
                    <Button type="button" size="sm" variant={item.decision === "rejected" ? "default" : "outline"} onClick={() => setPriorEndoItems((current) => current.map((entry, i) => i === index ? { ...entry, decision: "rejected" } : entry))}>No registrar</Button>
                  </div>
                </div>
                {item.decision === "accepted" && <Input className="mt-2 max-w-[220px]" inputMode="numeric" maxLength={4} placeholder="Año aprox. (opcional)" aria-label={`Año de la endodoncia previa de ${formatFdi(item.tooth)}`} value={item.year} onChange={(event) => setPriorEndoItems((current) => current.map((entry, i) => i === index ? { ...entry, year: event.target.value.replace(/\D/g, "").slice(0, 4) } : entry))} />}
                <Evidence text={item.evidence} />
              </article>)}
            </section>}
            {fichaItems.length > 0 && <section className="space-y-3">
              <h3 className="font-semibold">Ficha del paciente</h3>
              {!patient && <p className="text-xs text-[#6e6b7b]">No hay ficha cargada para actualizar; quedan solo en la nota.</p>}
              {fichaItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`} data-testid="dictation-ficha">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p><span className="text-[#6e6b7b]">{fichaLabel[item.field]}{item.field === "medications" ? " (se agrega a antecedentes)" : ""}: </span><span className="font-medium">{item.text}</span><OriginBadge origin={item.origin} /></p>
                    <Evidence text={item.evidence} />
                  </div>
                  <Decision value={item.decision} disabled={!patient} onChange={(decision) => setFichaItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <Input className="mt-2" aria-label={`Texto de ${fichaLabel[item.field]}`} value={item.text} onChange={(event) => setFichaItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, text: event.target.value } : entry))} />}
              </article>)}
            </section>}
            <section className="space-y-3">
              <h3 className="font-semibold">Presupuesto</h3>
              {budgets.length === 0 && <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-[#6e6b7b]">Sin prestaciones.</p>}
              {budgets.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p><span className="text-[#6e6b7b]">Nueva prestación: </span><ChangeHighlight current="Sin esta prestación" next={`${item.label} · ${Number(item.amountText) > 0 ? `${Number(item.amountText).toLocaleString("es-CL")} pesos` : "monto pendiente"}`} /><OriginBadge origin={item.origin} /></p><Evidence text={item.evidence ?? item.sourceText} /></div>
                  <Decision value={item.decision} onChange={(decision) => setBudgets((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1">Prestación{item.phase && <span className="ml-2 rounded bg-[#eef1f8] px-1.5 py-0.5 text-xs font-medium text-[#33466f]">{item.phase}</span>}{item.option && <span className="ml-2 rounded bg-[#f8efe4] px-1.5 py-0.5 text-xs font-medium text-[#7a4a12]" title="La opción B y siguientes se guardan como alternativas del plan principal">Opción {item.option}</span>}{item.catalogCode && <span className="ml-2 rounded bg-[#f7f1eb] px-1.5 py-0.5 text-xs font-medium text-[#594775]" title="Coincide con una prestación del catálogo">Catálogo {item.catalogCode}</span>}<input className="flex h-9 w-full rounded-md border px-3" value={item.label} onChange={(event) => setBudgets((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, label: event.target.value, catalogCode: undefined } : entry))} /></label>
                  <label className="space-y-1">Monto CLP<input className="flex h-9 w-full rounded-md border px-3" inputMode="numeric" value={item.amountText} onChange={(event) => setBudgets((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, amountText: event.target.value } : entry))} /></label>
                </div>}
              </article>)}
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">Pagos y abonos</h3>
              {paymentItems.length === 0 && <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-[#6e6b7b]">Sin pagos en el dictado.</p>}
              {paymentItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`} data-testid="dictation-payment">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p><span className="text-[#6e6b7b]">Pago de hoy: </span><span className="font-medium">${Number(item.amountText || 0).toLocaleString("es-CL")}</span> · {item.methodValue ? PAYMENT_METHOD_LABEL[item.methodValue] : <span className="text-amber-800">medio sin indicar</span>}<OriginBadge origin={item.origin} /></p><Evidence text={item.evidence} />{item.baseAmount && item.percentage === 50 && <p className="mt-1 text-sm font-medium text-[#0a7779]">Cálculo detectado: 50 % de {item.baseAmount.toLocaleString("es-CL")} = {Number(item.amountText || 0).toLocaleString("es-CL")}</p>}</div>
                  <Decision value={item.decision} onChange={(decision) => setPaymentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1">Monto CLP<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" inputMode="numeric" value={item.amountText} onChange={(event) => setPaymentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, amountText: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Medio de pago<select className="h-10 w-full rounded-md border px-2 text-base sm:h-9 sm:text-sm" value={item.methodValue} onChange={(event) => setPaymentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, methodValue: event.target.value as PaymentMethod | "" } : entry))}><option value="">Elegir…</option>{PAYMENT_METHODS.map((method) => <option key={method} value={method}>{PAYMENT_METHOD_LABEL[method]}</option>)}</select></label>
                  <label className="space-y-1">Concepto<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.concept} onChange={(event) => setPaymentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, concept: event.target.value } : entry))} /></label>
                  {(budgetOptions.length > 0 || budgets.length > 0) && <label className="space-y-1">Abona al presupuesto<select className="h-10 w-full rounded-md border px-2 text-base sm:h-9 sm:text-sm" value={item.budgetId} onChange={(event) => setPaymentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, budgetId: event.target.value } : entry))}><option value="">Sin asociar</option>{budgetOptions.map((budget) => <option key={"existing:" + budget.id} value={"existing:" + budget.id}>{budget.title}</option>)}{budgets.map((budget) => <option key={"proposal:" + budget.id} value={"proposal:" + budget.id} disabled={budget.decision !== "accepted"}>{budget.label} · {"$" + Number(budget.amountText || 0).toLocaleString("es-CL")}{budget.decision !== "accepted" ? " (rechazado)" : " (dictado)"}</option>)}</select></label>}
                </div>}
              </article>)}
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">Próxima cita</h3>
              {appointmentItems.length === 0 && <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-[#6e6b7b]">Sin cita en el dictado.</p>}
              {appointmentItems.map((item, index) => <article key={item.id} className={`rounded-xl border p-4 ${item.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3] opacity-70"}`} data-testid="dictation-appointment">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p><span className="text-[#6e6b7b]">Agendar: </span><span className="font-medium">{item.dayValue ? new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${item.dayValue}T12:00:00Z`)) : "fecha pendiente"}</span>{item.timeValue ? ` · ${item.timeValue}` : " · hora pendiente"}<OriginBadge origin={item.origin} /></p>
                    {item.said && <p className="mt-1 text-xs text-[#6e6b7b]">Dicho como «{item.said}» (calculado en hora de Chile).</p>}
                    <Evidence text={item.evidence} />
                    {(item.note || item.timeDoubt) && <p className="mt-1 text-xs font-medium text-amber-800">{item.timeDoubt ?? item.note}</p>}
                  </div>
                  <Decision value={item.decision} onChange={(decision) => setAppointmentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, decision } : entry))} />
                </div>
                {item.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1">Fecha<input type="date" className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.dayValue} onChange={(event) => setAppointmentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, dayValue: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Hora<input type="time" step={300} className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.timeValue} onChange={(event) => setAppointmentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, timeValue: event.target.value } : entry))} /></label>
                  <label className="space-y-1">Motivo<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={item.reason} onChange={(event) => setAppointmentItems((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, reason: event.target.value } : entry))} /></label>
                </div>}
              </article>)}
            </section>
            {controlItem && <section className="space-y-3">
              <h3 className="font-semibold">Próximo control</h3>
              <article className={`rounded-xl border p-4 ${controlItem.decision === "accepted" ? "border-emerald-200" : "border-[#efe9e3]"}`} data-testid="dictation-control">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p><span className="text-[#6e6b7b]">Control: </span><span className="font-medium">{/^\d{4}-\d{2}-\d{2}$/.test(controlItem.dueOn) ? new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${controlItem.dueOn}T12:00:00Z`)) : "fecha pendiente"}</span> <WeekendHint day={controlItem.dueOn}/></p>
                    <p className="mt-1 text-xs text-[#6e6b7b]">Dicho como «{controlItem.said}». Al aceptarlo queda en «Próximos controles» y se agenda solo a las 09:00 (puedes cambiar la hora en la agenda).</p>
                  </div>
                  <Decision value={controlItem.decision} onChange={(decision) => setControlItem((current) => current ? { ...current, decision } : current)} />
                </div>
                {controlItem.decision === "accepted" && <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1">Fecha<input type="date" className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" value={controlItem.dueOn} onChange={(event) => setControlItem((current) => current ? { ...current, dueOn: event.target.value } : current)} /></label>
                  <label className="space-y-1">Motivo<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" maxLength={140} value={controlItem.reason} onChange={(event) => setControlItem((current) => current ? { ...current, reason: event.target.value } : current)} /></label>
                  <label className="space-y-1">Nota<input className="flex h-10 w-full rounded-md border px-3 text-base sm:h-9 sm:text-sm" maxLength={600} value={controlItem.note} onChange={(event) => setControlItem((current) => current ? { ...current, note: event.target.value } : current)} /></label>
                </div>}
              </article>
            </section>}
              </div>
            </details>}
          </div>}
          {result && <div role="status" className={`rounded-lg p-3 ${result.ok ? "bg-emerald-50 text-emerald-950" : "bg-rose-50 text-rose-950"}`}>
            <p className="font-semibold">{result.ok ? "Guardado y releído." : "La relectura encontró diferencias."}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{result.messages.map((message) => <li key={message}>{message}</li>)}</ul>
          </div>}
          {result && notRecorded.length > 0 && <div className="rounded-lg bg-amber-50 p-3 text-amber-950" data-testid="dictation-not-recorded">
            <p className="font-semibold">Pendiente de revisión (opcional)</p>
            <p className="mt-1 text-xs">Estos datos no se añadieron a campos estructurados; la nota clínica se gestiona por separado.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{notRecorded.map((message) => <li key={message}>{message}</li>)}</ul>
          </div>}
        </div>
        <DialogFooter className="sticky bottom-0 -mx-6 -mb-6 border-t border-[#efe9e3] bg-white px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button type="button" variant="outline" onClick={close}>Cerrar</Button>
          {budgetableSelected > 0 && <Button type="button" variant="outline" disabled={!outcome || literalFallback || saving || patientBlocked || !!result?.ok} onClick={() => void confirm(false)} data-testid="dictation-confirm-only">Solo guardar</Button>}
          {literalFallback && !amend && <Button type="button" variant="outline" className="border-amber-400 bg-amber-50 text-amber-950" disabled={saving || structuring || listening || transcribing || !!answering || patientBlocked || noteOnlyAttempt.current || savedSinceOpen.current || !transcript.trim()} onClick={() => void saveNoteWithWarnings()} data-testid="dictation-save-literal">Guardar dictado literal</Button>}
          {outcome && !amend && !outcome.aiError && <Button type="button" variant="outline" className="border-amber-400 bg-amber-50 text-amber-950" disabled={saving || structuring || patientBlocked || noteOnlyAttempt.current || savedSinceOpen.current || !evolutionBody.trim()} onClick={() => void saveNoteWithWarnings()} data-testid="dictation-save-with-warnings">Guardar solo evolución</Button>}
          <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={!outcome || literalFallback || saving || structuring || patientBlocked || !!result?.ok || noteOnlyAttempt.current || savedSinceOpen.current} title={patientBlocked ? "Confirma el paciente antes de guardar" : undefined} onClick={() => void confirm(true)} data-testid="dictation-confirm">{saving ? "Guardando y verificando…" : budgetableSelected > 0 ? `Guardar y presupuestar (${budgetableSelected})` : "Guardar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {changesAsk && <EvolutionChangesSheet cards={changesAsk.cards} patientName={patientName} escape={false} onDecide={changesAsk.resolve} />}
  </>;
}


/**
 * Pide el micrófono antes de dictar. En iPhone/iPad se omite: Safari lo pide al iniciar el
 * reconocimiento y abrir y cerrar antes el micrófono puede dejarlo ocupado («audio-capture»).
 */

function Decision({ value, onChange, disabled = false }: { value: "accepted" | "rejected"; onChange: (value: "accepted" | "rejected") => void; disabled?: boolean }) {
  return <div className="flex gap-2">
    <Button type="button" size="sm" variant={value === "accepted" ? "default" : "outline"} className={value === "accepted" ? "bg-[#594775] hover:bg-[#4b3b62]" : ""} disabled={disabled} onClick={() => onChange("accepted")}>Aceptar</Button>
    <Button type="button" size="sm" variant={value === "rejected" ? "default" : "outline"} disabled={disabled} onClick={() => onChange("rejected")}>Rechazar</Button>
  </div>;
}

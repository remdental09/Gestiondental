"use client";
import {commandFetch,taskFetch,watchTasks} from "@/lib/niza-task-client";
import {voiceQuestion,routeDoubt,unconfirmedRetry} from "@/lib/niza-voice-completeness";
import {clinicalAreaForOrder,validArea} from "@/lib/niza-clinical-areas";
import {enginePlatform,reportEngineLoad} from "@/lib/niza-engine-client";
import { requestLiveClose, confirmedLiveClose } from "@/lib/live-close";

import { canExecuteDirectly, clinicOperationsNames, NizaClinicOperations } from "@/lib/live-clinic-operations";

import { NizaSpecialtyActions } from "@/lib/live-specialty-actions";
import { VoiceMeter, measure, outcome } from "@/lib/visit-usage";
import { asksLastVisit, spokenVisitDate, visitForDictation, type VisitResult } from "@/lib/niza-last-visit";
import { AgendaConfirmation } from "@/lib/niza-agenda-confirm";
import { alreadySavedReview, EvolutionSaveConsent } from "@/lib/live-evolution-consent";
import type { VoiceReviewPlan } from "@/lib/live-review-revision";
import { ClinicalVisit } from "@/lib/live-clinical-visit";

import { APPOINTMENT_EMAIL, mobileMailDecision, newAppointmentEmailSession, sendAppointmentEmail } from "@/lib/live-appointment-email";
import { viewOffer, stopsNow } from "@/lib/niza-doubt";
import { APPOINTMENT_WHATSAPP, settledAppointmentMail, communicationFinished, routeAppointmentContext, appointmentCommunicationBlocked, isPreparedWhatsAppUrl, type AppointmentCommunication } from "@/lib/niza-appointment-message";
import { blockingDialog, editingRecord, navigationRevision, navigationBlocked, patientGuard, routeLiveContext, watchLiveEdits } from "@/lib/live-context-route";

import { matchesNizaWake, useNizaWake } from "@/components/use-niza-wake";
import { useNizaClapWake } from "@/components/use-niza-clap-wake";
import { isPhoneUserAgent, nizaShortcutUrl, PHONE_WAKE_KEY, phoneKind, rememberedPhoneWake, shouldAutoArmPhoneWake, wakeControlHere, wakeListensHere } from "@/lib/niza-wake-phone";
import { useKeepAwake } from "@/components/use-keep-awake";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { NizaDesktopDock } from "@/components/niza-desktop-dock";
import { LayoutGrid, Mic, Paperclip, PhoneOff, Volume2, X } from "lucide-react";
import { NizaVoiceHalo } from "@/lib/niza-voice-halo";
import { drawNizaHalo } from "@/lib/niza-halo-render";
import { VisualRescue, reserveRescue, type RescueState } from "@/lib/live-visual-rescue";
import { LocalVoiceOffer, liveMicAccess } from "@/lib/live-activation";
import { acquireMicStream, releaseMicHold, releaseMicStream, setMicEchoCancellation } from "@/lib/mic-stream";
import { createHalfDuplex, type HalfDuplex } from "@/lib/live-half-duplex";
import { NizaHandsFreeControls, VoiceVolumeBar } from "@/components/voice-volume-bar";
import { bindVoiceOutput, changeVoiceVolume, voiceVolume, VOICE_VOLUME_EVENT, syncVoiceOutput, voiceOutputAmplified } from "@/lib/live-voice-volume";
import { voiceEventStage, expectedVoiceEvent } from "@/lib/niza-audio-events";
import { androidHandsFree, androidAudioGuard, audioMeasures, audioRtpSample, type AudioNotice } from "@/lib/android-audio-guard";
import { setCallAudioSession, showNizaInMediaSession, watchAudioRoute, type AudioRouteWatch } from "@/lib/live-audio-route";
import { cameFromLogin, isInstalledDisplay, LEGACY_NIZA_MODE_KEY, NIZA_LAUNCHER_KEY, NIZA_BUTTON_VOLUME_KEY, NIZA_MODE_KEY, NIZA_VISIT_MODE_KEY, publishNizaMode, startupNizaMode, storedNizaMode, type NizaMode, searchWithoutNizaLaunch, shouldRelaunchNiza, shouldShowNizaLauncher, wantsNizaLaunch } from "@/lib/install-app";
import { asksToDiscard, evolutionStep, pendingReviewBlock, settledSpeech, SEARCH_QUIET_MS, STEP_QUIET_MS } from "@/lib/live-evolution-flow";
import { validAttentionTime } from "@/lib/attention-time";
import { liveDictationBridge, validClinicalDictationDate, type LiveDictationResult } from "@/lib/live-dictation-bridge";
import { PatientTasks, runPatientSequence } from "@/lib/live-patient-sequence";
import { ClinicalContext } from "@/lib/live-clinical-context";
import { recoverAction } from "@/lib/niza-recovery";
import { AGENDA_CHANGED } from "@/components/next-controls";
import { LiveOrchestrator, operationPhase } from "@/lib/live-orchestrator";
import { conDemostracion, demoOrder, ordenDemostracion } from "@/lib/niza-demonstration";
import { LiveResponseGate, liveProviderErrorCode, liveProviderErrorField } from "@/lib/live-response-gate";
import { liveRequestSummary, waitForLiveRequest, waitForLiveTrack, createLiveVoiceTransport, LiveStartupTiming, liveCommandId, liveResumeEvents, type StartupTiming, type LiveServerTiming } from "@/lib/live-startup";
import { NizaTextChannel, type NizaChannel } from "@/lib/niza-text-channel";
import { chatNotePlaying, NizaChatNote, type ChatNote } from "@/components/niza-chat-note";
import { NizaChatVoice } from "@/components/niza-chat-voice";
import { useNizaChatHistory, chatTurnMessages, chatStamp } from "@/components/use-niza-chat-history";
import { reviewMatches } from "@/lib/niza-verification";
import { quietEvolutionForVoice, waitForReadyPlan, withReadyPlan } from "@/lib/live-evolution-fast";
import { AdaptiveReasoning, hasWriteIntent, nextReasoning, toolKind, reasoningRetryOutput, reasoningUnavailableOutput, type AdaptiveConfig } from "@/lib/live-adaptive-reasoning";
import type { ReasoningProfile } from "@/lib/live-reasoning-policy";
import { EngineSwitch, isEngine, patientSearchAlongside, SELECT_ENGINE } from "@/lib/niza-engines";
import { verifiedWriteNames, verifyWrite } from "@/lib/live-write-verify";
import { verifyDocumentWrite } from "@/lib/live-document-verify";
import { evolutionGuide, evolutionSaveQuestion as formatSaveQuestion, EVOLUTION_SAVE_OFFER_MESSAGE, chartOfferMessage } from "@/lib/live-evolution-guide";
import { EVOLUTION_MIC_EVENT, evolutionMicActive, nizaMicOpen } from "@/lib/live-evolution-mic";
import { DICTATION_HANDOFF_ENABLED, DictationHandoff, HANDOFF_TEXT, handoffPhase, type HandoffNotice } from "@/lib/live-dictation-handoff";
import { evolutionSavedView } from "@/lib/live-evolution-return";
import { GREETING_RESTART, watchPhoneGreeting } from "@/lib/live-greeting";
import { unlockSpeech } from "@/lib/dictation/speech";
import { recordNizaDiagnostic } from "@/lib/live-diagnostic-memory";
import { observeDocumentRequest, type Observe } from "@/lib/niza-operation-voice";
import { ClinicalMonitor, connectReports, withDiagnostic, diagnosticNotice } from "@/lib/niza-operation-client";
import { NizaTrace, postReadCode, recordNizaTrace, traceHttp } from "@/lib/live-diagnostic-trace";
import { incidentFromTrace } from "@/lib/live-diagnostic-history";
import { diagnosticSample } from "@/lib/live-diagnostics";
import { libraryEndpoint } from "@/lib/niza-voice-library";
import { isLiveVoiceModel, LIVE_VOICE_12 } from "@/lib/live-models";
import { IncidentCapture, libraryPermit, pendingConsent, uploadIncident, voiceLock } from "@/lib/niza-audio-capture";
import { startSideband } from "@/lib/niza-sideband-client";
import { operationReceipt, recordingReceipts } from "@/lib/niza-operation-client";
import { liveDraftRevisionError } from "@/lib/live-draft";
import { toothOnScreen } from "@/lib/live-tooth-target";
import { refreshDentalNumbering, useDentalNumbering } from "@/components/dental-numbering-settings";
import { dictationWithNumbering, getNizaNumbering, numberingInstruction, numberingMatters, setNizaNumbering, withNumberingInstruction } from "@/lib/dental-numbering-preference";
import { toothPick } from "@/lib/tooth-selection";
import { activeDialog, liveUiNames, readFormOutline, readScreenDetails, runLiveUi } from "@/lib/live-ui";
import { FormOutlineGate } from "@/lib/niza-form-map";
import { NizaRescueControl } from "@/components/niza-rescue-control";
import { VisualBackup } from "@/lib/niza-visual-backup";
import { liveComputerNames, runLiveComputer } from "@/lib/live-computer";
import { DESKTOP_QUIET_VOICE_AVAILABLE, QuietQuestions, requiredQuestion } from "@/lib/niza-quiet-voice";
import { NizaDesktopTask } from "@/components/niza-desktop-task";
import { TaskMemory } from "@/lib/niza-desktop-task";
import { runLiveTask } from "@/lib/live-task-agent";
import { COMPLETE_TASK } from "@/lib/live-task-tools";
import { isStopUiOrder, stopUiActions, revealUiElement } from "@/lib/live-scroll-control";
import { HandChangeWatch } from "@/lib/live-hand-change";
import { BUTTON_STOP_NOTICE, DoubleEscape, HUMAN_STOP_NOTICE, humanTakesOver } from "@/lib/live-human-stop";
import { showStopButton } from "@/lib/live-stop-button";
import { type StopSource, type ResponseOrigin, LiveStopLedger, STOPPED_CALL_MESSAGE, stopNoticeForScreen, stopOutcome } from "@/lib/live-stop-ledger";
import { ORDER_SETTLE_MS, OrderAfterStop, resumesWork, continueMotion, relativeStep, resumeTask, safeChatInterruption } from "@/lib/live-order-resume";
import { verifyVoiceImage } from "@/lib/live-image-verification";
import { patientTabLabel } from "@/lib/speakdent-map";
import { periodontalReceipt } from "@/lib/niza-periodontal-receipt";
import { observeClinicalVoice, clinicalVoiceActive, trackClinicalVoice } from "@/lib/clinical-voice-owner";
import { periodontalVoicePlan } from "@/lib/periodontal-snapshot";
import { registeredQuestion, lateVoiceAffirmation, askVoiceConfirmation as standardVoiceQuestion, mobileVoiceQuestions, mobileClinicalStop, aboutAction, asksChart, asksPeriodontal, declinesClinicalWrite, declinesAction, voiceWithdrawal, clearMobileClinicalOffers, appointmentMissingFields, DIRECT_WRITES, describeLiveWrite, orderIsEnough, pendingVoiceConfirmation, takeLateVoiceDialogs, takeVoiceConfirmation, VOICE_CONFIRM_TTL_MS, voiceActionKey, voiceDialogOutcome, withoutVoiceConfirmation, withVoiceDialogs } from "@/lib/live-voice-confirm";
import { createMobileClinicalScope } from "@/lib/mobile-clinical";
import { mobileMarks, mobileMarkConfirmation, applyMobileChart, chartProblem } from "@/lib/mobile-chart";
import { MobileRecordScope, describeScreen, liveScreenNames, liveScreenState, withScreenPatient, type LiveScreen } from "@/lib/live-screen";
import { currentNavigationNotice, destinationNotice, type NavigationNotice } from "@/lib/niza-navigation-notice";
import { liveFailureMessage, recordLiveFailure } from "@/lib/live-failures";
import { consultNizaManual, liveManualNames } from "@/lib/niza-manual";
import { prescriptionSearch, mobileClinicalSearch, continuesEvolution, engineForOrder, orderGuide } from "@/lib/niza-order-guide";
import { consultVademecum, liveVademecumNames } from "@/lib/vademecum";
import { pharmacologyVoiceReference } from "@/lib/pharmacology-review";
import { normalizeAnamnesis, type Anamnesis } from "@/lib/anamnesis";
import { ageYearsFromBirthDate } from "@/lib/drug-safety";
import { countEfficiency, emptyEfficiency, LIVE_HEARTBEAT_MS } from "@/lib/live-efficiency";
import { missingToolReport, rejectedLiveSource, LIVE_ANSWER_IDLE_SECONDS, ANSWER_IDLE_NOTICE, endsWithQuestion, IDLE_NOTICE, heardWords, isConversationActivity, isLiveWorking, isSilenceBreaker, nizaOwesReply, nizaOwesReport, NO_SPEECH_NOTICE, outputAwaitsAnswer, REPORT_IDLE_NOTICE, silenceVerdict, TASK_OPEN_NOTICE, WORK_LIMIT_NOTICE } from "@/lib/live-idle";
import { SilenceTrace, silenceSummary, traceLabel } from "@/lib/live-silence-trace";
import { listConsentTemplates, explicitNewDocumentKind, newDocumentArgs, liveDocumentNames } from "@/lib/live-document";
import { listLocalPrinters, printLocalDocument, localPrintNames } from "@/lib/live-local-print";
import { describeToothMarks, liveChartNames, planToothMarks, summarizeToothMarks, TOOTH_MARKS_MAX_QUESTION } from "@/lib/live-chart";
import { getLiveDocumentHandler, waitLiveDocumentHandler } from "@/lib/live-document-bridge";
import { runListClinicalDocuments } from "@/lib/live-document-catalog";
import { pendingPrescription, directDocumentTarget, pinDocumentDraft, draftStillCurrent, dictationStillCurrent, documentSaveHint, documentDictationFields, runDirectDocument, type DirectPatient } from "@/lib/live-document-direct";
import { patientRutLabel } from "@/lib/live-rut-field";
import { LiveRutGuard } from "@/lib/live-rut-guard";
import { AttachmentIntake } from "@/lib/niza-attachment-intake";
import { LivePhoneGuard } from "@/lib/live-phone-guard";
import { namesMatch, livePatientNames, prepareLivePatientIntake, prepareLivePatientRename, type LivePatientIntake } from "@/lib/live-patient-intake";
import { liveSpecialistNames } from "@/lib/live-specialists";
import { runPatientImageUpload } from "@/lib/live-image-upload";
import { nizaFileNames, NIZA_ATTACHMENT_ACCEPT, runNizaFileTool } from "@/lib/niza-file-tools";
import { recordManagementNames, runRecordManagement } from "@/lib/live-record-management";
import { contradictsNamedPrice, budgetMutation, budgetStatusOnly, batchPrices, pendingDictation, continuedDictation, type PendingDictation } from "@/lib/niza-budget-continuity";
import { namedPriceEdit, pendingRow, reviewedPrices, bindBudgetRevision, composeWithRevision, rememberBudget, type BudgetHistory } from "@/lib/niza-budget-revision";
import { BudgetAnnouncements, DictationAnnouncements, checkedAnnouncement } from "@/lib/niza-receipts";
import { discreetBudgetOutput, priceDecision, requestsTariffPrice } from "@/lib/niza-budget-discretion";
import { isExplicitNewBudgetRequest, liveBudgetNames, type VoiceTariff } from "@/lib/live-budget";
import { createBudgetStatusReader } from "@/lib/niza-budget-status";
import { watchBudgetAnswer, priceQuestion, budgetClipFailure } from "@/lib/niza-budget-audio";
import { channelCausalStage } from "@/lib/niza-causal-trace";
import { textOnly } from "@/lib/niza-review-chart";
import { isDelivery, ReviewReply, reviewSaveStands, sameReviewAnswer, savesToRecord, withdrawsReviewSave, type ReviewAnswer } from "@/lib/niza-review-acceptance";
import {splitDeclaredAnswer,trustsAnswer} from "@/lib/niza-declared-answer";
import { isEditStop,type UnlockStop } from "@/lib/niza-edit-signals";
import {agendaRoute,agendaWrite} from "@/lib/niza-agenda-route";
import { BLOCK_REASON, LastBlockChange, missingReasonTarget } from "@/lib/niza-block-reason";
import { directDayOrder, ListedDayUnlock, singleAgendaChange, agendaOrderProblem, standingAgendaOrder, unlockStop, checkedUnlock, optionalAgendaReason } from "@/lib/niza-dia-agenda";
import { blockOrderIsEnough, chartOrderIsEnough, recordOrderIsEnough, specialtyOrderIsEnough } from "@/lib/niza-direct-order";
import { changesOrder, correctsMeanwhile, onlyCourtesy, orderStands, rememberHeard, searchStands, type HeardTurn, type OrderMark } from "@/lib/niza-order-hold";
import { TranscriptRecovery, attachTranscriptRecovery, transcribeRecovery, recoveryDeadlineMs, type RecoveryStamp } from "@/lib/niza-transcript-recovery";
import { redirectPendingPrice, singleListedBudget, recoverSaveFromBudgetStatus, runBudgetSave, budgetPriceAnswerForDraft, budgetPriceReplyRequiresSave, budgetPriceAnswerTurn, budgetPriceConfirmation, budgetPriceFinalAuthorized, budgetPriceFinalAfterOffer, budgetPriceDecisionUncorrelated, budgetPriceAfterUncorrelated, isExactPendingPriceConfirmation, takeBudgetPriceConfirmation } from "@/lib/niza-budget-save";
import { crownVariantMismatch } from "@/lib/niza-budget-fidelity";
import { LiveInputTurns, WORDLESS_NOISE_MS, pendingSpeechWindow, VoiceItemOrigins, onSpeechStarted, onDelta, onDone, onNoise, isNewFinalTranscript, settledDraftView, type TurnState } from "@/lib/live-transcript-turn";
import { BudgetMailHandoff, draftViewRoute, nestedBudgetMailCall, nextBudgetMail, openedBudgetForMail } from "@/lib/niza-budget-coordinator";
import { draftViewChoices, planDraftView, RecentDraftView, type DraftTarget } from "@/lib/niza-draft-display";
import { requestsDraftEditor } from "@/lib/niza-draft-view-route";
import { budgetDiagnosticText } from "@/lib/niza-budget-diagnostic";
import { budgetDraftTools, isBudgetCreationRequest, isBudgetPatientNavigationRequest, isBudgetDisplayRequest, isBudgetPrintRequest, isBudgetSaveRequest, isBudgetDiscardRequest, isBudgetActionDenied, isBudgetSaveDenied, budgetDiscardAuthorization, isActiveBudgetSaveRequest, isBudgetUndefinedValueAuthorization } from "@/lib/niza-budget-presentation";
import { activeBudgetDelivery, isBudgetEmailControl, isBudgetEmailRequest, liveBudgetDeliveryNames, prepareBudgetEmailOffer, waitBudgetDelivery, waitBudgetPreview } from "@/lib/live-budget-delivery";
import { elementForRef } from "@/lib/live-refs";
import { budgetEditorSaveKey, isBudgetEditorSaveControl } from "@/lib/niza-budget-ui-save";
import { isListedBudgetControl, listedBudgetOrder, sameListedBudgetDrafts, visibleListedBudgetDrafts } from "@/lib/niza-budget-list-action";
import { santiagoToday } from "@/lib/dictation/spoken";
import { AGENDA_WRITE_TOOLS, agendaWriteIntent, liveTaskUpdate, readLiveTask, resumeInstruction, taskIsActive, writeLiveTask, type LiveTask } from "@/lib/live-task";
import { LiveResumeJournal } from "@/lib/live-resume-journal";
import { CALL_DROP_AFTER_MS, CALL_RESUME_SETTLE_MS, callResumeAllows, CallResumeReply, callStillInterrupted, classifyCallResumeAnswer, clearCallInterruptionMarker, guardedCallResumeInstruction, isMobilePhoneBrowser, markCallAudioInterrupted, markCallAudioResumed, markCallInterruptionHidden, takeCallInterruptionResume } from "@/lib/live-call-interruption";
import { liveReminderNames, REMINDERS_UPDATED_EVENT, runLiveReminder } from "@/lib/live-reminders";
import { liveAdminNames, runLiveAdmin } from "@/lib/live-admin";
import { liveTeamNames, runLiveTeam } from "@/lib/live-team";
import { leftOpenMessage, tidyPopups } from "@/lib/live-cleanup";
import { instructionsForMode, LIVE_VIEW_INSTRUCTION, liveViewNames, liveViewResult, VIEW_RETURN_HINT } from "@/lib/live-view";
import { activePanelVisible, bringPointIntoView } from "@/lib/live-focus";
// En clics y navegación no se espera un tiempo fijo: se sigue en cuanto la pantalla deja de cambiar.
import { QUIET_MS, settleScreen } from "@/lib/live-settle";
import { bookingUtterance, presentScreenActivity, resultTarget, screenActivity, screenReferenceLines } from "@/lib/live-screen-activity";
import { addStep, endStep, stepFor, stepState, type LiveStep } from "@/lib/live-steps";
import { cancelPendingAct, setShowcase, showAct } from "@/lib/live-showcase";
import { mobileThinking, mobileToolProgress, mobileToolResult, mobileResponseFinished, type MobileProgress } from "@/lib/live-mobile-progress";
import { changeZoom, currentZoom, ZOOM_EVENT } from "@/lib/live-zoom";
import { zoomScreenWithImage } from "@/lib/live-image-view";
import { ClimaChip, IndicadoresTicker } from "@/components/indicadores-ticker";
import { BUILD_TIME, buildStamp } from "@/lib/build-info";
import { HANGUP_AFTER_VOICE_MS, HANGUP_GAP_MS, HANGUP_SETTLE_MS, HangUpListener, hangUpShouldWait, endsWithHangUp, farewellWaitsForReply, isNizaFarewell } from "@/lib/live-hangup";
import { endsWithReturnToMic } from "@/lib/live-return-phrase";
import { endsWithShowScreen, explicitMobileDisplay, showCurrentClinicalReview } from "@/lib/live-show-phrase";
import {backgroundRead, independentCatalog, readOnlyCall} from "@/lib/niza-background";
import {routeEvolutionCall,decodeOrder,dispatchPlan,DispatchSignal,closeDispatch,chatOrder} from "@/lib/niza-dispatch";
import {executionPolicy, InterruptedEffects, TurnEffects, checkedReceiptData, conflictingPatient} from "@/lib/niza-execution";
import {exactPromptAnswer, repeatProposal, writtenProposal, type WrittenOffer, settledContext, explicitPdfView, coordinationScope, detachedRead, screenChangeBlocks, VoiceConfirmationTurns, explicitReviewSave, executionContextProblem, sameUnlockAsked} from "@/lib/niza-coordination";
import {reportReviewGate,type ReviewGateReason,type ReviewGateAudit} from "@/lib/niza-review-gates";
import { displayGate, internalRecordResult } from "@/lib/live-display-gate";
import { internalAgendaRange, recordArguments, recordProblem, uniqueRecordId, liveNavigationNames, liveNavigationProblem, parseLiveNavigation, type LiveNavigation } from "@/lib/live-navigation";
import { formatLiveMinutes, formatLiveRemaining, formatLiveUsd, LIVE_CREDIT_WARNINGS, liveCreditExhaustedMessage, liveCreditStatus, liveCreditStatusSeconds, type LiveCreditPeriod } from "@/lib/live-credit";
import { estimateLiveCostMicros, liveUsdFromMicros, normalizeLiveUsage, type LiveUsageSeconds } from "@/lib/live-usage";

// El panel flotante y el inicio por voz no necesitan la interfaz de Configuración.
// Si falla un módulo opcional no se desmontan la conversación ni sus borradores.
const NizaVoiceIncidents = lazy(() => import("@/components/niza-voice-incidents").then(
  module => ({ default: module.NizaVoiceIncidents }),
  () => ({ default: () => <p role="alert">No se pudo cargar el historial de audio. Recarga al finalizar la conversación.</p> }),
));
const NizaDiagnostics = lazy(() => import("@/components/niza-diagnostics").then(
  module => ({ default: module.NizaDiagnostics }),
  () => ({ default: () => <p role="alert">No se pudo cargar el diagnóstico. Recarga al finalizar la conversación.</p> }),
));

// Estos objetos pertenecen a una instancia del panel y sobreviven a cada
// actualización de voz. No se comparten entre usuarios ni entre montajes.
function usePanelRef<T extends object>(create: () => T): RefObject<T> {
  const ref = useRef<T | null>(null);
  if (ref.current === null) ref.current = create();
  return ref as RefObject<T>;
}

type CostSummary = {
  model: string;
  month: string;
  appEstimate: { sessions: number; finalized: number; seconds: number; activeSeconds: number; standbySeconds: number; amountUsd: number };
  credit?: LiveCredit | null;
};
type LiveCredit = { limitMinutes: number; usedSeconds: number; remainingSeconds: number; period: LiveCreditPeriod; totalSeconds?: number; blocked?: boolean };
type VoiceStatus = "idle" | "starting" | "connected" | "closing" | "closed" | "unconfirmed" | "error";

const money = formatLiveUsd;
const duration = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
};

type DraftDiagnosis = { code?: string; title?: string; tooth?: number | null; findings?: string; evidence?: string; origin?: string; suggested?: { from?: string } };
type EvolutionDraft = { args: Record<string,unknown>; body: string; title: string; date: string; report: (message:string) => void; diagnoses?: DraftDiagnosis[]; diagnosesBody?: string };

type NavigationResult = { shown: boolean; message: string; recordReason?:"record_absent"|"record_access"|"record_no_image"|"record_no_notes" };
// Tras una acción de pantalla, React necesita un momento para dibujar la sección nueva antes de leer su estado.
const settle = () => new Promise(resolve => setTimeout(resolve, 300));
/** Lectura directa de SpeakDent (sin pantalla): la usa select_engine para buscar al paciente mientras carga el motor. */
function desktopTransport(browserDeveloper:boolean){
  const transport=createLiveVoiceTransport();
  reserveRescue(transport.peer,isMobilePhoneBrowser()||isPhoneUserAgent(navigator.userAgent),browserDeveloper);
  return transport;
}
const liveRead = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
  const response = await commandFetch("/api/live/action", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, args }) });
  return response.ok ? await response.json() as unknown : null;
};

/**
 * Asistente de voz GPT-Live. Vive montado en toda la aplicación (solo titular y administradores):
 * en Configuración se ve completo con el consumo; en las demás secciones queda como una tarjeta flotante
 * para que la conversación siga al cambiar de pantalla y la voz pueda mostrar secciones y fichas.
 */
export function GptLivePanel({ desktopDock, browserDeveloper = false, taskScope = "", recordsReady = true, floating = false, onNavigate, onNewPatient, onOpenDocuments, onDocumentPatient, onBudgetAction, onClinicalTarget, onSpecialty, place, screen }: { desktopDock?: HTMLElement | null; browserDeveloper?:boolean; taskScope?: string; recordsReady?: boolean; floating?: boolean; place?: string; screen?: LiveScreen; onNavigate?: (target: LiveNavigation) => NavigationResult; onNewPatient?: (intake: LivePatientIntake, save: boolean, observe?:Observe) => Promise<Record<string, unknown>>; onOpenDocuments?: () => { opened: boolean; patientId?: number; message: string }; onDocumentPatient?: (patientId: number) => { ok: true; patient: DirectPatient; alerts?: string[] } | { ok: false; message: string }; onClinicalTarget?:(id:number,readOnly?:boolean)=>{name:string;scope:string}|undefined; onSpecialty?:(args:Record<string,unknown>,active:()=>boolean)=>Promise<Record<string,unknown>>; onBudgetAction?: (name:string,args:Record<string,unknown>,tariff?:VoiceTariff,approved?:boolean,protocolRows?:unknown,previewCurrent?:()=>boolean,request?:typeof fetch)=>Record<string,unknown>|Promise<Record<string,unknown>> } = {}) {
  const specialtyActions=usePanelRef(() => new NizaSpecialtyActions(commandFetch));
  const clinicOperations=usePanelRef(() => new NizaClinicOperations(commandFetch));
  const clinicalTargetRef=useRef(onClinicalTarget);
  useEffect(()=>{clinicalTargetRef.current=onClinicalTarget},[onClinicalTarget]);
  const specialtyRef=useRef(onSpecialty);
  useEffect(()=>{specialtyRef.current=onSpecialty},[onSpecialty]);
  const budgetDraftPatientRef=useRef<number|null>(null);
  const budgetHistory=useRef<BudgetHistory>([]);
  const budgetDraftIdRef=useRef<string|null>(null);
  const lastBudgetPatientRef=useRef<number|null>(null);
  const budgetActionRef = useRef(onBudgetAction);
  useEffect(()=>{budgetActionRef.current=onBudgetAction;},[onBudgetAction]);
  const openDocumentsRef = useRef(onOpenDocuments);
  useEffect(() => { openDocumentsRef.current = onOpenDocuments; }, [onOpenDocuments]);
  const documentPatientRef = useRef(onDocumentPatient);
  useEffect(() => { documentPatientRef.current = onDocumentPatient; }, [onDocumentPatient]);
  useEffect(()=>watchLiveEdits(document),[]);
  const navigateRef = useRef(onNavigate);
  useEffect(() => { navigateRef.current = onNavigate; }, [onNavigate]);
  // Pantalla abierta: el manual de Niza la usa para traer lo que sirve ahí.
  const placeRef = useRef(place);
  useEffect(() => { placeRef.current = place; }, [place]);
  // Pantalla exacta (sección, pestaña y ficha) para devolverle a Niza dónde quedó tras cada acción.
  const clinicalContext = usePanelRef(() => new ClinicalContext());
  const visitRef=usePanelRef(() => new ClinicalVisit());
  const screenRef = useRef(screen);
  const taskScopeRef = useRef(taskScope);
  const taskMemory = usePanelRef(() => new TaskMemory());
  useEffect(() => { taskMemory.current.clear(); }, [taskScope, screen?.patientId]);
  useEffect(() => { taskScopeRef.current = taskScope; }, [taskScope]);
  // El teléfono muestra Manos libres antes de tener las fichas: ninguna función corre hasta que llegan.
  const recordsReadyRef = useRef(recordsReady);
  const readiness=usePanelRef(() => new DispatchSignal());
  useEffect(() => { recordsReadyRef.current = recordsReady; readiness.current.notify(); }, [recordsReady]);
  // Cuánto estuvo «Cargando Niza…» en pantalla en esta apertura (lo mide el script de app/layout.tsx).
  const [startSeconds, setStartSeconds] = useState("");
  useEffect(() => {
    const show = () => setStartSeconds((window as unknown as { __nizaStart?: string }).__nizaStart ?? "");
    show();
    window.addEventListener("niza-start-time", show);
    return () => window.removeEventListener("niza-start-time", show);
  }, []);
  const handWatchRef = usePanelRef(() => new HandChangeWatch());
  useLayoutEffect(() => {
    screenRef.current = screen; visitRef.current.focus(screen?.patientId); clinicalContext.current.focus(screen?.patientId);
    // Un cambio de sección, pestaña o ficha que Niza no hizo es del profesional: se le avisa en su siguiente resultado (lib/live-hand-change.ts).
    handWatchRef.current.observe(screen, { open: sessionOpenRef.current || chatOpenRef.current, working: pendingCallsRef.current > 0 || chatBusyRef.current, sinceToolMs: Date.now() - (lastToolFinishedRef.current ?? 0) });
  }, [screen]);
  const anamnesisCacheRef = useRef<{ patientId: number; at: number; anamnesis: Anamnesis | null } | null>(null);
  useEffect(() => {
    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ patientId?: number; anamnesis?: unknown }>).detail;
      if (typeof detail?.patientId === "number") {
        anamnesisCacheRef.current = { patientId: detail.patientId, at: Date.now(), anamnesis: detail.anamnesis ? normalizeAnamnesis(detail.anamnesis) : null };
      }
    };
    window.addEventListener("patient-anamnesis-saved", onSaved);
    return () => window.removeEventListener("patient-anamnesis-saved", onSaved);
  }, []);
  const readActiveAnamnesis = async (patientId: number): Promise<Anamnesis | null> => {
    const cached = anamnesisCacheRef.current;
    if (cached && cached.patientId === patientId && Date.now() - cached.at < 30_000) return cached.anamnesis;
    try {
      const res = await fetch(`/api/anamnesis?patientId=${patientId}`, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(3_000) });
      if (!res.ok) return cached?.patientId === patientId ? cached.anamnesis : null;
      const json = await res.json() as { anamnesis?: unknown };
      const anamnesis = json.anamnesis ? normalizeAnamnesis(json.anamnesis) : null;
      anamnesisCacheRef.current = { patientId, at: Date.now(), anamnesis };
      return anamnesis;
    } catch {
      return cached?.patientId === patientId ? cached.anamnesis : null;
    }
  };
  // Estructura del formulario abierto: Niza la recibe una vez, apenas se abre (lib/niza-form-map.ts).
  const formGateRef = usePanelRef(() => new FormOutlineGate());
  // Niza lee y nombra las piezas con la nomenclatura de Configuración, también si cambia con ella abierta.
  const { numbering: dentalNumbering } = useDentalNumbering();
  const lastNumbering = useRef(dentalNumbering);
  useEffect(() => {
    setNizaNumbering(dentalNumbering);
    if (!dentalNumbering) return;
    const changed = lastNumbering.current !== null && lastNumbering.current !== dentalNumbering;
    lastNumbering.current = dentalNumbering;
    enginesRef.current?.mapInstructions(text => withNumberingInstruction(text, dentalNumbering));
    if (!changed) return;
    // Voz abierta: la regla nueva llega ya a la capa que habla y a la delegación, que convierte toothFDI.
    const channel = channelRef.current;
    if (channel && channel.readyState === "open") try { channel.send(JSON.stringify({ type: "session.instructions.append", event_id: "speakdent_numbering", delegation_id: null, content: "Reemplaza la regla anterior." + numberingInstruction(dentalNumbering) })); } catch { /* las funciones locales ya usan la nueva */ }
    void enginesRef.current?.reload().catch(() => false);
  }, [dentalNumbering]);
  // La pieza que se elige en el odontograma pasa a ser «la pieza» de la conversación («márcala», «ábrela en grande»).
  const followTooth = () => clinicalContext.current.screenTooth(screenRef.current?.patientId, toothOnScreen(), toothPick());
  const screenState = (full = false) => (followTooth(), liveScreenState(screenRef.current, readScreenDetails(), formGateRef.current.next(readFormOutline(), full)));
  const newPatientRef = useRef(onNewPatient);
  useEffect(() => { newPatientRef.current = onNewPatient; }, [onNewPatient]);
  const [navigationNotice, setNavigationMessage] = useState<NavigationNotice>("");
  const appointmentCommunicationRef = useRef<AppointmentCommunication>(null);
  const appointmentEmailSession = usePanelRef(newAppointmentEmailSession);
  const [appointmentWhatsApp, setAppointmentWhatsApp] = useState<{url:string;patientName:string;day:string;time:string}|null>(null);
  const communicationEpoch = useRef(0);
  const detachedCommunicationTurn = useRef<number|null>(null);
  const routeCommunication = (text:string,final:boolean) => {
    const previous=appointmentCommunicationRef.current;
    const mail=appointmentEmailSession.current;
    if(!final&&!previous&&!mail.pending&&!mail.reviews.size)return;
    const {next,detached}=routeAppointmentContext(previous,text,final,mail);
    if(detached){
      communicationEpoch.current++;
      detachedCommunicationTurn.current=budgetTurnRef.current;
      setAppointmentWhatsApp(null);
    }
    appointmentCommunicationRef.current=next;
  };
  const [visibleActivity, setVisibleActivity] = useState<{ label: string; phase: "working" | "finished"; notice?: string; lines?: string[] } | null>(null);
  const [mobileProgress, setMobileProgress] = useState<MobileProgress | null>(null);
  // Pasos de Niza en el computador: qué hace y cómo terminó cada uno (lib/live-steps.ts). Solo en pantalla, no se guardan.
  const [steps, setSteps] = useState<LiveStep[]>([]);
  const stepSequence = useRef(0);
  // Cuando la app mueve la vista para mostrar lo hecho: una llamada que llegó en ese instante no es «cambió la ficha».
  const shownMoveRef = useRef<{ from?: number; to?: number; startedAt: number; endedAt: number } | null>(null);
  const activitySequence = useRef(0);
  const activityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (activityTimer.current) clearTimeout(activityTimer.current); }, []);
  const [draft,setDraft] = useState<EvolutionDraft | null>(null);
  const draftRef = useRef<EvolutionDraft | null>(null);
  const orchestratorRef = usePanelRef(() => new LiveOrchestrator());
  const interruptedTask = orchestratorRef.current.continuity;
  useEffect(()=>{interruptedTask.clear();},[interruptedTask,taskScope,screen?.patientId]);
  const monitorRef = useRef<ClinicalMonitor | null>(null);
  const [diagnosticMessage,setDiagnosticMessage]=useState("");
  const diagnosticSequence=useRef(0);
  useEffect(()=>{
    if(!diagnosticMessage)return;
    const timer=window.setTimeout(()=>setDiagnosticMessage(""),16000);
    return ()=>clearTimeout(timer);
  },[diagnosticMessage]);
  useEffect(connectReports, []);
  // Razonamiento según la tarea: nivel de la delegación por sesión y el nivel con que se decidió la respuesta en curso.
  const reasoningRef = useRef<AdaptiveReasoning | null>(null);
  const responseFloorRef = useRef<ReasoningProfile>("medium");
  // Última frase del profesional: si pide escribir (agendar, anular, recetar…), tras buscar no se baja el razonamiento (lib/live-adaptive-reasoning.ts).
  const utteranceRef = useRef("");
  // Frases finales recientes: un RUT dictado con pausas llega en varias (lib/live-rut-guard.ts las une).
  const recentUtterancesRef = useRef<{ turn: number; text: string; at: number }[]>([]);
  const previousUtterances = () => { const turn = budgetTurnRef.current, now = Date.now(); return recentUtterancesRef.current.filter(item => item.turn < turn && item.turn >= turn - 3 && now - item.at <= 30_000).map(item => item.text); };
  const rutGuard = usePanelRef(() => new LiveRutGuard());
  const phoneGuard = usePanelRef(() => new LivePhoneGuard());
  // Una revisión final de la transcripción del mismo turno no equivale a una orden nueva.
  const budgetTurnRef=useRef(0);
  /** Turno en que el profesional ordenó descartar borradores: un «sí» suelto en el turno siguiente sigue esa orden. */
  const discardOrderTurnRef=useRef<number|null>(null);
  const budgetTranscriptFinalRef=useRef(false);
  const transcriptFreshRef=useRef(false);
  const heldFinalRef=useRef(false);
  const draftSpeechEndRef = useRef(0);
  const draftEndTurnRef = useRef(-1);
  const noiseTimerRef=useRef<number|null>(null);
  const clearNoiseTimer=()=>{if(noiseTimerRef.current!==null){window.clearTimeout(noiseTimerRef.current);noiseTimerRef.current=null;}};
  /** Aplica un paso del turno de voz sobre los refs existentes (turno, frase final, texto). */
  // Un «no» dicho mientras se guarda queda anotado: un «gracias» posterior no devuelve la autorización.
  const reviewWithdrawalsRef=useRef(0);
  // Lo oído en cada intervención, para saber si cambia una orden ya pedida, y la última que trajo algo más que cortesía.
  const heardTurnsRef=useRef<HeardTurn[]>([]);
  const lastOrderTurnRef=useRef(-1);
  const reviewReplyRef=usePanelRef(() => new ReviewReply());
  const applyTranscriptTurn=(step:(state:TurnState)=>TurnState)=>{
    // Mientras habla de nuevo y aún no se sabe si es ruido o una orden, la anterior queda sin vigencia para escribir.
    const next=step({turn:budgetTurnRef.current,final:transcriptFreshRef.current?heldFinalRef.current:budgetTranscriptFinalRef.current,text:utteranceRef.current,fresh:transcriptFreshRef.current});
    heldFinalRef.current=next.final;
    if(next.turn!==budgetTurnRef.current && next.text.trim()) interruptedTask.interrupt(handoffScope.current,true);
    if(next.turn!==budgetTurnRef.current&&utteranceRef.current&&!onlyCourtesy(utteranceRef.current))lastOrderTurnRef.current=budgetTurnRef.current;
    rememberHeard(heardTurnsRef.current,next.turn,next.text);
    budgetTurnRef.current=next.turn;budgetTranscriptFinalRef.current=next.final&&!next.fresh;if(next.text!==utteranceRef.current&&withdrawsReviewSave(next.text))reviewWithdrawalsRef.current++;
    utteranceRef.current=next.text;transcriptFreshRef.current=next.fresh;
    if(!next.fresh)reviewReplyRef.current.hear(next.turn,next.text);
  };
  /** Solo para acortar esperas; nunca cuenta como frase final. */
  const speechSettled=(quietMs:number)=>settledSpeech({text:utteranceRef.current,fresh:transcriptFreshRef.current,lastInput:userVoiceAtRef.current??0,now:Date.now(),quietMs});
  const budgetSaveAttemptTurnRef=useRef(-1);
  const budgetSaveReceiptRef=useRef<{turn:number;screenPatient:number|null;editorKey?:string;result:Record<string,unknown>}|null>(null);
  /** Borrador por cuyos valores faltantes ya se preguntó: la respuesta («déjalos por definir») autoriza guardarlo así. */
  const budgetPricesAskedRef=useRef<{draftId:string;patientId:number;revision:string;turn:number;redirectTurn?:number;screenPatient:number|null}|null>(null);
  const priceAudio=useRef<ReturnType<typeof watchBudgetAnswer>|null>(null);
  const recording=useRef<IncidentCapture|null>(null);
  const releaseVoiceLock=useRef<(()=>void)|undefined>(undefined);
  const [captureStatus,setCaptureStatus]=useState<"off"|"on"|"saved"|"missing">("off");
  const recoveryClose=useRef<(()=>void)|null>(null);
  const budgetSaveConfirmationRef=useRef<{turn:number;id:string;speech:number;finalSeq:number;finalItem:string|null}|null>(null);
  const speechCountRef=useRef(0);
  const finalTranscriptSeqRef=useRef(0);
  const finalTranscriptItemRef=useRef<string|null>(null);
  const finalTranscriptOriginRef=useRef<number|null>(null);
  // Tres motores: el orquestador (select_engine) carga las funciones del motor que pide Niza.
  const enginesRef = useRef<EngineSwitch | null>(null);
  const [rescueState,setRescueState]=useState<RescueState>("off");
  const [rescue]=useState(()=>new VisualRescue(setRescueState));
  const [backupState,setBackupState]=useState({message:"",until:0});
  const [backup]=useState(()=>new VisualBackup((message,until)=>setBackupState({message,until})));
  useEffect(()=>{
    if(!browserDeveloper||!taskScope||isMobilePhoneBrowser()||isPhoneUserAgent(navigator.userAgent))return;
    backup.connect(taskScope,()=>({section:screenRef.current?.section,tab:screenRef.current?.tab}));
    rescue.backup=backup;
    rescue.windows.connect(taskScope,backup);
    const sync=()=>void backup.refresh();
    window.addEventListener("focus",sync);
    return ()=>{window.removeEventListener("focus",sync);rescue.windows.close();rescue.backup=undefined;backup.close();};
  },[browserDeveloper,taskScope,backup,rescue]);
  const [libraryOn,setLibraryOn]=useState(false);
  const pendingLibraryStart=useRef<(()=>void)|null>(null);
  const browserDeveloperRef=useRef(browserDeveloper);
  useLayoutEffect(()=>{
    browserDeveloperRef.current=browserDeveloper;
    if(browserDeveloper)pendingLibraryStart.current?.();
    return ()=>{browserDeveloperRef.current=false;rescue.close();};
  },[rescue,browserDeveloper,taskScope]);
  useEffect(()=>{
    const hide=()=>{if(document.hidden)rescue.stop();};
    const leave=()=>rescue.close();
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("pagehide",leave);
    return ()=>{document.removeEventListener("visibilitychange",hide);window.removeEventListener("pagehide",leave);leave();};
  },[rescue]);
  useEffect(()=>{rescue.stop();cancelPendingAct();stopUiActions();},[rescue,screen?.patientId,taskScope]);

  const [uiStopNotice, setUiStopNotice] = useState("");
  // «Detente»: además del desplazamiento, frena lo que quedó en cola y lleva la cuenta de lo hecho (lib/live-stop-ledger.ts).
  const stopLedgerRef = usePanelRef(() => new LiveStopLedger());
  // Una sola fuente de pausa. Una herramienta que termina tarde no puede rearmarla.
  const uiPausedRef = {get current(){return stopLedgerRef.current.stopped;}};
  const notePause=(stage:StopSource|"pause_released")=>monitorRef.current?.pauseObservation(
    textTransportRef.current?"text":nizaModeRef.current==="manos"?"hands":"screen",stage);
  const scrollStoppedRef = useRef(false);
  // La orden nueva también cuenta cuando GPT-Live la entrega solo por trozos, sin transcripción final (lib/live-order-resume.ts).
  const orderAfterStopRef = usePanelRef(() => new OrderAfterStop());
  /** Cuándo empezó la última respuesta del modelo. */
  const responseStartedAtRef = useRef(0);
  const orderResumeTimerRef = useRef<number | null>(null);
  const lastMotion = useRef<{at:number; resume:(turn:number,pause:number)=>void}|null>(null);
  const localStep = useRef<{turn:number; direction:string; result:Awaited<ReturnType<typeof runLiveUi>>}|null>(null);
  const pauseUiControl = (source: StopSource = "stop_tool") => {
    const prior=stopLedgerRef.current.stopSource;
    stopLedgerRef.current.stop(source);
    cancelPendingAct();
    rescue.stop();
    appointmentEmailSession.current.pending=undefined;
    if(prior==="stop_queue")interruptedTask.interrupt(handoffScope.current);
    if(nextChat.current && source!=="stop_tool"){
      nextChat.current=null;queuedChatRef.current=null;setChatConnecting(false);
      if(chatConnectTimerRef.current!==null)window.clearTimeout(chatConnectTimerRef.current);
      chatConnectTimerRef.current=null;
    }
    localStep.current=null;
    orderAfterStopRef.current.stop();
    const result = stopUiActions();
    if(source!=="stop_tool"&&prior!==source)notePause(source);
    if (result.stopped) scrollStoppedRef.current = true;
    return result;
  };
  const resumeUiControl = (words="") => {
    if(resumeTask(words) && !callResumeConfirmationPendingRef.current){
      const marker=interruptedTask.resume(handoffScope.current,budgetTurnRef.current);
      const channel=channelRef.current;
      if(marker && !textTransportRef.current && channel?.readyState==="open") {
        // Solo estado técnico y fase. La conversación mantiene los datos en su motor.
        try { for(const event of liveResumeEvents(JSON.stringify(marker),crypto.randomUUID())) channel.send(JSON.stringify(event)); }
        catch { setNavigationMessage("Revisa el estado de la tarea antes de continuar."); }
      }
    }
    if(uiPausedRef.current){
      notePause("pause_released");
      const motion=lastMotion.current;
      if(motion && performance.now()-motion.at<120000 && continueMotion(words)){
        const turn=budgetTurnRef.current,pause=stopLedgerRef.current.pauseId;
        // La herramienta de Live tiene prioridad. Si solo llegó la voz, usar la misma cola.
        window.setTimeout(()=>{if(lastMotion.current===motion&&!clinicalVoiceActive())motion.resume(turn,pause);},120);
      }
    }
    setUiStopNotice("");
    scrollStoppedRef.current = false;
    stopLedgerRef.current.newOrder(performance.now(),chatOpenRef.current?undefined:orderAfterStopRef.current.phraseInput);
    orderAfterStopRef.current.resume();
  };
  const resumeIfNewOrder = () => { if (uiPausedRef.current && orderAfterStopRef.current.ready(performance.now())) resumeUiControl(orderAfterStopRef.current.settledText); };
  const hearOrderAfterStop = (delta: string, identified=false) => {
    orderAfterStopRef.current.heard(delta, performance.now(),identified);
    if (!uiPausedRef.current) return;
    if (orderResumeTimerRef.current !== null) window.clearTimeout(orderResumeTimerRef.current);
    orderResumeTimerRef.current = window.setTimeout(() => { orderResumeTimerRef.current = null; resumeIfNewOrder(); }, ORDER_SETTLE_MS + 20);
  };
  // Control humano (lib/live-human-stop.ts): el botón «Detener», Esc dos veces y lo que haga el profesional con mouse o teclado mientras Niza actúa.
  const [uiWorking, setUiWorking] = useState(false);
  const humanStop = (notice: string, source: StopSource) => { pauseUiControl(source); setUiStopNotice(notice); setUiWorking(false); };
  const humanStopRef = useRef(humanStop);
  humanStopRef.current = humanStop;
  // Cada orden oída carga sola el motor que necesita y consulta el manual (lib/niza-order-guide.ts); Niza no tiene que acordarse.
  const preparedOrderRef = useRef("");
  const prepareOrder = (order: string) => {
    const engines = enginesRef.current;
    const text = order.trim();
    if (uiPausedRef.current && !isStopUiOrder(text) && (!orderAfterStopRef.current.hasWordsAfterStop || !resumesWork(text))) return;
    if (isStopUiOrder(text)) pauseUiControl("stop_voice");
    else if (text) resumeUiControl(text);
    if (!engines || !text || preparedOrderRef.current === text) return;
    preparedOrderRef.current = text;
    const engine = continuesEvolution(text, previousUtterances()) ? "clinico" : engineForOrder(text);
    const guide = orderGuide(text, placeRef.current, engine);
    // Un «sí» o «gracias» a mitad de una tarea no es una orden nueva: conserva la guía y el motor que ya estaban.
    if (!guide && !engine) return;
    void engines.prepare(engine, guide, engine==="clinico"?clinicalAreaForOrder(text,continuesEvolution(text,previousUtterances())):undefined).catch(() => false);
  };
  const [handoffNotice,setHandoffNotice]=useState<HandoffNotice|null>(null);
  const [voiceFragment,setVoiceFragment]=useState<{scope:string;turn:number;text:string}|null>(null);
  const [manualReview,setManualReview]=useState<{scope:number;question:string;run:()=>Promise<void>}|null>(null);
  const handoffSequence=useRef(0);
  const handoffInProgress=useRef(false);
  const handoffScope=useRef(0);
  const handoffPatient=useRef(screen?.patientId);
  if(handoffPatient.current!==screen?.patientId){
    handoffPatient.current=screen?.patientId;
    handoffScope.current++;
    // Una pantalla sin paciente no puede heredar el borrador de la ficha anterior.
    budgetDraftPatientRef.current=null;
    budgetDraftIdRef.current=null;
    budgetHistory.current=[];
    lastBudgetPatientRef.current=null;
    budgetPricesAskedRef.current=null;
    budgetSaveConfirmationRef.current=null;
    budgetSaveReceiptRef.current=null;
  }
  const panelMounted=useRef(true);
  useEffect(()=>{panelMounted.current=true;return ()=>{panelMounted.current=false;handoffScope.current++;};},[]);
  const draftRevision = useRef(0);
  const saving = useRef(false);
  const [busy,setBusy] = useState(false);
  const [reviewMessage,setReviewMessage] = useState("");
  function replaceDraft(next:EvolutionDraft | null) {
    draftRevision.current += 1;
    draftRef.current = next;
    setDraft(next);
  }
  async function acceptDraft(announce = true): Promise<{ saved: boolean; message: string }> {
    const note = draftRef.current;
    if (!note) return { saved: false, message: "No hay una evolución preparada para guardar." };
    if (saving.current) return { saved: false, message: "La evolución ya se está guardando." };
    if (!note.body.trim() || !note.date) return { saved: false, message: "Completa el texto y la fecha antes de guardar." };
    saving.current = true;
    setBusy(true);
    try {
      const response = await commandFetch("/api/live/action", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "append_clinical_evolution",
          approved: true,
          args: { ...note.args, title: note.title, body: note.body, clinicalDate: note.date },
        }),
      });
      const result = await response.json() as {
        saved?: boolean;
        evolution?: { id?: number };
        message?: string;
        error?: string;
        nextQuestion?: string;
      };
      if (!response.ok || result.saved !== true || !result.evolution?.id) {
        throw new Error(result.message || result.error || result.nextQuestion || "Revisa la identidad del paciente y la fecha antes de guardar.");
      }
      replaceDraft(null);
      let message = "Evolución guardada en la ficha. Registro " + result.evolution.id + ".";
      const diagnosesCurrent = note.diagnosesBody === note.body;
      const tags = (diagnosesCurrent ? note.diagnoses ?? [] : []).filter(item => item.code).map(item => ({ code: item.code, title: item.title, tooth: item.tooth ?? null, findings: item.findings ?? "", evidence: item.evidence ?? "", origin: item.origin ?? "ia", suggestedFrom: item.suggested?.from ?? null }));
      if (!diagnosesCurrent && note.diagnoses?.length) message += " Corregiste el texto, así que no registré los diagnósticos con código; agrégalos desde la ficha si hacen falta.";
      if (tags.length) {
        try {
          const saved = await commandFetch("/api/clinical", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setEvolutionDiagnoses", patientId: note.args.patientId, evolutionId: result.evolution.id, tags }) });
          message += saved.ok ? " Diagnósticos con código guardados: " + tags.length + "." : " No pude guardar los diagnósticos con código; revísalos en la ficha.";
        } catch {
          message += " No pude guardar los diagnósticos con código; revísalos en la ficha.";
        }
        window.dispatchEvent(new Event("gd-clinical-updated"));
      }
      setReviewMessage(message);
      if (announce) note.report(message);
      return { saved: true, message };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "No se pudo confirmar el guardado.";
      setReviewMessage(message);
      return { saved: false, message };
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const [summary, setSummary] = useState<CostSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [clinicalWaiting,setClinicalWaiting]=useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const voiceStatusRef = useRef<VoiceStatus>("idle");
  useEffect(() => { voiceStatusRef.current = voiceStatus; }, [voiceStatus]);
  const [usage, setUsage] = useState<LiveUsageSeconds | null>(null);
  const [error, setError] = useState("");
  const localOffer = useRef<LocalVoiceOffer | null>(null);
  const accessRef = useRef<ReturnType<typeof liveMicAccess> | null>(null);
  useEffect(() => {
    const cancel = () => localOffer.current?.cancel();
    document.addEventListener("visibilitychange", cancel);
    return () => { cancel(); accessRef.current?.stop(); document.removeEventListener("visibilitychange", cancel); };
  }, []);
  const startupTimingRef = useRef<LiveStartupTiming | null>(null);
  const startupResponseSeenRef = useRef(false);
  const startupTimerRef = useRef<number | null>(null);
  const [startupTiming, setStartupTiming] = useState<StartupTiming | null>(null);
  const [serverTiming, setServerTiming] = useState<LiveServerTiming | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<NizaChannel | null>(null);
  const textTransportRef = useRef(false);
  // El chat escrito se guarda por profesional. Comparte los permisos clínicos.
  const [chatOpen, setChatOpen] = useState(false);
  const mobileDisplayRequestRef = useRef(false);
  /** Pregunta de salida pendiente («Hay campos editados…»): su «sí» conserva el permiso de vista con que se preguntó. */
  const exitQuestionRef = useRef<string | undefined>(undefined);
  const viewOfferRef = useRef<string | undefined>(undefined);
  const chatOpenRef = useRef(false);
  const [chatText, setChatText] = useState("");
  const [attachedImage,setAttachedImage]=useState<File|null>(null);
  const attachedImageRef=useRef<File|null>(null);
  const attachmentIntake=usePanelRef(() => new AttachmentIntake());
  const attachImage=(file:File|null)=>{attachmentIntake.current.clear();attachedImageRef.current=file;setAttachedImage(file);};
  const [chatBusy, setChatBusy] = useState(false);
  const chatBusyRef = useRef(false);
  const queuedChatRef = useRef<string | null>(null);
  const nextChat = useRef<{scope:number;space:string;patient?:number|null;edit:number;conversation:string|null;at:number}|null>(null);
  const chatConnectTimerRef = useRef<number | null>(null);
  const chatResponseTimerRef = useRef<number | null>(null);
  const liveStartedRef = useRef(false);
  const [chatConnecting, setChatConnecting] = useState(false);
  const clearChatTimers = () => {
    if (chatConnectTimerRef.current !== null) window.clearTimeout(chatConnectTimerRef.current);
    if (chatResponseTimerRef.current !== null) window.clearTimeout(chatResponseTimerRef.current);
    chatConnectTimerRef.current=null; chatResponseTimerRef.current=null;
  };
  const [chatHistory, setChatHistory] = useState<{id?:string;role:"user"|"assistant";text:string;source:"voice"|"text";at?:string;audio?:ChatNote}[]>([]);
  // Audio del mensaje hablado: se adjunta solo al mensaje con ese mismo texto y en esa conversación.
  const chatNoteRef=useRef<{conversation:string|null;text:string;blob:Blob;note:ChatNote}|null>(null);
  const chatNoteUrls=usePanelRef(() => new Set<string>());
  // Libera la grabación local cuando su mensaje ya no está o pasó a leerse del servidor.
  useEffect(()=>{
    const used=new Set(chatHistory.map(item=>item.audio?.src));
    for(const url of chatNoteUrls.current)if(!used.has(url)&&url!==chatNoteRef.current?.note.src){URL.revokeObjectURL(url);chatNoteUrls.current.delete(url);}
  },[chatHistory]);
  useEffect(()=>{const urls=chatNoteUrls.current;return ()=>{for(const url of urls)URL.revokeObjectURL(url);urls.clear();};},[]);
  // Lo que Niza preguntó justo antes de este mensaje: un «sí» escrito contesta a eso.
  const chatHistoryRef=useRef(chatHistory);chatHistoryRef.current=chatHistory;
  const chatAskedRef=useRef("");
  const chatSentAtRef=useRef(0);
  const chatHistoryElement = useRef<HTMLDivElement>(null);
  const chatFollowLatest = useRef(true);
  const chatDrafts = usePanelRef(() => new Map<string,string>());
  const [confirmDeleteChat,setConfirmDeleteChat]=useState(false);
  const archive = useNizaChatHistory(
    rows => { chatFollowLatest.current=true; setChatHistory(chatTurnMessages(rows)); },
    rows => {
      const el=chatHistoryElement.current, height=el?.scrollHeight ?? 0, top=el?.scrollTop ?? 0;
      chatFollowLatest.current=false;
      setChatHistory(previous=>[...chatTurnMessages(rows),...previous]);
      window.requestAnimationFrame(()=>{if(el)el.scrollTop=top+el.scrollHeight-height;});
    },
    rows => {
      const fresh=chatTurnMessages(rows);
      setChatHistory(previous=>{
        const first=fresh[0]?.id, index=first ? previous.findIndex(item=>item.id===first) : -1;
        return [...(index>0 ? previous.slice(0,index) : []),...fresh];
      });
    }
  );
  const chatSyncRef=useRef(archive.sync);
  chatSyncRef.current=archive.sync;
  useEffect(()=>{
    if(!chatOpen)return;
    const sync=()=>{if(document.visibilityState==="visible")void chatSyncRef.current(()=>chatOpenRef.current&&!chatBusyRef.current&&!queuedChatRef.current&&!chatNotePlaying());};
    const timer=window.setInterval(sync,60000);
    window.addEventListener("focus",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",sync);document.removeEventListener("visibilitychange",sync);};
  },[chatOpen]);
  const [chatViewport, setChatViewport] = useState<{height:number;top:number} | null>(null);
  useEffect(() => {
    if (!chatOpen) { chatFollowLatest.current = true; return; }
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => setChatViewport({height:viewport.height,top:viewport.offsetTop});
    sync();
    viewport.addEventListener("resize",sync);
    viewport.addEventListener("scroll",sync);
    return () => {
      viewport.removeEventListener("resize",sync);
      viewport.removeEventListener("scroll",sync);
    };
  },[chatOpen]);
  useEffect(() => {
    const history = chatHistoryElement.current;
    if (chatOpen && history && chatFollowLatest.current) history.scrollTop = history.scrollHeight;
  },[chatOpen,chatHistory,chatBusy,chatConnecting,chatViewport]);
  const requestChatResponseRef = useRef<(() => void) | null>(null);
  const chatReplyRef = useRef("");
  const chatSpeechRef = useRef("");
  const appendChat = (role:"user"|"assistant", text:string, source:"voice"|"text", delta=false, audio?:ChatNote) => {
    if (!text.trim() && !delta) return;
    setChatHistory(previous => {
      const last = previous[previous.length-1];
      if (delta && last?.role===role && last.source===source) return [...previous.slice(0,-1), {...last,text:source==="text" ? last.text+text : (last.text+text).slice(-12000)}];
      const next=[...previous,{role,text:source==="text" ? text : text.slice(0,12000),source,at:new Date().toISOString(),...(audio?{audio}:{})}];
      return source==="voice" ? next.slice(-60) : next;
    });
  };
  const setChatMode = (open:boolean) => {
    if (chatBusyRef.current || queuedChatRef.current) return;
    if (open) {
      if (["starting","connected","closing"].includes(voiceStatusRef.current) && !textTransportRef.current) { setError("Finaliza la conversación de voz antes de abrir el chat escrito."); return; }
      wake.pause();
      releaseMicHold();
      chatOpenRef.current = true; setChatOpen(true); setError(""); void archive.open();
    } else {
      if (textTransportRef.current) finishSession();
      setConfirmDeleteChat(false); archive.cancel(); chatOpenRef.current = false; setChatOpen(false); setError("");
    }
  };
  const interruptedEffects=usePanelRef(() => new InterruptedEffects());
  const announcements=usePanelRef(() => new BudgetAnnouncements());
  const dictationAnnouncements=usePanelRef(() => new DictationAnnouncements());
  const sendQueuedChat = () => {
    const text=queuedChatRef.current, channel=channelRef.current;
    if (!text || !chatOpenRef.current || !textTransportRef.current || chatBusyRef.current || !channel || channel.readyState!=="open" || !liveStartedRef.current || voiceStatusRef.current!=="connected" || !requestChatResponseRef.current) return;
    if (workingNow()) return;
    const next=nextChat.current;
    if(next){
      nextChat.current=null;
      if(next.scope!==handoffScope.current || next.space!==taskScopeRef.current ||
         next.patient!==screenRef.current?.patientId || next.edit!==navigationRevision() ||
         next.conversation!==archive.selectedId() || Date.now()-next.at>30000 || document.hidden){
        queuedChatRef.current=null; setChatConnecting(false);
        setError("Cambió el contexto o venció la espera. Revisa el mensaje antes de enviarlo.");
        return;
      }
    }
    // Claim before the first send: never replay a potentially executed clinical command.
    queuedChatRef.current=null; setChatConnecting(false);
    if (chatConnectTimerRef.current!==null) window.clearTimeout(chatConnectTimerRef.current);
    chatConnectTimerRef.current=null;
    try {
      // El mensaje tiene rol user, nunca developer: conserva la jerarquía de instrucciones.
      channel.send(JSON.stringify({type:"response.item.create",event_id:crypto.randomUUID(),item:{type:"message",role:"user",content:[{type:"input_text",text}]}}));
      chatBusyRef.current=true; setChatBusy(true);
      const shown=chatHistoryRef.current[chatHistoryRef.current.length-1];
      chatAskedRef.current=shown?.role==="assistant"?shown.text:"";
      chatReplyRef.current=""; chatSpeechRef.current="";
      chatFollowLatest.current=true;
      const spoken=chatNoteRef.current;
      if(spoken && (spoken.text!==text || spoken.conversation!==archive.selectedId()))chatNoteRef.current=null;
      appendChat("user",text,"text",false,chatNoteRef.current?.note); archive.noteMessage(text); setChatText(""); setError("");
      budgetTurnRef.current++;chatSentAtRef.current=Date.now();
      announcements.current.begin(budgetTurnRef.current,text);
      budgetTranscriptFinalRef.current=true;transcriptFreshRef.current=false;heldFinalRef.current=true;
      if(withdrawsReviewSave(text))reviewWithdrawalsRef.current++;
      utteranceRef.current=text.slice(-600);
      mobileDisplayRequestRef.current=explicitMobileDisplay(text);
      if(declinesClinicalWrite(text))clearMobileClinicalOffers();
      finalTranscriptSeqRef.current++;
      finalTranscriptItemRef.current=null;
      finalTranscriptOriginRef.current=null;
      monitorRef.current?.intent.heard(budgetTurnRef.current,"text",text);
      if (isMobilePhoneBrowser() && mobileDisplayRequestRef.current && showCurrentClinicalReview(text)) window.dispatchEvent(new Event("gd-niza-show-clinical-review"));
      if (!uiPausedRef.current || isStopUiOrder(text) || resumesWork(text)) {
        if (isStopUiOrder(text)) pauseUiControl("stop_chat");
        else resumeUiControl(text);
      }
      if(isBudgetDiscardRequest(text))discardOrderTurnRef.current=budgetTurnRef.current;
      routeCommunication(text,true);
      setAppointmentWhatsApp(null);
      resumeJournal.current.heard(text);
      if (agendaWriteIntent(text)) setTask({ kind: "agenda", at: Date.now() });
      awaitingAnswerRef.current=false; activityRef.current=true;
      lastActivityAtRef.current=Date.now(); userSaidAtRef.current=Date.now(); markWork();
      requestChatResponseRef.current();
      chatResponseTimerRef.current=window.setTimeout(()=>{if(chatBusyRef.current && !activeResponseIdsRef.current.size && !pendingCallsRef.current){setError("Niza no confirmó la recepción. No se reenviará automáticamente; revisa el estado antes de repetir.");completeChat(true);finishRef.current();}},25000);
    } catch {
      chatBusyRef.current=false;setChatBusy(false);
      setError("No se pudo confirmar el envío del mensaje. Revisa el resultado antes de volver a enviarlo.");
    }
  };
  const submitChat = (message = chatText) => {
    const text=message.trim();
    if(text && chatOpenRef.current && !queuedChatRef.current && !archive.loading && archive.selectedId() &&
       ordenDemostracion(text,browserDeveloperRef.current)){
      if(chatBusyRef.current)pauseUiControl("stop_chat");
      setChatText(""); setError(""); return;
    }
    if (text && (chatBusyRef.current||nextChat.current) && isStopUiOrder(text)) {
      const { stopped } = pauseUiControl("stop_chat");
      setChatText("");
      setUiStopNotice(stopped ? "Desplazamiento detenido. Las operaciones clínicas ya enviadas pueden seguir en curso." : "Control de pantalla pausado.");
      return;
    }
    // Un pedido explícito interrumpe la pantalla inmediatamente. La conversación escrita
    // acepta un solo turno a la vez. Nunca poner en espera un «sí» ni reenviar la orden anterior.
    if(text && text.length<=4000 && chatOpenRef.current && chatBusyRef.current && resumesWork(text) &&
       !queuedChatRef.current && !archive.loading && archive.selectedId() && voiceStatusRef.current==="connected"){
      pauseUiControl("stop_chat");
      if(!safeChatInterruption(text)){
        setUiStopNotice("Tarea pausada. Revisa el resultado pendiente antes de enviar la nueva orden. El texto sigue en la caja.");
        return;
      }
      nextChat.current={scope:handoffScope.current,space:taskScopeRef.current,conversation:archive.selectedId(),
        patient:screenRef.current?.patientId,edit:navigationRevision(),at:Date.now()};
      queuedChatRef.current=text;setChatConnecting(true);setError("");
      setUiStopNotice("Tarea pausada. Enviaré la nueva instrucción al recibir la respuesta pendiente.");
      chatConnectTimerRef.current=window.setTimeout(()=>{
        if(!nextChat.current)return;
        nextChat.current=null;queuedChatRef.current=null;setChatConnecting(false);
        setError("No llegó respuesta. Conservé el mensaje sin enviarlo.");
      },30000);
      return;
    }
    if (!text || !chatOpenRef.current || chatBusyRef.current || queuedChatRef.current || archive.loading || !archive.selectedId()) return;
    if (text.length>4000) { setError("El mensaje supera 4.000 caracteres. Quedó en la caja: acórtalo antes de enviarlo."); return; }
    if (voiceStatusRef.current==="closing") { setError("La sesión está cerrando. Tu texto se conserva."); return; }
    // La sesión escrita se cerró por una falla: se abre otra en la misma conversación, como al cerrar y volver a abrir el chat.
    if (textTransportRef.current && channelRef.current?.readyState==="closed") finishRef.current();
    if (!textTransportRef.current && ["starting","connected"].includes(voiceStatusRef.current)) { setError("Finaliza la conversación de voz antes de escribir."); return; }
    queuedChatRef.current=text;setChatConnecting(true);setError("");
    chatConnectTimerRef.current=window.setTimeout(()=>{if(queuedChatRef.current){queuedChatRef.current=null;setChatConnecting(false);setError("No se pudo conectar con Niza. Tu mensaje se conserva; vuelve a pulsar Enviar.");if(voiceStatusRef.current==="starting")finishRef.current();}},45000);
    if (voiceStatusRef.current==="connected") sendQueuedChat();
    else if (voiceStatusRef.current!=="starting") void startSession("button","text");
  };
  /** Mensaje hablado en el chat, ya transcrito. Lo que no se pueda enviar queda en la caja. */
  const receiveChatVoice = (text:string, send:boolean, audio:{blob:Blob;ms:number}|null) => {
    chatNoteRef.current=send && audio ? {conversation:archive.selectedId(),text,blob:audio.blob,note:{src:URL.createObjectURL(audio.blob),ms:audio.ms}} : null;
    if(chatNoteRef.current)chatNoteUrls.current.add(chatNoteRef.current.note.src);
    setChatText(text);setError("");lastActivityAtRef.current=Date.now();
    if (send && chatBusyRef.current && !isStopUiOrder(text) && !resumesWork(text) && !demoOrder(text)) setError("Niza sigue trabajando. Tu mensaje quedó en la caja: pulsa Enviar cuando termine.");
    else if (send || text.length>4000) submitChat(text);
  };
  /** El mensaje ya está en el historial. Si el audio no se puede guardar, el mensaje sigue su curso y se avisa bajo la nota. */
  const saveChatNote = async (turn:{conversationId:string;turnId:string;text:string}) => {
    const spoken=chatNoteRef.current;
    if (!spoken || spoken.text!==turn.text || spoken.conversation!==turn.conversationId) return;
    chatNoteRef.current=null;
    const url="/api/niza/chat/audio?"+new URLSearchParams({id:turn.conversationId,turn:turn.turnId,ms:String(Math.round(spoken.note.ms))});
    for (let attempt=0;attempt<2;attempt++) {
      try {
        const response=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":spoken.blob.type},body:spoken.blob,signal:AbortSignal.timeout(60000)});
        if (response.ok) return;
        if (response.status<500) break;
      } catch { /* se reintenta una vez */ }
    }
    setChatHistory(previous=>previous.map(item=>item.audio?.src===spoken.note.src ? {...item,audio:{...item.audio,unsaved:true}} : item));
  };
  const completeChat = (failed:boolean) => {
    if (!chatBusyRef.current) return;
    if(chatResponseTimerRef.current!==null)window.clearTimeout(chatResponseTimerRef.current);
    chatResponseTimerRef.current=null;
    const raw=chatReplyRef.current.trim() || chatSpeechRef.current.trim();
    const reply=dictationAnnouncements.current.correction(budgetTurnRef.current,raw) ?? raw;
    if(failed && nextChat.current){
      nextChat.current=null;queuedChatRef.current=null;setChatConnecting(false);
      if(chatConnectTimerRef.current!==null)window.clearTimeout(chatConnectTimerRef.current);
      chatConnectTimerRef.current=null;
      setError("La respuesta anterior se interrumpió. Revisa la nueva orden antes de enviarla.");
    }
    if(failed)monitorRef.current?.intent.stop("connection");
    else monitorRef.current?.intent.reply(reply,true);
    if (reply) appendChat("assistant",announcements.current.reply(budgetTurnRef.current,reply),"text");
    else if (failed) setError("Niza no pudo completar el mensaje. Revisa el estado de la tarea antes de reintentar.");
    else setError("La tarea terminó sin una respuesta escrita. Revisa su resultado en SpeakDent.");
    chatBusyRef.current=false;setChatBusy(false);
    chatReplyRef.current="";chatSpeechRef.current="";
    lastActivityAtRef.current=Date.now();
  };
  const streamRef = useRef<MediaStream | null>(null);
  // Pista del micrófono en la llamada: se reemplaza sin cortar al cambiar la ruta de audio (auto, audífonos).
  const micSenderRef = useRef<RTCRtpSender | null>(null);
  // Android con botones de volumen: micrófono sin eco + media dúplex (se silencia mientras Niza habla).
  const buttonVolumeRef = useRef(false);
  const halfDuplexRef = useRef<HalfDuplex | null>(null);
  // Mientras el profesional graba con el botón «Dictar» de la ficha, el micrófono de Niza se silencia (lib/live-evolution-mic.ts).
  const evolutionMicRef = useRef(false);
  const quietQuestions = useRef<QuietQuestions | null>(null);
  const quietRequested = useRef(false);
  const applyMicGate = () => {
    const open = !clinicalVoiceActive() && !quietQuestions.current?.speaking && !chatOpenRef.current && nizaMicOpen(evolutionMicRef.current, halfDuplexRef.current?.muted() ?? false);
    streamRef.current?.getAudioTracks().forEach(track => { track.enabled = open; });
  };
  // Cambia la pista del micrófono en la llamada sin cortarla cuando cambia la ruta de audio (auto, audífonos). Siempre toma el
  // micrófono predeterminado del equipo: no hay elección de micrófono ni cambio a «otro» (pedido de Luis, 15-dic-2026).
  // Los cambios se hacen de a uno (varios avisos de ruta pueden coincidir).
  const swapChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const swapMic = (): Promise<boolean> => {
    const run = swapChainRef.current.then(() => swapMicNow());
    swapChainRef.current = run.catch(() => undefined);
    return run;
  };
  const swapMicNow = async (): Promise<boolean> => {
    const sender = micSenderRef.current, old = streamRef.current;
    const canRecover = () => sessionOpenRef.current && voiceStatusRef.current !== "closing";
    if (!sender || !peerRef.current || !canRecover()) return false;
    releaseMicHold();
    const fresh = await acquireMicStream();
    if (micSenderRef.current !== sender || !canRecover()) { releaseMicStream(fresh); return false; }
    const track = fresh.getAudioTracks()[0];
    if (!track) { releaseMicStream(fresh); return false; }
    try { await sender.replaceTrack(track); } catch { releaseMicStream(fresh); return false; }
    // La conversación pudo cerrarse mientras se cambiaba la pista: entonces el micrófono nuevo se suelta.
    if (micSenderRef.current !== sender || !canRecover() || streamRef.current !== old) { releaseMicStream(fresh); return false; }
    streamRef.current = fresh;
    halfDuplexRef.current?.apply();
    applyMicGate();
    releaseMicStream(old);
    return true;
  };
  const swapMicRef = useRef(swapMic);
  swapMicRef.current = swapMic;
  useEffect(() => {
    const onEvolutionMic = (event: Event) => { evolutionMicRef.current = evolutionMicActive(event); applyMicGate(); };
    window.addEventListener(EVOLUTION_MIC_EVENT, onEvolutionMic);
    let waiting=false;
    const off=observeClinicalVoice(()=>{
      if(waiting&&!clinicalVoiceActive()&&voiceStatusRef.current==="connected")lastActivityAtRef.current=Date.now();
      waiting=clinicalVoiceActive();
      setClinicalWaiting(waiting);
      applyMicGate();
      if(clinicalVoiceActive()){
        cancelPendingAct();stopUiActions();rescue.stop();lastMotion.current=null;localStep.current=null;
      }
      remoteStreamRef.current?.getAudioTracks().forEach(track=>{track.enabled=!clinicalVoiceActive()&&!chatOpenRef.current;});
    });
    return () => {off();window.removeEventListener(EVOLUTION_MIC_EVENT, onEvolutionMic);};
    // applyMicGate solo lee refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [audioRouteReady,setAudioRouteReady]=useState(false);
  const expectedVoiceAt=useRef(0);
  const outputEvidence=useRef({responseAt:0,haloAt:0});
  const [audioNotice, setAudioNotice] = useState<AudioNotice>(null);
  const androidGuard = useRef<ReturnType<typeof androidAudioGuard> | null>(null);
  const audioRouteRef = useRef<AudioRouteWatch | null>(null);
  // Audio remoto de Niza: se guarda aparte porque el <audio> cambia de lugar al pasar de la pantalla del micrófono a la app (p. ej. al abrir un borrador).
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const voiceHaloRef = useRef<NizaVoiceHalo | null>(null);
  const haloElementRef = useRef<HTMLCanvasElement | null>(null);
  const haloSpeakingRef = useRef(false);
  const [haloSpeaking, setHaloSpeaking] = useState(false);
  const paintVoiceHalo = (level: number, speaking: boolean) => {
    if(speaking)outputEvidence.current.haloAt=Date.now();
    halfDuplexRef.current?.update(voiceStatusRef.current === "connected" && speaking);
    const active = voiceStatusRef.current === "connected" && speaking;
    // Mientras se oye la voz de Niza no corre el silencio: el texto llega antes que el audio y una respuesta larga
    // (leer la agenda, varias citas) seguía sonando cuando el reloj ya contaba.
    if (active) { const now = Date.now(); lastActivityAtRef.current = now; nizaAudioAtRef.current = now; }
    if (haloSpeakingRef.current !== active) {
      haloSpeakingRef.current = active;
      setHaloSpeaking(active);
    }
    const halo = haloElementRef.current;
    if (!halo) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const visible = voiceStatusRef.current === "connected";
    try { drawNizaHalo(halo, !visible ? 0 : reduced ? (active ? 0.55 : 0) : level, performance.now(), reduced); } catch { /* optional visual effect */ }
  };
  // «Muéstrame» / «vuelve al micrófono»: ver lib/live-view.ts. viewing = Niza está mostrando algo;
  // returnToMic = al terminar la conversación se vuelve a la pantalla del micrófono; launcherRef/launcherUsedRef = estado de esa pantalla.
  const viewingRef = useRef(false);
  const returnToMicRef = useRef(false);
  // Tarea en curso: se conserva para retomar tras cerrar la voz por silencio (lib/live-task.ts).
  const taskRef = useRef<LiveTask | null>(null);
  const taskPatient = useRef<number | undefined>(undefined);
  const restoredTask = useRef(false);
  const taskHint = () => {
    const task = taskRef.current;
    if (!taskIsActive(task)) return "";
    if (taskPatient.current !== undefined && taskPatient.current !== screenRef.current?.patientId)
      return "La ficha cambió. No retomes la operación anterior en esta ficha. Pide identificar al paciente.";
    if (restoredTask.current) return "Se recargó la aplicación. Antes de retomar, pide identificar al paciente y comprueba la ficha. No ejecutes acciones automáticamente. " + resumeInstruction(task);
    return resumeInstruction(taskRef.current);
  };
  const resumeJournal = usePanelRef(() => new LiveResumeJournal());
  useEffect(() => { resumeJournal.current.bindPatient(screen?.patientId); }, [screen?.patientId]);
  const guardCloseRef = useRef<Promise<unknown>>(Promise.resolve());
  const personalCreditRef = useRef(false);
  const personalCloseRequestedRef = useRef(false);
  const callResumePendingRef = useRef(false);
  const callResumeConfirmationPendingRef = useRef(false);
  const [resumePromptVisible, showResumePrompt] = useState(false);
  const callResumeReplyRef = usePanelRef(() => new CallResumeReply());
  const callResumeSettleRef = useRef<number | null>(null);
  const setCallResumePending = (pending:boolean) => {
    callResumeReplyRef.current.reset();
    if (callResumeSettleRef.current !== null) window.clearTimeout(callResumeSettleRef.current);
    callResumeSettleRef.current = null;
    callResumeConfirmationPendingRef.current = pending;
    showResumePrompt(pending);
  };
  const resumeOfferedRef = useRef(false);
  const resumeContextSentRef = useRef(false);
  const sendResumeContext = () => {
    const channel = channelRef.current;
    if (!channel || channel.readyState !== "open" || resumeContextSentRef.current) return;
    const context = [taskHint(), resumeJournal.current.instruction()].filter(Boolean).join(" ");
    if (!context) return;
    resumeContextSentRef.current = true;
    try { for (const event of liveResumeEvents(context, crypto.randomUUID())) channel.send(JSON.stringify(event)); }
    catch { setError("No se pudo compartir todo el contexto anterior. Verifica la tarea antes de continuar."); }
  };
  // Con qué se levantó la última pausa: las llamadas que quedaron en cola se juzgan con esa misma respuesta.
  const callResumeAnswerRef = useRef<"resume" | "order" | null>(null);
  const acceptCallResume = (order = false) => {
    const channel=channelRef.current;
    if (!callResumeConfirmationPendingRef.current || voiceStatusRef.current!=="connected" || !channel || channel.readyState!=="open") return;
    setCallResumePending(false);
    callResumeAnswerRef.current=order?"order":"resume";
    resumeOfferedRef.current=false;
    awaitingAnswerRef.current=false;
    askedByVoiceRef.current=false;
    lastActivityAtRef.current=Date.now();
    setMobileProgress(null);
    setError("");
    // Con una orden nueva no se entrega la tarea anterior: Niza podría seguir con ella en vez de hacer lo pedido.
    if(!order)sendResumeContext();
  };
  /** Aplica la respuesta a «¿Retomamos?». Una orden nueva se resuelve en su propia llamada. Devuelve true si terminó la conversación. */
  const answerCallResume = (): boolean => {
    if (!callResumeConfirmationPendingRef.current || voiceStatusRef.current !== "connected") return false;
    const decision = callResumeReplyRef.current.decision();
    if (decision === "resume") acceptCallResume();
    if (decision !== "close") return false;
    setCallResumePending(false);
    resumeJournal.current.clear();
    finishRef.current();
    return true;
  };
  const callResumeGreetingRef = useRef("");
  const callResumeReadyRef = useRef(false);
  const callResumeCheckRef = useRef<() => void>(() => undefined);
  // Programa el corte de la conversación si el audio sigue tomado por una llamada (lo arma el efecto de llamadas del teléfono).
  const scheduleCallDropRef = useRef<() => void>(() => undefined);
  const startSessionRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    taskPatient.current = undefined;
    taskRef.current = taskScope ? readLiveTask(undefined, taskScope) : null;
    restoredTask.current = taskIsActive(taskRef.current);
  }, [taskScope]);
  const setTask = (task: LiveTask | null) => {
    restoredTask.current = false;
    taskPatient.current = task ? screenRef.current?.patientId : undefined;
    taskRef.current = task;
    if (taskScope) writeLiveTask(task, undefined, taskScope);
  };
  const launcherRef = useRef(false);
  const launcherUsedRef = useRef(false);
  const sessionIdRef = useRef("");
  const greetingRef = useRef("");
  const onGreetingPlayback=useRef<(()=>void)|null>(null);
  const activityRef = useRef(false);
  const pendingCallsRef = useRef(0);
  const responseBusyRef = useRef(false);
  const activeResponseIdsRef = usePanelRef(() => new Set<string>());
  const awaitingToolReplyRef = useRef(false);
  // Reloj de silencio (lib/live-idle.ts, silenceVerdict): lo lleva el panel para no cortar mientras Niza trabaja.
  const delegatingRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const connectedAtRef = useRef(0);
  const lastActivityAtRef = useRef<number | null>(null);
  const lastWorkAtRef = useRef<number | null>(null);
  // Niza preguntó algo (¿confirmas?, ¿a qué hora?) y espera la respuesta: el silencio tolerado sube a 45 s.
  const awaitingAnswerRef = useRef(false);
  /** Lo último que se oyó de Niza (por trozos) termina en una pregunta. */
  const askedByVoiceRef = useRef(false);
  // Diagnóstico del corte por silencio: últimos eventos técnicos (sin contenido) y cuándo habló cada uno.
  const silenceTraceRef = usePanelRef(() => new SilenceTrace());
  const userVoiceAtRef = useRef<number | null>(null);
  // Última vez que el profesional dijo palabras (transcripción con texto; el ruido no cuenta).
  const userSaidAtRef = useRef<number | null>(null);
  const nizaAudioAtRef = useRef(0);
  const lastToolFinishedRef = useRef<number | null>(null);
  const startupRejectedRef = useRef(false);
  const [reportMissing, setReportMissing] = useState(false);
  const [idleNotice, setIdleNotice] = useState("");
  useEffect(()=>watchTasks(setIdleNotice),[]);
  const efficiencyRef=usePanelRef(emptyEfficiency);
  const efficiencyTickRef=useRef(0);
  const heartbeatAtRef=useRef(0);
  const heartbeatBusyRef=useRef(false);
  const usageRef = useRef<LiveUsageSeconds | null>(null);
  const lastReportedRef = useRef("");
  const finalizedRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  // Colgar por voz (lib/live-hangup.ts): «chao», «terminar», «cuelga», «hasta acá nomás» hacen lo mismo que el botón.
  const hangUpRef = usePanelRef(() => new HangUpListener());
  const hangUpTimerRef = useRef<number | null>(null);
  const hangUpSettleTimerRef = useRef<number | null>(null);
  const hangUpRequestedRef = useRef(false);
  // Lo que Niza va diciendo (su transcripción) y cuándo habló por última vez: si solo se despide, se corta al terminar de hablar.
  const nizaSaidRef = useRef("");
  const nizaVoiceAtRef = useRef(0);
  const nizaSaidAtRef = useRef(0);
  const nizaFarewellTimerRef = useRef<number | null>(null);

  const refreshSummary = useCallback(async (quiet = false) => {
    setLoadingSummary(true);
    try {
      const response = await fetch("/api/live/usage", { cache: "no-store", credentials: "same-origin" });
      const data = await response.json() as CostSummary & { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer el gasto.");
      setSummary(data);
    } catch (cause) {
      if (!quiet) setError(cause instanceof Error ? cause.message : "No se pudo leer el gasto.");
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  const persistUsage = useCallback(async (sessionId: string, value: LiveUsageSeconds, final: boolean, incomplete = false, reason = "") => {
    const response = await fetch("/api/live/usage", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, usage: value, final, incomplete, reason }),
    });
    if (!response.ok) throw new Error("No se pudo registrar el consumo de la sesión.");
  }, []);

  const pilotRef=useRef<ReturnType<typeof startSideband>>(undefined);
  const releaseMedia = useCallback(() => {
    pilotRef.current?.close();
    pilotRef.current=undefined;
    lastMotion.current=null;
    localStep.current=null;
    onGreetingPlayback.current=null;
    rescue.endCall();
    monitorRef.current?.stop("closed");
    pendingLibraryStart.current=null;
    recording.current?.hangUp();
    localOffer.current?.cancel();
    accessRef.current?.stop();
    accessRef.current=null;
    quietQuestions.current?.stop();
    quietQuestions.current = null;
    if (startupTimerRef.current !== null) window.clearTimeout(startupTimerRef.current);
    startupTimerRef.current = null;
    setManualReview(null);
    setVoiceFragment(null);
    const closingId=sessionIdRef.current;
    sessionIdRef.current="";
    const waitForServer=Boolean(closingId&&personalCreditRef.current&&!personalCloseRequestedRef.current);
    if(closingId&&!personalCloseRequestedRef.current)guardCloseRef.current = requestLiveClose(closingId,efficiencyRef.current).catch(()=>undefined);
    personalCloseRequestedRef.current=false;
    personalCreditRef.current=false;
    clinicalContext.current.reset();
    orchestratorRef.current.endSession();
    setMobileProgress(null);
    cancelPendingAct();
    stopUiActions();
    if (creditTimerRef.current !== null) window.clearInterval(creditTimerRef.current);
    creditTimerRef.current = null;
    if (silenceTimerRef.current !== null) window.clearInterval(silenceTimerRef.current);
    silenceTimerRef.current = null;
    delegatingRef.current = false;
    responseBusyRef.current = false;
    activeResponseIdsRef.current.clear();
    awaitingToolReplyRef.current = false;
    reasoningRef.current = null;
    enginesRef.current = null;
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    if (hangUpTimerRef.current !== null) window.clearTimeout(hangUpTimerRef.current);
    hangUpTimerRef.current = null;
    if (hangUpSettleTimerRef.current !== null) window.clearTimeout(hangUpSettleTimerRef.current);
    hangUpSettleTimerRef.current = null;
    hangUpRequestedRef.current = false;
    hangUpRef.current.reset();
    if (nizaFarewellTimerRef.current !== null) window.clearTimeout(nizaFarewellTimerRef.current);
    nizaFarewellTimerRef.current = null;
    nizaSaidRef.current = "";
    appointmentCommunicationRef.current=null; detachedCommunicationTurn.current=null; appointmentEmailSession.current.pending=undefined; appointmentEmailSession.current.reviews.clear(); setAppointmentWhatsApp(null);
    nextChat.current=null;
    clearChatTimers(); liveStartedRef.current=false; queuedChatRef.current=null; setChatConnecting(false);
    chatBusyRef.current=false; setChatBusy(false); chatReplyRef.current=""; chatSpeechRef.current=""; // Conserva el chat y el borrador.
    textTransportRef.current=false;
    requestChatResponseRef.current=null;
    const closingChannel=channelRef.current, closingPeer=peerRef.current;
    if(waitForServer)void guardCloseRef.current.finally(()=>{closingChannel?.close();closingPeer?.close();});
    else { closingChannel?.close(); closingPeer?.close(); }
    channelRef.current = null;
    peerRef.current = null;
    priceAudio.current?.cancel();priceAudio.current=null;
    recoveryClose.current?.();recoveryClose.current=null;
    recording.current?.stop();recording.current=null;
    releaseVoiceLock.current?.();releaseVoiceLock.current=undefined;
    releaseMicStream(streamRef.current);
    // Al terminar la conversación el micrófono se apaga de inmediato (no queda 2 min «en reserva»): con la captura viva el
    // teléfono sigue en modo llamada y la música o la radio no reanudan (reporte de Luis y Alejandro, 13-dic-2026).
    releaseMicHold();
    setCallAudioSession(false);
    streamRef.current = null;
    micSenderRef.current = null;
    halfDuplexRef.current?.stop();
    halfDuplexRef.current = null;
    viewingRef.current = false;
    voiceHaloRef.current?.close();
    voiceHaloRef.current = null;
    haloSpeakingRef.current = false;
    setHaloSpeaking(false);
    remoteStreamRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    bindVoiceOutput(audioRef.current, null);
  }, []);

  useEffect(() => { if (!floating) void refreshSummary(); }, [floating, refreshSummary]);
  const [credit, setCredit] = useState<LiveCredit | null>(null);
  useEffect(() => { if (summary?.credit) setCredit(summary.credit); }, [summary]);
  // Cronómetro del crédito: corta a Niza al agotarse los minutos y avisa a los 5 y a 1 minuto del corte.
  const [elapsed, setElapsed] = useState(0);
  const [creditNotice, setCreditNotice] = useState("");
  const creditTimerRef = useRef<number | null>(null);
  const finishRef = useRef<() => void>(() => undefined);
  const stopCreditTimer = useCallback(() => {
    if (creditTimerRef.current !== null) window.clearInterval(creditTimerRef.current);
    creditTimerRef.current = null;
  }, []);
  const startCreditTimer = (base: LiveCredit) => {
    stopCreditTimer();
    const startedAt = Date.now();
    const warned = new Set<number>();
    setElapsed(0);
    setCreditNotice("");
    creditTimerRef.current = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(seconds);
      const left = base.remainingSeconds - seconds;
      if (left <= 0) {
        stopCreditTimer();
        setCreditNotice("");
        setIdleNotice(liveCreditExhaustedMessage(base.limitMinutes, base.period));
        finishRef.current();
        return;
      }
      for (const mark of LIVE_CREDIT_WARNINGS) {
        if (left <= mark && !warned.has(mark) && base.remainingSeconds > mark) {
          warned.add(mark);
          setCreditNotice("Quedan " + formatLiveMinutes(left) + " de Niza " + (base.period === "saldo" ? "de saldo personal" : base.period === "conversacion" ? "en esta conversación" : base.period === "dia" ? "por hoy" : "este mes") + "; se cortará sola al llegar al límite.");
        }
      }
    }, 1000);
  };
  useEffect(() => stopCreditTimer, [stopCreditTimer]);
  // Corta la conversación sin avisos cuando el audio se perdió (llamada telefónica o micrófono que no se pudo recuperar):
  // suelta el micrófono, deja a Niza en reposo y registra el consumo. En el teléfono, al volver el audio se reconecta sola.
  const dropSession = useCallback(() => {
    if (textTransportRef.current || voiceStatusRef.current === "closing" || !(sessionIdRef.current || ["starting", "connected"].includes(voiceStatusRef.current))) return;
    monitorRef.current?.stop("audio");
    const id = sessionIdRef.current, latest = usageRef.current;
    if (id && latest && !finalizedRef.current) void persistUsage(id, latest, false, true, "connection_lost").catch(() => undefined);
    if (isMobilePhoneBrowser()) { markCallAudioInterrupted(); callResumePendingRef.current = true; }
    releaseMedia();
    voiceStatusRef.current = "unconfirmed";
    setVoiceStatus("unconfirmed");
  }, [persistUsage, releaseMedia]);
  useEffect(()=>{
    const onPageHide=()=>{
      monitorRef.current?.stop("exit");
      if (textTransportRef.current) { releaseMedia(); voiceStatusRef.current="closed"; setVoiceStatus("closed"); return; }
      if(sessionIdRef.current||voiceStatusRef.current==="starting"){
        if (isMobilePhoneBrowser()) {
          markCallInterruptionHidden();
          const audioSession = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession;
          const tracks = streamRef.current?.getAudioTracks() ?? [];
          if (audioSession?.state === "interrupted" || tracks.some(track => track.muted || track.readyState === "ended") || ["disconnected","failed"].includes(peerRef.current?.connectionState ?? "")) markCallAudioInterrupted();
        }
        const id=sessionIdRef.current,latest=usageRef.current;
        if(id&&latest&&!finalizedRef.current)void fetch("/api/live/usage",{method:"POST",credentials:"same-origin",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({sessionId:id,usage:latest,final:false,incomplete:true,reason:"connection_lost"})}).catch(()=>undefined);
        if (isMobilePhoneBrowser()) { markCallAudioInterrupted(); callResumePendingRef.current = true; }
        releaseMedia();voiceStatusRef.current="unconfirmed";setVoiceStatus("unconfirmed");
      }
    };
    window.addEventListener("pagehide",onPageHide);
    return ()=>window.removeEventListener("pagehide",onPageHide);
  },[releaseMedia]);


  useEffect(() => () => {
    const sessionId = sessionIdRef.current;
    const latest = usageRef.current;
    const channel = channelRef.current;
    if (channel?.readyState === "open") {
      try { channel.send(JSON.stringify({ type: "session.close", event_id: "speakdent_close_on_leave" })); } catch { /* transport is already closing */ }
    }
    if (sessionId && latest && !finalizedRef.current) {
      void fetch("/api/live/usage", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, usage: latest, final: false, incomplete: true, reason: "connection_lost" }),
      }).catch(() => undefined);
    }
    releaseMedia();
  }, [releaseMedia]);

  const finishSession = () => {
    rescue.endCall();
    if (textTransportRef.current) { releaseMedia(); voiceStatusRef.current="closed"; setVoiceStatus("closed"); return; }
    if (voiceStatusRef.current === "closing") return;
    clearCallInterruptionMarker();
    callResumePendingRef.current = false;
    setCallResumePending(false);
    callResumeReadyRef.current = false;
    voiceStatusRef.current = "closing";
    quietQuestions.current?.stop();
    if (hangUpTimerRef.current !== null) window.clearTimeout(hangUpTimerRef.current);
    hangUpTimerRef.current = null;
    if (hangUpSettleTimerRef.current !== null) window.clearTimeout(hangUpSettleTimerRef.current);
    hangUpSettleTimerRef.current = null;
    hangUpRequestedRef.current = false;
    hangUpRef.current.reset();
    if (nizaFarewellTimerRef.current !== null) window.clearTimeout(nizaFarewellTimerRef.current);
    nizaFarewellTimerRef.current = null;
    nizaSaidRef.current = "";
    if (silenceTimerRef.current !== null) window.clearInterval(silenceTimerRef.current);
    silenceTimerRef.current = null;
    clinicalContext.current.reset();
    orchestratorRef.current.endSession();
    setMobileProgress(null);
    cancelPendingAct();
    stopUiActions();
    stopCreditTimer();
    const channel = channelRef.current;
    const sessionId = sessionIdRef.current;
    if (!channel || channel.readyState !== "open" || !sessionId) {
      releaseMedia();
      setVoiceStatus("unconfirmed");
      return;
    }
    setVoiceStatus("closing");
    if (!document.hidden && streamRef.current) claps.returnAfterVoice(streamRef.current);
    if (personalCreditRef.current) {
      // Let the server obtain the provider's final event before closing WebRTC locally.
      personalCloseRequestedRef.current=true;
      micSenderRef.current=null;
      halfDuplexRef.current?.stop(); halfDuplexRef.current=null;
      releaseMicStream(streamRef.current); releaseMicHold(); streamRef.current=null;
      setCallAudioSession(false);
      const closing=requestLiveClose(sessionId,efficiencyRef.current);
      guardCloseRef.current=closing.catch(()=>undefined);
      let confirmed=false;
      void closing.then(async response=>{
        confirmed=await confirmedLiveClose(response);
        if(confirmed)return;
        const released=response.status===409 && await response.json().then(
          (data: unknown)=>typeof data==="object" && data!==null && "reservationReleased" in data && data.reservationReleased===true,()=>false);
        if(sessionIdRef.current===sessionId)setError(released
          ? "Reserva liberada. El consumo es estimado mientras se verifica el cierre."
          : "El servidor aún debe verificar el cierre. Revisa el saldo actualizado.");
      }).catch(()=>{
        if(sessionIdRef.current===sessionId)setError("Sin conexión para verificar el cierre. El servidor revisará la sesión.");
      }).finally(()=>{
        if(sessionIdRef.current!==sessionId)return;
        sessionIdRef.current="";
        releaseMedia();
        setVoiceStatus(confirmed?"closed":"unconfirmed");
        void refreshSummary();
      });
      return;
    }
    try {
      channel.send(JSON.stringify({ type: "session.close", event_id: "speakdent_close" }));
      // Stop capture immediately; keep the data channel alive to confirm final usage.
      micSenderRef.current = null;
      halfDuplexRef.current?.stop();
      halfDuplexRef.current = null;
      releaseMicStream(streamRef.current);
      releaseMicHold();
      streamRef.current = null;
      setCallAudioSession(false);
    } catch {
      setVoiceStatus("unconfirmed");
      releaseMedia();
      return;
    }
    closeTimerRef.current = window.setTimeout(() => {
      const latest = usageRef.current;
      if (latest && sessionIdRef.current && !finalizedRef.current) {
        void persistUsage(sessionIdRef.current, latest, false, true, "connection_lost").catch(() => undefined);
      }
      releaseMedia();
      setVoiceStatus("unconfirmed");
    }, 7000);
  };

  finishRef.current = finishSession;

  // El profesional se despidió o pidió cortar: igual que tocar el botón. Si Niza está guardando algo, primero termina eso
  // (hasta 20 s), para no perder un guardado a medias.
  // waitForReply = la despedida confirma algo («sí, chao»): se espera esa respuesta (hasta 5 s). Si no, corta ya.
  const hangUpByVoice = (waitForReply = false) => {
    if (voiceStatusRef.current !== "connected" || !sessionIdRef.current || hangUpRequestedRef.current) return;
    hangUpRequestedRef.current = true;
    if (hangUpSettleTimerRef.current !== null) window.clearTimeout(hangUpSettleTimerRef.current);
    hangUpSettleTimerRef.current = null;
    hangUpRef.current.reset();
    const startedAt = Date.now();
    const attempt = () => {
      hangUpTimerRef.current = null;
      if (voiceStatusRef.current !== "connected" || !sessionIdRef.current || !hangUpRequestedRef.current) return;
      // Solo un guardado o una función ejecutándose ahora alargan la espera (hasta 20 s). Lo demás —respuesta o delegación
      // en curso («sí, chao» confirma y luego corta), Niza terminando su «Chao»— espera como máximo 5 s.
      const savingNow = saving.current || liveDictationBridge.isSaving(screenRef.current?.patientId) || pendingCallsRef.current > 0;
      const nizaTalking = Date.now() - nizaVoiceAtRef.current < HANGUP_AFTER_VOICE_MS;
      if (hangUpShouldWait(Date.now() - startedAt, waitForReply && (workingNow() || nizaTalking), savingNow)) {
        hangUpTimerRef.current = window.setTimeout(attempt, 150);
        return;
      }
      finishRef.current();
    };
    attempt();
  };
  const hangUpByVoiceRef = useRef(hangUpByVoice);
  hangUpByVoiceRef.current = hangUpByVoice;
  // «Vuelve al micrófono» / «vuelve a manos libres» mientras se muestra la app: la app lo hace ella misma, sin depender de que
  // el modelo llame show_microphone (Luis, 16-dic-2026). Con un borrador o una revisión de evolución abierta no se mueve nada:
  // ahí sigue valiendo la respuesta de Niza (pregunta qué hacer con lo pendiente).
  const returnToMicByVoice = () => {
    if (!floating || !launcherUsedRef.current || launcherRef.current || draftRef.current) return;
    if (liveDictationBridge.isReviewOpen() || saving.current || liveDictationBridge.isSaving(screenRef.current?.patientId)) return;
    mobileDisplayRequestRef.current=false;
    viewingRef.current = false; returnToMicRef.current = false;
    setLauncher(true);
    void tidyPopups();
  };
  const returnToMicByVoiceRef = useRef(returnToMicByVoice);
  returnToMicByVoiceRef.current = returnToMicByVoice;
  // «Muéstrame lo que estás viendo / la pantalla» con la pantalla del micrófono a la vista: la app la retira ella misma y deja
  // centrado lo abierto (lib/live-show-phrase.ts). Lo que nombra otra cosa («muéstrame la radiografía») lo sigue abriendo Niza.
  const showScreenByVoice = async () => {
    if (isMobilePhoneBrowser() && !mobileDisplayRequestRef.current) return;
    if (!floating || !launcherRef.current || draftRef.current || voiceStatusRef.current !== "connected") return;
    viewingRef.current = true; returnToMicRef.current = true;
    setLauncher(false);
    await settle();
    const current = screenRef.current;
    // Solo si lo abierto no se ve: si ya se ve parte de la pestaña, la vista se queda donde está (puede ser el punto comentado).
    if (current?.patientId && !activePanelVisible()) await bringPointIntoView({ kind: "patient", patientId: current.patientId, tab: current.tab ?? "" }).catch(() => null);
  };
  const showScreenByVoiceRef = useRef(showScreenByVoice);
  showScreenByVoiceRef.current = showScreenByVoice;
  /** Transcripción de la voz del profesional: decide al terminar la frase (sin trozos nuevos por un momento). */
  const listenForHangUp = (message: Record<string, unknown>) => {
    if (voiceStatusRef.current !== "connected") return;
    // Voz de Niza: si lo que dijo es solo una despedida («Chao, Luis»), se corta apenas termina de hablar,
    // aunque la transcripción del profesional no haya llegado o no calce (antes esperaba los 15 s de silencio).
    if (message.type === "session.output_audio.delta" || message.type === "session.output_transcript.delta") {
      const now = Date.now();
      // El turno de Niza se separa con su propio reloj de transcripción: el audio puede llegar antes que el texto.
      if (message.type === "session.output_transcript.delta" && typeof message.delta === "string") {
        if (now - nizaSaidAtRef.current > HANGUP_GAP_MS) nizaSaidRef.current = "";
        nizaSaidRef.current += message.delta;
        if (callResumeConfirmationPendingRef.current) callResumeReplyRef.current.niza(message.delta);
        nizaSaidAtRef.current = now;
      }
      nizaVoiceAtRef.current = now;
      if (nizaFarewellTimerRef.current !== null) window.clearTimeout(nizaFarewellTimerRef.current);
      nizaFarewellTimerRef.current = window.setTimeout(() => {
        nizaFarewellTimerRef.current = null;
        if (isNizaFarewell(nizaSaidRef.current)) hangUpByVoiceRef.current();
      }, HANGUP_AFTER_VOICE_MS + 50);
      return;
    }
    // El profesional vuelve a hablar: lo anterior de Niza ya no es la última palabra y su despedida no corta.
    if (message.type === "input_audio_buffer.speech_started" || message.type === "session.input_transcript.delta" || message.type === "session.input_transcript.done") {
      nizaSaidRef.current = "";
      if (nizaFarewellTimerRef.current !== null) window.clearTimeout(nizaFarewellTimerRef.current);
      nizaFarewellTimerRef.current = null;
    }
    if (callResumeConfirmationPendingRef.current && (message.type === "session.input_transcript.done" || message.type === "session.input_transcript.completed")) {
      callResumeReplyRef.current.final(typeof message.transcript === "string" ? message.transcript : typeof message.text === "string" ? message.text : "");
      if (answerCallResume()) return;
    } else if (callResumeConfirmationPendingRef.current && message.type === "session.input_transcript.delta" && typeof message.delta === "string") {
      callResumeReplyRef.current.partial(message.delta);
      if (callResumeSettleRef.current !== null) window.clearTimeout(callResumeSettleRef.current);
      callResumeSettleRef.current = window.setTimeout(() => { callResumeSettleRef.current = null; answerCallResume(); }, CALL_RESUME_SETTLE_MS + 20);
    }
    if (hangUpRequestedRef.current) return;
    if (message.type === "session.input_transcript.delta" && typeof message.delta === "string") {
      hangUpRef.current.push(message.delta, Date.now(), typeof message.start_ms === "number" ? message.start_ms : undefined, typeof message.end_ms === "number" ? message.end_ms : undefined);
      if (hangUpSettleTimerRef.current !== null) window.clearTimeout(hangUpSettleTimerRef.current);
      hangUpSettleTimerRef.current = window.setTimeout(() => {
        hangUpSettleTimerRef.current = null;
        const phrase = hangUpRef.current.settled(Date.now());
        if (phrase && endsWithHangUp(phrase)) hangUpByVoiceRef.current(farewellWaitsForReply(phrase));
        else if (phrase && endsWithReturnToMic(phrase)) returnToMicByVoiceRef.current();
        else if (phrase) { mobileDisplayRequestRef.current=explicitMobileDisplay(phrase); if (endsWithShowScreen(phrase)) void showScreenByVoiceRef.current(); if (isMobilePhoneBrowser() && mobileDisplayRequestRef.current && showCurrentClinicalReview(phrase)) window.dispatchEvent(new Event("gd-niza-show-clinical-review")); }
      }, HANGUP_SETTLE_MS + 50);
      return;
    }
    // Si OpenAI entrega la frase completa, se decide de inmediato.
    if (message.type === "session.input_transcript.done") {
      const text = typeof message.transcript === "string" ? message.transcript : typeof message.text === "string" ? message.text : "";
      if (!text.trim()) return; // Keep the delta fallback when the final event contains no text.
      if (hangUpSettleTimerRef.current !== null) window.clearTimeout(hangUpSettleTimerRef.current);
      hangUpSettleTimerRef.current = null;
      hangUpRef.current.reset();
      if (endsWithHangUp(text)) hangUpByVoiceRef.current(farewellWaitsForReply(text));
      else if (endsWithReturnToMic(text)) returnToMicByVoiceRef.current();
      else { mobileDisplayRequestRef.current=explicitMobileDisplay(text); if (endsWithShowScreen(text)) void showScreenByVoiceRef.current(); if (isMobilePhoneBrowser() && mobileDisplayRequestRef.current && showCurrentClinicalReview(text)) window.dispatchEvent(new Event("gd-niza-show-clinical-review")); }
    }
  };

  // Trabajo en curso: una función de SpeakDent, una respuesta del modelo o una delegación que aún no responde.
  const workingNow = () => liveDictationBridge.isSaving(screenRef.current?.patientId) || isLiveWorking({ pendingCalls: pendingCallsRef.current, responseBusy: responseBusyRef.current, delegating: delegatingRef.current });
  const markWork = () => { lastWorkAtRef.current = Date.now(); callResumeCheckRef.current(); };

  // Queda en «Fallos recientes de Niza» (Configuración) qué estaba pasando cuando cortó por silencio, sin datos de pacientes.
  const recordSilenceCut = (reason: string, now: number) => {
    try { recordLiveFailure({ tool: "corte_silencio", screen: describeScreen(screenRef.current), message: silenceSummary({ now, reason, userVoiceAt: userVoiceAtRef.current, nizaVoiceAt: Math.max(nizaVoiceAtRef.current, nizaAudioAtRef.current) || null, lastWorkAt: lastWorkAtRef.current, pendingCalls: pendingCallsRef.current, responseBusy: responseBusyRef.current, asked: awaitingAnswerRef.current || askedByVoiceRef.current, task: taskIsActive(taskRef.current, now), entries: silenceTraceRef.current.recent() }), names: screenRef.current?.patient ? [screenRef.current.patient] : [], technical: true }); } catch { /* el diagnóstico nunca impide cerrar */ }
  };
  // Una vez por segundo: mientras Niza trabaja el silencio no corre; al terminar una herramienta se protege el turno de seguimiento.
  const startSilenceClock = () => {
    if (silenceTimerRef.current !== null) window.clearInterval(silenceTimerRef.current);
    connectedAtRef.current = Date.now();
    efficiencyTickRef.current=connectedAtRef.current;
    heartbeatAtRef.current=0;
    silenceTimerRef.current = window.setInterval(() => {
      if (voiceStatusRef.current !== "connected") return;
      if (queuedChatRef.current) sendQueuedChat();
      const now = Date.now();
      const working = workingNow();
      const speaking=lastActivityAtRef.current!==null && now-lastActivityAtRef.current<1500;
      efficiencyRef.current=countEfficiency(efficiencyRef.current,now-efficiencyTickRef.current,speaking,working);
      efficiencyTickRef.current=now;
      const id=sessionIdRef.current;
      if(id && !heartbeatBusyRef.current && now-heartbeatAtRef.current>=LIVE_HEARTBEAT_MS){
        heartbeatAtRef.current=now;
        heartbeatBusyRef.current=true;
        void fetch("/api/live/guard",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"heartbeat",sessionId:id,metrics:efficiencyRef.current}),signal:AbortSignal.timeout(5000)})
          .then(r=>{if(r.status===409 && sessionIdRef.current===id){monitorRef.current?.stop("expired");setIdleNotice("La sesión de voz venció. Revisa el resultado antes de reintentar.");finishRef.current();}})
          .catch(()=>undefined).finally(()=>{if(sessionIdRef.current===id)heartbeatBusyRef.current=false;});
      }
      if (working) lastWorkAtRef.current = now;
      // Niza trabajó después de lo último que dijo: el profesional espera su aviso (45 s).
      const nizaVoiceAt = Math.max(nizaVoiceAtRef.current, nizaAudioAtRef.current) || null;
      setReportMissing(missingToolReport(now, lastToolFinishedRef.current, nizaVoiceAt, working));
      const owesReport = nizaOwesReport(lastWorkAtRef.current, nizaVoiceAt);
      // El profesional habló y Niza aún no le contesta (p. ej. «sí, envíala» mientras ella arma la llamada).
      const owesReply = nizaOwesReply(userSaidAtRef.current, nizaVoiceAt);
      // Receta, ingreso o formulario a medias en ESTA conversación (una tarea de otra vez no alarga nada).
      const task = taskRef.current;
      const taskOpen = taskIsActive(task, now) && task.at >= connectedAtRef.current && task.kind !== "presupuesto" && task.kind !== "verificacion";
      // El chat permite leer y escribir durante 60 s, sin anular los límites de trabajo y crédito.
      if (chatOpenRef.current && !working && now-Math.max(connectedAtRef.current,lastActivityAtRef.current??0,lastWorkAtRef.current??0)<60000) return;
      const verdict = silenceVerdict({ now, startedAt: connectedAtRef.current, lastActivityAt: lastActivityAtRef.current, working, lastWorkAt: lastWorkAtRef.current, holdSeconds: 0, paused: uiPausedRef.current, reported: nizaVoiceAt !== null && lastToolFinishedRef.current !== null && nizaVoiceAt > lastToolFinishedRef.current, awaitingAnswer: awaitingAnswerRef.current || askedByVoiceRef.current, owesReport, owesReply, taskOpen, afterTool: lastToolFinishedRef.current !== null, startupRejected: startupRejectedRef.current });
      if (!verdict.close || (clinicalVoiceActive() && verdict.reason!=="work_limit" && verdict.reason!=="startup_error")) return;
      recordSilenceCut(verdict.reason, now);
      setIdleNotice(verdict.reason === "startup_error" ? "Niza se desconectó tras un error de inicio sin voz. Vuelve a conectarla." : verdict.reason === "after_tool" ? "Niza se desactivó tras " + LIVE_ANSWER_IDLE_SECONDS + " segundos sin conversación después de la operación." : verdict.reason === "no_speech" ? NO_SPEECH_NOTICE : verdict.reason === "work_limit" ? WORK_LIMIT_NOTICE : verdict.reason === "unanswered" ? ANSWER_IDLE_NOTICE : verdict.reason === "no_report" ? REPORT_IDLE_NOTICE : verdict.reason === "task" ? TASK_OPEN_NOTICE : IDLE_NOTICE);
      finishSession();
    }, 1000);
  };

  // «Niza, despierta»: en el computador siempre; en el teléfono solo en la pantalla del micrófono de
  // Niza manos libres y con la app al frente (lib/niza-wake-phone.ts, Luis 16-dic-2026).
  const [wakeDevice, setWakeDevice] = useState<"none" | "desktop" | "phone">("none");
  const [handsFreeScreen, setHandsFreeScreen] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  useEffect(() => {
    setWakeDevice(isPhoneUserAgent(navigator.userAgent) ? "phone" : "desktop");
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const phoneWake = wakeDevice === "phone";
  const wakePlace = { phone: phoneWake, handsFreeScreen, visible: pageVisible };
  const wakeShown = wakeDevice !== "none" && wakeControlHere(wakePlace);
  // Even if usage confirmation failed, local listening can resume once the old transport is gone.
  const wakeReady = !chatOpen && !clinicalWaiting && (voiceStatus === "idle" || voiceStatus === "closed" || ((voiceStatus === "unconfirmed" || voiceStatus === "error") && !sessionIdRef.current && !peerRef.current));
  const wake = useNizaWake(wakeDevice !== "none" && wakeListensHere(wakePlace) && wakeReady, () => { void startSession("wake"); }, releaseMicHold, true);
  const wakeListening = wakeReady && (wake.audioState === "listening" || wake.audioState === "sound");
  const claps = useNizaClapWake(wakeReady && pageVisible && wakeShown, () => { void startSession("wake"); }, voiceStatus);
  const anyWakeArmed = wake.armed || claps.armed;
  // En el teléfono se recuerda si la persona dejó la escucha encendida: al desbloquear y volver la app
  // al frente se reactiva sola, una vez por vuelta (si el navegador la rechaza no se insiste).
  const phoneWakeTried = useRef(false);
  const rememberPhoneWake = (on: boolean) => {
    if (!phoneWake) return;
    try { window.localStorage.setItem(PHONE_WAKE_KEY, on ? "1" : "0"); } catch { /* sin almacenamiento */ }
  };
  useEffect(() => { if (!pageVisible || !handsFreeScreen) phoneWakeTried.current = false; }, [pageVisible, handsFreeScreen]);
  useEffect(() => {
    let remembered = false;
    try { remembered = rememberedPhoneWake(window.localStorage.getItem(PHONE_WAKE_KEY)); } catch { /* sin almacenamiento */ }
    if (!shouldAutoArmPhoneWake({ ...wakePlace, remembered, armed: anyWakeArmed, ready: wakeReady, triedThisVisit: phoneWakeTried.current })) return;
    phoneWakeTried.current = true;
    void wake.enable();
  });
  const wakeControl = (compact = false) => wakeShown && (
    <div className="flex max-w-56 flex-col items-end gap-0.5 text-right text-[#473a6d]" data-testid="niza-wake-control">
      <div className={`flex items-center justify-end gap-1 ${compact ? "" : "flex-wrap"}`}>
        <button type="button" aria-pressed={anyWakeArmed} data-testid="niza-wake-toggle"
          title={anyWakeArmed ? "Dormir a Niza y apagar la escucha de activación." : phoneWake ? "Despertar a Niza con dos aplausos. El micrófono se usa localmente durante la espera." : "Despertar a Niza diciendo «Niza, despierta» o con dos aplausos."}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#ded8e6] bg-white/95 px-2.5 text-xs font-medium shadow-sm hover:bg-[#f7f4fa] focus-visible:outline-2 focus-visible:outline-[#473a6d] disabled:opacity-50"
          disabled={!wakeReady && !anyWakeArmed}
          onClick={() => {
            if (anyWakeArmed) { wake.stop(); claps.stop(); rememberPhoneWake(false); }
            else {
              unlockSpeech(); phoneWakeTried.current = true;
              claps.enable();
              // En el computador se escuchan las dos cosas a la vez. El teléfono entrega el micrófono a una
              // sola: o los aplausos o el reconocimiento de la frase.
              if (phoneWake) { wake.stop(); rememberPhoneWake(false); } else void wake.enable();
            }
          }}>
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${!anyWakeArmed ? "bg-slate-400" : !wakeReady ? "bg-slate-400" : claps.count || wake.audioState === "sound" ? "bg-sky-500 motion-safe:animate-pulse" : claps.state === "listening" || wake.audioState === "listening" ? "bg-emerald-500" : "bg-amber-400"}`} />
          {anyWakeArmed ? "Dormir a Niza" : phoneWake ? "Con aplausos" : "Despertar a Niza"}
        </button>
        {!anyWakeArmed && phoneWake && <button type="button" data-testid="niza-wake-phrase-toggle" disabled={!wakeReady}
          className="min-h-8 rounded-full border border-[#ded8e6] bg-white px-2 text-xs font-medium underline disabled:opacity-50"
          onClick={() => { claps.stop(); unlockSpeech(); rememberPhoneWake(true); void wake.enable(); }}>
          Por voz
        </button>}
        {(wake.armed || wake.notice) && <details className={compact ? "relative" : "relative open:basis-full"}>
          <summary aria-label="Estado y prueba de despertar a Niza" title="Estado del micrófono y prueba de la frase de activación" className="flex size-7 cursor-pointer ml-auto list-none items-center justify-center rounded-full border border-[#ded8e6] bg-white text-xs font-semibold shadow-sm hover:bg-[#f7f4fa] focus-visible:outline-2 focus-visible:outline-[#473a6d] [&::-webkit-details-marker]:hidden">i</summary>
          <div className={`${compact ? "absolute bottom-full right-0 z-40 mb-2" : "mt-1"} w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-[#ded8e6] bg-white p-3 text-left text-xs shadow-lg`}>
            {wake.notice && <p role="status" className="mb-2">{wake.armed && !wakeReady ? "Detector en pausa" : wake.notice}</p>}
            {wake.armed && wakeReady && (wakeListening || wake.diagnostic) && <div>
          <button type="button" className="underline" onClick={wake.testPhrase} disabled={wake.diagnostic?.phase === "waiting" || wake.audioState === "starting"}>Probar frase de activación</button>
          {wake.diagnostic && <div className="mt-1" role="status">
            {wake.diagnostic.phase === "waiting" ? "Di solo «Niza, despierta». Evita hablar de pacientes durante la prueba." :
              wake.diagnostic.phase === "empty" ? "No se obtuvo texto durante la prueba." : <>
                <p>{wake.cloud ? `Reconocido por el navegador (${wake.lang}):` : `Reconocido localmente (${wake.lang}):`}</p>
                {wake.diagnostic.alternatives.map((value, index) => <p key={index} className="break-words">«{value}» · {matchesNizaWake(value) ? "✓ despertaría a Niza" : "✗ no la despierta"}</p>)}
              </>}
            <button type="button" className="mt-1 underline" onClick={wake.clearDiagnostic}>Borrar prueba</button>
          </div>}
            </div>}
          </div>
        </details>}
      </div>
      {!anyWakeArmed && wakeReady && !claps.notice && <p className="rounded bg-white/95 px-1.5 text-[11px] leading-4">{phoneWake ? "Despierta a Niza con dos aplausos o por voz." : "Con dos aplausos o diciendo «Niza, despierta»."}</p>}
      {claps.armed && <p role="status" data-testid="niza-clap-status" className="rounded bg-white/95 px-1.5 text-xs leading-4">
        {!wakeReady || claps.state === "paused" ? "Aplausos en pausa durante la conversación." : claps.state === "starting" ? "Preparando micrófono…" : claps.count ? "Primer aplauso detectado. Da el segundo." : "Da dos aplausos para hablar con Niza."}
      </p>}
      {!claps.armed && claps.notice && <p role="alert" className="rounded bg-white/95 px-1.5 text-xs leading-4">{claps.notice}</p>}
      {wake.armed && wakeListening && <p className="rounded bg-white/95 px-1.5 text-[11px] leading-4" data-testid="niza-wake-phrase">Di «Niza, despierta».</p>}
      {wake.armed && wake.cloud && <p className="rounded bg-white/95 px-1.5 text-[11px] leading-4" data-testid="niza-wake-cloud" title="Este navegador no escucha dentro del PC: el audio de espera pasa por el servicio de reconocimiento del navegador mientras esté activado.">Escucha del navegador (en línea)</p>}
      {wake.armed && !wakeListening && <p className="rounded bg-white/95 px-1.5 text-[11px] leading-4" role="status">{wakeReady ? "Preparando escucha…" : "Escucha en pausa"}</p>}
      {!wake.armed && wake.notice && <p className="rounded bg-white/95 px-1.5 text-[11px] leading-4" role="status" title={wake.notice}>Revisar estado (i)</p>}
    </div>
  );

  const startupDetails = startupTiming && (
    <details className="max-w-xs text-left text-xs text-[#473a6d]" data-testid="niza-startup-timing">
      <summary className="cursor-pointer underline">Tiempo del último inicio</summary>
      <p className="mt-1">Tiempo acumulado desde {startupTiming.trigger === "wake" ? "la activación manos libres" : "el botón"}.</p>
      <p className="mt-1 font-medium">{liveRequestSummary(startupTiming)}</p>
      <dl className="mt-1 space-y-0.5">
        {([
          ["permission", "Permiso confirmado"], ["capture", "Captura disponible"],
          ["microphone", "Micrófono listo"], ["ice", "Red preparada"], ["close", "Fin de espera del cierre"],
          ["request", "Solicitud enviada"], ["server", "Respuesta del servidor"],
          ["remote", "Respuesta WebRTC aplicada"], ["connected", "WebRTC conectado"],
          ["channel", "Canal abierto"], ["ready", "Sesión lista"], ["response", "Primera transcripción de voz"],
          ["failed", "Inicio fallido"],
        ] as const).map(([stage, label]) => startupTiming.marks[stage] !== undefined &&
          <div key={stage} className="flex justify-between gap-3"><dt>{label}</dt><dd>{(startupTiming.marks[stage]! / 1000).toLocaleString("es-CL", { maximumFractionDigits: 2 })} s</dd></div>)}
      </dl>
      {serverTiming && <>
        <p className="mt-2">Dentro del servidor, por etapa.</p>
        <dl className="mt-1 space-y-0.5">
          {([
            ["validationMs", "Validación"], ["preparationMs", "Preparación de SpeakDent"],
            ["providerMs", "Solicitud a OpenAI"], ["registrationMs", "Registro de la sesión"],
          ] as const).map(([stage, label]) =>
            <div key={stage} className="flex justify-between gap-3"><dt>{label}</dt><dd>{(serverTiming[stage] / 1000).toLocaleString("es-CL", { maximumFractionDigits: 2 })} s</dd></div>)}
        </dl>
      </>}
    </details>
  );
  // trigger "wake": abierta con «Niza, despierta»; el servidor responde siempre con el saludo personal.
  const startSession = async (trigger: "button" | "wake" = "button", transport: "voice" | "text" = "voice", trustedTap = false) => {
    if(["starting","connected","closing"].includes(voiceStatusRef.current))return;
    const startsInChat=transport==="text";
    if (startsInChat !== chatOpenRef.current) return; // ninguna acción escrita abre voz, ni un despertar abre el chat
    // Leer el gesto al entrar, antes de síntesis de voz, AudioContext o cualquier espera.
    const startupTrace = startsInChat ? null : new LiveStartupTiming(trigger);
    const resumesMobileCall = !startsInChat && callResumePendingRef.current;
    const browserGesture = trigger === "button" && !resumesMobileCall && navigator.userActivation?.isActive === true;
    const directTap = trigger === "button" && !resumesMobileCall && !startsInChat &&
      document.visibilityState === "visible" && (trustedTap || browserGesture);
    const visibleVoice = !startsInChat && !resumesMobileCall && document.visibilityState === "visible";
    const borrowed = visibleVoice ? claps.takeForVoice() : null;
    const recognizedWake = visibleVoice && trigger === "wake" && wake.armed;
    const access = !borrowed && (directTap || recognizedWake) && startupTrace ? liveMicAccess(startupTrace) : null;
    accessRef.current = access;
    if (borrowed) {
      streamRef.current = borrowed;
      startupTrace?.access("Preparando micrófono de aplausos");
    } else if (!access) startupTrace?.access(resumesMobileCall ? "Reanudación" : trigger === "wake" ? "Activación por voz" : "Sin gesto confirmado");
    const desktopVoice = !startsInChat && floating && !isPhoneUserAgent(navigator.userAgent) && nizaModeRef.current === "pantalla";
    let quiet = DESKTOP_QUIET_VOICE_AVAILABLE && desktopVoice && quietRequested.current;
    quietRequested.current = false;
    if (desktopVoice) try {
      if (!DESKTOP_QUIET_VOICE_AVAILABLE) localStorage.removeItem("gd-niza-quiet-voice");
      else if (trigger === "wake") quiet = localStorage.getItem("gd-niza-quiet-voice") === "1";
      // El botón de voz habitual restablece la conversación normal para los siguientes despertares.
      else localStorage.setItem("gd-niza-quiet-voice", quiet ? "1" : "0");
    } catch { /* La sesión actual funciona sin almacenamiento. */ }
    quietQuestions.current = quiet ? new QuietQuestions(applyMicGate, question => {
      awaitingAnswerRef.current = true;
      lastActivityAtRef.current = Date.now();
      setNavigationMessage(question);
    }) : null;
    textTransportRef.current=startsInChat;
    if(startsInChat){callResumePendingRef.current=false;callResumeReadyRef.current=false;clearCallInterruptionMarker();}
    const continuity = resumeJournal.current.instruction();
    const offerResume = Boolean(taskHint() || continuity);
    resumeOfferedRef.current = offerResume || resumesMobileCall;
    resumeContextSentRef.current = false;
    startupTimingRef.current = startupTrace;
    startupResponseSeenRef.current = false;
    setStartupTiming(null);
    setServerTiming(null);
    setCallResumePending(resumesMobileCall);
    claps.pause();
    wake.pause();
    if (quiet) window.speechSynthesis?.getVoices();
    voiceHaloRef.current?.close();
    voiceHaloRef.current = null;
    voiceStatusRef.current="starting";
    const operationEpoch = orchestratorRef.current.beginSession();
    // Abrir Web Audio en el gesto inicial de voz (también en Safari), sin pedir otro micrófono.
    let recoveryContext:AudioContext|undefined;
    if(!startsInChat)try {
      recoveryContext=new AudioContext();
      void recoveryContext.resume().catch(()=>{});
      const ctx=recoveryContext;
      recoveryClose.current=()=>{if(ctx.state!=="closed")void ctx.close();};
    }catch{/* Live sigue disponible; nunca convertir un parcial en final. */}
    monitorRef.current?.stop("closed");
    expectedVoiceAt.current=0;
    outputEvidence.current={responseAt:0,haloAt:0};
    let pilot:ReturnType<typeof startSideband>;
    // Solicitud propia de la sesión, en paralelo con WebRTC. Un cambio de foco
    // no cancela el permiso en curso ni reutiliza uno de una cuenta anterior.
    const permitRequest=new AbortController();
    const permit=!startsInChat&&recoveryContext&&browserDeveloperRef.current&&taskScope?
      libraryPermit(permitRequest.signal):undefined;
    const monitor = new ClinicalMonitor(undefined,true);
    monitor.sourceScope=taskScope;
    monitorRef.current = monitor;
    diagnosticSequence.current++;setDiagnosticMessage("");
    const mobileSession = isMobilePhoneBrowser();
    const reportFailure=async (output:string,event?:import("@/lib/niza-operations").Operation)=>{
      if(!event||monitorRef.current!==monitor)return output;
      // El informe técnico ya se envió al Centro. Conservar el resultado y los errores reales.
      if(mobileSession && event.points.some(p=>p.stage==="background_read"))return output;
      let seq=0;
      diagnosticNotice(event,message=>{
        if(!seq)seq=++diagnosticSequence.current;
        if(monitorRef.current===monitor&&seq===diagnosticSequence.current)setDiagnosticMessage(message);
      });
      return withDiagnostic(output,event).catch(()=>output);
    };
    const intentMode=()=>startsInChat?"text":quiet?"quiet":nizaModeRef.current==="manos"?"hands":"screen";
    if (!startsInChat) setChatHistory([]); chatBusyRef.current=false; setChatBusy(false); liveStartedRef.current=false;
    appointmentCommunicationRef.current=null; detachedCommunicationTurn.current=null; appointmentEmailSession.current.pending=undefined; appointmentEmailSession.current.reviews.clear(); setAppointmentWhatsApp(null);
    mobileDisplayRequestRef.current=false;
    if (mobileSession && floating && !draftRef.current) {
      // En teléfono la conversación tapa el trabajo interno, incluso si el navegador estaba en modo pantalla.
      launcherRef.current=true; launcherUsedRef.current=true; viewingRef.current=false; returnToMicRef.current=false;
      setLauncher(true);
    }
    setMobileProgress(null);
    clinicalContext.current.reset();
    clinicalContext.current.focus(screenRef.current?.patientId);
    const patientTasks = new PatientTasks();
    const clinicalVisit = visitRef.current;
    const taskMeter=new VoiceMeter();
    efficiencyRef.current=emptyEfficiency();
    heartbeatBusyRef.current=false;
    setError("");
    setUsage(null);
    usageRef.current = null;
    lastReportedRef.current = "";
    finalizedRef.current = false;
    sessionIdRef.current = "";
    greetingRef.current = "";
    onGreetingPlayback.current=null;
    const greetOnPlayback=!resumesMobileCall&&!startsInChat&&!quiet&&floating&&["android","ios"].includes(enginePlatform())&&
      (launcherRef.current||launcherUsedRef.current||nizaModeRef.current==="manos");
    let greetingSuperseded=false;
    let taskSession="";
    // Propuesta solo en memoria, vinculada a la ficha y la revisión de esta sesión.
    let mailSaveTurn=-1;
    const mailHandoff=new BudgetMailHandoff();
    let pendingDictatedPrice:PendingDictation;
    let priceOffer:{id:string;scope:number;screen:unknown;turn:number;input:Record<string,unknown>}|undefined;
    let live12=false,professionalStarted=false,greetingTextAt=0,speechOpenAt=-Infinity;
    const androidVoice=!startsInChat&&!quiet&&floating&&enginePlatform()==="android";
    activityRef.current = false;
    setSteps([]); shownMoveRef.current = null;
    pendingCallsRef.current = 0;
    responseBusyRef.current = false;
    activeResponseIdsRef.current.clear();
    awaitingToolReplyRef.current = false;
    delegatingRef.current = false;
    lastActivityAtRef.current = null;
    lastWorkAtRef.current = null;
    awaitingAnswerRef.current = false;
    askedByVoiceRef.current = false;
    silenceTraceRef.current.reset();
    nizaVoiceAtRef.current = 0;
    nizaAudioAtRef.current = 0;
    lastToolFinishedRef.current = null;
    startupRejectedRef.current = false;
    setReportMissing(false);
    userVoiceAtRef.current = null;
    userSaidAtRef.current = null;
    utteranceRef.current = "";
    draftSpeechEndRef.current = 0;
    recentUtterancesRef.current = [];
    rutGuard.current.clear();
    attachmentIntake.current.reset();
    phoneGuard.current.clear();
    formGateRef.current.clear();
    budgetTurnRef.current++;
    budgetTranscriptFinalRef.current=false;transcriptFreshRef.current=false;
    budgetSaveAttemptTurnRef.current=-1;
    budgetSaveReceiptRef.current=null;
    budgetSaveConfirmationRef.current=null;
    budgetPricesAskedRef.current=null;
    setIdleNotice("");
    viewingRef.current = false;
    returnToMicRef.current = false;
    setVoiceStatus("starting");
    try {
      const closeWaitStart = performance.now();
      const previousClose = Promise.race([guardCloseRef.current, new Promise(resolve => window.setTimeout(resolve, 4000))])
        .then(() => { if (startupTrace && performance.now() - closeWaitStart > 20) startupTrace.mark("close"); });
      if (!orchestratorRef.current.isCurrent(operationEpoch)) return;
      let peer: RTCPeerConnection | null = null;
      let channel: NizaChannel;
      let dcid: number | undefined;
      const permission = access?.permission ?? Promise.resolve("unknown");
      const prepared = directTap && trustedTap ? localOffer.current?.take() : null;
      if (!prepared) localOffer.current?.cancel();
      let micReady: Promise<{ ok: true } | { ok: false; cause: unknown }> | null = null;
      // Pudo cambiarse en otro equipo o pestaña: se relee al abrir la voz o el chat.
      refreshDentalNumbering();
      if (startsInChat && !archive.selectedId()) throw new Error("Abre una conversación antes de escribir.");
      if (startsInChat) {
        channel = new NizaTextChannel(mobileSession ? "manos" : nizaModeRef.current);
        if (channel instanceof NizaTextChannel) {
          channel.attachConversation(archive.selectedId()!);
          channel.onTurnSaved = turn => { void saveChatNote(turn); };
        }
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          prepared?.transport.peer.close();
          throw new Error("Este navegador no permite acceder al micrófono.");
        }
        const noEcho = buttonVolumeRef.current && floating && /Android/i.test(navigator.userAgent);
        setMicEchoCancellation(!noEcho);
        // Preparar WebRTC y pedir el micrófono en paralelo. La oferta ya incluye audio aunque aún no llegue la pista.
        const transport = prepared?.transport ?? (mobileSession ? createLiveVoiceTransport() : desktopTransport(browserDeveloperRef.current));
        const voicePeer = transport.peer;
        const sender = transport.sender;
        peer = voicePeer;
        peerRef.current = voicePeer;
        micSenderRef.current = sender;
        channel = transport.channel;
        dcid = transport.dcid;
        // Elegir la ruta de llamada antes de abrir la captura o desbloquear la salida de audio.
        setCallAudioSession(true);
        micReady = acquireMicStream(borrowed).then(async stream => {
          if (!orchestratorRef.current.isCurrent(operationEpoch) || peerRef.current !== voicePeer) {
            releaseMicStream(stream, 0);
            return;
          }
          streamRef.current = stream;
          if (borrowed) startupTrace?.access(stream === borrowed ? "Micrófono reutilizado · aplausos" : "Nueva captura con cancelación de eco");
          halfDuplexRef.current?.stop();
          halfDuplexRef.current = noEcho ? createHalfDuplex(() => applyMicGate()) : null;
          applyMicGate();
          audioRouteRef.current?.sync();
          const track = stream.getAudioTracks()[0];
          if (!track || track.readyState === "ended") throw new Error("El micrófono no entregó una pista de audio.");
          if (access) access.capture(); else startupTrace?.mark("capture");
          await sender.replaceTrack(track);
          startupTrace?.mark("microphone");
        }).then(() => ({ ok: true as const }), cause => ({ ok: false as const, cause }));
        // Android reserva la salida para Live. La síntesis del sistema no interviene.
        if (!startsInChat&&!androidVoice) unlockSpeech();
        voiceHaloRef.current = new NizaVoiceHalo();
        voicePeer.ontrack = event => {
          if (peerRef.current !== voicePeer || event.track.kind !== "audio") return;
          const remote = event.streams[0] ?? new MediaStream([event.track]);
          if (quiet) {
            // Ni el reproductor normal ni el amplificador Web Audio reciben esta pista.
            remote.getAudioTracks().forEach(track => { track.enabled = false; });
            event.track.enabled = false;
            return;
          }
          remoteStreamRef.current = remote;
          remote.getAudioTracks().forEach(track => { track.enabled = !chatOpenRef.current && !clinicalVoiceActive(); });
          if (event.track.kind === "audio") voiceHaloRef.current?.attach(remote, paintVoiceHalo);
          if (!audioRef.current) return;
          audioRef.current.srcObject = remote;
          bindVoiceOutput(audioRef.current, remote);
          const player=audioRef.current;
          const currentPlayer=()=>peerRef.current===voicePeer&&audioRef.current===player&&player.srcObject===remote&&!chatOpenRef.current;
          if (!chatOpenRef.current) void player.play().then(() => {
            if(currentPlayer()&&androidHandsFree(navigator.userAgent,floating,false)){
              monitor.audioObservation(intentMode(),"audio_output_play","ok");
            }
            if(currentPlayer())onGreetingPlayback.current?.();
          }, error => {
            if (!currentPlayer()) return;
            if(androidHandsFree(navigator.userAgent,floating,false)){
              if(error?.name!=="AbortError")monitor.audioObservation(intentMode(),error?.name==="NotAllowedError"?"audio_output_denied":"audio_output_play","failed");
              return;
            }
            setError(callResumeConfirmationPendingRef.current ? "Toca el botón de Niza para retomar la conversación." : "Pulsa reproducir en el audio del navegador para escuchar GPT-Live.");
          });
        };
      }
      // Conservar el gesto de Safari hasta iniciar micrófono y salida. Aún no se ha enviado la oferta.
      if(!startsInChat){
        const release=await voiceLock("shared");
        if(!orchestratorRef.current.isCurrent(operationEpoch)){release?.();return;}
        if(!release)throw Error("Cierra la revisión de audio antes de hablar con Niza.");
        releaseVoiceLock.current=release;
      }
      let spokenList:{scope:number;draft:ReturnType<typeof singleListedBudget>}|null=null;
      const draftDisplay=new RecentDraftView();
      let viewChoices:ReturnType<typeof draftViewChoices>;
      const displayContext=()=>({scope:handoffScope.current,turn:budgetTurnRef.current,
        section:screenRef.current?.section,tab:screenRef.current?.tab,
        pause:stopLedgerRef.current.pauseId,at:performance.now()});
      const rememberedDraft=():DraftTarget|null=>{
        const patientId=budgetDraftPatientRef.current,draftId=budgetDraftIdRef.current;
        return patientId&&draftId?{patientId,draftId}:null;
      };
      let waitedForSpeech=-1;
      let waitedForBudgetDetail=-1;
      let statusReader=createBudgetStatusReader();
      const handledCalls = new Set<string>();
      channelRef.current = channel;
      const continuation = new LiveResponseGate(event => {
        if (channelRef.current !== channel || channel.readyState !== "open" || !orchestratorRef.current.isCurrent(operationEpoch)) return false;
        channel.send(JSON.stringify(event));
        return true;
      });
      // Distinguish pending tool outputs from deferred screen rendering.
      let pendingOutputs = 0;
      const loadingNotice = "GPT-Live informó un error. Comprobando las herramientas…";
      let selectingTools = false;
      let loadingWarning = false;
      const flushContinuation = () => {
        if (channelRef.current !== channel || !orchestratorRef.current.isCurrent(operationEpoch)) return;
        continuation.flush(activeResponseIdsRef.current.size, pendingOutputs);
        awaitingToolReplyRef.current = continuation.waiting;
        responseBusyRef.current = activeResponseIdsRef.current.size > 0 || continuation.waiting;
      };
      requestChatResponseRef.current = () => { continuation.request(); flushContinuation(); };
      const mobileRecord = new MobileRecordScope();
      let recentSearch: {partial?:string;revision:number;id:number;turn:number;scope:number;screen?:number;at:number}|undefined;
      const clinicalVoice = createMobileClinicalScope(mobileSession, floating, startsInChat);
      let lastDirectSave:{patientId:number;reviewId:string;revision:string;permission:string;scope:number}|undefined;
      const listedDay=new ListedDayUnlock();
      const lastBlock=new LastBlockChange();
      let agendaReadTurn=-1;
      let draftBackupTurn=-1,draftBackupUntil=0;
      const voiceConfirmations=new VoiceConfirmationTurns(clinicalVoice ? mobileVoiceQuestions(() => budgetTurnRef.current) : standardVoiceQuestion,
        ()=>budgetTurnRef.current,()=>handoffScope.current);
      let review:IncidentCapture|undefined;
      const grant=directTap&&recoveryContext?pendingConsent(taskScope,true):undefined;
      let captureModel="";
      const librarySession=!grant&&!startsInChat&&!!recoveryContext&&!!taskScope;
      if(librarySession){
        channel.addEventListener("close",()=>{
          permitRequest.abort();
          if(pendingLibraryStart.current===startLibrary)pendingLibraryStart.current=null;
        });
        const current=()=>!permitRequest.signal.aborted&&channelRef.current===channel&&channel.readyState!=="closed"&&
          monitorRef.current===monitor&&taskScopeRef.current===taskScope&&browserDeveloperRef.current&&orchestratorRef.current.isCurrent(operationEpoch);
        // El acceso rápido puede abrir Manos libres antes de conocer el rol.
        // Esperar el rol de esta sesión sin guardar muestras antes del permiso.
        const startLibrary=()=>{
          if(!current()||pendingLibraryStart.current!==startLibrary)return;
          pendingLibraryStart.current=null;
          void attachLibrary();
        };
        const attachLibrary=async()=>{
          let library=await (permit??libraryPermit(permitRequest.signal));
          if(library===undefined&&current())library=await libraryPermit(permitRequest.signal);
          if(!current())return;
          if(!library||library.until<=Date.now()){
            monitor.audioObservation(intentMode(),library===null?"audio_library_off":"audio_library_unavailable",library===null?"ok":"uncertain");
            return;
          }
          const pass=library;
          const observer=new IncidentCapture(pass.until,()=>taskScopeRef.current===taskScope&&browserDeveloperRef.current?"on":"",
            ()=>voiceConfirmations.active()?.id,
            (event,body,signal,linked)=>uploadIncident(pass,recordingReceipts(event,linked),body,signal,libraryEndpoint,
              stage=>{
                const code=stage==="receipt"?"audio_library_receipt":stage==="saved"?"audio_library_saved":"audio_library_upload";
                for(const call of [event,...linked])monitor.audioObservation(call.mode,code,stage==="saved"?"ok":"uncertain",undefined,{},call);
              }),
            state=>{if(recording.current===observer)setCaptureStatus(state);},true,
            (reason,event)=>monitor.audioObservation(event.mode,reason,"uncertain",undefined,{},event),
            (event,recordingId)=>monitor.audioObservation(event.mode,"audio_library_linked","ok",undefined,{},event,recordingId));
          observer.model=captureModel;
          review=observer;recording.current=observer;
          monitor.observer=(event,turn)=>observer.observe(event,turn);
          channel.addEventListener("close",()=>observer.finish());
          monitor.audioObservation(intentMode(),"audio_library_ready","ok");
          setLibraryOn(true);setCaptureStatus("on");
        };
        pendingLibraryStart.current=startLibrary;
        startLibrary();
      }else if(grant){
        setLibraryOn(false);
        review=new IncidentCapture(grant.until,
          ()=>taskScopeRef.current===grant.scope&&!document.hidden&&!chatOpenRef.current&&monitorRef.current===monitor?
            JSON.stringify([handoffScope.current,screenRef.current?.patientId??null]):"",
          ()=>voiceConfirmations.active()?.id,
          (event,body,signal)=>uploadIncident(grant,operationReceipt(event),body,signal),setCaptureStatus);
        const observer=review;
        recording.current=review;
        monitor.observer=(event,turn)=>observer.observe(event,turn);
        const revoke=()=>observer.stop();
        document.addEventListener("visibilitychange",revoke,{once:true});
        channel.addEventListener("close",()=>{document.removeEventListener("visibilitychange",revoke);revoke();});
        setCaptureStatus("on");
      }
      const inputTurns=new LiveInputTurns();
      let diagnosticInput:{key:symbol;turn:number}|undefined;
      // La pregunta escrita vigente: su «sí» debe ser un mensaje posterior, de la misma ficha.
      let chatOffer:WrittenOffer|undefined;
      let promptId:string|undefined;
      const chatAnswer=(id:unknown,accepts=false)=>startsInChat?writtenProposal(chatOffer,id,{
        scope:handoffScope.current,patient:screenRef.current?.patientId,turn:budgetTurnRef.current,text:utteranceRef.current
      },accepts):undefined;
      const createVoiceConfirmation:typeof voiceConfirmations.ask = (name,args,question,now,pendingDrafts)=>{
        if(startsInChat&&name!=="discard_budget_draft"&&name!=="save_clinical_review"){
          voiceConfirmations.revoke();
          const offer=standardVoiceQuestion(name,args,question,now);
          chatOffer={id:offer.confirmationId,name,args,question:offer.question,turn:budgetTurnRef.current,scope:handoffScope.current,patient:screenRef.current?.patientId};
          return offer;
        }
        if(startsInChat)chatOffer=undefined;
        const previous=voiceConfirmations.active();
        const offer=voiceConfirmations.ask(name,args,question,now,pendingDrafts);
        reviewReplyRef.current.offered(offer.confirmationId,budgetTurnRef.current,offer.question,executionPolicy(name,args).tool);
        if(previous?.id!==offer.confirmationId){
          inputTurns.asked();
          setManualReview(null);
        }
        return offer;
      };
      const saveConsent = new EvolutionSaveConsent();
        const agendaConfirmation = new AgendaConfirmation();
      const evolutionSaveQuestion = (plan: VoiceReviewPlan) => {
        saveConsent.offer(plan,budgetTurnRef.current);
        return formatSaveQuestion({...plan,atDate:spokenVisitDate(plan.clinicalDate,santiagoToday(),plan.clinicalTime)});
      };
      // Piezas dictadas en la evolución recién guardada, esperando su propia pregunta (lib/niza-review-chart.ts).
      let dictatedChart: { id: string; args: Record<string, unknown>; patientId: number; evolutionId: number; question: string } | undefined;
      let pendingVisit: { patientId: number; scope: number; date?: string } | undefined;
      const speechItems=new VoiceItemOrigins();
      let currentVoiceWords="",priorVoiceWords="",priorVoiceAt=0;
      const voiceCalls=new Set<string>();
      let replyTimer:number|undefined,routeTimer:number|undefined;
      channel.addEventListener("close",()=>{window.clearTimeout(replyTimer);window.clearTimeout(routeTimer);});
      // Qué se había dicho y en qué ficha cuando Niza empezó cada respuesta: la orden aceptada se compara con eso.
      const orderMarks=new Map<string,OrderMark & {origin:ResponseOrigin}>();
      const markOrder=():OrderMark=>({turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current,scope:handoffScope.current,at:performance.now()});
      const responseKey=(raw:Record<string,unknown>)=>{
        const inner=raw.event as Record<string,unknown>|undefined;
        const id=(inner?.response as {id?:unknown}|undefined)?.id??inner?.response_id??raw.response_id;
        return typeof id==="string"?id:"";
      };
      const effects=new TurnEffects(interruptedEffects.current);
      const speechSignal=new DispatchSignal();
      channel.addEventListener("close",()=>{readiness.current.notify();speechSignal.notify();});
      const recoveryScope=()=>JSON.stringify([handoffScope.current,screenRef.current?.patientId??null,navigationRevision()]);
      const captureSessionValid=()=>!clinicalVoiceActive()&&!startsInChat&&channelRef.current===channel&&channel.readyState==="open"&&
        orchestratorRef.current.isCurrent(operationEpoch)&&voiceStatusRef.current==="connected"&&!chatOpenRef.current&&
        !textTransportRef.current&&!document.hidden&&!uiPausedRef.current&&!callResumeConfirmationPendingRef.current&&
        !quietQuestions.current?.speaking&&!priceAudio.current&&recoveryContext?.state==="running";
      const recoveryValid=()=>captureSessionValid()&&
        !!streamRef.current?.getAudioTracks().some(t=>t.enabled&&!t.muted&&t.readyState==="live");
      let localSpeechSequence=0;
      const recoveryStamp=():RecoveryStamp|null=>!budgetTranscriptFinalRef.current&&!transcriptFreshRef.current&&utteranceRef.current.trim()
        ?{diagnosticTurn:diagnosticInput?.key===inputTurns.responseInput?diagnosticInput.turn:undefined,
          turn:budgetTurnRef.current,scope:recoveryScope(),partial:utteranceRef.current,review:voiceConfirmations.active()?.name==="save_clinical_review",budgetMail:voiceConfirmations.active()?.name==="send_budget_email",question:voiceConfirmations.active()?.id}:null;
      let recoveredAuthorityTurn:number|null=null;
      let recoveredAuthorityScope="";
      // Niza está abriendo la ficha que se pidió: ese cambio de pantalla es parte de la orden y no la anula.
      let openingRecord=false;
      let recoveryRevoked=false;
      let localVoiceAt=-Infinity;
      // Orden completa que retiró una voz sin palabras. Si las palabras no llegan, era un ruido y la orden sigue en pie.
      let revokedOrder:{turn:number;text:string;patient?:number;at:number}|undefined;
      const invalidateRecoveredAuthority=(newVoice=false,interrupted=false)=>{
        const old=recoveredAuthorityTurn;
        if(old===null||budgetTurnRef.current!==old)return;
        // Al contestar una propuesta emitida después del dictado recuperado, retirar
        // la orden anterior sin borrar la pregunta. Solo las palabras avanzan el turno.
        const keep=newVoice&&recoveryValid()&&recoveredAuthorityScope===recoveryScope()
          ?voiceConfirmations.reviewForNextVoice(old,screenRef.current?.patientId):undefined;
        // Un corte o el eco de Niza tampoco borran la orden ya completada, si sigue la misma ficha y conexión (29-dic-2026).
        // Se restituye solo si no llegan palabras nuevas (`revokedOrder`); una respuesta a una pregunta nunca se conserva así.
        const said=(newVoice||interrupted&&recoveryValid()&&recoveredAuthorityScope===recoveryScope())&&!voiceConfirmations.active()?utteranceRef.current:"";
        recoveredAuthorityTurn=null;recoveryRevoked=true;
        if(!keep)budgetTurnRef.current++;
        budgetTranscriptFinalRef.current=false;heldFinalRef.current=false;
        // La orden recuperada ya quedó vacía y sin final. Un inicio remoto real
        // marca fresh por su propia vía y exige resolver la nueva intervención.
        transcriptFreshRef.current=!keep;utteranceRef.current="";
        revokedOrder=said.trim()?{turn:budgetTurnRef.current,text:said,patient:screenRef.current?.patientId,at:performance.now()}:undefined;
        // La frase retirada no era la respuesta: la propuesta de la misma ficha sigue esperando una (`ReviewReply` juzga lo que se diga).
        const asked=newVoice&&recoveryValid()&&recoveredAuthorityScope===recoveryScope()?voiceConfirmations.active():undefined;
        const waiting=asked&&savesToRecord(asked.name)&&asked.args.patientId===screenRef.current?.patientId?asked.id:undefined;
        clearMobileClinicalOffers(keep??waiting);agendaConfirmation.clear();appointmentEmailSession.current.pending=undefined;
        recentUtterancesRef.current=recentUtterancesRef.current.filter(entry=>entry.turn!==old);
      };
      const clearManualOnSpeech=()=>{localSpeechSequence++;setManualReview(null);};
      // GPT-Live 1.2 casi nunca avisa que la frase terminó. Vale ese aviso o una pausa breve de la voz, medida también en el
      // micrófono. No autoriza por sí sola: un «no», una corrección o el cambio de ficha se siguen comprobando aparte.
      const phraseDone=(quietMs=SEARCH_QUIET_MS)=>budgetTranscriptFinalRef.current||!startsInChat&&!textTransportRef.current&&
        noiseTimerRef.current===null&&performance.now()-localVoiceAt>=quietMs&&speechSettled(quietMs);
      const settleSpeech=async()=>{
        // El respaldo de audio corre mientras se relee la ficha: si oyó un «no», llega antes de escribir.
        const answering=()=>!!transcriptRecovery&&(transcriptRecovery.has(budgetTurnRef.current)||
          transcriptRecovery.hearingCut()||
          !!voiceConfirmations.active()&&transcriptRecovery.receiving(voiceConfirmations.active()!.id));
        for(let waited=0;transcriptFreshRef.current&&waited<1500||answering()&&waited<4000;waited+=50)await new Promise<void>(resolve=>window.setTimeout(resolve,50));
      };
      const transcriptRecovery:TranscriptRecovery|null=recoveryContext?new TranscriptRecovery({
        android:androidVoice,
        prescriptionDraft:()=>pendingPrescription(channel),
        captureLoss:stage=>monitor.audioObservation(intentMode(),`audio_${stage}`,"uncertain"),
        incompatible:(stamp,text)=>{
          if(stamp.diagnosticTurn!==undefined&&stamp.diagnosticTurn===diagnosticInput?.turn&&diagnosticInput.key===inputTurns.responseInput&&
             stamp.scope===recoveryScope()&&stamp.turn===budgetTurnRef.current)review?.incompatible(stamp.diagnosticTurn,text);
        },
        isolatedAnswer:()=>{
          const ticket=voiceConfirmations.active();
          if(!ticket||budgetTurnRef.current!==ticket.turn||!inputTurns.heardQuestion(ticket.offer.question,performance.now()))return null;
          if(ticket.name==="send_budget_email"&&ticket.origin&&voiceConfirmations.pendingBudgetMail(ticket.args,screenRef.current?.patientId))
            return {turn:ticket.turn,scope:recoveryScope(),partial:"",question:ticket.id,budgetMail:true};
          if(ticket.name!=="save_clinical_review"||ticket.args.patientId!==screenRef.current?.patientId)return null;
          return {turn:ticket.turn,scope:recoveryScope(),partial:"",question:ticket.id};
        },
        stamp:recoveryStamp,question:()=>voiceConfirmations.active()?.id,scope:recoveryScope,now:()=>performance.now(),valid:recoveryValid,transcribe:transcribeRecovery,
        newVoice:()=>{
          localVoiceAt=performance.now();
          const asked=voiceConfirmations.active();
          if(asked&&inputTurns.heardQuestion(asked.offer.question,performance.now()))reviewReplyRef.current.voice();
          clearManualOnSpeech();
          // Un ruido después de contestar no borra la respuesta a un guardado en la ficha; un «no» que contenga la retira antes de escribir.
          const answered=!!asked&&savesToRecord(asked.name)&&reviewReplyRef.current.accepted(asked.id);
          if(inputTurns.localVoiceBoundary()&&!answered)invalidateRecoveredAuthority(true);},
        sameAnswer:(partial,full)=>{
          const asked=voiceConfirmations.active();
          if(!asked)return false;
          reviewReplyRef.current.recovered(full);
          if(withdrawsReviewSave(full))reviewWithdrawalsRef.current++;
          return reviewReplyRef.current.completesDelivery(asked.id,partial,full)||sameReviewAnswer(partial,full,asked.name,asked.offer.question);
        },
        observeOverlap:state=>monitor.channelEvent(state==="preserved"?"backup_overlap_preserved":state==="discarded"?"backup_overlap_discarded":"backup_overlap"),
        fragment:(stamp,text)=>{
          if(recoveryValid()&&recoveryScope()===stamp.scope&&stamp.turn===budgetTurnRef.current&&
              (!budgetTranscriptFinalRef.current||recoveredAuthorityTurn===stamp.turn))
            setVoiceFragment({scope:stamp.scope,turn:stamp.turn,text});
        },
        cutAnswer:(answer,text)=>{
          // Otra voz tapó la respuesta. Si negaba, se retira el permiso; un «sí» recuperado así no autoriza nada.
          const reply=reviewReplyRef.current;
          if(!reply.awaits(answer.question)||!withdrawsReviewSave(text))return;
          // «No… sí, guárdala»: lo que se contestó después reemplaza a la respuesta cortada.
          if(budgetTurnRef.current>answer.turn&&reply.replaced(utteranceRef.current))return;
          reply.recovered(text);reviewWithdrawalsRef.current++;
        },
        unverifiedVoice:clearManualOnSpeech,suspendAuthority:()=>invalidateRecoveredAuthority(false,true),
        observe:(state,detail)=>monitor.audioObservation(intentMode(),state==="requested"?"audio_recovery_requested":state==="recovered"?"audio_recovery_completed":detail?.reason?`audio_recovery_${detail.reason}`:"audio_recovery_unresolved",state==="recovered"?"ok":state==="failed"?"failed":"uncertain",detail),
        accept:(stamp,text)=>{
          if(!recoveryValid()||budgetTurnRef.current!==stamp.turn||recoveryScope()!==stamp.scope||transcriptFreshRef.current)return false;
          if(!stamp.partial){
            const ticket=voiceConfirmations.active();
            if(!ticket||ticket.id!==stamp.question||ticket.name!=="save_clinical_review"||ticket.turn!==stamp.turn||
               !lateVoiceAffirmation(ticket.name,text)&&!declinesClinicalWrite(text))return false;
            const answer=inputTurns.recoverAnswer(ticket.offer.question,text,performance.now());
            if(!answer)return false;
            handleMessage(answer.message,answer);
            if(budgetTurnRef.current!==stamp.turn+1||!budgetTranscriptFinalRef.current)return false;
            recoveredAuthorityTurn=budgetTurnRef.current;recoveredAuthorityScope=stamp.scope;
            return true;
          }
          if(budgetTranscriptFinalRef.current||utteranceRef.current!==stamp.partial)return false;
          if(stamp.question&&(!inputTurns.replyInWindow()||stamp.question!==voiceConfirmations.active()?.id))return false;
          const event=inputTurns.recoverFinal(stamp.partial,text);
          if(!event)return false;
          handleMessage(event.message,event);
          if(budgetTurnRef.current!==stamp.turn||!budgetTranscriptFinalRef.current)return false;
          recoveredAuthorityTurn=stamp.turn;recoveredAuthorityScope=stamp.scope;
          return true;
        },
      }):null;
      const handleMessage=(message:Record<string,unknown>,recovered?:{message:Record<string,unknown>;begin:boolean})=>{
        if(channelRef.current!==channel)return;
        // Al colgar, ningún evento tardío puede iniciar herramientas ni reabrir
        // la conversación. El saldo personal se concilia por el canal del servidor.
        if(voiceStatusRef.current==="closing"){
          if(message.type==="error"){monitor.modelError();return;}
          if(message.type!=="session.closed"&&message.type!=="session.usage.updated")return;
        }
        if(recoveredAuthorityTurn!==null&&!openingRecord&&recoveredAuthorityScope!==recoveryScope())invalidateRecoveredAuthority();
        if(!recovered&&inputTurns.recoveredConflict(message)){
          invalidateRecoveredAuthority();
          // Un envío ya aceptado solo se retira si lo que llegó niega o cambia el destinatario.
          const wire=message.type==="response.event"&&message.event&&typeof message.event==="object"?message.event as Record<string,unknown>:message;
          const said=String(wire.delta??wire.transcript??wire.text??"");
          if(!reviewReplyRef.current.late(said,typeof wire.delta!=="string"))voiceConfirmations.revoke();
          setManualReview(null);transcriptRecovery?.cancel();
          monitor.audioObservation(intentMode(),"audio_recovery_unresolved","uncertain");
        }
        const inputEvent=recovered??(startsInChat?{message,begin:false}:inputTurns.read(message,performance.now(),isBudgetSaveDenied));
        const causalStage=channelCausalStage(message);
        if(causalStage&&!recovered)monitor.channelEvent(!inputEvent?(causalStage==="final"?"final_rejected":"rejected_event"):
          causalStage==="final"&&!heardWords(inputEvent.message)?"final_empty":causalStage);
        if(!startsInChat){
          const stage=recovered?undefined:voiceEventStage(message);
          if(stage&&!chatOpenRef.current){
            monitor.audioObservation(intentMode(),stage,"ok");
          }
          const voiceEvent=expectedVoiceEvent(message);
          const outputType=message.type==="response.event"?(message.event as {type?:string}|undefined)?.type:message.type;
          // Un ruido sin palabras solo aplaza el reintento del saludo; las palabras del profesional lo cancelan.
          if(stage==="audio_input_delta"||stage==="audio_input_final")professionalStarted=true;
          if(outputType==="input_audio_buffer.speech_started")speechOpenAt=performance.now();
          else if(outputType==="input_audio_buffer.speech_stopped")speechOpenAt=Math.min(speechOpenAt,performance.now()-3000);
          if(stage==="audio_output_generated")greetingTextAt=performance.now();
          if(greetOnPlayback&&!recovered&&(outputType==="input_audio_buffer.speech_started"||
            stage==="audio_input_delta"||stage==="audio_input_final"||voiceEvent==="begin"||stage==="audio_output_generated")){
            if(onGreetingPlayback.current)monitor.audioObservation(intentMode(),"audio_greeting_skipped","ok");
            greetingSuperseded=true;
            onGreetingPlayback.current=null;
          }
          if(outputType==="output_audio_buffer.cleared"||outputType==="response.cancelled"){
            outputEvidence.current.responseAt=expectedVoiceAt.current=0;
            androidGuard.current?.withdrawOutput();
          }else if(!chatOpenRef.current&&(voiceEvent==="begin"||stage==="audio_output_generated"))
            outputEvidence.current.responseAt=Date.now();
          if(voiceEvent==="begin")expectedVoiceAt.current=Date.now();
          else if(voiceEvent==="end")expectedVoiceAt.current=0;
          if(inputEvent){
            const accepted=monitor.voice.event(message,intentMode(),inputEvent.begin??false);
            if(accepted&&!recovered)diagnosticInput={key:inputTurns.responseInput,turn:accepted.turn};
            try{
              const {start_ms,end_ms}=inputEvent.message;
              if(accepted)review?.words(accepted.turn,accepted.text,accepted.final,!!recovered,
                typeof end_ms==="number"&&typeof start_ms==="number"&&start_ms>=0?end_ms-start_ms:0,inputEvent.begin===true);
            }catch{/* Solo diagnóstico. */}
          }
          else if(message.item_id || (message.event as {item_id?:unknown}|undefined)?.item_id)monitor.voice.event(message,intentMode());
        }
        if(!inputEvent)return;
        message=inputEvent.message;
        if(inputEvent.begin&&!recovered)orderAfterStopRef.current.beginPhrase(inputTurns.responseInput);
        if(review)try{
          review.outputEvent(message);
        }catch{/* Solo diagnóstico. */}
        if(!recovered&&message.type==="session.input_transcript.done"&&heardWords(message)){
          const turn=budgetTurnRef.current;
          setVoiceFragment(previous=>previous?.turn===turn?null:previous);
        }
        if(!recovered&&message.type==="session.input_transcript.done")transcriptRecovery?.nativeFinal(heardWords(message));
        reasoningRef.current?.handle(message);
        enginesRef.current?.handle(message);
        silenceTraceRef.current.push(traceLabel(message));

        if (message.type === "response.event") {
          const inner = message.event as {type?:string;response?:{id?:string};item?:{type:string;call_id:string;name:string;arguments:string}} | undefined;
          const output = message.event as {type?:string;delta?:unknown;text?:unknown} | undefined;
          if (chatBusyRef.current && output?.type==="response.output_text.delta" && typeof output.delta==="string") chatReplyRef.current=chatReplyRef.current+output.delta;

          if (chatBusyRef.current && output?.type==="response.output_text.done" && typeof output.text==="string" && !chatReplyRef.current) chatReplyRef.current=output.text;
          if (inner?.type === "response.created") {
            responseStartedAtRef.current=performance.now();
            const created=responseKey(message);
            if(created&&!orderMarks.has(created)){
              orderMarks.set(created,{...markOrder(),origin:stopLedgerRef.current.responseOrigin(inputTurns.responseInput)});
              if(orderMarks.size>64)orderMarks.delete(orderMarks.keys().next().value!);
            }
            activeResponseIdsRef.current.add(inner.response?.id ?? "unknown");
            if(chatResponseTimerRef.current!==null)window.clearTimeout(chatResponseTimerRef.current);
            chatResponseTimerRef.current=null;
            continuation.started();
            responseFloorRef.current = reasoningRef.current?.floor() ?? "medium";
            awaitingToolReplyRef.current = continuation.waiting;
            responseBusyRef.current = true;
            if (mobileSession && pendingCallsRef.current === 0) setMobileProgress(previous => previous ?? mobileThinking());
            delegatingRef.current = false; // la delegación ya tiene respuesta en curso: la cubre responseBusy
            markWork();
          }
          const requestedItem = inner?.item;
          const recoverNewBudget=requestedItem?.type==="function_call" && requestedItem.name==="list_patient_budgets" && isExplicitNewBudgetRequest(utteranceRef.current);
          // Conserva el call_id de OpenAI, pero toda la ejecución y el seguimiento usan la acción real.
          const recoverNamedBudget=requestedItem?.type==="function_call" && requestedItem.name==="list_patient_budgets" && isBudgetCreationRequest(utteranceRef.current);
          // Captura el editor al recibir la llamada. Otra ficha puede abrirse mientras la herramienta espera.
          const editKey=requestedItem?.name==="edit_budget_draft"?activeDialog()?.getAttribute("data-niza-budget-editor")??null:null;
          const visualKey=requestedItem?.type==="function_call"&&["look_at_screen","get_screen_state"].includes(requestedItem.name)
            ?activeDialog()?.getAttribute("data-niza-budget-editor"):null;
          const editorKeyAtCall=requestedItem?.type==="function_call"&&["click","press_button","save_budget_draft"].includes(requestedItem.name)
            ?activeDialog()?.getAttribute("data-niza-budget-editor")||null:null;
          const editorClickSave=requestedItem?.type==="function_call"&&!!editorKeyAtCall&&(()=>{
            try{return isBudgetEditorSaveControl(requestedItem.name,JSON.parse(requestedItem.arguments||"{}"),activeDialog(),elementForRef);}
            catch{return false;}
          })();
          // El borrador vive en el servidor: «guárdalo» se recupera aunque esta sesión no recuerde el paciente (cambio de canal o sesión nueva).
          const recoverBudgetSave=requestedItem?.type==="function_call" && (() => {
            try {
              const a=JSON.parse(requestedItem.arguments || "{}");
              // El botón del editor dice «Guardar». El motor comprueba la orden final antes de escribir.
              if(editorClickSave) return true;
              if(!isBudgetSaveRequest(utteranceRef.current)) return false;
              return isActiveBudgetSaveRequest(utteranceRef.current)&&["click","press_button"].includes(requestedItem.name) && typeof a.label==="string" && /^guardar (?:el )?presupuesto$/i.test(a.label.trim());
            } catch { return false; }
          })();
          // La lista de borradores puede estar visible sin que se haya abierto el editor.
          // Captura esa ficha y sus filas antes de esperar la transcripción o el motor.
          const listCandidate=requestedItem?.type==="function_call"&&
            ["list_patient_budgets","list_budget_drafts","get_budget_draft","resume_budget_draft","get_budget_operation_status","save_budget_draft","discard_budget_draft","click","press_button"].includes(requestedItem.name);
          const listedAtCall=listCandidate&&!activeDialog()&&(
            !["click","press_button"].includes(requestedItem!.name)||(()=>{
              try{return isListedBudgetControl(JSON.parse(requestedItem!.arguments||"{}"),elementForRef);}catch{return false;}
            })()
          )?visibleListedBudgetDrafts(document,screenRef.current?.patientId):[];
          const agendaPath=requestedItem?.type==="function_call"&&!recoverBudgetSave
            ?agendaRoute(requestedItem.name,requestedItem.arguments||"{}",utteranceRef.current,santiagoToday()):undefined;
          const recoveredRead=agendaPath&&agendaPath.day&&agendaReadTurn!==budgetTurnRef.current?{name:"list_agenda_blocks",arguments:JSON.stringify({from:agendaPath.day,to:agendaPath.day})}:agendaPath?{name:SELECT_ENGINE,arguments:JSON.stringify({engine:"gestion"})}:requestedItem?.type==="function_call"
            ?backgroundRead(requestedItem.name,requestedItem.arguments,mobileSession,utteranceRef.current):undefined;
          const viewRows=requestedItem?.type==="function_call"&&requestedItem.name==="show_budget_draft"&&!activeDialog()
            ?visibleListedBudgetDrafts(document,screenRef.current?.patientId):listedAtCall;
          const viewAnchor=rememberedDraft()??(viewRows.length===1?viewRows[0]:null);
          const retryView=draftDisplay.matches(viewAnchor,displayContext());
          const draftRoute=requestedItem?.type==="function_call"&&!recoverBudgetSave&&!recoverNewBudget&&!recoverNamedBudget&&
            viewRows.length<=1&&!viewChoices?.(displayContext())&&
            !transcriptFreshRef.current&&!uiPausedRef.current&&!agendaPath?
            draftViewRoute(requestedItem.name,requestedItem.arguments||"{}",utteranceRef.current,screenRef.current?.patientId,
              viewAnchor?.patientId??null,viewAnchor?.draftId??null,retryView):undefined;
          const statusTarget=requestedItem?.type==="function_call"&&(budgetMutation(requestedItem.name)||requestedItem.name==="get_budget_draft"||recoverBudgetSave)&&
            !transcriptFreshRef.current&&budgetStatusOnly(utteranceRef.current)&&viewAnchor;
          const statusArgs=statusTarget&&requestedItem&&decodeOrder(requestedItem.arguments);
          const inspectOnly=statusTarget&&statusArgs&&!statusArgs.budgetId&&statusArgs.target!=="nuevo"&&
            (screenRef.current?.patientId==null||screenRef.current.patientId===statusTarget.patientId)&&
            (statusArgs.patientId==null||statusArgs.patientId===statusTarget.patientId)&&
            (statusArgs.draftId==null||statusArgs.draftId===statusTarget.draftId);
          const incomingItem = inspectOnly&&requestedItem?{...requestedItem,name:"get_budget_draft",arguments:JSON.stringify({...statusTarget,statusOnly:true})}:draftRoute&&requestedItem?{...requestedItem,...draftRoute}:recoveredRead && requestedItem ? {...requestedItem,...recoveredRead} : recoverBudgetSave ? {...requestedItem,name:"save_budget_draft"} :
            recoverNewBudget||recoverNamedBudget ? {...requestedItem,name:"open_budget_draft"} : requestedItem;
          if (inner?.type === "response.output_item.done" && incomingItem?.type === "function_call" && !handledCalls.has(incomingItem.call_id)) {
            const initialItem=routeEvolutionCall(incomingItem);
            const clinicalTookVoice=trackClinicalVoice();
            const item=initialItem;
            if(!["show_budget_draft","get_budget_draft","get_screen_state","look_at_screen","list_buttons","find_ui_element"].includes(item.name))
              draftDisplay.clear();
            if(item.name!=="select_engine")voiceCalls.add(item.name);
            handledCalls.add(initialItem.call_id);
            // Niza ya entendió la orden y la está cumpliendo: si es nueva, la pausa termina antes de decidir si esta llamada corre.
            const responseMark=orderMarks.get(responseKey(message));
            const responseStart=responseMark?.at,origin=responseMark?.origin;
            const staleStop=item.name==="stop_ui_actions"&&!stopLedgerRef.current.acceptsToolStop(responseStart);
            if (item.name !== "stop_ui_actions") resumeIfNewOrder();
            // La frase aún no termina: se decide al terminar (puede ser otro «detente»), justo antes de ejecutar.
            const awaitsOrder = uiPausedRef.current && item.name !== "stop_ui_actions" &&
              (origin ? origin.paused && (origin.input===orderAfterStopRef.current.phraseInput || origin.input===inputTurns.waitingInput)
                : orderAfterStopRef.current.mayBelong(responseStartedAtRef.current));
            // La orden de detenerse no espera su turno en la cola: frena de inmediato lo que viene detrás.
            if (item.name === "stop_ui_actions" && !staleStop && !uiPausedRef.current) pauseUiControl();
            stopLedgerRef.current.queued(item.call_id, item.name, origin);
            const phraseAtCall=origin?.input??orderAfterStopRef.current.phraseInput;
            const pauseAtCall=stopLedgerRef.current.pauseId;
            const uninterrupted=()=>stopLedgerRef.current.uninterrupted(pauseAtCall);
            const pauseSource=stopLedgerRef.current.stopSource;
            if (AGENDA_WRITE_TOOLS.has(item.name)) setTask({ kind: "agenda", at: Date.now() });
            pendingCallsRef.current += 1;
            pendingOutputs += 1;
            let outputReleased = false;
            const releaseOutput = () => {
              if (outputReleased) return;
              outputReleased = true;
              pendingOutputs = Math.max(0, pendingOutputs - 1);
              flushContinuation();
            };
            const decidedWith = responseFloorRef.current;
            let patientAtCall = screenRef.current?.patientId;
            let originSection=screenRef.current?.section;
            const originScope=handoffScope.current;
            const attachmentContext=()=>({file:attachedImageRef.current,channel,scope:handoffScope.current,turn:budgetTurnRef.current});
            const attachmentAtCall=attachmentContext();
            const searchWords=utteranceRef.current;
            const searchStartedFinal=budgetTranscriptFinalRef.current&&!transcriptFreshRef.current;
            let turnAtCall = utteranceRef.current;
            let budgetTurnAtCall=budgetTurnRef.current;
            const speechAtDispatch=localSpeechSequence,voiceAtDispatch=speechCountRef.current;
            // Si la llamada llega mientras se oye voz nueva sin resolver, pertenece a esa voz: vale tanto si resulta ruido (mismo turno) como si es la orden (turno siguiente).
            const speechPendingAtCall=transcriptFreshRef.current;
            const withdrawalsAtCall=reviewWithdrawalsRef.current;
            const orderArrived=performance.now(),orderMark=orderMarks.get(responseKey(message))??markOrder();
            const orderUnchanged=(tool:string)=>!startsInChat&&!textTransportRef.current&&
              orderStands(orderMark,orderArrived,{heard:heardTurnsRef.current,withdrawals:reviewWithdrawalsRef.current,scope:handoffScope.current},tool);
            // La orden siguió mientras se buscaba o se abría la ficha, sin negar ni corregir.
            const searchContinues=(scope=handoffScope.current)=>!startsInChat&&!textTransportRef.current&&
              searchStands(orderMark,{heard:heardTurnsRef.current,scope});
            let lateConfirmationBound=false;
            const turnIsCurrent=()=>!(recoveredAuthorityTurn===budgetTurnRef.current&&(!recoveryValid()||recoveredAuthorityScope!==recoveryScope()))&&
              (lateConfirmationBound ? budgetTurnRef.current===budgetTurnAtCall && !transcriptFreshRef.current
              : speechPendingAtCall?budgetTurnRef.current===budgetTurnAtCall||budgetTurnRef.current===budgetTurnAtCall+1:budgetTurnRef.current===budgetTurnAtCall);
            const editAtCall = navigationRevision();
            let resumeGateAtCall = callResumeConfirmationPendingRef.current;
            const resumeHeardAtCall = resumeGateAtCall && callResumeReplyRef.current.heard();
            const enqueuedAt=performance.now();
            const mode = startsInChat ? "text" : quiet ? "quiet" : nizaModeRef.current==="manos" ? "hands" : "screen";
            let operationTrace:NizaTrace|undefined;
            const snapshot=()=>operationTrace?.snapshot() ?? [];
            // Separar la ficha explícita ya al encolar. Nunca se envían argumentos ni identificadores clínicos.
            const input=decodeOrder(item.arguments);
            const queued=dispatchPlan(item.name,input);
            const explicitScope=queued.explicitPatient;
            let hints:Record<string,unknown>={};
              if(input&&(item.name==="make_budget"&&Array.isArray(input.items)&&input.items.some(r=>r?.price!=null)||
                  item.name==="edit_budget_draft"&&(batchPrices(input).length||input.row&&typeof input.row==="object"&&("unitPrice" in input.row||"priceInput" in input.row))))
                hints.priceProvided=true;
              if(input && clinicOperationsNames.has(item.name) && clinicOperations.current.leavesScreenAlone(input)) hints.agendaMail=true;
              // Se conservan únicamente los indicadores de la acción durante esta llamada.
              if(input)hints={...hints,direction:input.direction,section:input.section,kind:input.kind,operation:input.operation,list:input.list,save:input.save,email:input.email,
                print:input.print,downloadPdf:input.downloadPdf,emit:input.emit,resume:input.resume,differentPerson:input.differentPerson};

            const draftAtCall=item.name==="fill_clinical_document"||item.name==="structure_document_dictation"
              ?pinDocumentDraft(channel,getLiveDocumentHandler(),explicitScope,input?.kind):undefined;
            const responseOutdated=()=>!startsInChat&&inputTurns.staleResponse(message);
            const diagnosticTurn=monitor.voice.bind(message,mode);
            try{review?.target(diagnosticTurn,explicitScope);}catch{/* Solo diagnóstico. */}
            const askVoiceConfirmation:typeof voiceConfirmations.ask=(...args)=>{
              const offer=createVoiceConfirmation(...args);
              monitor.channelEvent("native_confirmation");
              try{review?.ask(offer.confirmationId,offer.question,diagnosticTurn);}catch{/* Solo diagnóstico. */}
              return offer;
            };
            let clinicalMeasure=monitor.begin(item.name,mode,enqueuedAt,snapshot,explicitScope,hints,diagnosticTurn);
            if(clinicalMeasure)pilot?.received(item.call_id,clinicalMeasure.flowId());
            if(item.name==="stop_ui_actions")clinicalMeasure?.step(staleStop?"pause_ignored":pauseSource,"ok");
            try{
              if(review&&clinicalMeasure)review.snapshot(clinicalMeasure.incidentKey(),diagnosticTurn,explicitScope,screenRef.current,item.arguments||"{}");
            }catch{/* La captura privada nunca interviene en la operación. */}
            clinicalMeasure?.causal(startsInChat||budgetTranscriptFinalRef.current?"call_final":"call_partial");
            const observe:Observe=(stage,code,ms)=>{try{clinicalMeasure?.step(stage,code,ms);}catch{/* Solo diagnóstico. */}};
            let enteredQueue=false;
            let activityToken = 0;
            let referenceShown = false;
            let stepId = 0;
            void orchestratorRef.current.enqueue(operationEpoch, () => channelRef.current === channel && channel.readyState === "open", async () => {
              enteredQueue=true;
              clinicalMeasure?.causal("queue_enter");
              if (!recordsReadyRef.current && queued.requiresRecords) {
                await readiness.current.wait(()=>!recordsReadyRef.current&&channel.readyState==="open",16000,false);
                if(channelRef.current!==channel||channel.readyState!=="open"||!orchestratorRef.current.isCurrent(operationEpoch))return;
                // La carga puede abrir la ficha del enlace: la orden parte desde esa pantalla.
                patientAtCall=screenRef.current?.patientId;
                originSection=screenRef.current?.section;
              }
              // Llamada recibida en la pausa: vale si el profesional ya respondió o dio una orden nueva, sin exigir el cierre de la frase.
              if (resumeGateAtCall && initialItem.name !== "stop_ui_actions") {
                const reply=callResumeReplyRef.current;
                let decision:ReturnType<typeof reply.decision>=null;
                for (let waited=0;callResumeConfirmationPendingRef.current&&channel.readyState==="open"&&waited<4000;waited+=50) {
                  decision=reply.decision();
                  if(decision||waited>=2000&&(!reply.heard()||reply.settled()))break;
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                }
                if(!callResumeConfirmationPendingRef.current)decision=callResumeAnswerRef.current;
                const writes=queued.resumeNeedsOrder||listedAtCall.length>0;
                if(decision==="order"&&callResumeConfirmationPendingRef.current)acceptCallResume(true);
                else if(decision==="resume")acceptCallResume();
                if(!callResumeConfirmationPendingRef.current&&callResumeAllows(decision,resumeHeardAtCall,writes))resumeGateAtCall=false;
              }
              // El respaldo solo completa la entrada vigente; no crea otra orden ni repite herramientas.
              // Las lecturas y la preparación conservan sus tiempos normales si no hay captura vinculada.
              if(!startsInChat&&initialItem.name!=="stop_ui_actions"&&!budgetTranscriptFinalRef.current&&transcriptRecovery?.has(budgetTurnRef.current)&&
                !priceAudio.current&&(queued.awaitBackup||!!input&&pendingVoiceConfirmation(initialItem.name,input))){
                const waitingTurn=budgetTurnRef.current;
                clinicalMeasure?.causal("wait_start");
                // Los borradores pueden aprovechar el respaldo ya en curso sin añadir
                // una espera larga ni renovarla por cada herramienta del mismo turno.
                const draftOnly=queued.policy.kind==="draft"&&input?.confirmationId===undefined;
                if(draftOnly&&draftBackupTurn!==waitingTurn){
                  draftBackupTurn=waitingTurn;draftBackupUntil=performance.now()+700;
                }
                await transcriptRecovery.wait(waitingTurn,()=>(!draftOnly||performance.now()<draftBackupUntil)&&turnIsCurrent()&&originScope===handoffScope.current&&
                  patientAtCall===screenRef.current?.patientId&&channelRef.current===channel&&orchestratorRef.current.isCurrent(operationEpoch));
                clinicalMeasure?.causal("wait_end");
                if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
              }
              // Un ruido no borra la orden que el respaldo ya había completado (27-dic-2026, 02:03: odontograma bloqueado). Si trae
              // palabras, ellas deciden; una respuesta a una pregunta nunca se restituye.
              const revoked=revokedOrder;
              if(revoked&&!startsInChat&&queued.restoreOrder){
                const wordless=()=>revokedOrder===revoked&&budgetTurnRef.current===revoked.turn&&!utteranceRef.current.trim()&&
                  turnIsCurrent()&&(revoked.patient===undefined||revoked.patient===screenRef.current?.patientId)&&performance.now()-revoked.at<=30000;
                const settling=()=>performance.now()-localVoiceAt<SEARCH_QUIET_MS||!!transcriptRecovery?.has(budgetTurnRef.current);
                await speechSignal.wait(()=>wordless()&&settling(),4000);
                if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
                if(wordless()&&!settling()){
                  utteranceRef.current=turnAtCall=revoked.text;transcriptFreshRef.current=false;recoveryRevoked=false;revokedOrder=undefined;
                }
              }
              // Una propuesta ambigua puede haber llegado antes de terminar la frase.
              // Resolver solo esa intervención, una vez, antes de comprobar contexto y permisos.
              if(!startsInChat&&!textTransportRef.current&&input&&
                (initialItem.name==="make_budget"||initialItem.name==="edit_budget_draft")&&
                waitedForBudgetDetail!==budgetTurnRef.current&&!budgetTranscriptFinalRef.current&&
                voiceQuestion(initialItem.name,input,utteranceRef.current,[priorVoiceWords],false)){
                const detailTurn=waitedForBudgetDetail=budgetTurnRef.current;
                await speechSignal.wait(()=>turnIsCurrent()&&detailTurn===budgetTurnRef.current&&uninterrupted()&&
                  originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&
                  !budgetTranscriptFinalRef.current&&!!voiceQuestion(initialItem.name,input,utteranceRef.current,[priorVoiceWords],false),700);
                if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
              }
              // Resolver al ejecutar, también cuando la lista anterior estaba en cola.
              const statusCall=requestedItem?.name==="get_budget_operation_status";
              if(!statusCall)statusReader=createBudgetStatusReader();
              const priorList=spokenList?.scope===originScope&&originScope===handoffScope.current?spokenList:null;
              const listedVoice=priorList?.draft;
              if(!statusCall&&requestedItem?.name!=="save_budget_draft"||explicitScope!==undefined&&explicitScope!==listedVoice?.patientId)spokenList=null;
              const recoveredStatusDraft=statusCall?listedVoice?.draftId??budgetDraftIdRef.current:null;
              const recoveredStatusPatient=recoveredStatusDraft?listedVoice?.patientId??budgetDraftPatientRef.current:null;
              // Una sola espera por intervención, incluso si el modelo insiste en consultar estado.
              const waitStatus=statusCall&&(!!recoveredStatusDraft||listedAtCall.length>0)&&
                !budgetTranscriptFinalRef.current&&(speechPendingAtCall||!!utteranceRef.current.trim())&&waitedForSpeech!==speechCountRef.current;
              if(waitStatus)waitedForSpeech=speechCountRef.current;
              if(waitStatus||!statusCall&&!draftRoute&&listedAtCall.length)await speechSignal.wait(()=>turnIsCurrent()&&!phraseDone(),6000);
              const attempted=budgetSaveAttemptTurnRef.current===budgetTurnRef.current;
              const currentOrder=turnIsCurrent()&&phraseDone();
              // Una confirmación ya identifica borrador y revisión. La lista visible no
              // debe reemplazar esos argumentos ni eliminar su confirmationId.
              const explicitBudgetConfirmation=requestedItem?.name==="save_budget_draft"&&(()=>{
                try{return isExactPendingPriceConfirmation(JSON.parse(requestedItem.arguments||"{}"),budgetSaveConfirmationRef.current,budgetPricesAskedRef.current);}catch{return false;}
              })();
              const listOrder=!draftRoute&&currentOrder&&!explicitBudgetConfirmation&&(!statusCall||!attempted&&(!explicitScope||explicitScope===patientAtCall))&&
                (!priorList||!statusCall&&requestedItem?.name!=="save_budget_draft")
                ?listedBudgetOrder(utteranceRef.current,listedAtCall):null;
              const listTarget=listOrder?.drafts.length===1?listOrder.drafts[0]:null;
              const lateRecover=!recoverBudgetSave&&!listOrder&&statusCall&&currentOrder&&(()=>{
                try {
                  return !activeDialog()&&patientAtCall===screenRef.current?.patientId&&
                    (patientAtCall===undefined||patientAtCall===recoveredStatusPatient)&&
                    recoverSaveFromBudgetStatus(utteranceRef.current,JSON.parse(requestedItem.arguments||"{}"),recoveredStatusDraft,recoveredStatusPatient,attempted);
                }
                catch { return false; }
              })();
              const mailContext=()=>({scope:originScope,pause:pauseAtCall,turn:budgetTurnRef.current,patient:patientAtCall});
          const budgetMailCurrent=()=>turnIsCurrent()&&!responseOutdated()&&!inputTurns.finalContradicted()&&
            !uiPausedRef.current&&!clinicalTookVoice()&&uninterrupted()&&
            originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId;
          const mailOrder=()=>budgetMailCurrent()&&(startsInChat||budgetTranscriptFinalRef.current)&&
            !transcriptFreshRef.current?utteranceRef.current:"";
          const mailRoute=!listOrder&&!lateRecover&&input&&budgetMailCurrent()
            ?mailHandoff.route(initialItem.name,input,mailOrder(),mailContext()):undefined;
          const resumeMail=mailRoute&&mailRoute!=="stop"?mailRoute:undefined;
          const item=resumeMail?{...initialItem,name:"prepare_budget_email",arguments:JSON.stringify(resumeMail)}:listOrder?{...initialItem,name:listOrder.action==="save"?"save_budget_draft":"discard_budget_draft"}:lateRecover?{...initialItem,name:"save_budget_draft"}:initialItem;
              if(initialItem.name!==item.name){
                clinicalMeasure?.redirect();
                clinicalMeasure=monitor.begin(item.name,mode,enqueuedAt,snapshot,listTarget?.patientId??explicitScope,hints,diagnosticTurn);
                clinicalMeasure?.causal("queue_enter");
              }
              const listCurrent=()=>!activeDialog()&&sameListedBudgetDrafts(listedAtCall,visibleListedBudgetDrafts(document,screenRef.current?.patientId));
              const mobileStep = mobileSession ? mobileToolProgress(item.name) : null;
              if (mobileStep) setMobileProgress(mobileStep);
              const diagnosticStarted=performance.now();
              const trace=new NizaTrace(item.name,diagnosticStarted-enqueuedAt);
              operationTrace=trace;
              let serverReturned=false,serverProcessed=false;
              let output = "No se pudo verificar el resultado. Comprueba la ficha antes de volver a intentar.";
              let closeAfterHandoff=false;
              // Sin ventanas emergentes: el «sí» hablado llega como confirmationId y los cuadros de la app se vuelven preguntas.
              const opening=item.name==="open_patient_record";
              const rejectRecord=(reason:Parameters<Observe>[0])=>{if(opening)observe(reason,"blocked");};
              const parsed=item.arguments===initialItem.arguments?input:decodeOrder(item.arguments);
              const parsedInput=!!parsed;
              const {args:plainArgs,declared}=splitDeclaredAnswer(parsed??{});
              let callArgs:Record<string,unknown>={...plainArgs};
              trace.add("input",parsedInput?"ok":"blocked");
              // Pedir «prepare» para un cambio que la orden ya autoriza no agrega una pregunta.
              if(item.name==="manage_clinic_operations"&&callArgs.action==="prepare"&&callArgs.reviewId===undefined&&callArgs.confirmationId===undefined&&canExecuteDirectly(String(callArgs.operation),callArgs.fields&&typeof callArgs.fields==="object"?callArgs.fields as Record<string,unknown>:{}))
                callArgs={...callArgs,action:"execute"};
              if(item.name==="remove_agenda_block")callArgs=listedDay.withSeriesReason(callArgs,originScope);
              // Quitar únicamente los datos redundantes cotejados con la revisión
              // local antes de comparar la propuesta en voz recuperada y en chat.
              const matchClinicProposal=clinicOperationsNames.has(item.name)?clinicOperations.current.matchesProposal:undefined;
              if(matchClinicProposal)callArgs=clinicOperations.current.confirmationArgs(callArgs);
              if(startsInChat&&callArgs.confirmationId!==undefined)
                callArgs=chatOrder(item.name,callArgs,chatOffer?.name===item.name||pendingVoiceConfirmation(item.name,callArgs));
              const requestedArgs=callArgs;
              let dispatch=dispatchPlan(item.name,parsedInput?callArgs:undefined);
              let policy=dispatch.policy;
              // La respuesta puede llegar antes de que el proveedor entregue las palabras.
              // La excepción es central y solo se permite para el permiso exacto de esta
              // conexión; una respuesta antigua, otro destino o un parcial no lo autorizan.
              let lateConfirmationStop: {blocked:true;executed:false;saved:false;reason:"transcript_pending"|"confirmation_changed";message:string}|undefined;
              // El presupuesto sin valor conserva su propia verificación de audio completo vinculada a la revisión.
              const priceAudioConfirmation=item.name==="save_budget_draft"&&isExactPendingPriceConfirmation(callArgs,budgetSaveConfirmationRef.current,budgetPricesAskedRef.current);
              const voiceInput=!startsInChat&&!textTransportRef.current;
              const singleDay=singleAgendaChange(item.name,callArgs);
              // 2e2c62ee y 9a619963. Resolver el silencio o el final pendiente
              // ANTES de exigirlo. La espera no convierte ruido en un «sí».
              if(voiceInput&&singleDay&&transcriptFreshRef.current){
                const current=()=>turnIsCurrent()&&uninterrupted()&&!responseOutdated()&&
                  !inputTurns.finalContradicted()&&originScope===handoffScope.current&&
                  patientAtCall===screenRef.current?.patientId&&channelRef.current===channel&&
                  channel.readyState==="open"&&orchestratorRef.current.isCurrent(operationEpoch);
                const since=performance.now();
                await speechSignal.wait(()=>current()&&transcriptFreshRef.current&&
                  pendingSpeechWindow(performance.now()-since,true,noiseTimerRef.current!==null),WORDLESS_NOISE_MS+1600);
                if(channelRef.current!==channel||channel.readyState!=="open"||!orchestratorRef.current.isCurrent(operationEpoch))return;
                const turn=budgetTurnRef.current;
                if(current()&&transcriptRecovery?.has(turn))await transcriptRecovery.wait(turn,current);
                if(channelRef.current!==channel||channel.readyState!=="open"||!orchestratorRef.current.isCurrent(operationEpoch))return;
              }
              const stableContext=()=>voiceInput&&originScope===handoffScope.current&&
                patientAtCall===screenRef.current?.patientId&&editAtCall===navigationRevision()&&
                settledContext({text:utteranceRef.current,current:turnIsCurrent(),fresh:transcriptFreshRef.current,
                  stale:responseOutdated(),ended:draftEndTurnRef.current===budgetTurnRef.current&&draftSpeechEndRef.current>0&&
                    Date.now()-draftSpeechEndRef.current<=10000,quiet:speechSettled(SEARCH_QUIET_MS)&&Date.now()-draftSpeechEndRef.current>=SEARCH_QUIET_MS});
              const declinesHere=()=>declinesAction(policy.tool,utteranceRef.current);
              const withdrawn=()=>voiceInput&&(voiceWithdrawal(policy.tool,policy.kind,utteranceRef.current)||
                item.name==="fill_new_patient_form"&&callArgs.save===true&&declinesClinicalWrite(utteranceRef.current)&&/^\s*no[.! ,]*$/i.test(utteranceRef.current));
              // Una orden directa ya aceptada sigue en pie aunque después se oiga otra cosa. La detienen un «no», una corrección
              // u otra ficha. Las que llevan un permiso se juzgan con su propia pregunta (`accepted`).
              const orderHolds=()=>voiceInput&&(policy.kind==="effect"||policy.kind==="draft")&&
                typeof callArgs.confirmationId!=="string"&&orderUnchanged(policy.tool);
              // El destino implícito de un guardado por voz pertenece a la llamada,
              // no al borrador que pueda quedar activo cuando salga de la cola.
              const savingDocument=voiceInput&&policy.tool==="document_save";
              const sameDraft=()=>draftStillCurrent(draftAtCall,channel,getLiveDocumentHandler(),callArgs);
              const documentCurrent=()=>policy.tool!=="document_save"||sameDraft()&&(!savingDocument||
                withdrawalsAtCall===reviewWithdrawalsRef.current&&!transcriptFreshRef.current&&
                !withdrawsReviewSave(utteranceRef.current));
              const reviewCall=item.name==="save_clinical_review";
              const voiceReview=voiceInput&&reviewCall;
              const commandNow=(audit?:ReviewGateAudit)=>{
                const staleReason:ReviewGateReason|undefined=responseOutdated()?"review_provider_stale":!turnIsCurrent()?"review_turn_stale":
                  originScope!==handoffScope.current?"review_scope_changed":voiceInput&&!inputTurns.replyInWindow()?"review_reply_window":undefined;
                return voiceConfirmations.orderFor(item.name,callArgs,{
                  turn:budgetTurnRef.current,scope:handoffScope.current,text:utteranceRef.current,
                  stale:!!staleReason,fresh:transcriptFreshRef.current,final:budgetTranscriptFinalRef.current
                },reason=>audit?.(reason==="review_provider_stale"&&staleReason?staleReason:reason));
              };
              const initialOrder=parsedInput&&reviewCall?commandNow():undefined;
              const replay=reviewCall&&lastDirectSave&&lastDirectSave.scope===handoffScope.current&&
                originScope===handoffScope.current&&lastDirectSave.patientId===patientAtCall&&patientAtCall===screenRef.current?.patientId&&
                callArgs.patientId===patientAtCall&&callArgs.reviewId===lastDirectSave.reviewId&&callArgs.revision===lastDirectSave.revision&&
                (callArgs.confirmationId===undefined||callArgs.confirmationId===lastDirectSave.permission)&&!responseOutdated()
                  ?alreadySavedReview(liveDictationBridge.readReview(patientAtCall,lastDirectSave.reviewId)):null;
              // La misma compuerta para toda pregunta que espera un «sí» (odontograma, periodontograma, correos, anulaciones…).
              // Un texto dictado («Motivo del rechazo») viaja en `answer`: es contenido, no un «sí», y sigue por sus controles.
              // Si la transcripción sí cerró, lo que no se guarda en la ficha sigue por sus controles de siempre.
              const recordSave=savesToRecord(item.name)||reviewReplyRef.current.savesRecord(callArgs.confirmationId);
              // En chat, un permiso del modelo no sustituye el mensaje del profesional.
              // Las revisiones del coordinador y el desbloqueo se cotejan por sus propias rutas.
              if(startsInChat&&parsedInput&&!reviewCall&&!priceAudioConfirmation&&item.name!=="discard_budget_draft"&&
                item.name!=="remove_agenda_block"&&callArgs.answer===undefined){
                const offered=chatAnswer(callArgs.confirmationId===undefined?chatOffer?.id:callArgs.confirmationId,
                  declared==="accepts"&&trustsAnswer(item.name,callArgs));
                const answered=offered?.name===item.name&&originScope===handoffScope.current&&turnIsCurrent()&&
                  patientAtCall===screenRef.current?.patientId&&declared!=="changes"&&declared!=="rejects";
                const repeated=answered&&offered?repeatProposal(item.name,callArgs,offered,matchClinicProposal):undefined;
                if(repeated)callArgs=repeated;
                else if(callArgs.confirmationId!==undefined&&(!answered||clinicOperationsNames.has(item.name))){
                  lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                    message:"No se aplicó el cambio. La respuesta escrita no confirmó esta propuesta. Conserva lo preparado y revisa la última indicación."};
                  observe("confirmation_mismatch","blocked");
                }
              }
              // Contestó «sí» a las piezas dictadas y Niza repitió la marca sin decir a qué pregunta responde.
              if(item.name==="mark_teeth"&&parsedInput&&dictatedChart&&callArgs.confirmationId===undefined&&patientAtCall===dictatedChart.patientId&&
                reviewReplyRef.current.agreed(dictatedChart.id))callArgs={...callArgs,confirmationId:dictatedChart.id};
              if(voiceInput&&parsedInput&&isDelivery(policy.tool)){
                if(item.name==="send_budget_email"){
                  const mail=voiceConfirmations.pendingBudgetMail(callArgs,patientAtCall);
                  // Recuperar la pregunta exacta no la confirma. La respuesta sigue por el mismo control
                  // aunque la herramienta llegue antes de la transcripción o sin el identificador.
                  if(mail)callArgs=mail;
                  else if(callArgs.confirmationId!==undefined)lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                    message:"No se vinculó la respuesta al correo vigente. No se envió nada. Revisa el presupuesto antes de continuar."};
                }else{
                  const asked=voiceConfirmations.repeatedDelivery(item.name,callArgs,patientAtCall);
                  if(asked&&reviewReplyRef.current.answered(asked))callArgs={...callArgs,confirmationId:asked};
                }
              }
              // Cobrar, eliminar, anular…: si Niza repite la misma orden sin decir que ya preguntó, vale el «sí» ya oído a esa pregunta.
              // Sin un «sí» claro no se vincula nada y se pregunta como siempre.
              if(voiceInput&&parsedInput&&!reviewCall&&!isDelivery(policy.tool)&&item.name!=="save_budget_draft"&&item.name!=="make_budget"){
                const repeated=voiceConfirmations.repeatedOrder(item.name,callArgs,patientAtCall,matchClinicProposal);
                // La llamada puede adelantarse a las palabras de la respuesta.
                await speechSignal.wait(()=>!!repeated&&reviewReplyRef.current.answered(repeated.confirmationId)&&reviewReplyRef.current.wordless,1500);
                if(repeated&&(item.name==="remove_agenda_block"||reviewReplyRef.current.agreed(repeated.confirmationId)))callArgs=repeated;
                // Aún sin transcripción, asociar solo el ID para que la compuerta
                // espere la respuesta. La propuesta no se aplica hasta cotejarla.
                else if(repeated&&matchClinicProposal&&reviewReplyRef.current.awaits(repeated.confirmationId))
                  callArgs={...callArgs,confirmationId:repeated.confirmationId};
                else if(item.name==="remove_agenda_block"&&callArgs.confirmationId===undefined){
                  const prior=voiceConfirmations.active();
                  if(prior?.name===item.name&&prior.origin?.patient!==patientAtCall)voiceConfirmations.revoke();
                }
              }
              // El «sí» a un bloqueo preguntado vale para los datos exactos de esa pregunta, aunque Niza repita la llamada abreviada.
              let unlockAccepted=false;
              if(item.name==="remove_agenda_block"&&parsedInput&&callArgs.removeScope!=="series"){
                if(voiceInput)callArgs=voiceConfirmations.unlockAnswer(callArgs,patientAtCall)??callArgs;
                else if(startsInChat){
                  const o=chatAnswer(callArgs.confirmationId??chatOffer?.id,declared==="accepts"&&trustsAnswer(item.name,callArgs));
                  unlockAccepted=o?.name===item.name&&callArgs.answer===undefined&&sameUnlockAsked(o.args,o.origin,callArgs);
                  // Sin un «sí» escrito a esa pregunta no hay permiso: se vuelve a juzgar la frase.
                  callArgs=o&&unlockAccepted?{...o.args,confirmationId:o.id}:withoutVoiceConfirmation(callArgs);
                }
              }
              // «Sí, muéstramelo» ya es la petición: no necesita además el permiso de la pregunta.
              if(viewOfferRef.current&&callArgs.confirmationId===viewOfferRef.current&&explicitMobileDisplay(utteranceRef.current))callArgs=withoutVoiceConfirmation(callArgs);
              const deliveryReply=voiceInput&&isDelivery(policy.tool)&&typeof callArgs.confirmationId==="string";
              // La misma respuesta de desbloqueo debe pasar por los mismos controles
              // tanto si Live cerró la frase como si llegó por el respaldo de audio.
              const unlockReply=voiceInput&&item.name==="remove_agenda_block"&&parsedInput&&
                (callArgs.confirmationId!==undefined||callArgs.answer!==undefined);
              // Niza ya interpretó la respuesta. Para lo que se puede deshacer, aquí se comprueban hechos, no la forma del «sí».
              const declaredYes=declared==="accepts"&&trustsAnswer(item.name,callArgs);
              // Solo que Niza informó la respuesta y cuál fue el resultado; nunca las palabras.
              if(declared)observe("answer_declared",declaredYes?"ok":"uncertain");
              if(voiceInput)reviewReplyRef.current.trust(callArgs.confirmationId,declaredYes);
              const declinedByNiza=declared==="rejects"||declared==="changes";
              const answerCall=deliveryReply||unlockReply||voiceInput&&!reviewCall&&!priceAudioConfirmation&&parsedInput&&callArgs.answer===undefined&&reviewReplyRef.current.awaits(callArgs.confirmationId)&&
                (recordSave||declared!==undefined||!budgetTranscriptFinalRef.current||transcriptFreshRef.current||!!reviewReplyRef.current.problem(String(callArgs.confirmationId)));
              if(declinedByNiza&&!answerCall&&callArgs.confirmationId!==undefined)
                lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                  message:"No aceptó la propuesta y no se hizo nada. Si cambió un dato, repite la llamada con el dato nuevo y sin confirmationId."};
              const reportGate=(gate:Parameters<typeof reportReviewGate>[1],reason?:ReviewGateReason,ms=0)=>{
                if((reviewCall||answerCall)&&!replay)reportReviewGate(observe,gate,reason,budgetTranscriptFinalRef.current,transcriptFreshRef.current,ms);
              };
              let bindingReason:ReviewGateReason|undefined;
              const boundReview=reviewCall&&parsedInput?(initialOrder?.id??voiceConfirmations.bindReview(callArgs,reason=>{bindingReason=reason;})):undefined;
              const answerId=answerCall?String(callArgs.confirmationId):boundReview;
              let directReview=false;
              // Una orden ya aceptada no se pierde por ruido ni por un «gracias» mientras se relee la ficha:
              // la retiran un «no», una corrección, «detente» o el cambio de ficha.
              let accepted:ReviewAnswer|undefined;
              const acceptReview=()=>{accepted={turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current};};
              const reviewStands=()=>!!accepted&&!!answerId&&originScope===handoffScope.current&&
                patientAtCall===screenRef.current?.patientId&&uninterrupted()&&
                reviewSaveStands(accepted,{turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current});
              if(boundReview&&callArgs.confirmationId===undefined)callArgs={...callArgs,confirmationId:boundReview};
              const observeCapture=()=>{
                observe(!recoveryValid()||!transcriptRecovery?"capture_unavailable":transcriptRecovery.captureStage(answerId),"uncertain");
              };
              if((voiceReview||answerCall)&&parsedInput){
                // Una respuesta a un envío exige una afirmación del profesional vinculada
                // a la pregunta vigente. El modelo no puede contestar por él.
                const started=performance.now();
                const reply=reviewReplyRef.current;
                const problem=():ReviewGateReason|undefined=>{
                  if(!answerId)return bindingReason??"review_order_binding";
                  if(deliveryReply&&callArgs.answer!==undefined)return "review_model_answer";
                  if(item.name==="send_budget_email"){
                    const invalid=voiceConfirmations.budgetMailProblem(callArgs,patientAtCall);
                    if(invalid)return invalid;
                    if(inputTurns.finalContradicted())return "review_order_binding";
                    if(recoveredAuthorityTurn===budgetTurnRef.current&&recoveredAuthorityScope!==recoveryScope())return "review_recovered_scope";
                    if(!reply.problem(answerId)&&!reply.budgetMailAt(answerId,budgetTurnRef.current))return "review_reply_not_affirmative";
                  }
                  // Lo que se oye después de la respuesta ya se coteja en `reply.problem`: una conversación no deja vieja la aceptación.
                  if(responseOutdated()&&!(declaredYes&&!reply.problem(answerId)))return "review_provider_stale";
                  if(originScope!==handoffScope.current)return "review_scope_changed";
                  if(reviewCall&&explicitScope!==patientAtCall||patientAtCall!==screenRef.current?.patientId)return "review_screen_target";
                  if(declinesHere()||declinedByNiza)return "review_declined";
                  if(declared==="unclear"&&!reply.scopedAgreement(answerId))return "review_reply_not_affirmative";
                  if(!inputTurns.replyInWindow())return "review_reply_window";
                  if(unlockReply){
                    if(recoveredAuthorityTurn===budgetTurnRef.current&&recoveredAuthorityScope!==recoveryScope())return "review_recovered_scope";
                    const invalid=voiceConfirmations.unlockProblem(callArgs,patientAtCall);
                    if(invalid)return invalid;
                  }
                  return reply.problem(answerId);
                };
                const answering=()=>!!answerId&&!!transcriptRecovery&&(transcriptRecovery.has(budgetTurnRef.current)||transcriptRecovery.receiving(answerId));
                const undecided=()=>{
                  const reason=problem();
                  // Otra voz cortó la respuesta: antes de actuar, saber si negaba.
                  if(!reason&&transcriptRecovery?.hearingCut())return true;
                  // Una voz recién oída puede ser un «no»: sus palabras tienen un momento para llegar.
                  if(!reason&&(unlockReply||item.name==="close_window"||priceOffer?.id===answerId&&!!priceOffer||isDelivery(policy.tool))&&answering())return true;
                  return reason==="review_turn_same"||reason==="review_reply_not_affirmative"||!reason&&(transcriptFreshRef.current||performance.now()-localVoiceAt<1500||!speechSettled(600)||reply.wordless&&answering());
                };
                // Si se perdió el respaldo por solapamiento, la misma llamada puede
                // recibir el final nativo tardío. Nunca inferir el sí del solapamiento.
                const lateBudgetAnswer=()=>item.name==="send_budget_email"&&!!answerId&&
                  !budgetTranscriptFinalRef.current&&reply.answered(answerId)&&
                  problem()==="review_reply_not_affirmative"&&
                  transcriptRecovery?.captureStage(answerId)==="capture_overlap";
                while(!replay&&undecided()&&performance.now()-started<(answering()&&(reply.wordless||unlockReply||isDelivery(policy.tool)||!!problem())?recoveryDeadlineMs:transcriptFreshRef.current||transcriptRecovery?.hearingCut()||lateBudgetAnswer()?4500:2500)){
                  if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                }
                const reason=replay?"review_order_binding":problem()??
                  ((unlockReply||item.name==="close_window"||priceOffer?.id===answerId&&!!priceOffer||isDelivery(policy.tool))&&answering()?"review_final_missing":undefined);
                const waited=performance.now()-started;
                if(!reason){
                  directReview=true;if(reviewCall||recordSave)acceptReview();else reply.grant(answerId!);
                  budgetTurnAtCall=budgetTurnRef.current;turnAtCall=utteranceRef.current;lateConfirmationBound=true;
                  reportGate("review_gate_late",undefined,waited);
                  observe("confirmation_direct","ok",waited);
                }else{
                  const unanswered=reason==="review_turn_same";
                  const unclear=unanswered||reason==="review_reply_not_affirmative"||reason==="review_final_missing"||
                    unlockReply&&reason==="review_reply_question";
                  const closingWindow=item.name==="close_window";
                  const budgetReply=item.name==="send_budget_email";
                  const askAgain=!closingWindow&&answerCall&&unclear&&(!unlockReply||voiceConfirmations.clarifyUnlock(answerId))&&
                    (!budgetReply||voiceConfirmations.clarifyBudgetMail(answerId));
                  if(askAgain)inputTurns.asked();
                  if(unlockReply&&!unclear&&voiceConfirmations.active()?.id===answerId)voiceConfirmations.revoke();
                  lateConfirmationStop={blocked:true,executed:false,saved:false,reason:unanswered?"transcript_pending":"confirmation_changed",
                    message:closingWindow
                      ?"La ventana sigue abierta. Conserva los cambios y espera una nueva indicación sin repetir la pregunta ni usar otro control."
                      :budgetReply&&!askAgain
                      ?unclear?"El correo sigue pendiente. Espera la respuesta sin repetir la pregunta ni preparar otro correo."
                        :"No se envió el correo. No repitas la acción. Si hay una nueva orden, verifica la revisión antes de confirmarla."
                      :unlockReply&&!askAgain
                      ?unclear?"No ejecuté el desbloqueo. Espera otra respuesta en silencio, sin repetir la pregunta ni la acción."
                        :"Esta llamada no ejecutó el desbloqueo. No la repitas. Ante una nueva solicitud, consulta los bloqueos y confirma el alcance."
                      :askAgain
                      ?(unanswered?"No se oyó la respuesta y no se hizo nada. Dilo y vuelve":reason==="review_reply_question"?"Hizo una pregunta y no se hizo nada. Contéstala en una frase y vuelve":"No hubo un «sí» claro y no se hizo nada. Vuelve")+" a preguntar una sola vez; luego espera en silencio. "+reply.asks
                      :unanswered
                      ?"Todavía no se oyó una respuesta a la pregunta. Lo preparado sigue intacto; espera la respuesta sin repetir la acción."
                      :"La respuesta no autoriza guardar o cambió la propuesta. Conserva lo preparado: aplica la corrección si la hubo y pregunta una sola vez por la versión vigente."};
                  if(!replay){
                    if(askAgain)observeCapture();
                    if(unanswered){
                      try{review?.unanswered(answerId!,diagnosticTurn);}catch{/* Solo diagnóstico. */}
                    }
                    reportGate("review_gate_late",reason,waited);
                    observe(unanswered?"confirmation_incomplete":"confirmation_mismatch","blocked",waited);
                  }
                }
              }
              // La transcripción pudo cerrar dentro de la espera anterior. Volver a
              // vincular la orden original antes de reservar o consumir el permiso.
              if(voiceInput&&matchClinicProposal&&!lateConfirmationStop&&callArgs.confirmationId!==undefined&&
                !clinicOperations.current.leavesScreenAlone(callArgs)){
                const exact=voiceConfirmations.repeatedOrder(item.name,{...requestedArgs,confirmationId:callArgs.confirmationId},patientAtCall,matchClinicProposal);
                if(exact&&reviewReplyRef.current.agreed(exact.confirmationId)&&originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId)
                  callArgs=exact;
                else {
                  lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                    message:"No se aplicó el cambio. Confirma solo la propuesta vigente. Si cambió un dato, corrígelo con prepare y su reviewId sin usar el permiso anterior."};
                  observe("confirmation_mismatch","blocked");
                }
              }
              // Una orden directa (ingresar un paciente, agendar…) no espera un «sí»: la llamada de Niza basta, llegue o no el cierre
              // y venga o no del respaldo de audio. Solo se detiene ante una negativa o si no quedó ninguna palabra vigente.
              // En un ingreso o un campo dictado, «no» puede ser contenido («no tiene teléfono») y no una negativa («no lo registres»).
              const directOrder=policy.kind==="effect"&&typeof callArgs.confirmationId!=="string";
              const orderWithdrawn=directOrder&&(withdrawn()||(!["fill_new_patient_form","update_patient_contact"].includes(item.name)&&declinesHere()));
              // Las preguntas que no pasan por la compuerta conservan su requisito de final.
              // Un texto dictado («Motivo del rechazo») basta con que la respuesta a esa pregunta se haya oído y asentado.
              const dictatedAnswer=()=>callArgs.answer!==undefined&&reviewReplyRef.current.dictated(String(callArgs.confirmationId))&&phraseDone();
              if(voiceInput&&callArgs.answer!==undefined&&reviewReplyRef.current.awaits(callArgs.confirmationId))
                await speechSignal.wait(()=>turnIsCurrent()&&!phraseDone(),2500);
              // El modelo no puede convertir una confirmación en un campo de texto.
              // Solo se transcribe el contenido de un prompt real en la misma ficha.
              if(plainArgs.answer!==undefined||promptId!==undefined&&callArgs.confirmationId===promptId){
                const spoken=voiceInput?voiceConfirmations.active():undefined;
                const samePatient=patientAtCall===screenRef.current?.patientId&&
                  (startsInChat?chatOffer?.patient===patientAtCall:!!spoken?.origin&&spoken.origin.patient===patientAtCall);
                if(!exactPromptAnswer(promptId,item.name,callArgs,startsInChat?chatOffer:spoken,{
                  turn:budgetTurnRef.current,scope:handoffScope.current,text:utteranceRef.current,
                  final:startsInChat||voiceInput&&dictatedAnswer(),fresh:transcriptFreshRef.current,
                  stale:!samePatient||originScope!==handoffScope.current||!turnIsCurrent()||responseOutdated()||
                    voiceInput&&!inputTurns.replyInWindow()
                })){
                  lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                    message:"Esta llamada no corresponde a un texto que haya pedido la aplicación. Conserva la propuesta y espera la respuesta del profesional."};
                  observe("review_model_answer","blocked");
                }
              }
              if(!voiceReview&&!answerCall&&!lateConfirmationStop&&voiceInput&&!priceAudioConfirmation&&!budgetTranscriptFinalRef.current&&!dictatedAnswer()&&
                (pendingVoiceConfirmation(item.name,callArgs)||recoveryRevoked&&policy.kind==="effect"&&
                  (!directOrder||orderWithdrawn||transcriptFreshRef.current||!utteranceRef.current.trim()))){
                lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"transcript_pending",
                  message:"La respuesta de voz todavía no llegó completa. Conserva lo preparado y espera la confirmación final."};
                observe("causal_final_required","blocked");
                observe("confirmation_incomplete","blocked");
              }
              if(!voiceReview&&!answerCall&&!lateConfirmationStop&&voiceInput&&!priceAudioConfirmation&&recoveredAuthorityTurn===budgetTurnRef.current){
                const hasId=typeof callArgs.confirmationId==="string";
                let reason:ReviewGateReason|undefined=recoveredAuthorityScope!==recoveryScope()?"review_recovered_scope":
                  orderWithdrawn||policy.kind==="effect"&&!directOrder&&declinesHere()?"review_declined":
                  hasId&&patientAtCall!==screenRef.current?.patientId?"review_screen_target":
                  hasId&&!inputTurns.replyInWindow()?"review_reply_window":undefined;
                if(!reason&&hasId&&plainArgs.answer===undefined&&!voiceConfirmations.matchesRecovered(item.name,callArgs,{
                  turn:budgetTurnRef.current,scope:handoffScope.current,stale:responseOutdated(),text:utteranceRef.current,
                  fresh:transcriptFreshRef.current,final:budgetTranscriptFinalRef.current
                },failed=>{reason=failed;}))reason??="review_order_binding";
                if(hasId)reportReviewGate(observe,"review_gate_recovered",reason,budgetTranscriptFinalRef.current,transcriptFreshRef.current);
                if(reason){
                  lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                    message:"La respuesta recuperada no confirma esta misma operación y destino con un permiso exacto. Conserva lo preparado. Pide una orden nueva explícita o la confirmación de la propuesta exacta; no repitas la escritura."};
                  observe("confirmation_mismatch","blocked");
                }
              }
              // En el chat escrito, la orden completa del profesional autoriza la propuesta exacta.
              let orderReason:ReviewGateReason|undefined;
              const order=parsedInput?commandNow(reason=>{orderReason=reason;}):undefined;
              const denied=policy.kind==="effect"&&typeof callArgs.confirmationId==="string"&&declinesHere();
              if(!lateConfirmationStop&&(denied||reviewCall&&!directReview&&(!boundReview||order?.id!==boundReview||
                explicitScope!==patientAtCall||patientAtCall!==screenRef.current?.patientId))){
                lateConfirmationStop={blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                  message:"Comprueba el estado de esta revisión. Si sigue pendiente, pide solo su confirmación. No vuelvas a dictar ni guardar automáticamente."};
                if(!replay){
                  if(reviewCall){
                    reportGate("review_gate_order",denied?"review_declined":!boundReview?bindingReason??orderReason??"review_order_binding":
                      !order?orderReason??"review_order_binding":order.id!==boundReview?"review_order_binding":"review_screen_target");
                    observe(denied?"order_declined":!boundReview?"order_proposal":!order?"order_reply":"order_target","blocked");
                  }
                  observe("confirmation_mismatch","blocked");
                }
              }
              if(reviewCall&&order&&!directReview&&!lateConfirmationStop){
                turnAtCall=order.text;
                budgetTurnAtCall=order.turn;
                lateConfirmationBound=true;
                acceptReview();
                reportGate("review_gate_order");
                observe("order_confirmed","ok");
              }
              const background=mobileSession && (!!recoveredRead || policy.kind==="read");
              if(readOnlyCall(item.name,callArgs)||recoveredRead)observe("background_read","ok");
              if(agendaPath)observe("agenda_redirect","ok");
              if(recoveredRead)observe("read_redirect","ok");
              if(item.name==="find_patient" || item.name===SELECT_ENGINE && callArgs.patient)recentSearch=undefined;
              const rememberSearch=(data:unknown)=>{
                const id=uniqueRecordId(data);
                if(id && !mobileSession && turnIsCurrent() && !transcriptFreshRef.current && !responseOutdated() &&
                  editAtCall===navigationRevision() && searchWords===utteranceRef.current && (budgetTranscriptFinalRef.current||stableContext()) && originScope===handoffScope.current && patientAtCall===screenRef.current?.patientId)
                  recentSearch={id,revision:editAtCall,partial:searchStartedFinal?undefined:searchWords,turn:budgetTurnRef.current,scope:originScope,screen:patientAtCall,at:performance.now()};
              };
              if(opening){
                if(!parsedInput)rejectRecord("record_input");
                const hit=recentSearch;
                recentSearch=undefined;
                callArgs=recordArguments(callArgs,parsedInput && hit && hit.turn===budgetTurnRef.current &&
                  hit.scope===handoffScope.current && hit.screen===screenRef.current?.patientId && hit.revision===navigationRevision() &&
                  (hit.partial===undefined||(stableContext()||budgetTranscriptFinalRef.current&&!transcriptFreshRef.current&&!responseOutdated())&&hit.partial===utteranceRef.current) &&
                  turnIsCurrent() && performance.now()-hit.at<15000 ? hit.id : undefined);
              }
              if(draftRoute)observe("budget_view_route","ok");
              if(recoverNewBudget||recoverNamedBudget)callArgs={patientId:callArgs.patientId};
              // Se conserva el borrador o la ficha que nombró el modelo; la sesión solo completa lo que falte.
              if(recoverBudgetSave||lateRecover)callArgs=editorClickSave?{}:recoveredStatusDraft&&recoveredStatusPatient!==null
                ?{draftId:recoveredStatusDraft,patientId:recoveredStatusPatient,...(listedVoice?{revision:listedVoice.revision}:{})}
                :{...(typeof callArgs.draftId==="string"?{draftId:callArgs.draftId}:{}),
                ...(typeof callArgs.patientId==="number"?{patientId:callArgs.patientId}:typeof callArgs.draftId!=="string"&&budgetDraftPatientRef.current!==null?{patientId:budgetDraftPatientRef.current}:{})};
              // El canal puede emitir save directamente sin repetir el identificador leído.
              const directFromList=item.name==="save_budget_draft"&&priorList&&!listOrder&&!editorKeyAtCall&&!lateRecover&&
                callArgs.draftId==null&&callArgs.patientId==null;
              const listConflict=directFromList&&(!listedVoice||patientAtCall!==undefined&&listedVoice.patientId!==patientAtCall);
              if(item.name==="save_budget_draft"&&listedVoice&&!listOrder&&!editorKeyAtCall&&!listConflict&&
                (callArgs.draftId==null||callArgs.draftId===listedVoice.draftId)&&(callArgs.patientId==null||callArgs.patientId===listedVoice.patientId))
                callArgs={...callArgs,draftId:listedVoice.draftId,patientId:listedVoice.patientId,revision:callArgs.revision??listedVoice.revision};
              // Una referencia singular a la lista prevalece sobre el último borrador recordado.
              if(listOrder)callArgs=listTarget?{draftId:listTarget.draftId,patientId:listTarget.patientId}:{patientId:patientAtCall};
              const newKind=item.name==="fill_clinical_document"?explicitNewDocumentKind(utteranceRef.current):undefined;
              if(newKind){
                callArgs=newDocumentArgs(callArgs,newKind,screenRef.current?.patientId);
                dispatch=dispatchPlan(item.name,callArgs);
                policy=dispatch.policy;
              }
              const recordsMissing = !recordsReadyRef.current && dispatch.requiresRecords;
              if (recordsMissing || resumeGateAtCall || callResumeConfirmationPendingRef.current) {
                clinicalMeasure?.causal("gate_block");
                rejectRecord(recordsMissing?"record_loading":"record_resume");
                if(!opening)observe(recordsMissing?"loading_records":"resume_pending","blocked");
                output = JSON.stringify({ blocked: true, message: recordsMissing
                  ? "Las fichas aún no terminan de cargar. No hice ningún cambio. Pide al profesional que espere unos segundos y lo intente de nuevo."
                  : !callResumeConfirmationPendingRef.current
                  ? "La conversación ya se retomó. Esta solicitud llegó antes de la respuesta y se descartó: no se hizo ningún cambio. Comprueba el estado y sigue con lo que pida el profesional."
                  : "La solicitud llegó durante una pausa y se descartó. No la repitas. Si falta confirmar y aún no preguntaste, pregunta una sola vez por voz «¿Retomamos?». Basta un «sí» o una orden nueva." });
                clinicalMeasure?.finish(output);
                // La pausa ya consta en Diagnóstico. No convertirla en un error del motor.
                if(recordsMissing)output=await reportFailure(output,clinicalMeasure?.terminal);
                if (channelRef.current===channel&&channel.readyState === "open") {
                  channel.send(JSON.stringify({ type: "response.item.create", item: { type: "function_call_output", call_id: item.call_id, output } }));
                  awaitingToolReplyRef.current = true;
                  responseBusyRef.current = true;
                  continuation.request();
                }
                if (recordsMissing && mobileStep) setMobileProgress(mobileToolResult(mobileStep, output));
                releaseOutput();
                return;
              }
              // La misma transcripción final alimenta voz y chat, antes de confirmar o escribir un RUT.
              if (["fill_new_patient_form","update_patient_contact","find_patient","select_engine","fill_field"].includes(item.name) || typeof callArgs.identityRut === "string") {
                const waitStart=performance.now();
                for (let waited=0;turnIsCurrent()&&!budgetTranscriptFinalRef.current&&waited<6000;waited+=50) {
                  if((waited===0 || waited===200) && waited>=rutGuard.current.transcriptWaitMs(item.name,callArgs,budgetTurnRef.current,utteranceRef.current))break;
                  // «Evoluciona a Ana, pieza 36»: las cifras son del relato, no de un RUT.
                  // Al ingresar o corregir datos, el cierre casi nunca llega: basta que lo dicho se asiente. El RUT igual se valida.
                  if(["fill_new_patient_form","update_patient_contact","fill_field"].includes(item.name)&&speechSettled(SEARCH_QUIET_MS))break;
                  if(rutGuard.current.namedWithNumbers(item.name,callArgs,budgetTurnRef.current,utteranceRef.current) && speechSettled(SEARCH_QUIET_MS))break;
                  // El RUT ya se oyó entero y valida, o ya se contestó «¿es correcto?»: no falta nada que esperar.
                  if(phraseDone()&&rutGuard.current.heardEnough(budgetTurnRef.current,utteranceRef.current,previousUtterances()))break;
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                }
                if(item.name==="find_patient" || item.name===SELECT_ENGINE)trace.add("input","ok",performance.now()-waitStart);
              }
              const attachment=item.name==="fill_new_patient_form"
                ? attachmentIntake.current.decide(callArgs,utteranceRef.current,attachmentContext) : undefined;
              const rutCheck = attachment
                ? rutGuard.current.checkAttachment(callArgs,utteranceRef.current,attachment)
                : rutGuard.current.check(item.name, callArgs, budgetTurnRef.current, utteranceRef.current, turnIsCurrent() && (budgetTranscriptFinalRef.current || phraseDone() && rutGuard.current.heardEnough(budgetTurnRef.current,utteranceRef.current,previousUtterances())), screenRef.current?.patientId, !textTransportRef.current, previousUtterances());
              callArgs = rutCheck.args;
              const phoneCheck = rutCheck.question ? { args: callArgs } : phoneGuard.current.check(item.name, callArgs, budgetTurnRef.current, utteranceRef.current, screenRef.current?.patientId, previousUtterances());
              callArgs = phoneCheck.args;
              if(item.name==="fill_new_patient_form"){
                if(rutCheck.question)observe("intake_id","blocked");
                else if(phoneCheck.question)observe("intake_phone","blocked");
              }
              // Punto común antes de elegir la ruta, incluida la búsqueda paralela del motor.
              if(turnIsCurrent()&&!responseOutdated()&&!transcriptFreshRef.current){
                if(voiceInput&&!budgetTranscriptFinalRef.current)routeCommunication(utteranceRef.current,false);
                if(detachedCommunicationTurn.current===budgetTurnRef.current)observe("task_detached","ok");
              }
              const channelEpoch=communicationEpoch.current;
              const searchingPatient = item.name === "find_patient" || (item.name === SELECT_ENGINE && !!callArgs.patient);
              if (mobileSession && (item.name === "open_patient_record" || searchingPatient)) mobileRecord.reset();
              if (searchingPatient) clinicalVoice?.reset();
              // Descartar no escribe en ninguna ficha: el identificador exacto de la propuesta manda, aunque ya se buscara a otra persona.
              const discarding = item.name==="amend_clinical_review" && callArgs.discard===true;
              const recordScope = discarding ? mobileRecord.resolve(item.name,callArgs,handoffScope.current,screenRef.current?.patientId) : clinicalVoice?.handles(item.name)
                ? clinicalVoice.resolve(item.name,callArgs,handoffScope.current,screenRef.current?.patientId)
                : mobileRecord.resolve(item.name,callArgs,handoffScope.current,screenRef.current?.patientId);
              callArgs = recordScope.args;
              // Durante la espera del RUT puede completarse el dictado. Nunca mezclar dos órdenes.
              const clinicalLookup = clinicalVoice && searchingPatient && (clinicalVoice.needsIdentity || !appointmentCommunicationRef.current &&
                mobileClinicalSearch(turnIsCurrent() ? utteranceRef.current || turnAtCall : turnAtCall,
                  turnIsCurrent() ? previousUtterances() : [], item.name === SELECT_ENGINE ? callArgs.engine : undefined));
              if(clinicalVoice&&searchingPatient)observe(clinicalLookup?"lookup_clinical":"lookup_general","ok");
              if (clinicalLookup && item.name === "find_patient") callArgs = {...callArgs,mobileClinical:true};
              if (clinicalVoice && ["save_reviewed_evolution","revise_current_draft","get_current_evolution_draft"].includes(item.name) &&
                  draftRef.current && draftRef.current.args.patientId !== callArgs.patientId)
                recordScope.problem = {blocked:true,message:"La evolución pendiente pertenece a otra ficha. Verifica el paciente."};
              const rememberClinicalSearch = (data:unknown, note:Observe=observe) => {
                if (clinicalVoice && handoffScope.current===originScope && orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current===channel) {
                  const settled = channelEpoch===communicationEpoch.current && turnIsCurrent() && !responseOutdated();
                  // Se siguió hablando: la ficha hallada sirve solo si Niza pide después ese mismo identificador.
                  const id = settled || searchContinues() ? clinicalVoice.found(data,originScope,!settled) : undefined;
                  if (id && settled) mobileRecord.accept(id,originScope);
                  note(!id?"identity_unbound":settled?"identity_bound":"identity_explicit","ok");
                }
              };
              if (recordScope.problem) clinicalMeasure?.step("context","blocked");
              if (clinicalMeasure && typeof callArgs.patientId==="number") monitor.scopeFor(clinicalMeasure,callArgs.patientId);
              const journalId = operationEpoch + ":" + item.call_id;
              resumeJournal.current.started(journalId, item.name, callArgs);
              // mark_teeth confirma contra la ficha ya resuelta (más abajo), no contra lo que dijo Niza.
              // Una escritura decidida con el nivel rebajado no se ejecuta: se sube el nivel y el modelo la vuelve a decidir.
              const reasoning = reasoningRef.current;
              const retryReasoning = !!reasoning?.mustRetry(item.name, decidedWith);
              if (retryReasoning) { clinicalMeasure?.retry(); output = reasoningRetryOutput(); }
              const engineCall = !retryReasoning && item.name === SELECT_ENGINE;
              if (engineCall) {
                const requested = (callArgs as { engine?: unknown }).engine;
                const engines = enginesRef.current;
                // Cargar el motor y buscar al paciente van juntos (una vuelta menos del modelo): la búsqueda es solo lectura.
                const engineStart=performance.now();
                const search = isEngine(requested) && !rutCheck.question ? patientSearchAlongside(callArgs.patient, (name, readArgs) => trace.run("http",()=>liveRead(name, clinicalLookup ? {...readArgs,mobileClinical:true} : readArgs),v=>v===null?"failed":"ok")) : null;
                const lookup=search || (rutCheck.question && callArgs.patient) ? monitor.begin("find_patient",mode,enqueuedAt,snapshot,undefined,{},diagnosticTurn):undefined;
                try {
                selectingTools = true;
                loadingWarning = false;
                const areaArg=(callArgs as {area?:unknown}).area;
                const area=requested!=="clinico"?undefined:validArea(areaArg)?areaArg:
                  areaArg===undefined?clinicalAreaForOrder(turnAtCall,continuesEvolution(turnAtCall,previousUtterances())):undefined;
                const loaded = !isEngine(requested) ? { loaded: false, message: "Indica el motor: directo, clinico, gestion o presupuestos." }
                  : engines ? await engines.select(requested,observe,area) : { loaded: true, engine: "todos", message: "Todas las funciones ya están disponibles." };
                selectingTools = false;
                if (loadingWarning && channelRef.current === channel && orchestratorRef.current.isCurrent(operationEpoch)) {
                  setError(previous => previous !== loadingNotice ? previous : loaded.loaded ? "" : "GPT-Live no confirmó las herramientas. Revisa lo pendiente antes de repetir.");
                }
                const engineMs=performance.now()-engineStart;
                const patientSearch = rutCheck.question ?? (search ? await search : undefined);
                clinicalMeasure?.step("motor",loaded.loaded?"ok":"failed",engineMs);
                if (search) rememberClinicalSearch(patientSearch,(stage,code,ms)=>{try{lookup?.step(stage,code,ms);}catch{/* Solo diagnóstico. */}});
                clinicalMeasure?.finish({loaded:loaded.loaded,engineMatched:isEngine(requested)&&(engines?.engine===requested||engines?.engine==="todos")});
                lookup?.step("motor",loaded.loaded?"ok":"failed",engineMs);
                lookup?.finish(patientSearch ?? {ok:false});
                if(search)rememberSearch(patientSearch);
                output = JSON.stringify({ ...loaded, ...(agendaPath&&loaded.loaded?{nextAction:agendaPath.hint}:{}), ...(loaded.loaded && engines?.clinicalArea?{area:engines.clinicalArea}:{}), ...(patientSearch ? {patientSearch} : {}), ...(loadingWarning && loaded.loaded ? {toolsRecovered:true} : {}) });
                } finally {selectingTools=false;lookup?.abandon();clinicalMeasure?.abandon();}
                if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
              }
              const scopeNavigation=()=>({...callArgs,sourceSection:screenRef.current?.section,sourcePatient:screenRef.current?.patientId,sourceTab:screenRef.current?.tab,editRevision:navigationRevision(),epoch:operationEpoch});

              const redirectedBy = agendaPath?undefined:resumeMail||draftRoute&&requestedItem?.name!==item.name||recoveredRead?.name === item.name ? requestedItem?.name : undefined;
              const unavailable = !retryReasoning && !engineCall ? await enginesRef.current?.ensure(item.name,redirectedBy,observe) : undefined;
              if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
              const sameTurnAtCall = () => turnIsCurrent();
              // Lo que se puede deshacer se hace con la orden (lib/niza-direct-order.ts). Un «no», una corrección u otra ficha la detienen.
              const orderAlive=()=>!voiceInput||(orderHolds()||turnIsCurrent())&&!amended()&&!withdrawn()&&!declinesHere();
              const heardOrder=()=>[...heardTurnsRef.current.filter(entry=>entry.turn!==budgetTurnRef.current).map(entry=>entry.text),utteranceRef.current];
              const chartOrdered=(actions:{args:Record<string,unknown>}[])=>typeof callArgs.confirmationId!=="string"&&
                !patientTasks.awaitingConfirmation(item.name)&&orderAlive()&&chartOrderIsEnough(actions,heardOrder());
              // Teléfono: solo una petición expresa abre vistas; computador: siempre pudo (lib/live-display-gate.ts).
              // Si la llamada llegó antes de que terminara la transcripción, se espera (como en el guardado) para leer la orden completa.
              const budgetDisplayCall=item.name==="show_budget_draft"||item.name==="preview_budget_pdf";
              const hasDraftContext = () => !!viewAnchor && (screenRef.current?.patientId == null || screenRef.current.patientId === viewAnchor.patientId);
              const canPreview=()=>item.name==="preview_budget_pdf"&&stableContext()&&!uiPausedRef.current&&
                explicitPdfView(utteranceRef.current)&&explicitScope!==undefined&&explicitScope===patientAtCall&&
                callArgs.patientId===explicitScope&&Number.isSafeInteger(callArgs.budgetId)&&Number(callArgs.budgetId)>0;
              const desktopView=voiceInput&&!mobileSession&&mode==="screen"&&requestedItem?.name==="show_budget_draft";
              const canViewDraft = () => item.name === "show_budget_draft" && sameTurnAtCall() &&
                !uiPausedRef.current && !transcriptFreshRef.current && !textTransportRef.current &&
                (desktopView&&hasDraftContext()&&phraseDone(450) ||
                 draftEndTurnRef.current === budgetTurnRef.current && isBudgetDisplayRequest(utteranceRef.current,hasDraftContext()) &&
                 settledDraftView(utteranceRef.current, draftSpeechEndRef.current, userVoiceAtRef.current ?? 0, Date.now()));
              if(voiceInput&&item.name==="structure_clinical_evolution")
                await speechSignal.wait(()=>sameTurnAtCall()&&!phraseDone(1500),5000);
              // Un parcial aún en movimiento no debe agotar la lectura antes del final.
              if(voiceInput&&singleDay&&!phraseDone(600))
                await speechSignal.wait(()=>sameTurnAtCall()&&!phraseDone(600)&&uninterrupted(),1200);
              const agendaRead=item.name==="list_agenda"||item.name==="agenda_confirmations";
              const emailAction=item.name===APPOINTMENT_EMAIL;
              // Una lectura no necesita esperar permiso para mostrar una ventana.
              if (!agendaRead && !statusCall && !directReview && !background && !budgetTranscriptFinalRef.current && (emailAction || budgetDisplayCall || mobileSession && !explicitMobileDisplay(utteranceRef.current)))
                await speechSignal.wait(()=>sameTurnAtCall()&&(!phraseDone()||emailAction&&!budgetTranscriptFinalRef.current&&Date.now()-(userVoiceAtRef.current??0)<1800)&&!canViewDraft()&&!canPreview()&&!(evolutionStep(item.name) && speechSettled(STEP_QUIET_MS)),budgetDisplayCall?6000:emailAction?3000:1500);
              const { explicit: displayRequested, allowed: displayGateOpen } = displayGate({ mobile: mobileSession, latest: utteranceRef.current, atCall: turnAtCall, sameTurn: sameTurnAtCall() });
              // El «sí» a «¿quieres salir de todos modos?» continúa la vista ya pedida: no hay que volver a decir «muéstrame».
              // Igual con el «sí» a «¿Te lo muestro en pantalla?».
              const viewAnswered = typeof callArgs.confirmationId==="string" && callArgs.confirmationId===viewOfferRef.current &&
                pendingVoiceConfirmation(item.name,callArgs) && (startsInChat ? !!chatAnswer(callArgs.confirmationId) : !lateConfirmationStop && reviewReplyRef.current.agreed(callArgs.confirmationId));
              const askToShow=()=>{
                if(retryReasoning||engineCall)return;
                // No desplazar otra pregunta que espera respuesta: ahí basta no abrir la vista.
                // En el chat, guardar evoluciones y descartar borradores conservan su permiso en `voiceConfirmations`; el resto, en `chatOffer`.
                const written=chatOffer&&pendingVoiceConfirmation(chatOffer.name,{...chatOffer.args,confirmationId:chatOffer.id})?chatOffer.name:undefined;
                if([voiceConfirmations.active()?.name,written].some(name=>name&&name!==item.name))
                  return {shown:false,displayNotRequested:true,message:"No abrí la pantalla: hay otra pregunta pendiente. Continúa con esa respuesta."};
                const offer=viewOffer(utteranceRef.current,question=>askVoiceConfirmation(item.name,callArgs,question));
                if("confirmationId" in offer)viewOfferRef.current=offer.confirmationId;
                return offer;
              };
              const displayAllowed = displayGateOpen || viewAnswered || !!exitQuestionRef.current && callArgs.confirmationId === exitQuestionRef.current;
              // La transcripción final puede llegar después de la llamada: lo que decide show_app y la navegación abajo se alinea con la orden ya leída.
              if (mobileSession && displayAllowed) mobileDisplayRequestRef.current = true;
              const internalRecord = mobileSession && item.name === "open_patient_record" && !displayAllowed;
              const internalAgenda=mobileSession && item.name==="open_agenda_date" && !displayAllowed;
              // Lo que se oiga después de aceptar el envío no lo cambia: ruido, cortesía u otra conversación.
              // Una negativa, otro destinatario, otra pregunta u otra ficha sí lo detienen.
              const deliveryStands=()=>!!answerId&&answerCall&&directReview&&(isDelivery(policy.tool)||declaredYes)&&
                (item.name!=="send_budget_email"||!inputTurns.finalContradicted())&&
              reviewReplyRef.current.stands(answerId)&&originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&
                editAtCall===navigationRevision()&&withdrawalsAtCall===reviewWithdrawalsRef.current;
              const mailTurn=budgetTurnRef.current;
              const mailCurrent=()=>sameTurnAtCall() && mailTurn===budgetTurnRef.current && !transcriptFreshRef.current;
              const settledMail=()=>voiceInput &&
                settledAppointmentMail(hangUpRef.current.settled(Date.now()),utteranceRef.current,userVoiceAtRef.current??0,Date.now());
              const mobileMail=emailAction&&(mobileSession||voiceInput)&&!textTransportRef.current;
              const mailInput=userVoiceAtRef.current??0;
              const spokenMail=budgetTranscriptFinalRef.current?utteranceRef.current:
                hangUpRef.current.settled(Date.now())??utteranceRef.current;
              // La respuesta a la pregunta vigente ya pasó sus controles: no se vuelve a interpretar.
              const mailAnswered=emailAction&&answerCall&&directReview;
              // En el chat, una orden sin canal reconocido también se pregunta; el «sí» es un mensaje posterior a la pregunta.
              const chatMail=emailAction&&startsInChat&&appointmentCommunicationRef.current!=="email";
              const recovery=mobileMail&&!mailAnswered&&mailCurrent()?mobileMailDecision(appointmentEmailSession.current,callArgs,spokenMail,
                mailInput,Date.now(),budgetTranscriptFinalRef.current):
                chatMail?mobileMailDecision(appointmentEmailSession.current,callArgs,utteranceRef.current,chatSentAtRef.current,chatSentAtRef.current,true,VOICE_CONFIRM_TTL_MS):"missing";
              const confirmMail=mailAnswered||recovery==="confirm";
              if(recovery==="confirm")callArgs={...callArgs,confirmationId:appointmentEmailSession.current.pending?.id};
              const reviewMail=recovery==="clarify"||(recovery==="review"||recovery==="ask") && (!budgetTranscriptFinalRef.current&&!settledMail() ||
                budgetTranscriptFinalRef.current&&appointmentCommunicationRef.current!=="email");
              const mailComplete=()=>mailAnswered?deliveryStands():!responseOutdated()&&mailCurrent() && (!mobileMail||mailInput===(userVoiceAtRef.current??0)) &&
                (budgetTranscriptFinalRef.current || settledMail() || confirmMail || reviewMail || directReview);
              const channelMode=(mobileMail||chatMail)&&recovery==="denied"?null:confirmMail||reviewMail?"email" as const:
                emailAction && !budgetTranscriptFinalRef.current
                ? (settledMail()||directReview?"email" as const:null) : appointmentCommunicationRef.current;
              const mailIncomplete=emailAction&&!mailComplete();
              // Un correo directo nunca necesita mostrar la cita. La autorización de envío sigue en sendAppointmentEmail.
              const communicationBlocked = mailIncomplete || appointmentCommunicationBlocked(item.name,channelMode,mobileDisplayRequestRef.current,utteranceRef.current,!internalAgenda&&liveNavigationNames.has(item.name),typeof callArgs.confirmationId==="string");
              const visibleAction = !emailAction && !internalAgenda && liveNavigationNames.has(item.name) || item.name === "show_app" || item.name === "open_payment_receipt_scanner";
              // Un presupuesto con paciente o borrador explícito no depende de la pantalla ni de que el profesional siga dictando:
              // antes, decir la prestación siguiente mientras se anotaba la anterior la rechazaba con «Cambió la ficha».
              const budgetByIdentity = item.name==="make_budget" || budgetDraftTools.has(item.name) && !["save_budget_draft","show_budget_draft","discard_budget_draft"].includes(item.name) &&
                (typeof callArgs.draftId==="string" || typeof callArgs.patientId==="number");
              // La vista la movió la propia Niza al mostrar el paso anterior, mientras llegaba esta llamada con su paciente exacto.
              const shownMove = shownMoveRef.current;
              if (shownMove && enqueuedAt >= shownMove.startedAt && enqueuedAt <= shownMove.endedAt && patientAtCall === shownMove.from &&
                screenRef.current?.patientId === shownMove.to && typeof callArgs.patientId === "number") patientAtCall = shownMove.to;
              if (awaitsOrder) {
                // Si Live ya llamó mientras llegaban las palabras, esperar solo
                // a ese turno. El micrófono sin texto jamás libera una acción.
                for(let waited=0;waited<1500 && uiPausedRef.current && phraseAtCall && phraseAtCall===inputTurns.waitingInput &&
                    pauseAtCall===stopLedgerRef.current.pauseId;waited+=50)await new Promise(resolve=>window.setTimeout(resolve,50));
                for (let waited = 0; uiPausedRef.current && !orderAfterStopRef.current.settled(performance.now()) && waited < 6000; waited += 50) await new Promise(resolve => window.setTimeout(resolve, 50));
                if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
                if (pauseAtCall===stopLedgerRef.current.pauseId && !responseOutdated() && turnIsCurrent()) {
                  if (uiPausedRef.current && phraseAtCall===orderAfterStopRef.current.phraseInput &&
                      orderAfterStopRef.current.readyForCall(performance.now(),stopLedgerRef.current.takeover))
                    resumeUiControl(orderAfterStopRef.current.settledText);
                  stopLedgerRef.current.release(item.call_id,pauseAtCall);
                }
              }
              // Dar cabida a la cola de la frase, incluido un «no» tardío, también en PC.
              // Si no hay cierre, basta que se estabilice. Nunca se vuelve a llamar al modelo.
              if(savingDocument){
                for(let waited=0;pendingSpeechWindow(waited,transcriptFreshRef.current,noiseTimerRef.current!==null)&&
                    turnIsCurrent()&&!budgetTranscriptFinalRef.current&&
                    (transcriptFreshRef.current||!!utteranceRef.current&&!speechSettled(600))&&!withdrawn();waited+=50){
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                  if(channelRef.current!==channel||channel.readyState!=="open"||!orchestratorRef.current.isCurrent(operationEpoch))return;
                }
              }
              // El guardado de presupuestos tenía su propia pausa: descuenta esta para no esperar dos veces.
              let pausedMs=0;
              // Antes de escribir, una pausa breve: «guárdala… pero cambia la pieza» alcanza a oírse entera.
              // Se oyó otra frase después de la orden: dejar que termine, porque puede ser un «no» que todavía no llega completo.
              // Un trozo suelto («…para») todavía no dice si la orden cambia: se juzga la frase asentada.
              if(voiceInput&&policy.kind==="effect"&&typeof callArgs.confirmationId!=="string"&&(!!utteranceRef.current.trim()||!turnIsCurrent()||responseOutdated()))
                for(;pausedMs<1500&&!withdrawn()&&!phraseDone(600);pausedMs+=50){
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                  if(channelRef.current!==channel||channel.readyState!=="open"||!orchestratorRef.current.isCurrent(operationEpoch))return;
                }
              // La ficha o la edición pueden cambiar mientras termina la orden de voz.
              const callScope=parsedInput?coordinationScope({name:item.name,args:callArgs,explicitPatient:explicitScope,
                finalOrder:sameTurnAtCall()&&budgetTranscriptFinalRef.current&&!transcriptFreshRef.current,
                settledAppointment:item.name==="create_appointment"&&stableContext()&&orderIsEnough(item.name,callArgs)&&!withdrawn(),
                internalAgendaRead:internalAgenda&&!!internalAgendaRange(callArgs)}):"screen";
              const independentRead=detachedRead(callScope);
              const directAgendaAction=callScope==="direct-agenda";
              const originalView=()=>patientAtCall===screenRef.current?.patientId&&originSection===screenRef.current?.section&&editAtCall===navigationRevision();
              // «No, espera» puede llegar solo, pegado a la misma frase de la orden o en un cierre que la contradice.
              const stoppedNow=()=>voiceInput&&inputTurns.finalContradicted()||stopsNow(utteranceRef.current)||!!turnAtCall&&utteranceRef.current.startsWith(turnAtCall)&&stopsNow(utteranceRef.current.slice(turnAtCall.length));
              // El resto de las acciones: nada se ejecuta, pero se devuelve una pregunta en vez de un rechazo.
              const heardMore=()=>voiceInput&&typeof callArgs.confirmationId!=="string"&&!withdrawn()&&!declinesHere()&&!stoppedNow()&&uninterrupted()&&
                patientAtCall===screenRef.current?.patientId&&originScope===handoffScope.current;
              const asksBack=(stop:object)=>"needsChoice" in stop&&stop.needsChoice===true;
              const askWhatStands={needsChoice:true as const,executed:false as const,saved:false as const,reason:"stale_turn" as const,
                message:"Se oyó otra frase después de la orden y todavía no se hizo nada. Si esa frase cambió algún dato, corrígelo; di en una sola frase lo que vas a hacer y pregunta si lo haces. Con el «sí», repite la llamada con esos datos."};
              const screenChange=(turnChanged:boolean)=>!budgetByIdentity && !independentCatalog(item.name) && screenChangeBlocks(callScope,{
                patientChanged:patientAtCall !== screenRef.current?.patientId,
                sensitiveTurnChanged:turnChanged&&(item.name==="save_budget_draft" ? !turnIsCurrent()&&!orderHolds() :
                  !sameTurnAtCall() && (liveUiNames.has(item.name)||!orderHolds()) && (item.name==="save_periodontal_exam" || budgetDraftTools.has(item.name) || liveBudgetDeliveryNames.has(item.name) || liveUiNames.has(item.name))),
                editChanged:(liveUiNames.has(item.name) || visibleAction) && editAtCall !== navigationRevision(),
              });
              const contextChanged=screenChange(true);
              // Solo siguió la conversación: la ficha y el formulario son los mismos.
              const onlyHeardMore=contextChanged&&!screenChange(false)&&heardMore();
              const uiPaused = (liveUiNames.has(item.name) || visibleAction) && stopLedgerRef.current.blocksScreen(item.name);
              if(uiPausedRef.current&&!uiPaused&&["get_screen_state","look_at_screen","list_buttons"].includes(item.name))
                observe("pause_inspect","ok");
              // Lo que quedó en cola antes de «detente» no corre, y nada que escriba corre hasta una orden nueva (las lecturas sí).
              let clinicalStopReason:ReviewGateReason|undefined;
              const clinicalStop = clinicalVoice && sameTurnAtCall() && !retryReasoning && !engineCall
                ? mobileClinicalStop(item.name,callArgs,budgetTurnRef.current,utteranceRef.current,transcriptFreshRef.current,phraseDone()||directReview,reason=>{clinicalStopReason=reason;}) : undefined;
              const stoppedByHuman = clinicalStop?.stopped || (!retryReasoning && !engineCall && stopLedgerRef.current.blocks(item.call_id, toolKind(item.name), item.name));
              if (stoppedByHuman) stopLedgerRef.current.skipped(item.call_id); else stopLedgerRef.current.started(item.call_id);
              const pauseMessage=()=> (stopLedgerRef.current.modelPause
                ? "Pausa del modelo sin orden de detención corroborada. No ejecuté la acción. No la repitas automáticamente."
                : STOPPED_CALL_MESSAGE)+stopLedgerRef.current.recoveryHint();
              const incomplete=voiceInput&&sameTurnAtCall()?voiceQuestion(item.name,callArgs,utteranceRef.current,
                [priorVoiceWords],phraseDone(1500)):undefined;
              const continuityStop=interruptedTask.guard(handoffScope.current,budgetTurnRef.current,policy.kind,item.name);
              const demoStop=browserDeveloperRef.current&&demoOrder(utteranceRef.current)&&item.name!=="stop_ui_actions"
                ? {blocked:true,executed:false,message:"Control local de demostración. No ejecutes acciones en la ficha."}:undefined;
              const blocked = unavailable ?? recordScope.problem ?? (clinicalStop?.stopped ? clinicalStop : lateConfirmationStop ?? (reviewStands() ? undefined : clinicalStop)) ?? (stoppedByHuman
                ? { blocked: true, stopped: true, executed: false, message: pauseMessage() }
                : uiPaused
                ? { blocked: true, message: pauseMessage() }
                : onlyHeardMore
                ? askWhatStands
                : contextChanged
                ? {blocked:true,reason:"context_changed",message:"Cambió la ficha o el formulario. Revisa el contexto antes de continuar."}
                : visibleAction && !displayAllowed && !internalRecord
                ? askToShow()
                : incomplete);
              const listStop=listConflict?{ok:false,saved:false,needsChoice:true,reason:"draft_identity_required",
                message:"La lista no identifica un único borrador para esta ficha. Pregunta cuál guardar antes de continuar."}:listOrder?(!listCurrent()
                ?{ok:false,saved:false,discarded:false,reason:"context_changed",message:"Cambió la lista de borradores. No se modificó nada; indica cuál quieres usar."}
                :!listTarget?{ok:false,saved:false,discarded:false,needsChoice:true,reason:"several_drafts",drafts:listOrder.drafts,
                  message:"Hay varios borradores en esta ficha. Pregunta cuál por sus prestaciones o título antes de actuar."}:undefined):undefined;
              const patientConflict=conflictingPatient(explicitScope,callArgs.patientId);
              // Una voz recién oída puede ser un «no»: un momento para sus palabras, una sola vez por voz.
              let checkedVoiceAt=-Infinity;
              const hearOut=async()=>{
                if(localVoiceAt===checkedVoiceAt)return;
                while(performance.now()-localVoiceAt<1200&&reviewReplyRef.current.stands(answerId)&&channel.readyState==="open")
                  await new Promise(resolve=>window.setTimeout(resolve,50));
                checkedVoiceAt=localVoiceAt;
              };
              // En un ingreso o contacto dictado, «cambia» o «falta» pueden ser parte del dato: ahí decide `withdrawn`.
              const amended=()=>voiceInput&&policy.kind==="effect"&&typeof callArgs.confirmationId!=="string"&&budgetTurnRef.current===budgetTurnAtCall&&
                !["fill_new_patient_form","update_patient_contact"].includes(item.name)&&correctsMeanwhile(turnAtCall,utteranceRef.current,policy.tool);
              const contextGate=(kind:string,scopeChanged:boolean)=>executionContextProblem({
                kind,turnCurrent:(turnIsCurrent()&&!amended()||orderHolds()||deliveryStands())&&documentCurrent()&&!(recoveredAuthorityTurn===budgetTurnRef.current&&recoveredAuthorityScope!==recoveryScope()),responseStale:responseOutdated()&&!orderHolds()&&!deliveryStands(),scopeChanged
              });
              // Que se oiga algo más después de la orden no la rechaza: si se puede deshacer o editar, se pregunta con sus datos.
              // Siguen deteniéndola un «no», la pausa del profesional y otra ficha.
              let askInstead=false;
              const canAsk=()=>voiceInput&&(item.name==="create_agenda_block"&&singleDay||item.name==="remove_agenda_block"&&callArgs.removeScope!=="series"||
                ["create_appointment","move_app_appointment","move_agenda_event","set_appointment_status","update_patient_contact","set_tooth_status","set_tooth_surface"].includes(item.name))&&
                typeof callArgs.confirmationId!=="string"&&callArgs.answer===undefined&&!withdrawn()&&!declinesHere()&&!stoppedNow()&&uninterrupted()&&
                patientAtCall===screenRef.current?.patientId&&originScope===handoffScope.current;
              const doubtful=<T,>(problem:T|undefined)=>{
                if(problem===undefined||!canAsk())return problem;
                askInstead=true;return undefined;
              };
              const staleEffect = accepted ? (reviewStands()?undefined:"turn_sequence" as const) : doubtful(contextGate(policy.kind,!directAgendaAction&&originScope!==handoffScope.current&&patientAtCall===screenRef.current?.patientId));
              const budgetNotSaved=item.name==="save_budget_draft"||item.name==="make_budget"?{saved:false}:undefined;
              const coordinationStop=!patientConflict&&staleEffect&&heardMore()?askWhatStands:patientConflict||staleEffect?{blocked:true,executed:false,reason:patientConflict?"patient_mismatch":"stale_turn",
                message:patientConflict?"La ficha resuelta no coincide con la solicitada. No ejecuté la acción.":"Cambió la orden o la ficha antes de ejecutar. Comprueba el destino."}:undefined;
              const withdrawal=()=>({blocked:true as const,executed:false as const,cancelled:true,saved:false,reason:"order_declined",
                ...(policy.tool==="print_budget"||policy.tool==="document_print"||policy.tool==="print_local_document"?{printRequested:false}:{}),
                ...(["send_budget_email","send_appointment_email","document_email","digest_send"].includes(policy.tool)?{sent:false}:{}),
                message:"El profesional retiró la orden. No se ejecutó. Conserva lo preparado y espera una nueva instrucción."});
              const draftStop=policy.tool==="document_save"&&!sameDraft()?{blocked:true,executed:false,saved:false,
                reason:draftAtCall?"revision":"doc_missing",message:"Verifica el borrador activo, su ficha, tipo y revisión con fill_clinical_document. No pulses botones ni repitas el guardado."}:undefined;
              const documentHint=!activeDialog()?documentSaveHint(item.name,callArgs,channel,getLiveDocumentHandler(),screenRef.current?.patientId,elementForRef):undefined;
              let taskStop=retryReasoning||engineCall?undefined:blocked??demoStop??continuityStop??draftStop??coordinationStop??documentHint??rutCheck.question??phoneCheck.question??listStop??(mailIncomplete?{blocked:true,message:"La orden de correo no terminó o cambió. No se envió nada. Pregunta solo qué acción falta. No repitas automáticamente la llamada."}:communicationBlocked?{blocked:true,message:"La solicitud de comunicación no autoriza abrir ventanas ni modificar citas. Conserva la cita y pregunta solo el dato faltante. Usa prepare_appointment_whatsapp para WhatsApp o send_appointment_email para correo. No cambies de canal."}:clinicalVisit.before(item.name,callArgs,screenRef.current?.patientId)??patientTasks.before(item.name,callArgs,screenRef.current?.patientId));
              if(!taskStop && item.name==="fill_clinical_document"){
                const problem=attachmentIntake.current.orderProblem(attachmentContext(),callArgs,screenRef.current?.patientId);
                if(problem) taskStop={blocked:true,message:problem};
              }
              if(!retryReasoning&&!engineCall&&withdrawn()){
                observe("order_declined","blocked");taskStop=withdrawal();
              }
              // Receta y documentos sin mover la pantalla: con el paciente identificado se preparan, guardan, emiten y envían directo.
              clinicalMeasure?.causal(startsInChat||budgetTranscriptFinalRef.current?"gate_final":transcriptFreshRef.current?"gate_fresh":"gate_partial");
              clinicalMeasure?.causal(taskStop?"gate_block":"gate_pass");
              if(taskStop&&"editSignal" in taskStop&&isEditStop(taskStop.editSignal))observe(taskStop.editSignal,"blocked");
              if(taskStop&&taskStop===incomplete)observe("edit_incomplete","blocked");
              if(taskStop&&taskStop===listStop)observe(listStop.reason==="context_changed"?"edit_list_changed":"edit_list_target","blocked");
              if(taskStop&&taskStop===clinicalStop&&!clinicalStopReason&&!stoppedByHuman)observe("edit_review","blocked");
              if(taskStop&&taskStop===draftStop)observe(draftAtCall?"revision":"doc_missing","blocked");
              if(taskStop&&taskStop===documentHint)observe("doc_route","blocked");
              if(taskStop&&taskStop===clinicalStop&&clinicalStopReason)observe(clinicalStopReason,"blocked");
              if(taskStop&&taskStop===coordinationStop)observe(patientConflict?"patient_mismatch":staleEffect||"stale_turn",coordinationStop===askWhatStands?"waiting":"blocked");
              const docTarget = item.name === "fill_clinical_document" && !taskStop && !retryReasoning && !engineCall && documentPatientRef.current
                ? directDocumentTarget(callArgs, screenRef.current?.patientId, getLiveDocumentHandler()?.patientId, channel, callArgs.newDraft===true && displayAllowed) : undefined;
              if (docTarget?.mode === "screen" && docTarget.patientId !== undefined && callArgs.patientId === undefined) callArgs.patientId=docTarget.patientId;
              const directDoc = docTarget?.mode === "direct" ? docTarget.patientId : undefined;
              const budgetConversation=isBudgetCreationRequest(utteranceRef.current)||
                (budgetDraftPatientRef.current!==null && (budgetDraftTools.has(item.name)||isBudgetDisplayRequest(turnAtCall,true)));
              const patientNavigationRequested=displayAllowed && isBudgetPatientNavigationRequest(utteranceRef.current);
              const budgetButton=(item.name==="click"||item.name==="press_button")&&!callArgs.hover&&
                /presupuest|cotizaci[oó]n/i.test(String(callArgs.label??(typeof callArgs.ref==="string"?elementForRef(callArgs.ref)?.textContent:"")??""));
              const blockedBudgetNavigation=budgetConversation&&!patientNavigationRequested&&
                (item.name==="open_patient_record"||item.name==="open_section"&&/presupuesto/i.test(JSON.stringify(callArgs))||budgetButton);
              let presentedSection: string | undefined;
              // Lecturas en modo con pantalla: la vista se abre después de mandarle el resultado a Niza, mientras ella ya
              // prepara la respuesta (antes la lectura esperaba ~0,3–1,5 s a que la pantalla se moviera). Escrituras: antes, como siempre.
              let presentLater: (() => Promise<void>) | null = null;
              const step = nizaModeRef.current === "pantalla" && !mobileSession && !taskStop && !retryReasoning && panelMounted.current
                ? stepFor(item.name, callArgs, screenActivity(item.name, callArgs, screenRef.current)?.label) : null;
              if (step) { stepId = ++stepSequence.current; setSteps(previous => addStep(previous, { id: stepId, ...step, state: "working" })); }
              // En modo con pantalla se muestra el objetivo y se abre la vista (consultas) o el resultado (cambios).
              if (displayAllowed && nizaModeRef.current === "pantalla" && !taskStop && !retryReasoning && !engineCall && !mobileSession && (!appointmentCommunicationRef.current || mobileDisplayRequestRef.current) && (!independentRead || originalView())) {
                // Lo que escribe se muestra apenas hay recibo, sin demorar la respuesta (22-dic-2026, Luis: ver en el PC lo que va haciendo).
                const showAfterWrite = ["write", "clinical"].includes(toolKind(item.name)) || budgetDraftTools.has(item.name) && toolKind(item.name) !== "read";
                const activity = uiPausedRef.current || blockedBudgetNavigation || budgetConversation&&["find_patient","get_patient_record"].includes(item.name)&&!patientNavigationRequested
                  ? null : directDoc !== undefined ? { label: "Completar documento clínico" } : screenActivity(item.name, callArgs, screenRef.current, bookingUtterance(utteranceRef.current)) ?? (showAfterWrite && step ? { label: step.label } : null);
                if (activity) {
                  // deferred: la actividad ya se mostró al empezar; no se reemplaza (conserva las coincidencias del catálogo ya mostradas).
                  const present = async (deferred = false, afterWrite = false) => {
                  if (independentRead && !originalView()) return;
                  if (!deferred) {
                    activityToken = ++activitySequence.current;
                    if (activityTimer.current) clearTimeout(activityTimer.current);
                    setVisibleActivity({ label: activity.label, phase: "working" });
                  }
                  const from = screenRef.current?.patientId, startedAt = performance.now();
                  const notice = await presentScreenActivity(activity, {
                    switchPatient: afterWrite,
                    visible: () => afterWrite && activePanelVisible(),
                    screen: () => screenRef.current,
                    active: () => !uiPausedRef.current && (afterWrite || sameTurnAtCall()) && editAtCall === navigationRevision() && orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel && nizaModeRef.current === "pantalla" && !mobileSession,
                    blocked: () => !!draftRef.current || saving.current || liveDictationBridge.isReviewOpen() || liveDictationBridge.isSaving(screenRef.current?.patientId) || navigationBlocked(document),
                    navigate: target => navigateRef.current?.(target),
                    settle,
                    focus: bringPointIntoView,
                  }).catch(() => "No pude comprobar que la vista quedara a la vista.");
                  shownMoveRef.current = { from, to: screenRef.current?.patientId, startedAt, endedAt: performance.now() };
                  if (notice && activityToken === activitySequence.current && panelMounted.current) {
                    setVisibleActivity(previous => previous ? { ...previous, notice } : null);
                  }
                  // Las consultas globales pueden llevar de una ficha a Pacientes o Agenda.
                  // Solo se acepta esa transición prevista mientras siga visible el destino.
                  const destination = activity.target?.kind === "section" ? activity.target.section
                    : activity.target?.kind === "agenda" ? "Agenda" : undefined;
                  if (destination && screenRef.current?.section === destination) presentedSection = destination;
                  };
                  if (toolKind(item.name) === "read" || showAfterWrite) {
                    activityToken = ++activitySequence.current;
                    if (activityTimer.current) clearTimeout(activityTimer.current);
                    setVisibleActivity({ label: activity.label, phase: "working" });
                    presentLater = showAfterWrite ? async () => {
                      const shownAt = resultTarget(item.name, callArgs, output, screenRef.current);
                      if (!shownAt) return;
                      activity.target = shownAt;
                      await present(true, true);
                      // El documento recién guardado se ve en la Documentación de esa ficha, con su folio.
                      if (item.name === "fill_clinical_document" && shownAt.kind === "patient" && screenRef.current?.patientId === shownAt.patientId && !uiPausedRef.current && !navigationBlocked(document) && openDocumentsRef.current?.().opened) {
                        for (let waited = 0; waited < 2000 && !document.querySelector('[data-testid="documentation-panel"]'); waited += 50) await new Promise(resolve => window.setTimeout(resolve, 50));
                        const documents = document.querySelector('[data-testid="documentation-panel"]');
                        if (documents) await revealUiElement(documents);
                      }
                    } : () => present(true);
                  } else await present();
                }
              }
              const navigationTool = liveNavigationNames.has(item.name);
              const exitApproved = !taskStop && !retryReasoning && !engineCall && navigationTool && takeVoiceConfirmation(item.name,scopeNavigation());
              if (clinicOperationsNames.has(item.name) && !taskStop && !engineCall && !retryReasoning) {
                if (clinicOperations.current.leavesScreenAlone(callArgs)) {
                  await speechSignal.wait(()=>turnIsCurrent()&&!phraseDone(),1500);
                  if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
                  const words=turnIsCurrent() && phraseDone() && !transcriptFreshRef.current ? utteranceRef.current : "";
                  // Reutilizar solo la pregunta vigente y su respuesta afirmativa ya validada.
                  const activeOffer=voiceConfirmations.active();
                  const reply=activeOffer?.name===item.name&&activeOffer.id===callArgs.confirmationId&&directReview&&
                    turnIsCurrent()&&!responseOutdated()&&!transcriptFreshRef.current?utteranceRef.current:words;
                  callArgs=agendaConfirmation.resume(callArgs,budgetTurnRef.current,reply);
                } else agendaConfirmation.clear();
                callArgs=clinicOperations.current.confirmationArgs(callArgs);
                if(callArgs.confirmationId!==undefined&&(!pendingVoiceConfirmation(item.name,callArgs)||
                   typeof callArgs.reviewId!=="string"||!clinicOperations.current.matchesProposal(callArgs,callArgs.reviewId))){
                  observe("confirmation_mismatch","blocked");
                  taskStop={blocked:true,message:"La confirmación ya no corresponde a esta revisión. No se realizó el cambio."};
                }
              } else agendaConfirmation.clear();
              // Reservar solo tras los controles y antes de consumir confirmaciones. La cola serializa las llamadas del canal.
              const effectPatient=callArgs.patientId??(savingDocument&&draftAtCall?draftAtCall.patientId:budgetDraftTools.has(item.name)?budgetDraftPatientRef.current:patientAtCall);
              const receiptPatient=callArgs.patientId??(policy.kind==="effect"&&item.name!=="fill_new_patient_form"&&!editorKeyAtCall?effectPatient:undefined);
              const changedBeforeDispatch=accepted ? (reviewStands()?undefined:"turn_sequence" as const) : policy.kind==="effect" && doubtful(contextGate(policy.kind,!directAgendaAction&&originScope!==handoffScope.current));
              // Revalidar después de las esperas de la cola. El ejecutor consume el permiso
              // una sola vez contra sus datos definitivos, incluidos folio y destinatario.
              if(!taskStop&&answerCall&&directReview&&isDelivery(policy.tool)){
                await hearOut();
                if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
              }
              if(!taskStop&&answerCall&&isDelivery(policy.tool)&&(!deliveryStands()||
                 item.name==="send_budget_email"&&!voiceConfirmations.pendingBudgetMail(callArgs,patientAtCall))){
                observe("confirmation_mismatch","blocked");
                taskStop={blocked:true,message:"La respuesta cambió. Conserva lo preparado y confirma el envío antes de continuar."};
              }
              if(!taskStop&&!retryReasoning&&!engineCall&&withdrawn()){
                observe("order_declined","blocked");taskStop=withdrawal();
              }
              // Entre la vista previa y el POST puede entrar una negativa. Al llegar aquí el
              // permiso puede estar consumido por el ejecutor, pero la respuesta sigue vinculada.
              const observedDocumentRequest=observeDocumentRequest(observe,commandFetch);
              let deliveryWithdrawn=false;
              const docRequest:typeof fetch=async(input,init)=>{
                const guarded=init?.method==="POST"&&policy.tool==="document_email"&&answerCall&&!!answerId;
                if(guarded)await hearOut();
                if(guarded&&
                  (!orchestratorRef.current.isCurrent(operationEpoch)||channelRef.current!==channel||
                   channel.readyState!=="open"||!uninterrupted()||
                   patientAtCall!==screenRef.current?.patientId||originScope!==handoffScope.current||
                   withdrawn()||withdrawalsAtCall!==reviewWithdrawalsRef.current||!reviewReplyRef.current.stands(answerId))){
                  observe("confirmation_mismatch","blocked");deliveryWithdrawn=true;
                  return Promise.resolve(Response.json({error:"La autorización cambió antes de enviar. Revisa el documento y vuelve a confirmar."},{status:409}));
                }
                return observedDocumentRequest(input,init);
              };
              // Si se detuvo entre emitir y enviar, decir en qué quedó el documento.
              const deliveryOutcome=(text:string)=>{
                if(!deliveryWithdrawn)return text;
                try{
                  const result=JSON.parse(text) as Record<string,unknown>;
                  const emitted=result.emitted===true;
                  return JSON.stringify({...result,done:false,verified:false,emailed:false,cancelled:true,reason:"order_declined",
                    message:(emitted?"El documento está emitido, pero no se envió":"No se envió el documento")+": se retiró o cambió la autorización. Dilo así y espera una nueva instrucción."});
                }catch{return text;}
              };
              // Una pausa que llegó durante la espera invalida esta orden aunque ya se haya reanudado.
              if(!taskStop&&!engineCall&&!retryReasoning&&voiceInput&&clinicalTookVoice()&&item.name!=="stop_ui_actions"){
                observe("stop_queue","blocked");
                taskStop={blocked:true,executed:false,message:"El motor de voz de SpeakDent tomó el control. No intervengas ni repitas esta orden."};
              }
              if(!taskStop&&!engineCall&&!retryReasoning&&(policy.kind==="effect"||policy.kind==="draft")&&!uninterrupted()){
                observe("stop_queue","blocked");
                const cancelled={blocked:true,executed:false,message:"La pausa canceló esta operación. No se repitió al reanudar."};
                taskStop=cancelled;
              }
              // Tras las esperas, volver a comprobar el permiso y el último texto.
              // Un «no» tardío o un cambio de tramo impiden consumir el permiso.
              if(!taskStop&&unlockReply){
                const reason=voiceConfirmations.unlockProblem(callArgs,screenRef.current?.patientId)??
                  reviewReplyRef.current.problem(answerId)??
                  (transcriptFreshRef.current?"review_fresh_input":!inputTurns.replyInWindow()?"review_turn_stale":undefined);
                if(reason){
                  reportGate("review_gate_order",reason);
                  taskStop={blocked:true,message:"La respuesta cambió. No liberé el horario."};
                }
              }
              // d14a972c: una fecha inequívoca no abre una segunda conversación.
              // Las series conservan el permiso de voz. Una lectura por sí sola no autoriza.
              let directDay=false,serverDay="";
              let commitDay:(()=>boolean)|undefined;
              // Bloquear y desbloquear usan la misma orden vigente: un «gracias» o una frase al paciente no la reemplazan ni la anulan.
              const agendaOrder=()=>{
                const now={turn:budgetTurnRef.current,text:utteranceRef.current};
                return voiceInput?standingAgendaOrder(heardTurnsRef.current,now,text=>changesOrder(text,item.name)):now;
              };
              const dayIssue=():UnlockStop|undefined=>(!turnIsCurrent()||responseOutdated()||
                  speechPendingAtCall&&!!turnAtCall.trim()&&budgetTurnAtCall!==budgetTurnRef.current)&&!orderHolds()?"unlock_turn":
                  !orderAlive()||!uninterrupted()||voiceInput&&inputTurns.finalContradicted()?"unlock_corrected":
                  originScope!==handoffScope.current?"unlock_context":patientAtCall!==screenRef.current?.patientId?"unlock_patient":
                  transcriptFreshRef.current||voiceInput&&(agendaOrder().turn===budgetTurnRef.current&&!phraseDone(600)||transcriptRecovery?.has(budgetTurnRef.current))?"unlock_input":undefined;
              if(!taskStop&&!retryReasoning&&!engineCall&&singleDay&&item.name==="create_agenda_block"){
                if(voiceInput&&dayIssue()==="unlock_input"){
                  const turn=budgetTurnRef.current;
                  await speechSignal.wait(()=>turn===budgetTurnRef.current&&dayIssue()==="unlock_input"&&channelRef.current===channel&&channel.readyState==="open",650);
                  if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
                }
                const order=agendaOrder().text;
                const stop=doubtful(dayIssue())??(order.trim()?doubtful(agendaOrderProblem(item.name,callArgs,order,santiagoToday())):doubtful("unlock_input" as const));
                const wrongDay=stop==="unlock_date";
                if(stop){
                  const reason=stop==="unlock_patient"?"edit_step_patient":stop==="unlock_context"?"edit_agenda_changed":wrongDay?"edit_block_date":
                    stop==="unlock_corrected"?"order_declined":stop==="unlock_turn"?"stale_turn":"confirmation_incomplete";
                  const stoppedDay={blocked:true as const,executed:false,saved:false,reason,message:"No se bloqueó la agenda. Conserva la propuesta y espera la orden vigente, sin repetir la escritura."};
                  taskStop=stoppedDay;
                  observe(reason,"blocked");
                }
              }
              if(!taskStop&&!retryReasoning&&!engineCall&&item.name==="remove_agenda_block"&&callArgs.removeScope!=="series"&&!unlockAccepted&&!(unlockReply&&directReview)){
                const issue=()=>doubtful(dayIssue());
                const context=()=>({words:!!agendaOrder().text.trim()||canAsk(),turn:budgetTurnRef.current,since:agendaOrder().turn,scope:originScope,patient:patientAtCall,
                  asked:startsInChat?chatAskedRef.current:undefined,
                  latest:voiceInput&&agendaOrder().turn!==budgetTurnRef.current?utteranceRef.current:undefined});
                const prepare=()=>{
                  const stop=issue();
                  if(stop)return unlockStop(stop);
                  const text=agendaOrder().text,found=listedDay.plan(callArgs,text,context(),santiagoToday());
                  // Lo que se oyó después no se entiende como parte de la orden: se pregunta por el bloqueo que ya se había pedido.
                  if("blocked" in found&&["unlock_unclear","unlock_date"].includes(found.reason)&&turnAtCall.trim()&&turnAtCall!==text&&canAsk()){
                    const original=listedDay.plan(callArgs,turnAtCall,context(),santiagoToday());
                    if("args" in original){askInstead=true;return original;}
                    if(["unlock_missing","unlock_turn","unlock_expired"].includes(original.reason))return original;
                  }
                  return found;
                };
                let plan=prepare();
                // Si la llamada se adelantó a la fecha de una orden parcial, aprovechar
                // el cierre del mismo turno antes de devolver «falta lectura». Nunca reenviar.
                const undated=()=>{const found=listedDay.lookup(callArgs,agendaOrder().text,context(),santiagoToday());return !found||"guessed" in found;};
                if("blocked" in plan&&voiceInput&&!budgetTranscriptFinalRef.current&&
                    (plan.reason==="unlock_missing"&&undated()||plan.reason==="unlock_order"&&canAsk())){
                  // El parcial puede corresponder a la consulta anterior. Esperar solo este turno, antes de reservar.

                  const before=utteranceRef.current,turn=budgetTurnRef.current;
                  await speechSignal.wait(()=>!budgetTranscriptFinalRef.current&&turn===budgetTurnRef.current&&
                    before===utteranceRef.current&&!issue()&&channelRef.current===channel&&channel.readyState==="open",450);
                  if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
                  if(turn!==budgetTurnRef.current||withdrawn()||stoppedNow())plan=unlockStop("unlock_corrected");
                  else plan=prepare();
                }
                if("blocked" in plan&&["unlock_missing","unlock_turn","unlock_expired"].includes(plan.reason)&&!issue()&&!changedBeforeDispatch){
                  // «Quita el bloqueo» puede completar el dictado mientras se espera el audio.
                  // Cotejar cambios posteriores a esa resolución, no correcciones de otras herramientas.
                  const withdrawalsBeforeRead=reviewWithdrawalsRef.current;
                  const lookup=listedDay.lookup(callArgs,agendaOrder().text,context(),santiagoToday())??
                    (canAsk()?listedDay.lookup(callArgs,turnAtCall,context(),santiagoToday()):undefined);
                  if(lookup&&taskSession&&(plan.reason==="unlock_missing"||plan.reason==="unlock_turn"||plan.reason==="unlock_expired")&&!askInstead&&!withdrawn()&&!stoppedNow()&&
                    !("guessed" in lookup)&&lookup.expected===undefined&&directDayOrder(callArgs,agendaOrder().text,santiagoToday())){
                    const words=agendaOrder().text;
                    plan={args:callArgs,ask:false,commit:()=>{
                      if(withdrawn()||stoppedNow()||issue()||words!==agendaOrder().text)return false;
                      serverDay=words;return true;
                    }};
                  }else if(lookup){
                    // Nunca reintentar la escritura. El listado privado precede a la
                    // reserva y una interrupción durante la lectura invalida la acción.
                    const rows=await trace.run("pre_read",async()=>{
                      const response=await commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",
                        headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(6000),
                        body:JSON.stringify({name:"list_agenda_blocks",args:lookup.query})});
                      return response.ok?await response.json() as {blocks?:Array<{id?:unknown}>}:null;
                    },v=>Array.isArray(v?.blocks)?"ok":"failed").catch(()=>null);
                    if(channelRef.current!==channel||!orchestratorRef.current.isCurrent(operationEpoch)||channel.readyState!=="open")return;
                    const changed=withdrawalsBeforeRead!==reviewWithdrawalsRef.current;
                    const stop=issue()??(changed?doubtful("unlock_corrected" as const):undefined);
                    // Lo oído durante la lectura se vuelve a juzgar entero en `prepare`: un «por favor» no anula, otra fecha o un «no» sí.
                    if(stop)plan=unlockStop(stop);
                    else if(!Array.isArray(rows?.blocks))plan=unlockStop("unlock_read_failed");
                    else if(lookup.expected!==undefined&&!rows.blocks.some(b=>b?.id===lookup.expected))plan=unlockStop("unlock_identity");
                    else {
                      if(lookup.expected!==undefined)callArgs={...callArgs,blockId:lookup.expected};
                      if("guessed" in lookup)askInstead=true;
                      listedDay.listed(lookup.query,rows,context());
                      plan=prepare();
                    }
                  }
                }
                // En la duda se completa el bloqueo real y la pregunta de siempre lo confirma más abajo.
                if("args" in plan){callArgs=plan.args;if(!plan.ask&&!askInstead)commitDay=plan.commit;}
                else {taskStop=plan;observe(plan.reason,asksBack(plan)?"waiting":"blocked");}
              }
              const reservation=!taskStop&&!retryReasoning&&!engineCall?effects.reserveOrder({
                courtesySince:voiceInput&&onlyCourtesy(utteranceRef.current)?lastOrderTurnRef.current:undefined,response:responseKey(message),
                turn:budgetTurnRef.current,name:item.name,args:callArgs,patient:effectPatient,explicitPatient:explicitScope,
                stale:!!changedBeforeDispatch||reviewCall&&!reviewStands()
              }):undefined;
              const duplicate=reservation&&"blocked" in reservation?reservation:undefined;
              if(commitDay&&!duplicate){
                directDay=commitDay();
                if(!directDay){
                  taskStop=unlockStop("unlock_missing");
                  observe("unlock_missing","blocked");
                  if(reservation&&"finish" in reservation)reservation.finish(JSON.stringify(taskStop));
                }
              }
              // Para precios pendientes la autorización se consume solo tras recibir
              // la transcripción final y comprobar su borrador y revisión.
              const deferredBudgetPriceConfirmation=item.name==="save_budget_draft"&&callArgs.allowUndefinedValues===true&&typeof callArgs.confirmationId==="string";
              const discardOffer=item.name==="discard_budget_draft"?voiceConfirmations.active():undefined;
              const discardVersions=discardOffer?.name==="discard_budget_draft"&&discardOffer.id===callArgs.confirmationId?discardOffer.versions:undefined;
              const finishStep=!duplicate&&!taskStop&&!retryReasoning&&!engineCall&&turnIsCurrent()&&originScope===handoffScope.current
                ? interruptedTask.start(originScope,policy.tool,policy.kind) : undefined;
              if(duplicate)clinicalMeasure?.causal("duplicate");
              else if(!taskStop&&!retryReasoning&&!engineCall){
                clinicalMeasure?.causal("dispatch");
                if(!["stop_ui_actions","list_buttons","get_screen_state","look_at_screen","scroll_screen"].includes(item.name))
                  lastMotion.current=null;
              }
              const voiceApproved = !taskStop && !duplicate && item.name!=="track_patient_tasks" && !retryReasoning && !engineCall && (navigationTool ? exitApproved : (deferredBudgetPriceConfirmation||liveChartNames.has(item.name) || liveDocumentNames.has(item.name) || recordManagementNames.has(item.name) ? false : takeVoiceConfirmation(item.name, callArgs) || reviewCall && reviewStands()));
              // La lectura previa no consume la clave de la escritura. Cada acción
              // de voz comparte la misma clave con el control de esa llamada.
              const recordRoute=(response:Response)=>{
                const delivery=response.headers?.get?.("x-niza-delivery");
                if(response.headers?.get?.("x-niza-phase")){serverProcessed=true;clinicalMeasure?.step("route_server","ok");}
                if(delivery&&delivery!=="client"){
                  serverReturned=true;
                  clinicalMeasure?.step(delivery==="sideband"?"route_sideband":"route_pending",delivery==="sideband"?"ok":"uncertain");
                }
              };
              const budgetRequest:typeof fetch=async(url,init)=>{
                // El permiso se consume una vez. Si el PDF tarda, volver a comprobar el consentimiento al enviar.
                if(voiceInput&&voiceApproved&&item.name==="send_budget_email"&&init?.method==="POST"&&url==="/api/presupuesto/enviar"){
                  await hearOut();
                  if(!deliveryStands()||withdrawn()||!uninterrupted()||uiPausedRef.current||
                     !orchestratorRef.current.isCurrent(operationEpoch)||channelRef.current!==channel||channel.readyState!=="open"){
                    observe("confirmation_mismatch","blocked");
                    return Response.json({error:"Cambió la autorización antes del envío. No se envió el correo."},{status:409});
                  }
                }
                const preparation=taskSession&&voiceInput?nestedBudgetMailCall(item.name,item.call_id,url,init):undefined;
                const live=taskSession&&voiceInput?{session:taskSession,call:preparation?await preparation:item.call_id,
                  sideband:!preparation&&live12&&!!pilot?.operational()&&!quiet&&item.name===requestedItem?.name&&
                  !["prepare_budget_email","send_budget_email"].includes(item.name)&&
                  !(["make_budget","save_budget_draft"].includes(item.name)&&isBudgetEmailRequest(utteranceRef.current,true))}:undefined;
                const response=await taskFetch(url,init,live);
                recordRoute(response);
                return response;
              };
              const budgetAction:typeof onBudgetAction=budgetActionRef.current?
                (name,args,tariff,approved,protocolRows,previewCurrent)=>budgetActionRef.current!(name,args,tariff,approved,protocolRows,previewCurrent,budgetRequest):undefined;
              const visiblePlan=async()=>{
                const valid=()=>visualKey&&activeDialog()?.getAttribute("data-niza-budget-editor")===visualKey&&
                  originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&channelRef.current===channel;
                if(!valid()||!budgetAction||callArgs.query||callArgs.ref)return {};
                const plan=await budgetAction("inspect_budget_editor",{editorKey:visualKey,patientId:patientAtCall});
                return valid()?plan:{};
              };
              let mailScope=originScope,mailPatient=patientAtCall;
              const offerBudgetEmail=async(patientId:number,budgetId:number,continuing=()=>true)=>{
                const currentMail=mailOrder();
                const active=()=>continuing()&&(!resumeMail||!!currentMail&&mailOrder()===currentMail)&&
                  mailScope===handoffScope.current&&mailPatient===screenRef.current?.patientId&&uninterrupted()&&
                  orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open";
                if(!active())return {ok:false,sent:false,message:"Cambió la orden. No se preparó el correo."};
                // Un segundo prepare no debe reemplazar la pregunta cuya respuesta está llegando.
                // Validar sin permiso de ejecución contra la misma revisión del PDF y destinatario.
                const prior=voiceInput?voiceConfirmations.pendingBudgetMail({patientId,budgetId},mailPatient):undefined;
                if(prior&&voiceConfirmations.active()?.origin&&reviewReplyRef.current.awaits(prior.confirmationId)){
                  const args=withoutVoiceConfirmation(prior),handler=activeBudgetDelivery();
                  const question=handler?.patientId===patientId&&handler.budgetId===budgetId
                    ?await handler.run("send_budget_email",args,false)
                    :await budgetAction?.("send_budget_email",args,undefined,false);
                  if(!active()||!voiceConfirmations.pendingBudgetMail(prior,mailPatient))return {ok:false,sent:false,message:"Cambió la revisión. No se envió nada."};
                  if(typeof question?.question==="string"&&question.question===voiceConfirmations.active()?.offer.question)
                    return {...voiceConfirmations.active()!.offer,alreadyAsked:true,prepared:true,sent:false,action:"send_budget_email",arguments:args,
                      message:inputTurns.replyInWindow()&&reviewReplyRef.current.budgetMailAt(prior.confirmationId,budgetTurnRef.current)
                        ?"Respuesta recibida. Usa send_budget_email con arguments y confirmationId sin volver a preguntar."
                        :"La misma pregunta sigue pendiente. Espera la respuesta sin repetir la pregunta."};
                }
                  if(!activeBudgetDelivery()||activeBudgetDelivery()?.patientId!==patientId||activeBudgetDelivery()?.budgetId!==budgetId){
                  const prepared=await budgetAction?.("prepare_budget_email",{patientId,budgetId});
                  if(!active()||prepared?.prepared!==true||typeof prepared.reviewId!=="string")return prepared??{ok:false,sent:false,message:"No se pudo preparar el correo."};
                  const args={patientId,budgetId,reviewId:prepared.reviewId};
                  const question=await monitor.nested("send_budget_email",mode,patientId,()=>budgetAction?.("send_budget_email",args,undefined,false),diagnosticTurn);
                  if(!active()||typeof question?.question!=="string")return question??{ok:false,sent:false,message:"No se pudo preparar la confirmación."};
                  return {...askVoiceConfirmation("send_budget_email",args,question.question),prepared:true,sent:false,action:"send_budget_email",arguments:args,
                    message:"El correo está preparado sin abrir la vista previa. Lee la pregunta y espera la confirmación."};
                }
                const offer=await prepareBudgetEmailOffer({patientId,budgetId,active,getHandler:()=>waitBudgetDelivery(patientId,budgetId,active,300)});
                if(offer.kind!=="ready")return offer.result;
                if(!active())return {ok:false,sent:false};
                const confirmation=askVoiceConfirmation("send_budget_email",offer.args,offer.question);
                return {...confirmation,prepared:true,sent:false,action:"send_budget_email",arguments:offer.args,
                  message:"El correo está preparado. Lee la pregunta y espera el sí. Después llama send_budget_email con arguments y confirmationId."};
              };
              const budgetControl=activeBudgetDelivery();
              const controlRef=typeof callArgs.ref==="string"?elementForRef(callArgs.ref):null;
              const budgetEmailButton=(item.name==="click"||item.name==="press_button")&&!callArgs.hover&&
                (controlRef ? !!controlRef.closest("[data-budget-print-dialog]")&&isBudgetEmailControl(controlRef.textContent)
                  : isBudgetEmailControl(callArgs.label));
              const directCommunication = item.name===APPOINTMENT_WHATSAPP || internalAgenda || mobileSession && agendaRead || (!!appointmentCommunicationRef.current && ["list_agenda","find_patient","agenda_confirmations"].includes(item.name));
              if(voiceReview&&boundReview&&lateConfirmationStop?.reason==="transcript_pending"&&taskStop===lateConfirmationStop&&
                 !duplicate&&!coordinationStop&&!stoppedByHuman&&!uiPaused&&!contextChanged&&inputTurns.replyInWindow()&&
                 !declinesClinicalWrite(utteranceRef.current)&&patientAtCall===callArgs.patientId&&originScope===handoffScope.current){
                const patientId=patientAtCall, reviewId=callArgs.reviewId, revision=callArgs.revision;
                if(patientId&&typeof reviewId==="string"&&typeof revision==="string"){
                  const plan=liveDictationBridge.inspect(patientId,reviewId);
                  const misses=plan.ready&&plan.revision===revision?voiceConfirmations.retryReply(callArgs,transcriptRecovery?.answerAttempt(boundReview)):undefined;
                  if(misses!==undefined){
                    const question=voiceConfirmations.active()!.offer.question;
                    // Manos libres: nada que tocar en pantalla (Luis, 26-dic-2026); Niza vuelve a preguntar por voz.
                    const handsFree=nizaModeRef.current==="manos";
                    if(misses||handsFree){
                      inputTurns.asked();
                      lateConfirmationStop.message=(misses?"La evolución sigue preparada. Pide únicamente que repita la confirmación. "
                        :"La evolución sigue preparada, pero no se oyó la respuesta. Dilo y vuelve a preguntar una sola vez; luego espera en silencio. ")+question;
                    }
                    // Salida inmediata si falló la primera respuesta. Nunca se pulsa desde Live.
                    if(!handsFree&&!transcriptFreshRef.current){
                      const missedTurn=budgetTurnRef.current,missedSpeech=speechCountRef.current,missedMic=localSpeechSequence;
                      const active=()=>panelMounted.current&&channelRef.current===channel&&channel.readyState==="open"&&
                        orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===patientId&&
                        handoffScope.current===originScope&&voiceStatusRef.current==="connected"&&!document.hidden&&
                        !uiPausedRef.current&&!stopLedgerRef.current.stopped&&!callResumeConfirmationPendingRef.current&&
                        !textTransportRef.current&&!chatOpenRef.current;
                      const current=()=>active()&&budgetTurnRef.current===missedTurn&&speechCountRef.current===missedSpeech&&localSpeechSequence===missedMic&&!transcriptFreshRef.current&&!declinesClinicalWrite(utteranceRef.current);
                      setManualReview({scope:originScope,question,run:async()=>{
                        const latest=liveDictationBridge.inspect(patientId,reviewId);
                        if(!current()||!latest.ready||latest.revision!==revision||voiceConfirmations.bindReview(callArgs)!==boundReview||
                           pendingCallsRef.current>0||!takeVoiceConfirmation(item.name,callArgs)){
                          setDiagnosticMessage("Revisa la propuesta vigente antes de guardar.");return;
                        }
                        setManualReview(null);
                        const measure=monitor.begin("save_clinical_review",mode,performance.now(),()=>[],patientId,{},missedTurn);
                        measure?.step("confirmation_manual","ok");
                        try{
                          const tapped={turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current};
                          const result=await liveDictationBridge.saveReview({patientId,reviewId,revision,isCurrent:active,settle:settleSpeech,
                            canCommit:()=>active()&&reviewSaveStands(tapped,{turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current}),
                            onMarks:(count,checked)=>measure?.marks(count,count,checked)});
                          measure?.step("write",result.saved===true?"ok":"uncertain");
                          if(result.saved===true)measure?.step("post_read",result.verified===true?"ok":"uncertain");
                          measure?.finish(result);
                          if(active())setDiagnosticMessage(result.saved===true&&result.verified===true?"Evolución guardada y verificada.":
                            result.saved===true&&result.partial===true?"Evolución releída con cambios pendientes. Revisa la ficha sin repetir el guardado.":
                            "No pude verificar el resultado. Revisa la ficha antes de volver a guardar.");
                        }catch{measure?.finish({saved:false,verificationFailed:true});if(active())setDiagnosticMessage("No pude verificar el guardado. Revisa la ficha antes de repetirlo.");}
                      }});
                    }
                  }
                }
              }
              // La repetición solo devuelve el comprobante. El bloqueo evita reservar otra escritura.
              if(replay?.verified===true&&lateConfirmationStop&&taskStop===lateConfirmationStop&&
                 !coordinationStop&&!contextChanged&&!stoppedByHuman&&!uiPaused&&patientAtCall===screenRef.current?.patientId&&originScope===handoffScope.current){
                output=JSON.stringify(replay);
              }else if(duplicate){
                observe(duplicate.reason==="stale_turn"?"stale_turn":"same_turn_retry","blocked");
                if(changedBeforeDispatch)observe(changedBeforeDispatch,"blocked");
                output=JSON.stringify({...duplicate,...budgetNotSaved});
              }else if(taskStop){
                if(taskStop===coordinationStop){
                  const code=coordinationStop===askWhatStands?"waiting" as const:"blocked" as const;
                  observe(patientConflict?"patient_mismatch":"stale_turn",code);
                  if(!patientConflict&&staleEffect)observe(staleEffect,code);
                }
                const recordSignal = "recordSignal" in recordScope && recordScope.recordSignal || "record_scope";
                rejectRecord(unavailable?"record_engine":recordScope.problem?recordSignal:stoppedByHuman?"record_stop":
                  uiPaused?"record_pause":contextChanged?(patientAtCall!==screenRef.current?.patientId?"record_changed":"record_edit"):
                  !displayAllowed&&!internalRecord?"record_display":rutCheck.question||phoneCheck.question?"record_identity":
                  communicationBlocked?"record_communication":"record_task");
                if ((stoppedByHuman||uiPaused)&&!clinicalStop?.stopped&&!unavailable&&!recordScope.problem)
                  observe(stopLedgerRef.current.stopSource,"ok");
                if(!opening&&!rutCheck.question&&!phoneCheck.question&&!lateConfirmationStop)observe(
                  unavailable?"engine_missing":recordScope.problem?recordSignal:stoppedByHuman&&!stopLedgerRef.current.modelPause?"human_stop":stoppedByHuman||uiPaused?"screen_pause":contextChanged?"context_change":
                  visibleAction&&!displayAllowed&&!internalRecord?"display_gate":listStop?"task_gate":mailIncomplete?"appointment_voice":
                  communicationBlocked?(emailAction?"appointment_channel":"communication_gate"):"task_gate",asksBack(taskStop)?"waiting":"blocked");
                if(clinicalMeasure&&!rutCheck.question&&!phoneCheck.question)clinicalMeasure.step(unavailable?"motor":"context",unavailable?"failed":asksBack(taskStop)?"waiting":"blocked");
                if(item.name==="save_budget_draft"){
                  trace.add(unavailable?"motor":"context","failed");
                  output=JSON.stringify({...taskStop,ok:false,saved:false,reason:contextChanged?"save_context_changed":unavailable?"engine_unavailable":listStop?.reason??"save_context_blocked"});
                }else{
                  // Una pregunta no es un rechazo: Niza y el Centro la reciben como espera de respuesta.
                  const {blocked:_refused,...asking}=taskStop as Record<string,unknown>;
                  output=JSON.stringify({...(asksBack(taskStop)?asking:taskStop),...budgetNotSaved});
                }
              }
              else if(!retryReasoning&&!engineCall&&mailRoute==="stop")
              output=JSON.stringify({blocked:true,sent:false,message:"No repitas la consulta. Usa el resultado anterior. Si hay una pregunta de correo, espera la respuesta. No anuncies un envío."});
            else if (!retryReasoning && !engineCall && item.name==="list_consent_templates") output=JSON.stringify(listConsentTemplates(callArgs.query));
              else if (!retryReasoning && !engineCall && item.name===APPOINTMENT_EMAIL) {
                const authorizedText=utteranceRef.current;
                // Un «por favor» o «gracias» mientras se comprueba la cita no retira la orden que ya pasó sus controles.
                const courteous=()=>{
                  const now=utteranceRef.current,turn=budgetTurnRef.current;
                  return voiceInput&&!withdrawn()&&(turn===mailTurn&&now!==authorizedText&&now.startsWith(authorizedText)&&onlyCourtesy(now.slice(authorizedText.length))||
                    turn===mailTurn+1&&onlyCourtesy(now));
                };
                const active=async()=>{
                  if(!mailAnswered&&courteous())await speechSignal.wait(()=>courteous()&&!phraseDone(600),1500);
                  // Una voz recién oída puede ser un «no»: se escuchan sus palabras antes de enviar.
                  if(mailAnswered)await hearOut();
                  return orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open"&&
                  channelEpoch===communicationEpoch.current && (mailComplete()||!mailAnswered&&courteous()) && !uiPausedRef.current && !stopLedgerRef.current.stopped && uninterrupted() &&
                  (mailAnswered||authorizedText===utteranceRef.current||courteous()) && (directAgendaAction || originScope===handoffScope.current);
                };
                const mailRequest:typeof fetch=async (url,init)=>{
                  const stage=init?.method==="POST"?"appointment_submit":"appointment_check";
                  const start=performance.now();
                  try{
                    const res=await commandFetch(url,init);
                    observe(stage,traceHttp(res.status),performance.now()-start);
                    return res;
                  }catch(error){observe(stage,"network_or_exception",performance.now()-start);throw error;}
                };
                const mailResult:Record<string,unknown>=await sendAppointmentEmail(callArgs,voiceApproved,appointmentEmailSession.current,active,mailRequest,
                  reviewMail || mobileMail && !!appointmentEmailSession.current.pending && (!confirmMail||!voiceApproved));
                const mailStop=(["appointment_target","appointment_address","appointment_interrupted"] as const).find(reason=>reason===mailResult.reason);
                if(mailStop)observe(mailStop,"blocked");
                output=JSON.stringify(mailResult);
              }
              else if (!retryReasoning && !engineCall && directCommunication) try {
                if(item.name===APPOINTMENT_WHATSAPP){
                  const res=await trace.run("http",()=>commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:item.name,args:withoutVoiceConfirmation(callArgs)}),signal:AbortSignal.timeout(18000)}),r=>traceHttp(r.status));
                  const result=await res.json().catch(()=>null) as Record<string,unknown>|null;
                  if(!orchestratorRef.current.isCurrent(operationEpoch)||channelRef.current!==channel)return;
                  if(channelEpoch!==communicationEpoch.current||!sameTurnAtCall()||responseOutdated()){
                    output=JSON.stringify({prepared:false,sent:false,message:"Cambió la solicitud. No se mostró el enlace anterior."});
                  } else if(res.ok&&result?.prepared===true&&result.sent===false&&isPreparedWhatsAppUrl(result.whatsappUrl)&&typeof result.patientName==="string"&&typeof result.day==="string"&&typeof result.time==="string"){
                    setAppointmentWhatsApp({url:result.whatsappUrl,patientName:result.patientName,day:result.day,time:result.time});
                    // The trusted server URL is rendered by the app, never generated or echoed by the model.
                    const {whatsappUrl:_privateLink,...receipt}=result;
                    output=JSON.stringify(receipt);
                  } else {
                    setAppointmentWhatsApp(null);
                    output=JSON.stringify({prepared:false,sent:false,message:typeof result?.message==="string"?result.message:"No pude preparar el mensaje de WhatsApp. No se envió nada."});
                  }

                } else {
                  const range=internalAgenda?internalAgendaRange(callArgs):null;
                  if(internalAgenda && (!range||!sameTurnAtCall())){
                    output=JSON.stringify({error:"Indica la fecha de la agenda que deseas consultar."});
                  }else{
                    const name=internalAgenda?"list_agenda":item.name;
                    const args=range??withoutVoiceConfirmation(callArgs);
                    const res=await trace.run("http",()=>commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(35000)}),r=>traceHttp(r.status));
                    const data=await res.json().catch(()=>null);
                    const result=data && typeof data==="object" && !Array.isArray(data)?data as Record<string,unknown>:null;
                    const valid=res.ok && result && !result.error;
                    output=JSON.stringify(!valid?{error:result?.error||"No pude verificar la consulta de agenda."}:
                      internalAgenda?{...result,internalAccess:true,retrieved:Array.isArray(result?.appointments),displayed:false}:result);
                  }
                }
              } catch {
                if(item.name===APPOINTMENT_WHATSAPP)setAppointmentWhatsApp(null);
                output=JSON.stringify({ok:false,sent:false,message:"No pude completar la consulta. No se abrió ninguna ventana ni se envió ningún mensaje."});
              }
              else if (!retryReasoning && !engineCall) try {
                const missed = voiceDialogOutcome(takeLateVoiceDialogs());
                const { dialogs } = await withVoiceDialogs(voiceApproved && item.name !== "save_clinical_review" && item.name !== "save_periodontal_exam", async () => {
                const applyMarks = async (actions: Parameters<typeof applyMobileChart>[0]) => {
                  clinicalMeasure?.marks(actions.length,actions.length);
                  const result = await applyMobileChart(actions, {
                    current:()=>channelRef.current===channel && channel.readyState==="open" &&
                      orchestratorRef.current.isCurrent(operationEpoch) && handoffScope.current===originScope && !uiPausedRef.current&&(accepted?reviewStands():typeof callArgs.confirmationId==="string"?turnIsCurrent()||orderHolds():orderAlive()),
                    read:async patientId=>{
                      const response = await trace.run("http",()=>commandFetch("/api/live/action",{
                        method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                        body:JSON.stringify({name:"get_dental_chart",args:{patientId},mobileChartCheck:true})
                      }),r=>traceHttp(r.status));
                      return response.ok ? response.json() : null;
                    },
                    write:async action=>{
                      const response = await trace.run("http",()=>commandFetch("/api/live/action",{
                        method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                        body:JSON.stringify({...action,approved:true})
                      }),r=>traceHttp(r.status));
                      if (!response.ok) return {saved:false,error:"SpeakDent rechazó el cambio ("+response.status+")."};
                      return response.json();
                    }
                  });
                  window.dispatchEvent(new Event("gd-clinical-updated"));
                  if ("applied" in result && typeof result.applied==="number") {
                    clinicalMeasure?.marks(actions.length,actions.length,result.applied);
                    clinicalMeasure?.step("post_read",result.verified?"ok":"failed");
                  }
                  if (result.verified) clinicalContext.current.remember(actions[0]?.args.patientId,actions.map(a=>a.args),"odontograma verificado");
                  setNavigationMessage(result.message);
                  return JSON.stringify(result);
                };
                const samePatient=patientGuard(callArgs.patientId,patientAtCall,()=>screenRef.current?.patientId,
                  ()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open");
                // Lecturas identificadas desde Inicio, sin abrir una ficha ni autorizar OCR.
                const internalHistory = mobileSession && item.name==="read_patient_anamnesis" &&
                  recordScope.directId !== undefined && recordScope.directId !== patientAtCall;
                const directRead = !displayRequested && (patientAtCall === undefined || internalHistory) &&
                  (item.name==="read_patient_anamnesis" || (item.name==="read_clinical_file" && callArgs.source==="patient" && callArgs.ocr!==true));
                const readPatientId = callArgs.patientId;
                const validDirectRead = () => directRead && typeof readPatientId === "number" &&
                  (internalHistory ? screenRef.current?.patientId === patientAtCall && handoffScope.current === originScope :
                    screenRef.current?.patientId === undefined) && documentPatientRef.current?.(readPatientId)?.ok === true;
                if (directRead && !validDirectRead()) throw new Error("Identifica una ficha autorizada para consultar sus antecedentes.");
                const requiresPatient=["manage_specialty_record","manage_patient_finance","consult_specialty_record","resolve_clinical_context","consult_patient_sequence","structure_patient_anamnesis","structure_document_dictation","fill_clinical_document","structure_clinical_evolution","read_patient_anamnesis","upload_cadcam_file"].includes(item.name) || (item.name==="read_clinical_file"&&callArgs.source==="patient");
                // Con otra ficha abierta al llamar, la ruta de contexto (abajo) abre la pedida: solo se corta si era la misma y cambió.
                if(requiresPatient && directDoc===undefined && docTarget?.mode!=="blocked" && patientAtCall!==undefined && (callArgs.patientId===undefined||callArgs.patientId===patientAtCall) && !samePatient())throw new Error("Cambió la ficha. Identifica al paciente antes de continuar.");
                const imageAlreadySelected = item.name==="review_patient_image" && screenRef.current?.patientId===callArgs.patientId &&
                  Array.from(document.querySelectorAll('[data-testid="image-lienzo"] [data-voice-image-id]')).some(node=>node.getAttribute("data-voice-image-id")===String(callArgs.imageId));
                const protectedWork=()=>!!draftRef.current||saving.current||liveDictationBridge.isReviewOpen()||liveDictationBridge.isSaving(screenRef.current?.patientId)||blockingDialog(document);
                const hasPendingWork=()=>protectedWork()||navigationBlocked(document);
                // Sin ficha abierta (Inicio, Agenda, Pacientes…) se resuelve el ID explícito. Nunca se usa la última ficha seleccionada.
                // Antes solo valía en Inicio: desde Agenda la misma consulta exigía abrir la ficha (19-dic-2026, equivalencia operativa).
                const quietPatient=mobileSession&&!displayRequested&&(
                  (background && ["consult_specialty_record","consult_patient_sequence","review_clinical_alerts","manage_patient_finance","manage_specialty_record","manage_patient_image","manage_implant_record","manage_periodontal_reading"].includes(item.name))||
                  item.name==="review_patient_image"||item.name==="structure_patient_anamnesis");
                const homeOperation = quietPatient || originSection!==undefined && originSection!=="Ficha clínica" && !displayRequested && patientAtCall===undefined &&
                  (["consult_specialty_record","manage_periodontal_reading","manage_implant_record","manage_patient_image"].includes(item.name) ||
                   (["manage_specialty_record","manage_patient_finance"].includes(item.name) && callArgs.action==="list"));
                const homeTarget=()=>typeof readPatientId==="number" ? clinicalTargetRef.current?.(readPatientId,quietPatient) : undefined;
                const target=homeOperation ? homeTarget() : undefined;
                const currentHome=()=>{
                  const now=homeTarget();
                  return !!target && now?.scope===target.scope && now.name===target.name &&
                    handoffScope.current===originScope && screenRef.current?.section===originSection &&
                    screenRef.current?.patientId===(quietPatient?patientAtCall:undefined) && (!quietPatient || turnIsCurrent()) && orchestratorRef.current.isCurrent(operationEpoch) &&
                    channelRef.current===channel && channel.readyState==="open";
                };
                if(homeOperation && (!currentHome() || (item.name.startsWith("manage_") && callArgs.action!=="list" &&
                   callArgs.operation!=="list" && (hasPendingWork() || !sameTurnAtCall())))) {
                  output=JSON.stringify({blocked:true,message:"Verifica la ficha con find_patient y termina cualquier edición pendiente antes de cambiar registros."});
                  return;
                }
                const routeProblem = blockedBudgetNavigation ? "Usa las herramientas de presupuesto con el paciente identificado. Muestra el borrador solo por solicitud expresa mediante show_budget_draft." :
                  (budgetDraftTools.has(item.name)||["list_patient_budgets","preview_budget_pdf","prepare_budget_email","send_budget_email"].includes(item.name))||directRead||homeOperation||imageAlreadySelected || directDoc !== undefined || item.name==="manage_clinical_document" ? null : await routeLiveContext(item.name,callArgs,{
                  screen:()=>screenRef.current,
                  active:()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open",
                  blocked:hasPendingWork,
                  allowPresentation:displayAllowed,
                  navigate:target=>navigateRef.current?.(target),
                  wait:()=>new Promise<void>(resolve=>setTimeout(resolve,100)),
                });
                if(!orchestratorRef.current.isCurrent(operationEpoch)||channelRef.current!==channel||channel.readyState!=="open")return;
                const changedDuringPreparation=accepted ? (reviewStands()?undefined:"turn_sequence" as const) : policy.kind==="effect"&&doubtful(contextGate(policy.kind,
                  callArgs.patientId==null&&!directAgendaAction&&originScope!==handoffScope.current));
                if(changedDuringPreparation&&heardMore()){
                  observe("stale_turn","waiting");
                  output=JSON.stringify({...budgetNotSaved,...askWhatStands});
                  return;
                }
                if(changedDuringPreparation){
                  observe("stale_turn","blocked");
                  observe(changedDuringPreparation,"blocked");
                  output=JSON.stringify({...budgetNotSaved,blocked:true,executed:false,reason:"stale_turn",message:"Cambió el contexto durante la preparación. No se ejecutó la acción."});
                  return;
                }
                if(routeProblem){
                  rejectRecord(blockedBudgetNavigation?"record_budget":"record_route");
                  output=JSON.stringify({ok:false,blocked:true,message:routeProblem,state:screenState()});
                  return;
                }
                if(requiresPatient&&!directRead&&!homeOperation&&directDoc===undefined&&docTarget?.mode!=="blocked"&&!samePatient())throw new Error("Verifica la ficha antes de preparar el contenido clínico.");
                if(localPrintNames.has(item.name)){
                  if(item.name==="list_local_printers"){
                    try{output=JSON.stringify({ok:true,printers:await listLocalPrinters()});}catch(e){output=JSON.stringify({ok:false,message:e instanceof Error?e.message:"No se pudo conectar a SpeakDent Print."});}
                  }else{
                    const id=callArgs.patientId;
                    const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open"&&(screenRef.current?.patientId===undefined||screenRef.current.patientId===id);
                    const found=typeof id==="number"?documentPatientRef.current?.(id):undefined;
                    if(!found?.ok||!current())output=JSON.stringify({ok:false,message:"Identifica al paciente correcto antes de imprimir. No se solicitó impresión."});
                    else output=JSON.stringify(await printLocalDocument(callArgs,{conversation:channel,active:current}));
                  }
                } else if(item.name==="review_clinical_alerts"){
                  const pid=callArgs.patientId;
                  if(typeof pid!=="number"||!(quietPatient?currentHome():samePatient()))output=JSON.stringify({error:"Identifica la ficha correcta."});
                  else {
                    const res=await fetch("/api/niza-clinical-alerts",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId:pid,proposed:callArgs})});
                    const alerts=res.ok?await res.json():null;
                    output=JSON.stringify(alerts&&(quietPatient?currentHome():samePatient())?alerts:{error:"No se pudieron revisar los avisos."});
                  }
                } else if(item.name==="clinical_preferences"){
                  const response=await fetch("/api/niza-preferences",callArgs.action==="list"
                    ? {cache:"no-store",credentials:"same-origin"}
                    : {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                       body:JSON.stringify({action:callArgs.action,entry:{kind:callArgs.kind,phrase:callArgs.phrase,replacement:callArgs.replacement}})});
                  output=JSON.stringify(response.ok?await response.json():{error:"No se pudieron consultar o guardar las preferencias."});
                } else if(item.name==="coordinate_clinical_visit"){
                  // Omitir no hace ni deshace nada: basta la orden.
                  output=JSON.stringify(clinicalVisit.control(callArgs,screenRef.current?.patientId));
                } else if(item.name==="complete_budget_treatment"){
                  const result=await budgetAction?.(item.name,withoutVoiceConfirmation(callArgs),undefined,voiceApproved)??{saved:false,message:"Presupuestos no disponible."};
                  output=JSON.stringify(typeof result.question==="string"&&!voiceApproved?askVoiceConfirmation(item.name,callArgs,result.question):result);
                } else if(clinicOperationsNames.has(item.name)){
                  const active=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open";
                  const touched=["list","capabilities"].includes(String(callArgs.action))||clinicOperations.current.leavesScreenAlone(callArgs)?[]:clinicOperations.current.touches(callArgs);
                  if(callArgs.confirmationId!==undefined&&!voiceApproved){
                    // El permiso pudo vencer o consumirse durante la reserva.
                    output=JSON.stringify({blocked:true,executed:false,saved:false,reason:"confirmation_changed",
                      message:"La confirmación dejó de estar disponible. Comprueba el resultado antes de volver a intentarlo."});
                  }else if(touched?editingRecord(document,touched):navigationBlocked(document)){
                    output=JSON.stringify({error:touched?"Ese mismo registro está abierto con cambios sin guardar. Guárdalos o ciérralo y repito el cambio.":"Hay un formulario abierto. Termínalo antes de este cambio, que afecta toda la pantalla."});
                  }else{
                    const result=await clinicOperations.current.run(withoutVoiceConfirmation(callArgs),active,voiceApproved,observe);
                    if(callArgs.action==="capabilities" && Array.isArray(result.tools) && enginesRef.current) {
                      const names=result.tools.filter((name): name is string=>typeof name==="string");
                      output=JSON.stringify({...result,engine:enginesRef.current.engine,availability:enginesRef.current.describe(names)});
                    }else if(typeof result.question==="string"&&typeof result.reviewId==="string"&&!voiceApproved){
                      const confirmation=askVoiceConfirmation(item.name,{action:"apply",reviewId:result.reviewId},result.question);
                      if (active() && turnIsCurrent() && (budgetTranscriptFinalRef.current||stableContext()) && !transcriptFreshRef.current)
                        agendaConfirmation.offer(callArgs,result.reviewId,confirmation.confirmationId,budgetTurnRef.current);
                      output=JSON.stringify({...result,...confirmation,nextAction:"apply"});
                    }else{
                      if(result.verified===true)window.dispatchEvent(new Event("gd-clinical-updated"));
                      // Si cambió la nomenclatura, toda la app y Niza la usan desde ya.
                      if(result.numbering==="chile"||result.numbering==="fdi"){setNizaNumbering(result.numbering);refreshDentalNumbering();output=JSON.stringify({...result,message:String(result.message??"")+numberingInstruction(result.numbering)});}
                      else output=JSON.stringify(result);
                    }
                  }
                } else if(item.name==="manage_specialty_record"||item.name==="manage_patient_finance"){
                  const active=()=>homeOperation?currentHome():samePatient()&&orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open";
                  if(callArgs.action!=="list"&&item.name==="manage_specialty_record"&&editingRecord(document,[String(callArgs.specialty)])){
                    output=JSON.stringify({error:"Esa misma especialidad está abierta con cambios sin guardar. Guárdalos o descártalos y repito el cambio."});
                  }else{
                    let result=await specialtyActions.current.run(item.name,withoutVoiceConfirmation(callArgs),active,voiceApproved);
                    // Preparar y guardar en la misma orden: antes Niza leía la revisión, preguntaba y al aplicar volvía a preguntar.
                    if(callArgs.action==="prepare"&&callArgs.reviewId===undefined&&specialtyOrderIsEnough(item.name,callArgs)&&typeof result.reviewId==="string"&&active()&&orderAlive())
                      result=await specialtyActions.current.run(item.name,{...withoutVoiceConfirmation(callArgs),action:"apply",reviewId:result.reviewId},()=>active()&&orderAlive(),true);
                    if(typeof result.question==="string"&&!voiceApproved)output=JSON.stringify(askVoiceConfirmation(item.name,callArgs,result.question+" ¿Confirmas?"));
                    else {
                      if(result.verified===true){
                        window.dispatchEvent(new Event("gd-clinical-updated"));
                        window.dispatchEvent(new CustomEvent("gd-specialty-updated",{detail:{patientId:callArgs.patientId,specialty:callArgs.specialty}}));
                      }
                      if(nizaModeRef.current==="pantalla"&&Array.isArray(result.lines))setVisibleActivity({label:String(result.summary??"Revisión de Niza"),phase:"finished",lines:result.lines.map(String)});
                      output=JSON.stringify({...result,state:screenState()});
                    }
                  }
                } else if(item.name==="consult_specialty_record"){
                  const validFocus=clinicalContext.current.checkpoint();
                  const active=()=>validFocus()&&(homeOperation?currentHome():samePatient());
                  const result=await specialtyRef.current?.(callArgs,active);
                  if(active()&&!homeOperation)clinicalContext.current.specialtyFocus(callArgs.patientId,result);
                  output=JSON.stringify(active()&&result?result:{found:false,error:"No pude verificar la ficha activa. Se descartó la consulta."});
                } else if(item.name==="resolve_clinical_context"){
                  followTooth();
                  output=JSON.stringify(await clinicalContext.current.resolve(callArgs,{
                    current:()=>samePatient(),today:santiagoToday(),
                    read:async(name,args)=>{
                      const response=await commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(12000)});
                      return response.ok?await response.json():null;
                    },
                    budgets:async budgetId=>budgetAction?.("list_patient_budgets",{patientId:callArgs.patientId,budgetId})
                  }));
                } else if (item.name==="track_patient_tasks"){
                  output=JSON.stringify(patientTasks.control(callArgs,screenRef.current?.patientId));
                } else if (item.name==="consult_patient_sequence"){
                  const validRead=()=>turnIsCurrent()&&uninterrupted()&&originScope===handoffScope.current&&
                    (quietPatient?currentHome():samePatient());
                  if(Array.isArray(callArgs.steps)&&callArgs.steps.length>1){
                    const blocked={done:false,blocked:true,error:"La consulta no se pudo verificar."};
                    const response=validRead()?await trace.run("http",()=>commandFetch("/api/live/action",{
                      method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                      body:JSON.stringify({name:item.name,args:{patientId:callArgs.patientId,steps:callArgs.steps}}),
                      signal:AbortSignal.timeout(12000)
                    }),r=>traceHttp(r.status)):null;
                    const batch=response?.ok?await response.json() as Record<string,unknown>|null:null;
                    output=JSON.stringify(validRead()&&batch&&typeof callArgs.patientId==="number"&&batch.patientId===callArgs.patientId?batch:blocked);
                  }else output=JSON.stringify(await runPatientSequence(callArgs,validRead,async(name,args)=>{
                    const response=await trace.run("http",()=>commandFetch("/api/live/action",{
                      method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                      body:JSON.stringify({name,args}),signal:AbortSignal.timeout(12000)
                    }),r=>traceHttp(r.status));
                    return response.ok?await response.json():null;
                  }));
                } else if (budgetControl && budgetEmailButton && isBudgetEmailRequest(utteranceRef.current,true) &&
                  screenRef.current?.patientId===budgetControl.patientId) {
                  // El diálogo protege sus botones. El envío usa el folio y el PDF verificados del diálogo.
                  clinicalMeasure?.redirect();
                  clinicalMeasure=monitor.begin("prepare_budget_email",mode,enqueuedAt,snapshot,budgetControl.patientId,{},diagnosticTurn);
                  output=JSON.stringify(await offerBudgetEmail(budgetControl.patientId,budgetControl.budgetId));
                } else if (item.name === "fill_field" && patientRutLabel(callArgs.label) && !callArgs.context &&
                  !activeDialog() && !document.querySelector('[data-patient-rut="true"]') &&
                  typeof patientAtCall === "number" && newPatientRef.current) {
                  // La ficha se pudo crear tras el apellido. Nunca abrir un ingreso desde fill_field.
                  clinicalMeasure?.redirect();
                  clinicalMeasure=monitor.begin("intake_rut",mode,enqueuedAt,snapshot,patientAtCall,{},diagnosticTurn);
                  const intake = prepareLivePatientIntake({ rut: callArgs.text, documentType: "rut" }, santiagoToday());
                  const result = await newPatientRef.current({ ...intake, rutTargetId: patientAtCall }, false, observe);
                  if (typeof result.message === "string") setNavigationMessage(result.message);
                  output = JSON.stringify({ ...result, done: result.saved === true && result.verified === true });
                } else if (item.name === COMPLETE_TASK) {
                  const scope = taskScopeRef.current;
                  const result = await runLiveTask(callArgs, voiceApproved, {
                    memory: taskMemory.current,
                    computer:(name,args,approved)=>monitor.nested(name,mode,patientAtCall,()=>runLiveComputer(name,args,approved),diagnosticTurn),
                    modules: !mobileSession && nizaModeRef.current === "pantalla" ? {
                      screen: () => screenRef.current, navigate: target => navigateRef.current?.(target),
                      blocked: () => uiPausedRef.current || !!hasPendingWork(),
                    } : undefined,
                    section: screenRef.current?.section, tab: screenRef.current?.tab, patientId: patientAtCall, read: liveRead, scope,
                    current: () => screenRef.current?.patientId === patientAtCall && taskScopeRef.current === scope &&
                      orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel && channel.readyState === "open",
                    place: () => JSON.stringify([screenRef.current?.section, screenRef.current?.tab]),
                    progress: (index, total, label) => setNavigationMessage(`Paso ${index} de ${total} · ${label}`),
                  });
                  setNavigationMessage(result.needsVoiceConfirmation && result.question ? result.question : result.nextQuestion ?? result.message);
                  output = JSON.stringify({ ...result, state: screenState() });
                } else if (liveUiNames.has(item.name)) {
                  if (item.name === "stop_ui_actions") {
                    // Ya se frenó al recibir la llamada. Al salir de la cola solo se informa.
                    if(staleStop||pauseAtCall!==stopLedgerRef.current.pauseId||!uiPausedRef.current){
                      output=JSON.stringify({done:true,stopped:false,message:"La pausa anterior ya fue sustituida. Respeta la orden vigente sin repetir acciones."});
                    }else{
                      const outcome = stopOutcome(stopLedgerRef.current.report(),scrollStoppedRef.current,stopLedgerRef.current.modelPause);
                      setNavigationMessage(stopNoticeForScreen(stopLedgerRef.current.report()));
                      output = JSON.stringify({ ...outcome, state: screenState() });
                    }
                  } else {
                  const uiArgs = callArgs;
                  const step=item.name==="scroll_screen"?relativeStep(uiArgs):undefined;
                  const receipt=item.name==="scroll_screen"&&localStep.current?.turn===budgetTurnRef.current?localStep.current:null;
                  if(receipt){
                    clinicalMeasure?.causal("duplicate");
                    clinicalMeasure?.redirect();
                  }
                  if(item.name==="scroll_screen"&&!receipt){
                    lastMotion.current=null;
                    if(step){
                      const dialog=activeDialog(),section=screenRef.current?.section;
                      const motion={at:performance.now(),resume:(turn:number,pause:number)=>{
                        const current=()=>lastMotion.current===motion && channelRef.current===channel && channel.readyState==="open" &&
                          budgetTurnRef.current===turn && continueMotion(utteranceRef.current) &&
                          stopLedgerRef.current.uninterrupted(pause) && !document.hidden && !clinicalVoiceActive() &&
                          !callResumeConfirmationPendingRef.current && !transcriptFreshRef.current &&
                          originScope===handoffScope.current && patientAtCall===screenRef.current?.patientId &&
                          section===screenRef.current?.section && editAtCall===navigationRevision() && dialog===activeDialog();
                        void orchestratorRef.current.enqueue(operationEpoch,current,async()=>{
                          const result=await monitor.nested("scroll_screen",mode,patientAtCall,()=>runLiveUi("scroll_screen",step));
                          if(!current())return;
                          localStep.current={turn,direction:step.direction,result};
                          setNavigationMessage(result.message);
                          if(result.done)motion.at=performance.now();
                          else lastMotion.current=null;
                        }).catch(()=>{if(current())lastMotion.current=null;});
                      }};
                      lastMotion.current=motion;
                    }
                  }
                  const result = receipt
                    ? step?.direction===receipt.direction ? receipt.result
                      : {done:false,message:"Ya procesé la continuación en otra dirección. No repetí el desplazamiento."}
                    : liveComputerNames.has(item.name) ? await runLiveComputer(item.name, uiArgs, voiceApproved) : await runLiveUi(item.name, uiArgs, voiceApproved);
                  if(item.name==="scroll_screen"&&!result.done&&!("cancelled" in result&&result.cancelled))lastMotion.current=null;
                  setNavigationMessage(result.message);
                  // Las acciones «como persona» ya esperaron a que la pantalla se asentara (afterAction): no se suma otra pausa.
                  if (!liveComputerNames.has(item.name) && item.name !== "list_buttons") await settleScreen({ minMs: QUIET_MS });
                  output = JSON.stringify({ ...result, state: screenState(), ...await visiblePlan() });
                  }
                } else if (liveScreenNames.has(item.name)) {
                  output = JSON.stringify({...screenState(true),...await visiblePlan()});
                } else if (liveManualNames.has(item.name)) {
                  let manualArgs: Record<string, unknown> = {};
                  try { manualArgs = JSON.parse(item.arguments || "{}"); } catch { manualArgs = {}; }
                  output = JSON.stringify(consultNizaManual({ query: typeof manualArgs.query === "string" ? manualArgs.query : "", screen: placeRef.current }));
                } else if (item.name === "assess_reviewed_regimen") {
                  const pid=screenRef.current?.patientId;
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===pid;
                  if(typeof pid!=="number"||!Number.isSafeInteger(pid)||pid<1||!current()){
                    output=JSON.stringify({found:false,proposalAllowed:false,message:"Abre y verifica primero la ficha del paciente."});
                  }else{
                    try{
                      const args=JSON.parse(item.arguments||"{}") as Record<string,unknown>;
                      const payload={patientId:pid,drug:args.drug,indication:args.indication,presentation:args.presentation};
                      const res=await fetch("/api/documentos/adecuacion-farmacologica",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
                      const assessment=await res.json();
                      output=JSON.stringify(current()&&res.ok?assessment:{found:false,proposalAllowed:false,message:"No se pudo confirmar el cribado para la ficha abierta. No utilices un resultado anterior."});
                    }catch{output=JSON.stringify({found:false,proposalAllowed:false,message:"Cribado no disponible; no se ha evaluado la adecuación."});}
                  }
                } else if (item.name === "consult_reviewed_regimen") {
                  try {
                    const args=JSON.parse(item.arguments||"{}") as Record<string,unknown>;
                    const params=new URLSearchParams();
                    for(const key of ["drug","indication","presentation"])if(typeof args[key]==="string")params.set(key,String(args[key]).slice(0,500));
                    const res=await fetch("/api/documentos/referencia-farmacologica?"+params,{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});
                    const reference=await res.json();
                    output=JSON.stringify(res.ok?reference:{found:false,proposalAllowed:false,message:"Referencia no disponible; el profesional dicta la pauta."});
                  }catch{output=JSON.stringify({found:false,proposalAllowed:false,message:"Referencia no disponible; el profesional dicta la pauta."});}
                } else if (liveVademecumNames.has(item.name)) {
                  let vademecumArgs: Record<string, unknown> = {};
                  try { vademecumArgs = JSON.parse(item.arguments || "{}"); } catch { vademecumArgs = {}; }
                  const curScreen = screenRef.current;
                  const pid = curScreen?.patientId;
                  if (pid && Number.isSafeInteger(pid) && pid > 0) {
                    const anamnesis = await readActiveAnamnesis(pid);
                    const pSafe = curScreen?.patientSafety;
                    const ageYears = ageYearsFromBirthDate(pSafe?.birthDate, santiagoToday());
                    output = JSON.stringify(pharmacologyVoiceReference(await consultVademecum(vademecumArgs, {
                      safety: { ageYears, anamnesis, legacyAllergies: pSafe?.allergies, legacyHistory: pSafe?.history },
                    })));
                  } else {
                    output = JSON.stringify(pharmacologyVoiceReference(await consultVademecum(vademecumArgs)));
                  }
                } else if (livePatientNames.has(item.name)) {
                  const patientArgs = callArgs;
                  const fill = newPatientRef.current;
                  const intake=item.name === "rename_patient" ? prepareLivePatientRename(patientArgs) : prepareLivePatientIntake(patientArgs, santiagoToday());
                  const result = attachment && (!("identity" in attachment) || !attachment.current() || attachmentAtCall.file!==attachedImageRef.current ||
                    !turnIsCurrent() || withdrawn() || channelRef.current!==channel || originScope!==handoffScope.current)
                    ? {filled:false,created:false,message:"Cambió el adjunto, la ficha o la instrucción. No se creó la ficha."}
                    : fill
                    ? await fill(attachment?{...intake,attachmentIdentity:true}:intake, patientArgs.save === true, item.name==="fill_new_patient_form"?observe:undefined)
                    : { filled: false, created: false, message: "El ingreso de pacientes no está disponible en esta pantalla." };
                  if(clinicalMeasure&&typeof result.patientId==="number")monitor.scopeFor(clinicalMeasure,result.patientId);
                  if (typeof result.message === "string") setNavigationMessage(result.message);
                  output = JSON.stringify(result);
                  // Verificador común: al cerrar el ingreso, relee la ficha antes de decir «verificado».
                  output = await trace.run("post_read",()=>verifyWrite(item.name, patientArgs, output, async (name, readArgs) => {
                    const read = await commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args:readArgs})});
                    return read.ok ? await read.json() as unknown : null;
                  }),v=>{try{const p=JSON.parse(v) as Record<string,unknown>;return p.verificationUnavailable?"uncertain":p.verified===false?"failed":p.verifiedBy==="relectura"?"ok":"waiting";}catch{return "uncertain";}});
                  if(attachment){
                    const verified=JSON.parse(output) as Record<string,unknown>;
                    const next=attachmentIntake.current.finish(attachmentContext(),verified);
                    if(next)output=JSON.stringify({...verified,nextStep:next});
                  }
                } else if (liveBudgetDeliveryNames.has(item.name)) {
                  const args=withoutVoiceConfirmation(callArgs);
                  const budgetId=Number(args.budgetId);
                  // Un folio basta («muéstrame el presupuesto 3270», «envía el 3270»): la ficha se ubica sin navegar.
                  if(Number.isSafeInteger(budgetId)&&budgetId>0&&!(Number.isSafeInteger(Number(args.patientId))&&Number(args.patientId)>0)){
                    const located=await budgetAction?.("locate_budget",{budgetId});
                    if(located?.ok===true&&typeof located.patientId==="number"){args.patientId=located.patientId;callArgs.patientId=located.patientId;}
                  }
                  const patientId=Number(args.patientId);
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&
                    (screenRef.current?.patientId===patientId||budgetDraftPatientRef.current===patientId||lastBudgetPatientRef.current===patientId||
                      ["preview_budget_pdf","prepare_budget_email","send_budget_email"].includes(item.name));
                  if(!Number.isSafeInteger(patientId)||patientId<1||!Number.isSafeInteger(budgetId)||budgetId<1||!current())output=JSON.stringify({ok:false,message:"Abre primero la ficha exacta."});
                  else if(item.name==="preview_budget_pdf"&&!viewAnswered&&!phraseDone()&&!canPreview())
                    output=JSON.stringify({shown:false,pending:true,reason:"transcript_pending",message:"Todavía no llegó completa la orden de voz. La vista no se abrió; vuelve a pedirla."});
                  else if(item.name==="preview_budget_pdf"&&!viewAnswered&&!isBudgetDisplayRequest(utteranceRef.current,true))
                    output=JSON.stringify(askToShow()??{shown:false});
                  else if((item.name==="prepare_budget_email"||item.name==="send_budget_email")&&
                    (activeBudgetDelivery()?.patientId!==patientId||activeBudgetDelivery()?.budgetId!==budgetId)){
                    if(item.name==="prepare_budget_email"||!args.reviewId&&!isBudgetActionDenied(utteranceRef.current)){
                      output=JSON.stringify(await offerBudgetEmail(patientId,budgetId));
                    }else{
                      const result=await budgetAction?.("send_budget_email",args,undefined,voiceApproved)??{sent:false,message:"Correo no disponible."};
                      output=JSON.stringify(typeof result.question==="string"&&!voiceApproved?askVoiceConfirmation("send_budget_email",args,result.question):result);
                    }
                  }else if(item.name==="preview_budget_pdf"){
                    const previewWords=utteranceRef.current;
                    const previewCurrent=()=>current()&&turnIsCurrent()&&!responseOutdated()&&!uiPausedRef.current&&
                      !transcriptFreshRef.current&&previewWords===utteranceRef.current&&originScope===handoffScope.current&&
                      patientAtCall===screenRef.current?.patientId&&editAtCall===navigationRevision();
                    const opened=await budgetAction?.("preview_budget_pdf",args,undefined,false,undefined,previewCurrent);
                    if(!opened?.ok)output=JSON.stringify({shown:false,...(opened??{ok:false,reason:"unavailable",message:"No se pudo abrir el presupuesto."})});
                    else{
                      // Manos libres: la pantalla del micrófono taparía el PDF pedido; se retira como con «muéstrame».
                      if(launcherRef.current){viewingRef.current=true;returnToMicRef.current=true;setLauncher(false);await settle();}
                      const mode=typeof args.mode==="string"?args.mode:String(opened.mode??"detailed");
                      let result=await trace.run("post_read",()=>waitBudgetPreview({patientId,budgetId,mode,active:current}),r=>r.shown===true?"ok":"failed");
                      if(result.shown===true&&isBudgetEmailRequest(previewWords,true)){
                        const previewForMail=()=>current()&&turnIsCurrent()&&!responseOutdated()&&!uiPausedRef.current&&
                          !transcriptFreshRef.current&&previewWords===utteranceRef.current&&uninterrupted()&&
                          openedBudgetForMail(opened,activeBudgetDelivery(),patientId,budgetId,patientAtCall,screenRef.current?.patientId,originScope,handoffScope.current);
                        if(previewForMail()){
                          mailScope=handoffScope.current;mailPatient=patientId;
                          result={...await offerBudgetEmail(patientId,budgetId,previewForMail),shown:true};
                        }else result={...result,sent:false,message:"El PDF se abrió. Revisa la ficha y la orden antes de preparar el correo."};
                      }
                      void budgetAction?.("remember_budget_preview",{patientId,budgetId,pdf:result.shown===true?"visible":String(result.reason??"failed")});
                      if(result.shown===true&&current()&&mailScope===handoffScope.current&&screenRef.current?.patientId===patientId)lastBudgetPatientRef.current=patientId;
                      output=JSON.stringify(result);
                    }
                  }else{
                    const opened={ok:true};
                    if(!opened?.ok)output=JSON.stringify(opened);
                    else{
                      const handler=await waitBudgetDelivery(patientId,budgetId,current);
                      if(!handler||!current())output=JSON.stringify({ok:false,message:"La vista previa no está disponible. No se envió nada."});
                      else{
                        const preparingOffer=item.name==="prepare_budget_email" ||
                          (item.name==="send_budget_email" && !args.reviewId && !callArgs.confirmationId && !isBudgetActionDenied(utteranceRef.current));
                        let result:Record<string,unknown>=preparingOffer
                          ?await offerBudgetEmail(patientId,budgetId)
                          :await handler.run(item.name,args,voiceApproved,budgetRequest);
                        if(item.name==="preview_budget_pdf" && (result.shown===true || result.pending===true) &&
                          isBudgetEmailRequest(utteranceRef.current,true)) {
                          result=await offerBudgetEmail(patientId,budgetId);
                        }
                        if(!current())result={ok:false,message:"Cambió la sesión. Verifica el estado antes de continuar."};
                        output=JSON.stringify(item.name==="send_budget_email"&&!result.needsVoiceConfirmation&&typeof result.question==="string"&&!voiceApproved?askVoiceConfirmation(item.name,callArgs,result.question):result);
                      }
                    }
                  }
                } else if(nizaFileNames.has(item.name)){
                  const file=attachedImageRef.current;
                  const needsPatient=item.name==="read_patient_anamnesis"||item.name==="upload_cadcam_file"||(item.name==="read_clinical_file"&&callArgs.source==="patient");
                  const needsFile=item.name==="upload_cadcam_file"||item.name==="import_clinical_records"||(item.name==="read_clinical_file"&&callArgs.source==="attachment");
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open"&&(!needsPatient||(directRead?validDirectRead():screenRef.current?.patientId===callArgs.patientId))&&(!needsFile||attachedImageRef.current===file);
                  const result=await runNizaFileTool(item.name,callArgs,{file,conversation:channel,approved:voiceApproved,current,request:commandFetch});
                  if(item.name==="read_clinical_file" && current() && originScope===handoffScope.current && attachmentAtCall.file===file)
                    attachmentIntake.current.read(attachmentAtCall,callArgs,result,voiceApproved);
                  if(result.saved===true||result.imported===true){
                    if(needsFile)attachImage(null);
                    window.dispatchEvent(new Event("gd-clinical-updated"));
                  }
                  else if(item.name==="import_clinical_records"&&result.uncertain===true)window.dispatchEvent(new Event("gd-clinical-updated"));
                  output=JSON.stringify(result);
                } else if(item.name==="upload_patient_image"){
                  const patientId=callArgs.patientId, file=attachedImageRef.current;
                  const current=()=>typeof patientId==="number"&&screenRef.current?.patientId===patientId&&orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&attachedImageRef.current===file;
                  const result=await runPatientImageUpload(callArgs,{file,conversation:channel,current,request:commandFetch});
                  if(result.saved===true&&result.verified===true){attachImage(null);window.dispatchEvent(new Event("gd-clinical-updated"));}
                  else if(result.uncertain===true)attachImage(null);
                  output=JSON.stringify(result);
                } else if (item.name==="list_clinical_documents") {
                  output=JSON.stringify(await runListClinicalDocuments(callArgs, docRequest));
                } else if (recordManagementNames.has(item.name)) {
                  const patientId=callArgs.patientId;
                  const current=()=>typeof patientId==="number"&&
                    (homeOperation ? currentHome() && (callArgs.operation==="list" || (!hasPendingWork() && sameTurnAtCall())) : item.name==="manage_clinical_document" ? screenRef.current?.patientId===patientAtCall : screenRef.current?.patientId===patientId)&&
                    orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open";
                  const direct=typeof callArgs.confirmationId!=="string"&&recordOrderIsEnough(item.name,callArgs);
                  const result=await runRecordManagement(item.name,callArgs,{request:item.name==="manage_clinical_document"?docRequest:commandFetch,conversation:channel,current:direct?()=>current()&&orderAlive():current,today:santiagoToday(),home:target,direct});
                  if(result.saved===true&&result.verified===true)window.dispatchEvent(new Event("gd-clinical-updated"));
                  output=JSON.stringify(result);
                } else if (liveBudgetNames.has(item.name)) {
                  const acceptingPrice=!!priceOffer&&voiceApproved&&priceOffer.id===callArgs.confirmationId&&
                    (priceOffer.scope===originScope&&priceOffer.screen===patientAtCall||
                      priceOffer.screen==null&&priceOffer.scope+1===originScope&&patientAtCall===priceOffer.input.patientId&&
                      typeof patientAtCall==="number"&&priceOffer.input.draftId===callArgs.draftId)&&
                    priceOffer.turn<budgetTurnRef.current&&
                    turnIsCurrent()&&originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&
                    !isBudgetActionDenied(utteranceRef.current)&&!isBudgetSaveDenied(utteranceRef.current);
                  const args=acceptingPrice?priceOffer!.input:withoutVoiceConfirmation(callArgs);
                  if(["make_budget","edit_budget_draft","save_budget_draft","discard_budget_draft"].includes(item.name))priceOffer=undefined;
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&(policy.kind==="read"||uninterrupted());
                  const sameDraftContext=()=>current()&&originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId;
                  // Una presentación solo se puede repetir sobre el editor identificado.
                  // La misma orden sigue vigente durante la lectura, montaje y rescate.
                  const presentDraft=async(target:Partial<DraftTarget>):Promise<Record<string,unknown>>=>{
                    const turn=budgetTurnRef.current,words=utteranceRef.current;
                    const active=rememberedDraft();
                    const viewCurrent=()=>{
                      const screen=screenRef.current?.patientId;
                      const arrival=patientAtCall==null&&screen===target.patientId&&handoffScope.current===originScope+1;
                      const bound=rememberedDraft();
                      return current()&&channel.readyState==="open"&&turn===budgetTurnRef.current&&
                        !uiPausedRef.current&&uninterrupted()&&!responseOutdated()&&!transcriptFreshRef.current&&
                        !inputTurns.finalContradicted()&&(!voiceInput||words===utteranceRef.current||
                           requestsDraftEditor(utteranceRef.current,!!target.draftId))&&
                        (arrival||sameDraftContext()&&turnIsCurrent()&&bound?.draftId===active?.draftId&&bound?.patientId===active?.patientId);
                    };
                    const changed={ok:false,shown:false,reason:"editor_changed",message:"Cambió el turno, la ficha o el borrador. No se abrió otra vista."};
                    if(!viewCurrent()||!sameDraftContext()||!turnIsCurrent())return changed;
                    const view=await budgetAction?.("show_budget_draft",target,undefined,false,undefined,viewCurrent);
                    if(!view)return {ok:false,shown:false,reason:"editor_unavailable",message:"Editor de presupuestos no disponible."};
                    if(!viewCurrent())return changed;
                    // Un formulario manual puede carecer de ID de servidor. Su prueba
                    // vale solo para esta vista y no crea una referencia para repetirla.
                    if(view.shown===true&&(view.visualVerified!==true||view.patientId!==target.patientId||
                      target.draftId!=null&&view.draftId!==target.draftId)){
                      draftDisplay.clear();
                      return {ok:false,shown:false,visualVerified:false,reason:"editor_not_visible",message:"No se comprobó la vista del borrador."};
                    }
                    if(view.shown===true&&view.visualVerified===true&&typeof view.patientId==="number"&&typeof view.draftId==="string"&&view.draftId.trim()){
                      budgetDraftPatientRef.current=view.patientId;
                      budgetDraftIdRef.current=view.draftId;
                      draftDisplay.remember({patientId:view.patientId,draftId:view.draftId},displayContext());
                      const editor=activeDialog();
                      if(editor instanceof HTMLElement&&editor.dataset.nizaBudgetBoundId===view.draftId)void showAct(editor,"point");
                    }else if(view.reason==="editor_not_visible"&&target.patientId&&target.draftId){
                      draftDisplay.remember({patientId:target.patientId,draftId:target.draftId},displayContext());
                    }else draftDisplay.clear();
                    return view;
                  };
                  let tariff:VoiceTariff|undefined;
                  let protocolRows:unknown;
                  const row=args.row&&typeof args.row==="object"?args.row as Record<string,unknown>:null;
                  let priceConflict=false,proposedPrice=false;
                  const proposed=new Set<unknown>();
                  const askPrice=(input:Record<string,unknown>,reference:Record<string,unknown>)=>{
                    const offer=askVoiceConfirmation(item.name,reference,input.save===true?
                      "¿Aplico el valor que interpreté y guardo el presupuesto?":"¿Aplico el valor que interpreté al borrador?");
                    priceOffer={id:offer.confirmationId,scope:originScope,screen:patientAtCall,turn:budgetTurnRef.current,input};
                    return {...offer,priceProposed:true,saved:false,action:item.name,arguments:reference,
                      message:"El importe queda pendiente. Lee la pregunta una vez. Con el sí, repite la acción solo con arguments y confirmationId."};
                  };
                  const batch=item.name==="edit_budget_draft"&&args.operation==="batch";
                  const prices=batch?batchPrices(args):Array.isArray(args.items)?args.items.map(r=>r?.price):undefined;
                  const dictatedAtCall=pendingDictatedPrice;
                  if(!["get_budget_draft","search_budget_tariffs"].includes(item.name))pendingDictatedPrice=undefined;
                  // Al abrir automáticamente la ficha identificada se reinicia la
                  // memoria de pantalla. Solo puede seguir la misma revisión explícita.
                  const priceTarget=(a:Record<string,unknown>)=>!a.draftId||
                    a.patientId===budgetDraftPatientRef.current&&a.draftId===budgetDraftIdRef.current||
                    !budgetDraftIdRef.current&&dictatedAtCall?.screen==null&&dictatedAtCall?.scope===originScope-1&&
                    patientAtCall===a.patientId&&a.draftId===dictatedAtCall.draftId;
                  let continued:string|undefined;
                  const considerPrice=(value:unknown)=>{
                    if(acceptingPrice)return "confirmed";
                    const decision=turnIsCurrent()&&!transcriptFreshRef.current?
                      priceDecision(value,continued??utteranceRef.current,!voiceInput||budgetTranscriptFinalRef.current,prices):"conflict";
                    priceConflict||=decision==="conflict";
                    proposedPrice||=decision==="proposed";
                    return decision;
                  };
                  if(batch){
                    if(voiceInput)await speechSignal.wait(()=>current()&&turnIsCurrent()&&!phraseDone(),1500);
                    const snapshot=budgetHistory.current[0];
                    let labels:string[]=[];
                    if(prices?.length&&snapshot?.scope===originScope&&snapshot.draftId===args.draftId&&
                       snapshot.patientId===args.patientId&&snapshot.revision===args.revision){
                      labels=snapshot.rows.map(r=>String(JSON.parse(r)?.label??""));
                    }else if(prices?.length&&editKey&&sameDraftContext()&&turnIsCurrent()){
                      // Abrir la ficha reinicia el historial del canal. Contrastar
                      // con el editor de la misma revisión sin sincronizar ni escribir.
                      const view=await budgetAction?.("inspect_budget_editor",{editorKey:editKey,patientId:patientAtCall});
                      const plan=view?.budgetEditor as Record<string,unknown>|undefined;
                      if(plan&&plan.draftId===args.draftId&&plan.patientId===args.patientId&&
                         plan.revision===args.revision&&Array.isArray(plan.rows))
                        labels=plan.rows.map(r=>String(r.label??""));
                    }
                    for(const value of prices??[])considerPrice(value);
                    if(prices?.length&&labels.length)
                      priceConflict||=contradictsNamedPrice(args,labels,utteranceRef.current);
                  }
                  if(item.name==="edit_budget_draft"&&row){
                    const patch={...row};
                    delete patch.useTariffPrice;
                    const tariffEdit=args.operation==="update"&&typeof patch.tariffKey==="string";
                    if(voiceInput&&(tariffEdit||"priceInput" in patch||"unitPrice" in patch))
                      await speechSignal.wait(()=>current()&&turnIsCurrent()&&
                        (tariffEdit?!budgetTranscriptFinalRef.current:!phraseDone()),1500);
                    if(args.operation==="update"&&typeof patch.tariffKey==="string"&&
                      !("priceInput" in patch||"unitPrice" in patch)&&turnIsCurrent()&&!transcriptFreshRef.current&&
                      (!voiceInput||budgetTranscriptFinalRef.current)&&requestsTariffPrice(utteranceRef.current))
                      patch.useTariffPrice=true;
                    if(voiceInput&&sameDraftContext()&&turnIsCurrent()&&phraseDone()&&!transcriptFreshRef.current&&!callArgs.confirmationId&&
                       args.operation==="update"&&priceTarget(args))
                      continued=continuedDictation(dictatedAtCall,args,utteranceRef.current,
                        {scope:originScope,screen:patientAtCall,turn:budgetTurnRef.current,now:Date.now()});
                    for(const k of ["priceInput","unitPrice"])if(k in patch)considerPrice(patch[k]);
                    args.row=patch;
                    if(current()&&turnIsCurrent()&&originScope===handoffScope.current&&budgetDraftPatientRef.current===args.patientId&&budgetDraftIdRef.current===args.draftId)
                      bindBudgetRevision(budgetHistory.current,args,originScope,true);
                  }
                  const tariffLookup=item.name==="search_budget_tariffs"||item.name==="edit_budget_draft"&&typeof row?.tariffKey==="string";
                  let lookupError="";
                  if(tariffLookup){
                    const response=await trace.run("http",()=>fetch("/api/live/budget-tariffs",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(item.name==="search_budget_tariffs"?{query:args.query,source:args.source,offset:args.offset,includeHidden:args.includeHidden,favorites:args.favorites}:{key:row?.tariffKey})}),r=>traceHttp(r.status));
                    const result=await response.json() as {results?:VoiceTariff[];error?:string};
                    if(!response.ok)lookupError=result.error||"No se pudo consultar el arancel.";
                    else if(item.name==="search_budget_tariffs")output=JSON.stringify(result);
                    else tariff=result.results?.[0];
                  }
                  if(item.name==="list_budget_protocols"||item.name==="apply_budget_protocol"){
                    const response=await trace.run("http",()=>fetch("/api/live/budget-tariffs",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(item.name==="list_budget_protocols"?{protocols:true}:{protocolId:args.protocolId})}),r=>traceHttp(r.status));
                    const result=await response.json() as {protocols?:unknown;rows?:unknown;error?:string};
                    if(!response.ok)lookupError=result.error||"No se pudo consultar el protocolo.";
                    else if(item.name==="list_budget_protocols")output=JSON.stringify(result);
                    else protocolRows=result.rows;
                  }
                  const priceDoubt={ok:false,saved:false,changed:false,needsClarification:true,reason:"price_conflict",
                    question:"¿Qué valor quieres dejar en esa prestación?",message:"No se cambió el borrador. Aclara el valor antes de continuar."};
                  if(batch&&(isBudgetActionDenied(utteranceRef.current)||transcriptFreshRef.current))
                    output=JSON.stringify(withdrawal());
                  else if(batch&&(!sameDraftContext()||!turnIsCurrent()||patientAtCall!=null&&patientAtCall!==args.patientId||
                    (activeDialog()?.getAttribute("data-niza-budget-editor")??null)!==editKey))
                    output=JSON.stringify({ok:false,changed:false,saved:false,reason:"editor_changed",message:"Cambió la ficha o el editor. Lee el plan actual."});
                  else if((budgetMutation(item.name)||item.name==="get_budget_draft"&&!args.statusOnly)&&budgetStatusOnly(utteranceRef.current))
                    output=JSON.stringify({ok:false,saved:false,changed:false,statusOnly:true,message:"Solo consulta de estado. Lee el borrador antes de informar."});
                  else if(priceConflict||!acceptingPrice&&callArgs.confirmationId&&["edit_budget_draft","make_budget"].includes(item.name))output=JSON.stringify(priceDoubt);
                  else if(proposedPrice&&item.name==="edit_budget_draft")output=JSON.stringify(args.draftId&&args.revision&&args.patientId&&
                    args.operation==="update"&&typeof args.index==="number"&&Number.isSafeInteger(args.index)&&args.index>=0&&
                    row&&Object.keys(row).length===1&&("unitPrice" in row||"priceInput" in row)?
                    askPrice({patientId:args.patientId,draftId:args.draftId,revision:args.revision,operation:"update",index:args.index,row,priceReview:true},
                      {draftId:args.draftId,revision:args.revision,operation:args.operation,patientId:args.patientId}):priceDoubt);
                  else if(lookupError)output=JSON.stringify({ok:false,message:lookupError});
                  else if(item.name!=="search_budget_tariffs"&&item.name!=="list_budget_protocols"){
                    const display=item.name==="show_budget_draft"?planDraftView({
                      args,screen:patientAtCall,active:rememberedDraft()??listedVoice??null,listed:viewRows,text:utteranceRef.current,
                      choices:viewChoices?.(displayContext()),
                      desktopVoice:desktopView,partial:!budgetTranscriptFinalRef.current,answered:viewAnswered,
                      retry:retryView&&draftDisplay.matches(viewAnchor,displayContext())
                    }):null;
                    if(display&&!viewAnswered&&!phraseDone()&&!canViewDraft())
                      output=JSON.stringify({shown:false,pending:true,reason:"transcript_pending",message:"Espera a que termine la orden. El borrador sigue intacto."});
                    else if(display?.kind==="stop"){
                      draftDisplay.clear();
                      output=JSON.stringify({shown:false,blocked:true,reason:display.reason,message:budgetDiagnosticText({kind:display.reason})});
                    }
                    else if(display?.kind==="ask")output=JSON.stringify(askToShow());
                    else if(item.name==="discard_budget_draft"&&!budgetDiscardAuthorization({text:utteranceRef.current,approved:voiceApproved,orderTurn:discardOrderTurnRef.current,turn:speechPendingAtCall&&budgetTurnRef.current===budgetTurnAtCall+1?budgetTurnAtCall+1:budgetTurnAtCall}))
                      output=JSON.stringify({discarded:false,notRequested:true,message:"El profesional no pidió descartar en este turno: no se descartó nada. Cuando lo ordene, llama discard_budget_draft en ese mismo turno (sin preguntar tú): la herramienta descarta los vacíos y hace la única pregunta para los que tienen prestaciones."});
                    else if(item.name==="print_budget"&&isBudgetActionDenied(utteranceRef.current))
                      output=JSON.stringify({printRequested:false,message:"El profesional pidió esperar: no se imprimió. Imprime cuando lo ordene."});
                    else if(!current()||(!budgetDraftTools.has(item.name)&&item.name!=="list_patient_budgets"&&item.name!=="print_budget"&&screenRef.current?.patientId!==args.patientId))
                      output=JSON.stringify({ok:false,message:"Identifica al paciente exacto. No se cambió nada."});
                    else {
                      let result:Record<string,unknown>;
                      const pendingBudgetPrice=()=>{
                        const p=budgetPricesAskedRef.current;
                        if(p&&(p.screenPatient!==(screenRef.current?.patientId??null)||budgetDraftIdRef.current!==null&&budgetDraftIdRef.current!==p.draftId)){
                          budgetPricesAskedRef.current=null;budgetSaveConfirmationRef.current=null;return null;
                        }
                        return p;
                      };
                      const pricesAnswered=(draftId:unknown,revision:unknown)=>turnIsCurrent()&&phraseDone()&&!transcriptFreshRef.current&&
                        budgetPriceAnswerForDraft(utteranceRef.current,pendingBudgetPrice(),draftId,revision,budgetTurnRef.current);
                      const offerBudgetSave=(input:Record<string,unknown>)=>{
                        const question=askVoiceConfirmation("save_budget_draft",input,input.allowUndefinedValues===true?priceQuestion:"¿Confirmas guardar este borrador como presupuesto?");
                        budgetSaveConfirmationRef.current={id:question.confirmationId,turn:budgetTurnRef.current,speech:speechCountRef.current,finalSeq:finalTranscriptSeqRef.current,finalItem:finalTranscriptItemRef.current};
                        priceAudio.current?.cancel();priceAudio.current=null;
                        const mic=streamRef.current,remote=audioRef.current?.srcObject;
                        if(input.allowUndefinedValues===true&&!chatOpenRef.current&&mic&&remote instanceof MediaStream){
                          try{
                            priceAudio.current=watchBudgetAnswer(mic,remote,()=>current()&&!chatOpenRef.current&&
                              streamRef.current===mic&&audioRef.current?.srcObject===remote&&originScope===handoffScope.current&&
                              budgetSaveConfirmationRef.current?.id===question.confirmationId);
                          }catch{/* Sin captura independiente se exige el final correlacionado original. */}
                        }
                        return {...question,action:"save_budget_draft",arguments:input,message:"Haz solo esta pregunta, literalmente. Espera la respuesta del profesional; con su sí, llama save_budget_draft con arguments y confirmationId. Si indica un valor, modifica su fila. No repitas make_budget sin nuevos datos."};
                      };
                      const repeatPriceQuestion=(pending:{patientId:number;draftId:string;revision:string})=>{
                        if(!current()||!turnIsCurrent())return {ok:false,saved:false,reason:"save_context_changed",message:"Cambió la conversación. El borrador sigue intacto."};
                        const active=pendingBudgetPrice();
                        if(!active||active.patientId!==pending.patientId||active.draftId!==pending.draftId||active.revision!==pending.revision)
                          return {ok:false,saved:false,reason:"save_context_changed",message:"Cambió el borrador. Identifica el vigente antes de confirmar."};
                        budgetPricesAskedRef.current=budgetPriceAfterUncorrelated(active,budgetTurnRef.current);
                        const previous=budgetSaveConfirmationRef.current;
                        const next=offerBudgetSave({patientId:pending.patientId,draftId:pending.draftId,revision:pending.revision,allowUndefinedValues:true});
                        if(previous&&!finalTranscriptItemRef.current&&budgetSaveConfirmationRef.current)
                          budgetSaveConfirmationRef.current={...budgetSaveConfirmationRef.current,finalItem:previous.finalItem};
                        return {...next,ok:false,saved:false,reason:"price_confirmation_invalid",message:"No pude vincular la respuesta. Lee solo la pregunta de valores pendientes y espera una respuesta nueva."};
                      };
                      const redirectPrice=redirectPendingPrice(item.name,callArgs,budgetSaveConfirmationRef.current,pendingBudgetPrice(),chatOpenRef.current||budgetTranscriptFinalRef.current);
                      if(redirectPrice)result=redirectPrice;
                      else if(item.name==="make_budget"){
                        const input:Record<string,unknown>={...args};
                        const hasPrice=Array.isArray(input.items)&&input.items.some(raw=>raw&&typeof raw==="object"&&"price" in raw);
                        if(input.target==="en_curso"&&typeof input.draftId!=="string"&&input.budgetId===undefined&&budgetDraftIdRef.current&&budgetDraftPatientRef.current===input.patientId)input.draftId=budgetDraftIdRef.current;
                        const variantConflict=()=>turnIsCurrent()&&!transcriptFreshRef.current&&crownVariantMismatch(utteranceRef.current,input.items,getNizaNumbering());
                        const conflictAtCall=variantConflict();
                        // Si el modelo añadió una indicación al nombre, espera brevemente el resto de la voz antes de rechazar esa composición.
                        await speechSignal.wait(()=>current()&&variantConflict()&&!phraseDone(),1500);
                        if(input.save===true){
                          // Igual que save_budget_draft: la llamada basta; solo una negativa explícita deja el borrador sin guardar.
                          await speechSignal.wait(()=>current()&&turnIsCurrent()&&!phraseDone(),1500-pausedMs);
                          if(isBudgetSaveDenied(utteranceRef.current))delete input.save;
                        }
                        if(hasPrice&&voiceInput)await speechSignal.wait(()=>current()&&turnIsCurrent()&&!phraseDone(),1500);
                        const priceContext={scope:originScope,screen:patientAtCall,turn:budgetTurnRef.current,now:Date.now()};
                        const priceWords=utteranceRef.current;
                        if(voiceInput&&sameDraftContext()&&turnIsCurrent()&&phraseDone()&&!transcriptFreshRef.current&&!callArgs.confirmationId&&
                          priceTarget(input))
                          continued=continuedDictation(dictatedAtCall,input,priceWords,priceContext);
                        if(Array.isArray(input.items))for(const raw of input.items){
                          if(raw&&typeof raw==="object"&&"price" in raw&&considerPrice(raw.price)==="proposed")proposed.add(raw);
                        }
                        const resolvedPrice=hasPrice&&!priceConflict&&current()&&turnIsCurrent()&&(phraseDone()||proposedPrice)&&originScope===handoffScope.current&&
                          patientAtCall===screenRef.current?.patientId&&budgetDraftPatientRef.current===input.patientId&&budgetDraftIdRef.current===input.draftId?
                          ((!proposedPrice&&!acceptingPrice?
                            namedPriceEdit(budgetHistory.current,input,originScope,continued??utteranceRef.current):undefined)??
                            pendingRow(budgetHistory.current,input,originScope)):undefined;
                        const offerRows=resolvedPrice===true?input.items:args.items;
                        if(proposedPrice){
                          // El importe sugerido y si es total quedan en args. No sustituir el arancel con una inferencia.
                          input.save=false;
                          if(Array.isArray(input.items))input.items=input.items.map(raw=>{
                            if(resolvedPrice!==true&&!proposed.has(raw))return raw;
                            const {price:_price,...base}=raw;
                            return base;
                          });
                        }
                        const pendingPrice=pendingBudgetPrice();
                        const priceReply=turnIsCurrent()&&budgetTranscriptFinalRef.current&&!transcriptFreshRef.current&&budgetPriceReplyRequiresSave(utteranceRef.current,pendingPrice,budgetTurnRef.current);
                        const priceTicket=budgetSaveConfirmationRef.current;
                        const priceFinal=budgetPriceFinalAfterOffer(priceTicket,finalTranscriptSeqRef.current,budgetTurnRef.current,finalTranscriptOriginRef.current,chatOpenRef.current);
                        const priceCorrelated=budgetPriceFinalAuthorized(utteranceRef.current,priceFinal,chatOpenRef.current,priceTicket?.finalItem??null,finalTranscriptItemRef.current);
                        const uncorrelatedDecision=turnIsCurrent()&&budgetTranscriptFinalRef.current&&!transcriptFreshRef.current&&budgetPriceDecisionUncorrelated(utteranceRef.current,pendingPrice,priceCorrelated);
                        const uncorrelatedNewFinal=uncorrelatedDecision&&!!priceTicket&&finalTranscriptSeqRef.current>priceTicket.finalSeq;
                        // La autorización de una revisión pendiente queda reservada al guardado exacto. No la hereda una composición.
                        if(input.save===true&&!pendingPrice&&!priceReply&&turnIsCurrent()&&phraseDone()&&!transcriptFreshRef.current&&isBudgetUndefinedValueAuthorization(utteranceRef.current))input.allowUndefinedValues=true;
                        else delete input.allowUndefinedValues;
                        const composeTurn=budgetTurnRef.current;
                        const indexedOffer=proposedPrice&&Array.isArray(offerRows)&&offerRows.length===1&&
                          Number.isSafeInteger(offerRows[0].index)&&offerRows[0].index>=0&&Object.keys(offerRows[0]).every(k=>k==="index"||k==="price")&&
                          input.target==="en_curso"&&input.draftId&&input.revision&&input.patientId&&!input.title&&input.discountPercent==null;
                        result=!current()||args.save===true&&!turnIsCurrent()&&!orderHolds()?{ok:false,saved:false,reason:"save_context_changed",message:"Cambió la orden antes de preparar y guardar. No se cambió nada; conserva el borrador identificado y sigue la orden vigente."}
                          :uncorrelatedNewFinal&&pendingPrice?repeatPriceQuestion(pendingPrice)
                          :uncorrelatedDecision?{ok:false,saved:false,reason:"price_response_pending",message:"Todavía no recibí una respuesta nueva. Espero la decisión sobre los valores pendientes."}
                          :variantConflict()||conflictAtCall&&!turnIsCurrent()?{ok:false,saved:false,needsClarification:true,reason:"tariff_intent_mismatch",message:"No pude vincular con seguridad las indicaciones a cada prestación. No se cambió nada. Conserva el tratamiento literal y pregunta cuál corresponde si hay ambigüedad; no elijas un parecido."}
                          :priceConflict?priceDoubt
                          :resolvedPrice===true&&proposedPrice&&!indexedOffer?priceDoubt
                          :resolvedPrice==="edit_target_unclear"||resolvedPrice==="ambiguous"&&(proposedPrice||Array.isArray(input.items)&&!input.items[0]?.treatment)?{...priceDoubt,question:"¿A qué fila corresponde ese valor?"}
                          :indexedOffer?askPrice({patientId:input.patientId,draftId:input.draftId,revision:input.revision,target:"en_curso",items:offerRows,save:false,priceReview:true},
                            {patientId:input.patientId,draftId:input.draftId,revision:input.revision,target:"en_curso"})
                          :priceReply&&pendingPrice?{ok:false,saved:false,reason:"price_reply_save_only",action:"save_budget_draft",arguments:{draftId:pendingPrice.draftId,patientId:pendingPrice.patientId,revision:pendingPrice.revision,allowUndefinedValues:true},message:"La respuesta corresponde al guardado del borrador ya preparado. Usa save_budget_draft con su revisión y confirmationId si existe; no agregues ni cambies filas ni vuelvas a componer."}
                          :await composeWithRevision(turnIsCurrent()&&originScope===handoffScope.current&&budgetDraftIdRef.current===input.draftId&&budgetDraftPatientRef.current===input.patientId?budgetHistory.current:[],input,originScope,
                            ()=>current()&&turnIsCurrent()&&originScope===handoffScope.current&&budgetTurnRef.current===composeTurn&&
                              patientAtCall===screenRef.current?.patientId&&budgetDraftIdRef.current===input.draftId&&
                              !isBudgetActionDenied(utteranceRef.current)&&!isBudgetSaveDenied(utteranceRef.current)&&!correctsMeanwhile(turnAtCall,utteranceRef.current,policy.tool),
                            async body=>await (budgetAction?.(item.name,body,undefined,body.save===true)??{ok:false,message:"Editor de presupuestos no disponible."}));
                        result=checkedReceiptData(result,input.patientId);
                        if(voiceInput&&!continued&&!proposedPrice&&!callArgs.confirmationId&&sameDraftContext()&&turnIsCurrent()&&
                          !transcriptFreshRef.current&&priceWords===utteranceRef.current&&priceContext.turn===budgetTurnRef.current)
                          pendingDictatedPrice=pendingDictation(input,result,priceWords,priceContext);
                        if(priceReply&&pendingPrice&&result.reason==="price_reply_save_only"&&sameDraftContext()&&turnIsCurrent())
                          budgetPricesAskedRef.current={...pendingPrice,redirectTurn:composeTurn};
                        if(input.save===true&&result.needsPriceDecision===true&&typeof result.draftId==="string"&&typeof result.patientId==="number"&&typeof result.revision==="string"&&turnIsCurrent()&&sameDraftContext()){
                          result={...result,...offerBudgetSave({draftId:result.draftId,patientId:result.patientId,revision:result.revision,allowUndefinedValues:true}),saved:false};
                        }
                        if(result.saved===true&&sameDraftContext()){
                          budgetSaveReceiptRef.current={turn:composeTurn,screenPatient:patientAtCall??null,result};
                          if(result.verified===true&&turnIsCurrent()){lastBudgetPatientRef.current=typeof result.patientId==="number"?result.patientId:null;budgetDraftPatientRef.current=null;budgetDraftIdRef.current=null;}
                        }
                      }else if(item.name==="save_budget_draft"){
                        const visible=screenRef.current?.patientId??null;
                        const rememberedPatient=budgetDraftPatientRef.current;
                        const rememberedDraft=budgetDraftIdRef.current;
                        const ticket=budgetSaveConfirmationRef.current;
                        const handler=budgetAction;
                        const baseCurrent=()=>current()&&channel.readyState==="open"&&(turnIsCurrent()||orderHolds())&&originScope===handoffScope.current&&screenRef.current?.patientId===patientAtCall;
                        // Live puede emitir la llamada mientras termina el reconocimiento del turno.
                        const waitStartedAt=performance.now();
                        await speechSignal.wait(()=>baseCurrent()&&!phraseDone(),1500-pausedMs);
                        // Diagnóstico: si la transcripción llegó a tiempo para comprobar una negativa explícita (la llamada de Niza basta para guardar, como en la receta).
                        trace.add("input",phraseDone()?"ok":"timeout",performance.now()-waitStartedAt);
                        const newFinal=budgetPriceFinalAfterOffer(ticket,finalTranscriptSeqRef.current,budgetTurnRef.current,finalTranscriptOriginRef.current,chatOpenRef.current);
                        const nativeFinal=budgetPriceFinalAuthorized(budgetTranscriptFinalRef.current?utteranceRef.current:"",newFinal,chatOpenRef.current,ticket?.finalItem??null,finalTranscriptItemRef.current);
                        const matchingTicket=ticket!==null&&ticket.id===callArgs.confirmationId&&
                          (budgetTurnAtCall>ticket.turn||speechCountRef.current>ticket.speech);
                        const audioPending=pendingBudgetPrice();
                        const audioContextCurrent=()=>baseCurrent()&&ticket===budgetSaveConfirmationRef.current&&
                          audioPending===pendingBudgetPrice()&&!!audioPending&&
                          (rememberedPatient==null||rememberedPatient===audioPending.patientId)&&
                          (rememberedDraft==null||rememberedDraft===audioPending.draftId)&&
                          (visible==null||visible===audioPending.patientId)&&!chatOpenRef.current;
                        const partial=utteranceRef.current;
                        const exactAudioCall=!nativeFinal&&!budgetTranscriptFinalRef.current&&audioContextCurrent()&&
                          isExactPendingPriceConfirmation(callArgs,ticket,audioPending);
                        const clip=exactAudioCall?await priceAudio.current?.take():"";
                        // Sin audio propio de la respuesta, vale el «sí» claro oído después de esa pregunta exacta. Un «no» oído por cualquiera lo impide.
                        const spokenPrice=exactAudioCall&&clip!==null&&!clip&&audioContextCurrent()&&phraseDone()&&
                          reviewReplyRef.current.agreed(ticket?.id)&&!isBudgetSaveDenied(utteranceRef.current);
                        const refused=!spokenPrice&&exactAudioCall&&audioContextCurrent()&&(priceAudio.current||!transcriptFreshRef.current&&partial.trim()||isBudgetSaveDenied(partial))
                          ?budgetClipFailure(clip,isBudgetSaveDenied(partial)||isBudgetSaveDenied(utteranceRef.current)):null;
                        const audioText=!refused&&clip&&audioContextCurrent()&&partial===utteranceRef.current?clip:"";
                        const hasNewFinal=nativeFinal||!!audioText||spokenPrice;
                        const complete=!!audioText||spokenPrice||budgetTranscriptFinalRef.current;
                        const ticketMatches=!!audioText||spokenPrice||matchingTicket&&(!deferredBudgetPriceConfirmation||hasNewFinal);
                        const saveTurn=turnIsCurrent()?budgetTurnRef.current:budgetTurnAtCall;
                        budgetSaveAttemptTurnRef.current=saveTurn;
                        const prior=budgetSaveReceiptRef.current;
                        const finalText=audioText||(complete?utteranceRef.current:"");
                        const pendingPrice=pendingBudgetPrice();
                        const uncorrelatedPending=complete&&!transcriptFreshRef.current&&budgetPriceDecisionUncorrelated(finalText,pendingPrice,hasNewFinal);
                        const uncorrelatedNewFinal=uncorrelatedPending&&!!ticket&&finalTranscriptSeqRef.current>ticket.finalSeq;
                        const answerTurn=budgetPriceAnswerTurn(pendingPrice,budgetTurnRef.current,hasNewFinal);
                        const answerToPriorQuestion=prior?.result.needsPriceDecision===true&&prior.result.needsVoiceConfirmation===true&&
                          prior.screenPatient===visible&&(prior.editorKey??null)===(editorKeyAtCall??null)&&
                          prior.result.draftId===pendingPrice?.draftId&&prior.result.patientId===pendingPrice?.patientId&&prior.result.revision===pendingPrice?.revision&&
                          deferredBudgetPriceConfirmation&&complete&&
                          budgetPriceConfirmation(finalText,pendingPrice,args,answerTurn,ticketMatches);
                        const waitingForPriceFinal=deferredBudgetPriceConfirmation&&matchingTicket&&!complete&&
                          !!pendingPrice&&pendingPrice.draftId===args.draftId&&pendingPrice.patientId===args.patientId&&pendingPrice.revision===args.revision;
                        if(!baseCurrent()||rememberedDraft!==budgetDraftIdRef.current||rememberedPatient!==budgetDraftPatientRef.current){
                          result={ok:false,saved:false,reason:"save_context_changed",message:"Cambió la orden, la ficha o el borrador. Verifica el destino antes de guardar."};
                        }else if(refused){
                          priceAudio.current?.cancel();priceAudio.current=null;
                          budgetSaveConfirmationRef.current=null;
                          budgetPricesAskedRef.current=null;
                          if(prior?.result.needsPriceDecision===true)budgetSaveReceiptRef.current=null;
                          result={ok:false,saved:false,executed:false,...refused};
                        }else if(prior?.turn===saveTurn && (prior.result.saved===true||prior.result.uncertain===true||prior.result.needsPriceDecision===true&&prior.result.needsVoiceConfirmation===true&&!answerToPriorQuestion&&!waitingForPriceFinal&&!uncorrelatedPending)){
                          const same=prior.screenPatient===visible&&(prior.editorKey??null)===(editorKeyAtCall??null)
                            &&(!rememberedDraft||rememberedDraft===prior.result.draftId)&&(rememberedPatient==null||rememberedPatient===prior.result.patientId)&&(args.draftId==null||args.draftId===prior.result.draftId)&&(args.patientId==null||args.patientId===prior.result.patientId);
                          result=same?prior.result:{ok:false,saved:false,reason:"save_intent_required",message:"Ya se procesó una orden de guardado en este turno. Identifica el otro borrador en una nueva orden."};
                        }else{
                          const priceTicket=args.allowUndefinedValues===true&&typeof callArgs.confirmationId==="string";
                          const confirmed=deferredBudgetPriceConfirmation
                            ? takeBudgetPriceConfirmation(finalText,complete,pendingPrice,args,answerTurn,ticketMatches,()=>takeVoiceConfirmation(item.name,callArgs))
                            : voiceApproved&&ticketMatches;
                          if(confirmed)budgetSaveConfirmationRef.current=null;
                          const priceReply=turnIsCurrent()&&complete&&!transcriptFreshRef.current&&budgetPriceReplyRequiresSave(finalText,pendingPrice,budgetTurnRef.current);
                          const priceTargetMismatch=priceReply&&pendingPrice&&(args.draftId!=null&&args.draftId!==pendingPrice.draftId||args.patientId!=null&&args.patientId!==pendingPrice.patientId||args.revision!=null&&args.revision!==pendingPrice.revision);
                          // Con un editor visible, se guarda ese borrador (su identidad manda sobre el recordado); la llamada de Niza basta, como en la receta.
                          const editorKey=budgetEditorSaveKey(editorKeyAtCall,true,finalText);
                          const stillCurrent=()=>baseCurrent()&&(!audioText||partial===utteranceRef.current&&!chatOpenRef.current&&budgetSaveConfirmationRef.current===null&&pendingPrice===pendingBudgetPrice())&&rememberedDraft===budgetDraftIdRef.current&&rememberedPatient===budgetDraftPatientRef.current&&(!listOrder||listCurrent())&&(!editorKey||activeDialog()?.getAttribute("data-niza-budget-editor")===editorKey);
                          const partialConflict=!complete&&!listTarget&&(
                            rememberedDraft!=null&&args.draftId!=null&&rememberedDraft!==args.draftId||
                            rememberedPatient!=null&&args.patientId!=null&&rememberedPatient!==args.patientId);
                          const ambiguous=!editorKey&&(partialConflict||typeof args.draftId!=="string"&&args.patientId==null&&visible!==null&&rememberedPatient!==null&&visible!==rememberedPatient);
                          const useRemembered=rememberedDraft&&typeof args.draftId!=="string"&&(args.patientId==null||args.patientId===rememberedPatient);
                          const effectiveArgs=priceReply&&pendingPrice?{...args,draftId:pendingPrice.draftId,patientId:pendingPrice.patientId,revision:pendingPrice.revision}:editorKey?(confirmed&&args.allowUndefinedValues===true?args:{}):useRemembered?{...args,draftId:rememberedDraft}:args;
                          const lastDraft=budgetHistory.current[0];
                          const exact=!!lastDraft&&!editorKey&&!listTarget&&lastDraft.scope===originScope&&
                            lastDraft.draftId===effectiveArgs.draftId&&(effectiveArgs.patientId==null||lastDraft.patientId===effectiveArgs.patientId)&&
                            (effectiveArgs.revision==null||lastDraft.revision===String(effectiveArgs.revision));
                          const pinned=exact?{...effectiveArgs,patientId:lastDraft.patientId,revision:lastDraft.revision}:effectiveArgs;
                          if(uncorrelatedNewFinal&&pendingPrice){trace.add("context","waiting");result=repeatPriceQuestion(pendingPrice);}
                          else if(uncorrelatedPending){trace.add("context","waiting");result={ok:false,saved:false,reason:"price_response_pending",message:"Todavía no recibí una respuesta nueva. Espero la decisión sobre los valores pendientes."};}
                          else if(priceTicket&&!confirmed&&!complete&&matchingTicket){trace.add("context","waiting");result={ok:false,saved:false,executed:false,reason:"price_transcript_pending",message:"La respuesta todavía no se transcribió completa. Espera el texto final antes de volver a comprobar esta confirmación; no guardes ni prepares otro borrador."};}
                          else if(priceTicket&&!confirmed){trace.add("context","failed");result={ok:false,saved:false,reason:"price_confirmation_invalid",message:"No pude vincular la respuesta a esa pregunta. El borrador sigue intacto; revisa la conexión antes de volver a confirmar."};}
                          else if(priceTargetMismatch){trace.add("context","failed");result={ok:false,saved:false,reason:"price_reply_target_mismatch",message:"La decisión de precio estaba vinculada a otro borrador o revisión. No se guardó nada. Usa únicamente el borrador de la pregunta pendiente.",arguments:{draftId:pendingPrice!.draftId,patientId:pendingPrice!.patientId,revision:pendingPrice!.revision,allowUndefinedValues:true}};}
                          else if(ambiguous&&!priceReply){trace.add("context","failed");result={ok:false,saved:false,reason:"patient_mismatch",message:"Las referencias del presupuesto no coinciden. Identifica el borrador y su paciente."};}
                          else result=await runBudgetSave({
                            text:()=>audioText||(phraseDone()?utteranceRef.current:""),denied:()=>!transcriptFreshRef.current&&isBudgetSaveDenied(utteranceRef.current),supplied:pinned,serverTarget:exact,activePatient:listTarget?listTarget.patientId:editorKey?null:rememberedPatient??visible,
                            handler:handler?(name,input,approved)=>{
                              const run=()=>editorKey
                                ?name==="get_budget_draft"?handler("get_visible_budget_draft",{editorKey,forSave:true},undefined,false)
                                  :handler(name,{...input,editorKey},undefined,approved)
                                :handler(name,input,undefined,approved);
                              return name===item.name?run():monitor.nested(name,mode,explicitScope??patientAtCall,run,diagnosticTurn);
                            }:undefined,
                            current:stillCurrent,confirmed,undefinedAccepted:pricesAnswered,editorControl:!!editorKey||!!listTarget,contextualRecovery:(recoverBudgetSave||lateRecover)&&!editorKey,trustModelCall:!lateRecover,trace,
                            offerConfirmation:offerBudgetSave,
                          });
                          result=checkedReceiptData(result,receiptPatient);
                          if(sameDraftContext()&&(result.saved===true||result.uncertain===true||result.needsPriceDecision===true&&result.needsVoiceConfirmation===true))budgetSaveReceiptRef.current={turn:saveTurn,screenPatient:patientAtCall??null,editorKey:editorKey??undefined,result};
                        }
                      }else if(item.name==="discard_budget_draft"){
                        // Una sola confirmación, vinculada a estos borradores y esta ficha: el confirmationId solo sirve para la misma llamada.
                        result=await (budgetAction?.(item.name,{...args,contentNeedsConfirmation:true,confirmed:voiceApproved,expectedDiscardVersions:voiceApproved?discardVersions:undefined},undefined,voiceApproved)??{ok:false,discarded:false,message:"Editor de presupuestos no disponible."});
                        // El «sí» queda atado a los borradores ya resueltos (no a un draftId omitido que luego podría apuntar a otro).
                        const pendingIds=Array.isArray(result.pendingConfirmation)?(result.pendingConfirmation as Array<{draftId?:unknown}>).map(d=>d.draftId).filter((id):id is string=>typeof id==="string"):[];
                        if(result.needsConfirmation===true&&typeof result.question==="string"&&!voiceApproved&&pendingIds.length&&typeof result.patientId==="number"){
                          const exact={patientId:result.patientId,draftIds:pendingIds};
                          const asked=askVoiceConfirmation(item.name,exact,result.question,undefined,result.pendingConfirmation);
                          result={...result,...asked,discarded:false,arguments:exact,message:String(result.message??"")+" Lee solo esa pregunta; con el «sí» llama discard_budget_draft con patientId="+exact.patientId+", draftIds="+JSON.stringify(pendingIds)+" y confirmationId="+asked.confirmationId+"."};
                        }
                        if(result.discarded===true||voiceApproved)discardOrderTurnRef.current=null;
                      }else if(item.name==="get_budget_operation_status"){
                        result=await statusReader({turn:budgetTurnRef.current,
                          order:turnIsCurrent()&&phraseDone()?utteranceRef.current:"",
                          patient:args.patientId,visible:screenRef.current?.patientId,attempted},
                          async()=>await (budgetAction?.(item.name,args,tariff,voiceApproved,protocolRows)??{ok:false,message:"Editor de presupuestos no disponible."}));
                      }else if(display?.kind==="show"){
                        const target=display.target;
                        const changed=(viewRows.length>0&&!sameListedBudgetDrafts(viewRows,visibleListedBudgetDrafts(document,patientAtCall)))||
                          draftRoute&&!draftViewRoute(item.name,draftRoute.arguments,utteranceRef.current,patientAtCall,
                            target.patientId??null,target.draftId??null,display.source==="retry");
                        if(!draftRoute)observe("budget_view_route","ok");
                        result=changed?{ok:false,shown:false,reason:"editor_changed",message:"Cambió el turno o el borrador. No se abrió otra vista."}
                          :await presentDraft(target);
                      }else result=await (budgetAction?.(item.name,args,tariff,voiceApproved,protocolRows)??{ok:false,message:"Editor de presupuestos no disponible."});
                      result=checkedReceiptData(result,receiptPatient);
                      if(sameDraftContext()&&turnIsCurrent()&&!activeDialog()){
                        const choose=item.name==="get_budget_draft"&&result.needsChoice===true&&result.reason==="several_drafts";
                        if(choose||item.name==="list_budget_drafts"){
                          const owner=args.patientId??patientAtCall;
                          viewChoices=patientAtCall==null||patientAtCall===owner?draftViewChoices(result,owner,displayContext()):undefined;
                          if(choose&&budgetDraftPatientRef.current===owner){
                            budgetDraftPatientRef.current=null;budgetDraftIdRef.current=null;
                          }
                          draftDisplay.clear();
                        }else if(result.ok===true||result.saved===true||result.discarded===true)viewChoices=undefined;
                      }
                      if(item.name==="list_budget_drafts"&&current()&&turnIsCurrent()&&originScope===handoffScope.current){
                        // Una lista vacía o ambigua también invalida el borrador anterior.
                        budgetDraftPatientRef.current=null;budgetDraftIdRef.current=null;
                        if(patientAtCall===screenRef.current?.patientId&&turnIsCurrent())
                          spokenList={scope:originScope,draft:singleListedBudget(result,args.patientId??patientAtCall)};
                      }
                      // Con un único destino comprobado, la consulta inicial también puede completar la vista pedida.
                      if(["list_budget_drafts","open_budget_draft","get_budget_draft","resume_budget_draft"].includes(item.name)&&result.ok===true&&
                        !result.saved&&!result.discarded&&current()&&turnIsCurrent()&&originScope===handoffScope.current&&
                        patientAtCall===screenRef.current?.patientId&&!uiPausedRef.current&&!transcriptFreshRef.current&&phraseDone()&&
                        !args.newDraft&&!args.budgetId&&budgetAction){
                        const one=item.name==="list_budget_drafts"?singleListedBudget(result,args.patientId??patientAtCall):result;
                        if(one&&typeof one.patientId==="number"&&typeof one.draftId==="string"&&
                          (!viewAnchor||viewAnchor.patientId===one.patientId&&viewAnchor.draftId===one.draftId)&&
                          viewRows.length<=1&&(!viewRows.length||listCurrent()&&viewRows[0].draftId===one.draftId&&viewRows[0].patientId===one.patientId)&&
                          draftViewRoute(item.name,JSON.stringify(args),utteranceRef.current,patientAtCall,one.patientId,one.draftId)){
                          const target={patientId:one.patientId,draftId:one.draftId};
                          const view=await monitor.nested("show_budget_draft",mode,target.patientId,()=>presentDraft(target),diagnosticTurn);
                          result={...result,display:view,shown:view?.shown===true,message:view?.message??"No se comprobó la vista del borrador."};
                        }
                      }
                      if(sameDraftContext()&&turnIsCurrent()&&result.ok===true&&!result.saved&&!result.discarded&&
                         typeof result.draftId==="string"&&result.draftId.trim()&&typeof result.patientId==="number"&&
                         (patientAtCall==null||patientAtCall===result.patientId)&&(args.patientId==null||args.patientId===result.patientId)){
                        budgetDraftPatientRef.current=result.patientId;
                        budgetDraftIdRef.current=result.draftId;
                        viewChoices=undefined;
                      }
                      if(current()&&turnIsCurrent()&&originScope===handoffScope.current)
                        budgetHistory.current=item.name==="list_budget_drafts"||item.name==="discard_budget_draft"?[]:rememberBudget(budgetHistory.current,result,originScope);
                      const previousPrice=budgetPricesAskedRef.current;
                      if(turnIsCurrent()&&originScope===handoffScope.current&&previousPrice&&(item.name==="list_budget_drafts"||result.discarded===true||result.ok===true&&typeof result.draftId==="string"&&(result.draftId!==previousPrice.draftId||typeof result.revision==="string"&&previousPrice.revision!==result.revision))){
                        budgetPricesAskedRef.current=null;
                        if(result.needsVoiceConfirmation!==true)budgetSaveConfirmationRef.current=null;
                      }
                      if(turnIsCurrent()&&originScope===handoffScope.current&&typeof result.draftId==="string"&&typeof result.patientId==="number"&&typeof result.revision==="string"&&result.needsPriceDecision===true)
                        budgetPricesAskedRef.current={draftId:result.draftId,patientId:result.patientId,revision:result.revision,turn:budgetTurnRef.current,screenPatient:screenRef.current?.patientId??null};
                      if(sameDraftContext()&&result.saved===true&&result.verified===true&&result.draftId===budgetPricesAskedRef.current?.draftId)budgetPricesAskedRef.current=null;
                      if(sameDraftContext()&&item.name==="discard_budget_draft"){const gone=Array.isArray(result.discardedDraftIds)?result.discardedDraftIds:result.discarded===true?[result.draftId]:[];if(gone.includes(budgetDraftIdRef.current)){budgetDraftPatientRef.current=null;budgetDraftIdRef.current=null;}}
                      if(proposedPrice&&sameDraftContext()&&turnIsCurrent()&&result.ok===true&&result.saved!==true&&
                          result.draftId&&result.revision&&result.patientId===args.patientId&&result.status!=="saved"){
                        const reference={patientId:result.patientId,target:"en_curso",draftId:result.draftId,revision:result.revision};
                        const patches=reviewedPrices(args.items,proposed,result);
                        result=patches?{...result,...askPrice({...reference,items:patches,save:false,priceReview:true},reference)}:
                          {...result,needsClarification:true,question:"¿A qué fila corresponde el valor?",message:"Revisa las filas del borrador y usa el índice y la revisión exactos. No vuelvas a agregar la prestación."};
                      }
                      if(item.name==="save_budget_draft"&&result.saved===true&&result.verified===true&&turnIsCurrent()&&originScope===handoffScope.current){
                        spokenList=null;
                        lastBudgetPatientRef.current=typeof result.patientId==="number"?result.patientId:null;budgetDraftPatientRef.current=null;budgetDraftIdRef.current=null;
                      }
                      if((item.name==="save_budget_draft"||item.name==="make_budget")&&current()&&turnIsCurrent()&&
                  originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&uninterrupted())
                  mailHandoff.remember(item.name,result,args,mailContext());
                const followMail=(item.name==="save_budget_draft"||item.name==="make_budget")&&current()&&turnIsCurrent()&&
                        originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&
                        budgetMailCurrent()&&!transcriptFreshRef.current&&phraseDone()&&(!callArgs.confirmationId||voiceApproved)?
                        nextBudgetMail(utteranceRef.current,result,patientAtCall??args.patientId):undefined;
                      if(followMail&&mailSaveTurn!==budgetTurnRef.current){
                        mailSaveTurn=budgetTurnRef.current;
                        const stillValid=()=>current()&&budgetMailCurrent()&&
                          patientAtCall===screenRef.current?.patientId&&!transcriptFreshRef.current&&
                          !!nextBudgetMail(utteranceRef.current,result,followMail.patientId);
                        try{
                          const offered:Record<string,unknown>|undefined=await offerBudgetEmail(followMail.patientId,followMail.budgetId,stillValid);
                          if(stillValid()&&offered?.needsVoiceConfirmation===true){
                            mailHandoff.offered(budgetTurnRef.current);
                    observe("budget_mail_next","ok");
                            result={...result,mailReview:offered,nextQuestion:offered.question,sent:false,message:"Guardado y verificado. Lee la pregunta de mailReview una vez. Solo tras el sí usa send_budget_email con sus arguments y confirmationId."};
                          }else result={...result,sent:false,message:"Guardado y verificado. No se envió el correo. Verifica la orden vigente antes de prepararlo."};
                        }catch{result={...result,sent:false,message:"Guardado y verificado. No pude preparar el correo. No repitas el guardado."};}
                      }
                      await settle();
                      output=JSON.stringify(item.name==="register_budget_payment"&&typeof result.question==="string"&&!voiceApproved?askVoiceConfirmation(item.name,callArgs,result.question):{...result,...(recoverNewBudget?{action:"open_budget_draft",message:result.prepared===true?"Borrador preparado en la conversación.":result.message}:{}),state:screenState()});
                    }
                  }
                } else if (liveDocumentNames.has(item.name) && docTarget?.mode === "blocked") {
                  output = JSON.stringify({ done: false, blocked: true, message: docTarget.message, state: screenState() });
                } else if (liveDocumentNames.has(item.name) && directDoc !== undefined) {
                  // Sin pantalla: no se abre la ficha ni la Documentación; el servidor guarda, emite con QR y envía.
                  observe("direct","ok");
                  if(clinicalMeasure)monitor.scopeFor(clinicalMeasure,directDoc);
                  const found = documentPatientRef.current?.(directDoc) ?? { ok: false as const, message: "Los documentos no están disponibles." };
                  const stillHere = () => orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel && channel.readyState === "open" && screenRef.current?.patientId === patientAtCall;
                  if (!found.ok) output = JSON.stringify({ done: false, message: found.message });
                  else if (!stillHere()||!documentCurrent()||policy.tool==="document_save"&&draftAtCall?.mode!=="direct"||savingDocument&&(!orderHolds()&&(!turnIsCurrent()||responseOutdated())||withdrawn()||draftAtCall&&draftAtCall.patientId!==directDoc)) output = JSON.stringify({ done: false, message: "La pantalla o la sesión cambió. Confirma el paciente antes de continuar. No se escribió nada." });
                  else {
                    const result = await runDirectDocument(callArgs, found.patient, { alerts: found.alerts, conversation: channel, request:docRequest });
                    if (typeof result.message === "string") setNavigationMessage(result.message);
                    const { contentSent, ...shown } = result as Record<string, unknown>;
                    output = JSON.stringify({ ...shown, state: screenState() });
                    if(shown.saved===true||shown.emitted===true)output = await trace.run("post_read", () => verifyDocumentWrite(callArgs, output, directDoc, async (patientId, documentId) => {
                      const filter=callArgs.kind==="receta"||callArgs.kind==="receta_magistral" ? `&kind=${callArgs.kind}&comprobar=1` : "";
                      const response = await fetch(`/api/documentos?patientId=${patientId}&id=${documentId}${filter}`, { cache: "no-store", credentials: "same-origin" });
                      if (!response.ok) throw new Error("lectura");
                      return response.json();
                    }, contentSent && typeof contentSent === "object" ? contentSent as Record<string, unknown> : null), v => { try { const r = JSON.parse(v); return r.verified === true ? "ok" : r.verificationFailed ? "failed" : "uncertain"; } catch { return "uncertain"; } });
                  output = deliveryOutcome(output);
                  }
                } else if (liveDocumentNames.has(item.name)) {
                  // Receta o certificado por voz: abre «Documentación» de la ficha abierta y deja que el formulario escriba y guarde.
                  const docArgs = callArgs;
                  const opened = openDocumentsRef.current?.() ?? { opened: false, message: "Los documentos no están disponibles en esta pantalla." };
                  const registered = opened.opened && opened.patientId ? await waitLiveDocumentHandler(opened.patientId, 8000) : null;
                  const handler = registered && screenRef.current?.patientId === registered.patientId && samePatient(registered.patientId) ? registered : null;
                  observe("form",handler?"ok":"blocked");
                  if(clinicalMeasure&&handler)monitor.scopeFor(clinicalMeasure,handler.patientId);
                  const result = handler && documentCurrent() && (policy.tool!=="document_save"||draftAtCall?.mode==="screen"&&draftAtCall.handler===handler) && (!savingDocument||(orderHolds()||turnIsCurrent()&&!responseOutdated())&&!withdrawn()&&originScope===handoffScope.current&&!stopLedgerRef.current.stopped) ? await handler.run(docArgs,docRequest) : { done: false, blocked:true, reason:handler?"revision":"doc_missing", message: handler?"Cambió la propuesta. Revisa el documento antes de continuar.":opened.message };
                  if (typeof result.message === "string") setNavigationMessage(result.message);
                  await settle();
                  const { contentSent, ...shown } = result as Record<string, unknown>;
                  output = JSON.stringify({ ...shown, state: screenState() });
                  // Relectura del folio guardado o emitido: «verificado» solo si la base lo confirma.
                  if(shown.saved===true||shown.emitted===true)output = await trace.run("post_read", () => verifyDocumentWrite(docArgs, output, opened.patientId ?? screenRef.current?.patientId, async (patientId, documentId) => {
                    const response = await fetch(`/api/documentos?patientId=${patientId}&id=${documentId}`, { cache: "no-store", credentials: "same-origin" });
                    if (!response.ok) throw new Error("lectura");
                    return response.json();
                  }, contentSent && typeof contentSent === "object" ? contentSent as Record<string, unknown> : null), v => { try { const r = JSON.parse(v); return r.verified === true ? "ok" : r.verificationFailed ? "failed" : "uncertain"; } catch { return "uncertain"; } });
                  output = deliveryOutcome(output);
                } else if (liveReminderNames.has(item.name)) {
                  // Recordatorios por voz: se guardan sin preguntar; eliminar pide antes su «sí» hablado.
                  if (item.name === "delete_reminder" && !voiceApproved) output = JSON.stringify(askVoiceConfirmation(item.name, callArgs, "¿Elimino ese recordatorio?"));
                  else {
                    const call = async (body: Record<string, unknown> | null) => {
                      const response = await trace.run("http",()=>commandFetch("/api/recordatorios", body ? { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store", credentials: "same-origin" }),r=>traceHttp(r.status));
                      const data = await response.json().catch(() => ({})) as Record<string, unknown>;
                      return { ok: response.ok, data };
                    };
                    const result = await runLiveReminder(item.name, withoutVoiceConfirmation(callArgs), call, santiagoToday());
                    if (item.name !== "list_reminders") window.dispatchEvent(new Event(REMINDERS_UPDATED_EVENT));
                    if (typeof result.message === "string" && result.message) setNavigationMessage(result.message);
                    output = JSON.stringify(result);
                  }
                } else if (liveAdminNames.has(item.name)) {
                  // Caja y «a quién llamar»: solo lectura, sin ventanas ni confirmación.
                  const read = async (url: string) => {
                    const response = await trace.run("http", () => fetch(url, { cache: "no-store", credentials: "same-origin" }), r => traceHttp(r.status));
                    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
                    return { ok: response.ok, data };
                  };
                  output = JSON.stringify(await runLiveAdmin(item.name, callArgs, read));
                } else if (liveTeamNames.has(item.name)) {
                  // Perfil propio y equipo de la clínica: solo lectura.
                  const read = async (url: string) => {
                    const response = await trace.run("http", () => fetch(url, { cache: "no-store", credentials: "same-origin" }), r => traceHttp(r.status));
                    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
                    return { ok: response.ok, data };
                  };
                  output = JSON.stringify(await runLiveTeam(item.name, callArgs, read));
                } else if (clinicalVoice && (item.name === "set_tooth_status" || item.name === "set_tooth_surface")) {
                  const action = {name:item.name as "set_tooth_status" | "set_tooth_surface",args:withoutVoiceConfirmation(callArgs)};
                  clinicalMeasure?.marks(1,0);
                  const question = chartProblem([action]);
                  if (question) output = JSON.stringify({saved:false,nextQuestion:question,message:question});
                  else if (!voiceApproved&&!chartOrdered([action])) output = JSON.stringify(askVoiceConfirmation(item.name,callArgs,describeLiveWrite(item.name,callArgs)));
                  else output = await applyMarks([action]);
                } else if (item.name === "mark_teeth" && dictatedChart && callArgs.confirmationId === dictatedChart.id) {
                  // Son las piezas de la pregunta, no las que Niza repita: quedan ligadas a su evolución.
                  const step = dictatedChart;
                  dictatedChart = undefined;
                  const approved = takeVoiceConfirmation(item.name, { ...step.args, confirmationId: step.id });
                  const result: Record<string, unknown> = !approved || screenRef.current?.patientId !== step.patientId
                    ? { saved: false, message: "Esa pregunta ya no está vigente o cambió la ficha. Pregunta de nuevo qué marcar." }
                    : await trace.run("write", () => liveDictationBridge.saveChart({ patientId: step.patientId, evolutionId: step.evolutionId,
                        isCurrent: () => orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel && screenRef.current?.patientId === step.patientId,
                        canCommit: () => uninterrupted() && (accepted ? reviewStands() : !declinesHere()) }), v => v.saved === true ? "ok" : v.verificationFailed === true ? "uncertain" : "blocked");
                  if (typeof result.total === "number") clinicalMeasure?.marks(result.total, result.total, typeof result.applied === "number" ? result.applied : null);
                  if (result.verified === true) trace.add("post_read", "ok");
                  setNavigationMessage(result.saved === true ? "Odontograma actualizado." : "Revisa el odontograma.");
                  // Falló la lectura antes de escribir: las piezas siguen listas y se ofrecen de nuevo, sin dictarlas otra vez.
                  const again = result.retry === true && !stopLedgerRef.current.stopped && !declinesHere() ? askVoiceConfirmation(item.name, step.args, step.question) : undefined;
                  if (again) dictatedChart = { ...step, id: again.confirmationId };
                  output = JSON.stringify({ ...result, ...(again ? { nextQuestion: again.question, confirmationId: again.confirmationId, action: item.name, arguments: step.args,
                    message: `No se marcó nada: falló la lectura de la ficha. Dilo y pregunta si lo intentas otra vez: «${again.question}» Con el «sí», mark_teeth con arguments y este confirmationId.` } : {}) });
                } else if (liveChartNames.has(item.name)) {
                  // Odontograma por piezas: solo las que nombró y todo junto. La orden basta; si borra un hallazgo o no se le oyó pedirlo, un solo «sí».
                  const missingId = callArgs.patientId === undefined || callArgs.patientId === null || callArgs.patientId === "";
                  const openPatient = screenRef.current;
                  const targetArgs = missingId && openPatient?.patientId ? { ...callArgs, patientId: openPatient.patientId, ...(typeof callArgs.fullName === "string" && callArgs.fullName.trim() ? {} : { fullName: openPatient.patient ?? "" }) } : callArgs;
                  const plan = clinicalVoice ? mobileMarks(targetArgs) : planToothMarks(targetArgs);
                  const chartArgs = clinicalVoice ? mobileMarkConfirmation(targetArgs, plan.actions) : targetArgs;
                  clinicalMeasure?.marks(plan.actions.length,0);
                  clinicalContext.current.remember(chartArgs.patientId,[],"pendiente");
                  if (!Number.isSafeInteger(Number(chartArgs.patientId)) || Number(chartArgs.patientId) <= 0) output = JSON.stringify({ saved: false, message: "Falta el paciente: identifícalo con find_patient o abre su ficha." });
                  else if (plan.questions.length) output = JSON.stringify({ saved: false, ...(clinicalVoice?{nextQuestion:plan.questions[0]}:{}), questions: plan.questions, ready: plan.lines, message: "Pregunta solo esto y vuelve a llamar con todas las piezas: " + plan.questions.join(" ") });
                  else if (!takeVoiceConfirmation(item.name, chartArgs) && !chartOrdered(plan.actions)) {
                    // El «sí» queda atado al paciente resuelto: si se abrió otra ficha entremedio, se vuelve a preguntar.
                    const question = describeToothMarks(plan, typeof chartArgs.fullName === "string" ? chartArgs.fullName : "");
                    output = JSON.stringify(question.length > TOOTH_MARKS_MAX_QUESTION
                      ? { saved: false, tooLong: true, message: "Son demasiados cambios distintos para leerlos en una sola confirmación. Divídelos en dos o más tandas (por arcada o por cuadrante) y llama mark_teeth con cada una." }
                      : askVoiceConfirmation(item.name, chartArgs, question));
                  } else if (clinicalVoice) {
                    output = await applyMarks(plan.actions);
                  } else {
                    const results: unknown[] = [];
                    clinicalMeasure?.marks(plan.actions.length,plan.actions.length);
                    for (const action of plan.actions) {
                      if(typeof callArgs.confirmationId!=="string"&&!orderAlive()){results.push({saved:false,message:"El profesional detuvo o cambió la orden; no se marcó."});continue;}
                      const response = await trace.run("http",()=>commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:action.name,args:action.args,approved:true})}),r=>traceHttp(r.status));
                      results.push(response.ok ? await response.json().catch(() => null) : null);
                    }
                    window.dispatchEvent(new Event("gd-clinical-updated"));
                    const summary = summarizeToothMarks(plan.actions, results);
                    const checked=results.filter(v=>v && typeof v==="object" && "saved" in v && v.saved===true && "verified" in v && v.verified===true).length;
                    clinicalMeasure?.marks(plan.actions.length,plan.actions.length,checked);
                    clinicalMeasure?.step("post_read",summary.verified?"ok":results.some(v=>v && typeof v==="object" && "verificationFailed" in v && v.verificationFailed===true)?"failed":"uncertain");
                    if(summary.verified&&orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel)
                      clinicalContext.current.remember(chartArgs.patientId,plan.actions.map(a=>a.args),"odontograma verificado");
                    setNavigationMessage(summary.failed.length ? "Algunas piezas no se guardaron." : "Odontograma actualizado.");
                    output = JSON.stringify({ ...summary, marked: plan.lines });
                  }
                } else if (item.name === "show_app" && mobileSession && !mobileDisplayRequestRef.current) {
                  output = JSON.stringify({shown:false,displayNotRequested:true,message:"Mantén la conversación en el teléfono. La operación puede continuar sin mostrar la aplicación; solo muestra si el profesional lo pide expresamente."});
                } else if (liveViewNames.has(item.name)) {
                  // Retirar o devolver la pantalla del micrófono (solo cambia qué se ve; no toca datos).
                  const showing = item.name === "show_app";
                  // «Vuelve al micrófono» o «a manos libres» estando en modo con pantalla: pasa a manos libres (13-dic-2026, Luis).
                  const toHandsFree = item.name === "show_microphone" && floating && !launcherUsedRef.current && !draftRef.current;
                  const result = toHandsFree
                    ? { shown: true, changed: false, message: "Pasé a manos libres: se activó la pantalla del micrófono. Responde por voz y muestra algo solo si te lo piden con «muéstrame»." }
                    : liveViewResult(item.name, showing ? launcherRef.current : launcherUsedRef.current, !!draftRef.current, showing && !launcherRef.current && launcherUsedRef.current);
                  if (toHandsFree) {
                    mobileDisplayRequestRef.current=false;
                    viewingRef.current = false; returnToMicRef.current = false;
                    chooseNizaMode("manos");
                    // Los instructivos guardados de cada motor también pasan a manos libres: el próximo select_engine no los revierte.
                    enginesRef.current?.mapInstructions(text => instructionsForMode(text, "manos"));
                    const channel = channelRef.current;
                    // La sesión nació con las reglas del modo con pantalla: se le entregan las de manos libres.
                    if (channel && channel.readyState === "open") try { channel.send(JSON.stringify({ type: "session.instructions.append", event_id: "speakdent_mode", delegation_id: null, content: LIVE_VIEW_INSTRUCTION })); } catch { /* sigue con las reglas anteriores */ }
                    await settle();
                  }
                  if (result.changed) {
                    if (showing) { viewingRef.current = true; returnToMicRef.current = true; setLauncher(false); }
                    else { mobileDisplayRequestRef.current=false; viewingRef.current = false; returnToMicRef.current = false; setLauncher(true); }
                    await settle();
                  }
                  // El texto de result va para Niza (lleva instrucciones); al profesional solo se le muestra cuando algo no se pudo.
                  // De vuelta en manos libres no queda ninguna ventana emergente (también si ya se estaba en el micrófono y se abrió una encima).
                  // Una confirmación pendiente o algo escrito sin guardar no se cierra sola: se le dice a Niza para que lo pregunte.
                  const tidy = item.name === "show_microphone" && result.shown && !draftRef.current ? await tidyPopups() : null;
                  const pending = tidy ? leftOpenMessage(tidy.left) : "";
                  setNavigationMessage(result.shown ? "" : result.message);
                  output = JSON.stringify({ ...result, ...(pending ? { message: result.message + " " + pending, leftOpen: tidy?.left } : {}), state: screenState() });
                } else if (internalRecord) {
                  const target = parseLiveNavigation(item.name, callArgs);
                  // El cambio de ficha que produce esta misma apertura cuenta como la pantalla de origen; cualquier otro la detiene.
                  const ownScope = () => target?.kind === "patient" && screenRef.current?.patientId === target.patientId && handoffScope.current === originScope + 1 ? originScope : handoffScope.current;
                  const current = () => (sameTurnAtCall() || searchContinues(ownScope())) && orchestratorRef.current.isCurrent(operationEpoch) &&
                    channelRef.current === channel && channel.readyState === "open";
                  if (target?.kind !== "patient" || !current()) {
                    rejectRecord(!target?recordProblem(callArgs):"record_turn");
                    output = JSON.stringify({ok:false,internalAccess:false,message:"Identifica una única ficha con find_patient antes de continuar."});
                  } else {
                    const id = target.patientId;
                    const accessed = (verified: number | undefined, valid: boolean) => {
                      const result = internalRecordResult(id,verified,valid);
                      if(!result.internalAccess)rejectRecord(valid?"record_verify":"record_turn");
                      if (result.internalAccess) {
                        mobileRecord.accept(id,handoffScope.current);
                        if (clinicalVoice) {
                          const record = documentPatientRef.current?.(id);
                          clinicalVoice.arrived(id,handoffScope.current,record?.ok ? record.patient.name : undefined);
                        }
                      }
                      return result;
                    };
                    // Solo montar contexto detrás del micrófono. No abrir visores, desplazar la pantalla ni descartar trabajo.
                    if (launcherRef.current && !hasPendingWork() && navigateRef.current && screenRef.current?.patientId !== id) {
                      const orderedFrom = recoveryScope();
                      openingRecord = true;
                      try {
                      const opened = navigateRef.current({kind:"patient",patientId:id,tab:"evoluciones"});
                      if (!opened.shown) {
                        rejectRecord(opened.recordReason??"record_route");
                        output = JSON.stringify({ok:false,internalAccess:false,message:opened.message});
                        return;
                      }
                      for (let i=0; i<15 && current() && screenRef.current?.patientId !== id; i++) await new Promise(resolve => window.setTimeout(resolve,100));
                      const access = accessed(screenRef.current?.patientId,current());
                      // La frase que completó el respaldo de audio pidió esta ficha: sigue valiendo en ella.
                      if (access.internalAccess && recoveredAuthorityTurn===budgetTurnRef.current && recoveredAuthorityScope===orderedFrom) recoveredAuthorityScope=recoveryScope();
                      output = JSON.stringify(access);
                      } finally { openingRecord = false; }
                    } else if (screenRef.current?.patientId === id) {
                      output = JSON.stringify(accessed(screenRef.current.patientId,current()));
                    } else {
                      // Vista visible o edición pendiente: consultar solo la ficha solicitada, sin sustituir la abierta.
                      const record = documentPatientRef.current?.(id);
                      if(record&&!record.ok)rejectRecord("record_read");
                      output = JSON.stringify(record && !record.ok ? {ok:false,internalAccess:false,message:record.message}
                        : accessed(record?.ok ? record.patient.id : undefined,current() && patientAtCall===screenRef.current?.patientId));
                      // Consultar sigue disponible; para evolucionar hay que resolver antes la propuesta que quedó oculta.
                      const pending=liveDictationBridge.holdPending(mobileSession&&!mobileDisplayRequestRef.current);
                      if (pending && pending.patientId!==id && JSON.parse(output).ok===true) {
                        const {pendingReview,nextQuestion}=pendingReviewBlock(pending);
                        output = JSON.stringify({...JSON.parse(output),pendingReview,beforeEvolution:nextQuestion});
                      }
                    }
                  }
                } else if (liveNavigationNames.has(item.name) && mobileSession && !mobileDisplayRequestRef.current && (item.name !== "open_patient_record" || !launcherRef.current)) {
                  output=JSON.stringify({shown:false,displayNotRequested:true,message:"No se solicitó ver una pantalla. Usa las funciones de consulta, agenda y gestión directamente; confirma el resultado en la conversación."});
                } else if (liveNavigationNames.has(item.name)) {
                  let target: LiveNavigation | null = null;
                  let navArgs: unknown = {};
                  try { navArgs = item.name === "open_patient_record" ? callArgs : JSON.parse(item.arguments || "{}"); target = parseLiveNavigation(item.name, navArgs); } catch { target = null; }
                  const navigate = navigateRef.current;
                  if (!target)rejectRecord(recordProblem(callArgs));
                  else if(!navigate)rejectRecord("record_nav");
                  else if(protectedWork())rejectRecord("record_work");
                  trace.add("context",target&&navigate?"ok":"blocked");
                  // Destino fuera del mapa: se rechaza con la lista válida para que Niza se corrija sola.
                  if(target && navigate && !exitApproved && !protectedWork() && navigationBlocked(document)){
                    const question=askVoiceConfirmation(item.name,scopeNavigation(),"Hay campos editados y no puedo comprobar si se guardaron. Si cambias de pantalla podrías perder los cambios. ¿Quieres salir de todos modos?");
                    exitQuestionRef.current=question.confirmationId;
                    output=JSON.stringify(question);
                    return;
                  }
                  const result: NavigationResult & { validDestinations?: string[] } = !target
                    ? { shown: false, ...liveNavigationProblem(item.name, navArgs) }
                    : protectedWork() ? {shown:false,message:"Hay una edición o ventana abierta. Conservé su contenido. Revisa el estado y ofrece terminarla por voz."}
                    : navigate ? navigate(target) : { shown: false, message: "La navegación no está disponible en esta pantalla." };
                  if(!result.shown && result.recordReason)rejectRecord(result.recordReason);
                  const navigationSessionActive=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&channel.readyState==="open";
                  const atDestination=()=>{
                    const current=screenRef.current;
                    if(target?.kind==="section")return current?.section===target.section;
                    if(target?.kind==="patient")return current?.patientId===target.patientId && current.tab===patientTabLabel(target.tab);
                    return true;
                  };
                  if (result.shown) await settleScreen({ minMs: 200, ready: () => !navigationSessionActive() || atDestination() });
                  const screenAfter=screenRef.current;
                  if (result.shown && (!navigationSessionActive() || !atDestination())) {
                    trace.add("navigation","failed");
                    rejectRecord(target?.kind==="patient" && screenAfter?.patientId===target.patientId?"record_verify_tab":"record_verify");
                    const message="No pude comprobar el destino solicitado. Consulta la pantalla actual antes de continuar.";
                    if(navigationSessionActive())setNavigationMessage(message);
                    output=JSON.stringify({shown:false,message,state:screenState()});
                    return;
                  }
                  trace.add("navigation",result.shown?"ok":"failed");
                  // La vista sigue cambiando aunque la herramienta ya haya terminado, incluso por navegación manual.
                  const destination=target?.kind==="patient" && (result.shown || result.recordReason==="record_no_notes")
                    ? {section:"Ficha clínica",patientId:target.patientId,tab:patientTabLabel(target.tab)}
                    : result.shown ? screenAfter : undefined;
                  const notice=destination ? destinationNotice(result.message,destination,operationEpoch) : result.message;
                  if(navigationSessionActive())setNavigationMessage(notice);
                  if(result.shown&&target?.kind==="patient"&&orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel){
                    if (mobileSession) mobileRecord.accept(target.patientId,handoffScope.current);
                    if (clinicalVoice && screenRef.current?.patientId === target.patientId) clinicalVoice.arrived(target.patientId,handoffScope.current,screenRef.current.patient);
                    clinicalContext.current.remember(target.patientId,target.tooth?[{toothFDI:target.tooth}]:[],"pieza solicitada al navegar");
                  }
                  // Abrir la pestaña no basta: la vista tiene que quedar en el punto pedido (lib/live-focus.ts).
                  const point = result.shown && target && (!mobileSession || mobileDisplayRequestRef.current) ? await bringPointIntoView(target).catch(() => null) : null;
                  const exactImage = result.shown && target && (target.kind==="received_file" || target.kind==="patient"&&target.imageId!==undefined) ? await verifyVoiceImage(target.kind==="received_file"?"received":"patient",target.imageId!) : null;
                  if(exactImage){
                    trace.add("viewer",exactImage.shown?"ok":"failed");
                    // Una verificación tardía no sustituye una pregunta ni revive un destino que ya se dejó.
                    if(navigationSessionActive() && typeof notice!=="string")
                      setNavigationMessage(previous=>previous===notice?{...notice,message:exactImage.message}:previous);
                  }
                  output = JSON.stringify({ ...result, ...exactImage, ...(point ? { point } : {}), state: screenState() });
                } else if (item.name === "review_patient_image") {
                  const args = callArgs;
                  const patientId=args.patientId, imageId=args.imageId;
                  const current=()=>quietPatient?currentHome():orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===patientId;
                  if (typeof patientId!=="number"||!Number.isSafeInteger(patientId)||patientId<=0||typeof imageId!=="number"||!Number.isSafeInteger(imageId)||imageId<=0||!current()||!(args.mode==="recover"||args.mode==="photo_quality"||args.mode==="clinical_description")) {
                    trace.add("context","blocked");
                    output=JSON.stringify({retrieved:false,analyzed:false,message:"Abre primero la ficha e imagen exactas. No se recuperó ningún archivo."});
                  } else if(args.mode==="clinical_description"&&!voiceApproved) {
                    output=JSON.stringify(askVoiceConfirmation(item.name,callArgs,"Para describir esta imagen enviaré su contenido a OpenAI. ¿Lo autorizas?"));
                  } else {
                    const selected=quietPatient?null:await trace.run("viewer",()=>verifyVoiceImage("patient",imageId),v=>v.contentLoaded===true?"ok":"failed");
                    if((selected&&selected.contentLoaded!==true)||!current()) output=JSON.stringify({retrieved:false,analyzed:false,message:"No pude verificar la imagen raster exacta en la ficha abierta."});
                    else {
                      const response=await trace.run("http",()=>fetch("/api/live/visual",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId,imageId,mode:args.mode})}),r=>traceHttp(r.status));
                      const result=await response.json() as Record<string,unknown>;
                      const sameImage=quietPatient?null:await trace.run("viewer",()=>verifyVoiceImage("patient",imageId),v=>v.contentLoaded===true?"ok":"failed");
                      output=JSON.stringify(current()&&(quietPatient?result.patientId===patientId&&result.imageId===imageId||result.retrieved===false:sameImage!==null&&sameImage.contentLoaded===true)?result:{retrieved:false,analyzed:false,message:"Cambió la ficha o imagen durante la consulta; resultado descartado."});
                    }
                  }
                } else if (liveSpecialistNames.has(item.name)) {
                  const specialistArgs = JSON.parse(item.arguments || "{}") as Record<string, unknown>;
                  const endpoint = item.name === "consult_dental_knowledge" || item.name === "consult_clinical_catalog" ? "/api/live/knowledge" : item.name === "structure_patient_anamnesis" ? "/api/anamnesis" : "/api/documentos/dictado";
                  const payload = item.name === "consult_dental_knowledge" || item.name === "consult_clinical_catalog" ? {query:specialistArgs.query,...(item.name === "consult_clinical_catalog" ? {catalog:specialistArgs.catalog} : {})} : item.name === "structure_patient_anamnesis"
                    ? {transcript:specialistArgs.transcript,mode:specialistArgs.mode === "interview" ? "interview" : "dictation"}
                    : {kind:specialistArgs.kind,transcript:specialistArgs.transcript};
                  const response = await trace.run("http",()=>fetch(endpoint,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}),r=>traceHttp(r.status));
                  const result = await response.json() as Record<string, unknown>;
                  if(requiresPatient&&!(quietPatient?currentHome():samePatient()))throw new Error("La ficha o sesión cambió. No apliqué el dictado.");
                  if (item.name === "structure_patient_anamnesis" && response.ok && result.anamnesis && typeof result.anamnesis === "object") {
                    if(quietPatient){
                      output=JSON.stringify({motor:item.name,prepared:true,displayed:false,saved:false,anamnesis:result.anamnesis,doubtful:result.doubtful??[],warning:result.warning??null});
                      return;
                    }
                    const patientId = Number(specialistArgs.patientId);
                    const event = new CustomEvent("gd-niza-anamnesis-proposal", {cancelable:true,detail:{patientId,anamnesis:result.anamnesis,doubtful:result.doubtful,turns:result.turns,warning:result.warning}});
                    window.dispatchEvent(event);
                    output = JSON.stringify(event.defaultPrevented
                      ? {motor:item.name,prepared:true,shown:true,saved:false,doubtful:result.doubtful ?? [],warning:result.warning ?? null,message:"Propuesta abierta directamente en Anamnesis para revisión. Los campos en ámbar requieren confirmación. Todavía no se guardó."}
                      : {motor:item.name,prepared:true,shown:false,saved:false,message:"Primero abre la ficha del paciente identificado y vuelve a pedir la propuesta; el formulario no estaba disponible o ya tenía cambios en edición."});
                  } else if (item.name === "structure_document_dictation" && response.ok && result.content && typeof result.content === "object") {
                    const fields=documentDictationFields(specialistArgs.kind,result.content as Record<string,unknown>);
                    const id=explicitScope??patientAtCall;
                    const live=getLiveDocumentHandler();
                    const target=fields&&id?directDocumentTarget({...fields,patientId:id},screenRef.current?.patientId,live?.patientId,channel):undefined;
                    // Continuar en el editor original. Una respuesta tardía del estructurador no puede cambiar de propuesta.
                    const current=()=>samePatient(id)&&originScope===handoffScope.current&&channelRef.current===channel&&
                      dictationStillCurrent(draftAtCall,channel,getLiveDocumentHandler(),id,specialistArgs.kind);
                    let filled:Record<string,unknown>={blocked:true,reason:"doc_missing",message:"Verifica la ficha y el borrador antes de aplicar el dictado."};
                    const direct=target?.mode==="direct"&&(draftAtCall?.mode==="direct"||!displayAllowed);
                    if(fields&&id&&target&&target.mode!=="blocked"&&current()){
                      if(direct){
                        const found=documentPatientRef.current?.(id);
                        observe("direct",found?.ok?"ok":"blocked");
                        if(found?.ok)filled=await runDirectDocument({...fields,patientId:id},found.patient,{alerts:found.alerts,conversation:channel,request:docRequest});
                      }else{
                        const opened=live?.patientId===id?{opened:true,patientId:id}:openDocumentsRef.current?.();
                        const handler=opened?.opened&&opened.patientId===id?await waitLiveDocumentHandler(id,8000):null;
                        const valid=handler&&current()&&getLiveDocumentHandler()===handler;
                        observe("form",valid?"ok":"blocked");
                        if(valid)filled=await handler.run({...fields,patientId:id},docRequest);
                      }
                    }
                    const prepared=filled.revision!==undefined&&!filled.blocked&&filled.done!==false&&!filled.problems;
                    output=JSON.stringify({motor:item.name,...filled,prepared,shown:prepared&&!direct,saved:false,warning:result.warning??null});
                  } else output = JSON.stringify(response.ok ? {motor:item.name,prepared:true,saved:false,...result,message:"Propuesta de SpeakDent para revisar; confirma los datos antes de incorporarlos a la ficha."}
                    : {motor:item.name,prepared:false,saved:false,message:typeof result.error === "string" ? result.error : "El motor especializado no respondió. Usa las herramientas de SpeakDent para completar solo lo que el profesional dictó."});
                } else if (item.name === "list_patient_evolutions" && callArgs.lastVisit === true) {
                  pendingVisit = undefined;
                  const result = await liveRead(item.name, callArgs).catch(() => null) as VisitResult | null;
                  if (result?.patientId && result.patientId === screenRef.current?.patientId && sameTurnAtCall() && handoffScope.current === originScope) {
                    pendingVisit = {patientId:result.patientId,scope:originScope,date:result.clinicalDate};
                  }
                  output = JSON.stringify(result ?? {error:"No pude consultar la agenda. No preguntes por la cita: sigue con el dictado y pasa lastVisit=true a structure_clinical_evolution."});
                } else if (item.name === "structure_clinical_evolution") {
                  const args = (clinicalVoice ? callArgs : JSON.parse(item.arguments || "{}")) as {patientId?:unknown;fullName?:unknown;transcript?:unknown;clinicalDate?:unknown;clinicalTime?:unknown;evolutionId?:unknown};
                  const patientId = Number(args.patientId);
                  // Un número suelto se lee con la nomenclatura de Configuración: el motor de dictado, sin punto, supone la chilena.
                  const originalTranscript = typeof args.transcript === "string" ? args.transcript.trim() : "";
                  const transcript = originalTranscript ? dictationWithNumbering(originalTranscript) : "";
                  const pending = pendingVisit?.scope === originScope && pendingVisit.patientId === patientId ? pendingVisit : undefined;
                  // Sumar a una evolución guardada conserva la fecha de esa atención: no se consulta la agenda.
                  const useVisit = (args.evolutionId === undefined || args.evolutionId === null) &&
                    (callArgs.lastVisit === true || asksLastVisit(turnAtCall) || (!!pending && args.clinicalDate === undefined));
                  const visit = useVisit && Number.isSafeInteger(patientId) && patientId > 0 && !draftRef.current
                    ? visitForDictation(args.clinicalDate !== undefined ? null
                        : pending?.date ? {patientId,clinicalDate:pending.date}
                        : await liveRead("list_patient_evolutions",{patientId,lastVisit:true}).catch(()=>null) as VisitResult | null,
                        patientId, args.clinicalDate)
                    : null;
                  if (visit?.clinicalDate) args.clinicalDate = visit.clinicalDate;
                  if (draftRef.current) {
                    output = JSON.stringify({prepared:false,message:"Ya hay un borrador visible. Lee get_current_evolution_draft antes de reemplazarlo."});
                  } else if (!Number.isSafeInteger(patientId) || patientId <= 0 || typeof args.fullName !== "string" || !args.fullName.trim() || !transcript || transcript.length > 30000) {
                    output = JSON.stringify({prepared:false,message:"Identifica la ficha y dicta el relato antes de estructurarlo."});
                  } else if (getNizaNumbering() === null && numberingMatters(transcript)) {
                    output = JSON.stringify({prepared:false,saved:false,nextQuestion:"¿Las piezas son en FDI o en numeración chilena?",message:"No pude leer la nomenclatura configurada. Haz esa pregunta y repite con el sistema junto a cada pieza («pieza FDI 14» o «pieza chilena 14»); conserva el relato."});
                  } else {
                    const evolutionId = args.evolutionId === undefined || args.evolutionId === null ? undefined : Number(args.evolutionId);
                    if (visit && (!sameTurnAtCall() || handoffScope.current !== originScope || !orchestratorRef.current.isCurrent(operationEpoch))) {
                      output = JSON.stringify({prepared:false,saved:false,message:"Cambió la ficha o la orden durante la consulta. Verifica el contexto."});
                    } else if (evolutionId !== undefined && (!Number.isSafeInteger(evolutionId) || evolutionId <= 0)) {
                      output = JSON.stringify({prepared:false,saved:false,message:"evolutionId inválido. Busca el ID exacto con list_patient_evolutions; no se procesó el relato."});
                    } else if (args.clinicalDate !== undefined && !validClinicalDictationDate(args.clinicalDate, santiagoToday())) {
                      output = JSON.stringify({prepared:false,saved:false,message:"La fecha clínica es inválida o futura. Confirma la fecha antes de preparar el dictado."});
                    } else if (screenRef.current?.patientId !== patientId || !namesMatch(screenRef.current?.patient??"",args.fullName) ||
                        (clinicalVoice && !clinicalVoice.sameName(patientId,screenRef.current?.patient))) {
                      trace.add("context","blocked");
                      const pending=liveDictationBridge.holdPending(mobileSession&&!mobileDisplayRequestRef.current);
                      output = JSON.stringify(pending && pending.patientId!==patientId ? pendingReviewBlock(pending) : {prepared:false,saved:false,message:"Abre primero la ficha identificada con open_patient_record. Así el motor usa su contexto real; no se procesó el relato."});
                    } else {
                      const date = validClinicalDictationDate(args.clinicalDate, santiagoToday()) ? args.clinicalDate : undefined;
                      pendingVisit = undefined;
                      const scope=handoffScope.current;
                      if (clinicalVoice) {
                        clinicalVoice.arrived(patientId,scope,screenRef.current?.patient);
                        mobileRecord.accept(patientId,scope);
                      }
                      const handoff=new DictationHandoff(()=>orchestratorRef.current.isCurrent(operationEpoch),()=>panelMounted.current&&handoffScope.current===scope&&screenRef.current?.patientId===patientId,DICTATION_HANDOFF_ENABLED&&(!mobileSession||mobileDisplayRequestRef.current)&&pendingCallsRef.current===1&&activeResponseIdsRef.current.size<=1&&!handoffInProgress.current&&voiceStatusRef.current==="connected");
                      const completion=trace.run("motor",async()=>await liveDictationBridge.prepare({patientId,transcript,clinicalDate:date,...(validAttentionTime(args.clinicalTime)?{clinicalTime:args.clinicalTime}:{}),originalTranscript,...(clinicalVoice?{mobileHandsFree:true}:{}),waitForReviewer:true,...(mobileSession&&!mobileDisplayRequestRef.current?{mobileBackground:true}:{}),...(evolutionId?{evolutionId}:{}),isCurrent:handoff.isCurrent,onAccepted:()=>handoff.accept()}),v=>v.motorFailed===true?"failed":v.prepared===true?"ok":"blocked");
                      if(handoff.detached){
                        const id=++handoffSequence.current;
                        handoffInProgress.current=true;
                        closeAfterHandoff=true;
                        clinicalMeasure?.handoff();
                        returnToMicRef.current=false;
                        setLauncher(false);
                        setHandoffNotice({id,phase:"processing"});
                        output=JSON.stringify({inProgress:true,handedToFicha:true,saved:false,message:HANDOFF_TEXT.processing});
                        // El motor no depende del epoch de voz. No enviar resultados a un canal viejo, ni volver a ejecutarlo.
                        void completion.then(result=>{
                          const resultText=JSON.stringify(result);
                          clinicalMeasure?.finish(resultText);
                          recordNizaDiagnostic(item.name,resultText,performance.now()-diagnosticStarted);
                          recordNizaTrace(trace.finish(resultText));
                          if(panelMounted.current&&handoffSequence.current===id)setHandoffNotice({id,phase:handoff.isCurrent()?handoffPhase(result):"uncertain"});
                        }).catch(()=>{
                          clinicalMeasure?.finish({uncertain:true,verificationUnavailable:true});
                          if(panelMounted.current&&handoffSequence.current===id)setHandoffNotice({id,phase:"uncertain"});
                        }).finally(()=>{if(handoffSequence.current===id)handoffInProgress.current=false;});
                      }else{
                        const result:LiveDictationResult={...await completion,...(visit?.dateNote?{dateNote:visit.dateNote}:{})};
                        // La propuesta y la pregunta de guardar van ya en esta respuesta: Niza no gasta otra vuelta en get_clinical_review_plan.
                        const reviewId=typeof result.reviewId==="string"?result.reviewId:"";
                        const plan=result.prepared===true&&reviewId?await waitForReadyPlan(()=>liveDictationBridge.inspect(patientId,reviewId),{isCurrent:()=>orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===patientId}):null;
                        output = JSON.stringify(quietEvolutionForVoice(plan?.revision ? withReadyPlan(result,plan,askVoiceConfirmation("save_clinical_review",{patientId,reviewId,revision:plan.revision},evolutionSaveQuestion(plan))) : result));
                      }
                    }
                  }
                } else if (item.name === "save_periodontal_exam") {
                  const plan=periodontalVoicePlan(callArgs,screenRef.current?.patientId);
                  const heard=[utteranceRef.current,...recentUtterancesRef.current.map(entry=>entry.text)];
                  const pending=liveDictationBridge.pendingReview();
                  // «Odontograma» no es «periodontograma» (27-dic-2026, Luis): sin haberlo nombrado, no se registra un examen periodontal.
                  if(voiceInput&&!voiceApproved&&!heard.some(asksPeriodontal)&&(pending||heard.some(text=>/\bodontograma\b/i.test(text)))){
                    output=JSON.stringify({blocked:true,saved:false,reason:"not_requested",message:"No pidió un periodontograma y no se registró nada. "+(pending
                      ?`Falta guardar la evolución: llama get_clinical_review_plan con patientId ${pending.patientId} y reviewId ${pending.reviewId}, y haz su pregunta. `:"")+"Para el odontograma usa mark_teeth."});
                  } else if (draftRef.current || liveDictationBridge.isReviewOpen()) {
                    output=JSON.stringify({saved:false,message:"Hay una revisión clínica abierta. Si incluye periodonto, guarda allí; no crees un segundo examen independiente."});
                  } else if (!plan.ready) {
                    output=JSON.stringify({saved:false,message:plan.message});
                  } else if (!voiceApproved) {
                    output=JSON.stringify({...askVoiceConfirmation(item.name,callArgs,plan.question),review:plan.summary});
                  } else if (!orchestratorRef.current.isCurrent(operationEpoch)||screenRef.current?.patientId!==plan.summary.patientId) {
                    output=JSON.stringify({saved:false,message:"Cambió la ficha o la sesión; no se inició ninguna escritura."});
                  } else {
                    try {
                      const response=await trace.run("http",()=>commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:item.name,args:withoutVoiceConfirmation(callArgs),approved:true})}),r=>traceHttp(r.status));
                      const receipt=periodontalReceipt(response.status,await response.json().catch(()=>null),plan.summary.patientId,
                        orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&screenRef.current?.patientId===plan.summary.patientId);
                      output=JSON.stringify(receipt);
                      if(receipt.refresh)window.dispatchEvent(new Event("gd-clinical-updated"));
                      if(receipt.saved && receipt.verified)setNavigationMessage("Examen periodontal guardado y releído.");
                    } catch {
                      window.dispatchEvent(new Event("gd-clinical-updated"));
                      output=JSON.stringify({saved:false,verificationFailed:true,message:"La conexión se interrumpió. Relee el periodontograma antes de reintentar; puede haberse guardado."});
                    }
                  }
                } else if (item.name === "get_clinical_review_plan" || item.name === "save_clinical_review") {
                  const patientId=Number(callArgs.patientId), reviewId=callArgs.reviewId;
                  if (!Number.isSafeInteger(patientId)||patientId<=0||screenRef.current?.patientId!==patientId||typeof reviewId!=="string"||reviewId.length>80) {
                    output=JSON.stringify({saved:false,message:"Abre la ficha y usa el ID exacto de revisión."});
                  } else {
                    const plan=liveDictationBridge.inspect(patientId,reviewId);
                    // Lista para guardar: la pregunta de guardado ya va en el plan, así el «sí» guarda de una vez. Sin avisos para leer:
                    // quedan en la ventana de la ficha (Luis, 15-dic-2026: «que no las hable, solo que transcriba bien y deje guardar»).
                    const done=plan.ready?null:alreadySavedReview(liveDictationBridge.readReview(patientId,reviewId));
                    if (done) output=JSON.stringify(done);
                    else if (item.name==="get_clinical_review_plan") output=JSON.stringify(quietEvolutionForVoice(plan.ready&&plan.revision ? {...plan,saveOffer:askVoiceConfirmation("save_clinical_review",{patientId,reviewId,revision:plan.revision},evolutionSaveQuestion(plan)),message:EVOLUTION_SAVE_OFFER_MESSAGE} : plan));
                    else if (!plan.ready||!plan.revision) output=JSON.stringify(quietEvolutionForVoice({saved:false,...plan,message:"No hay revisión lista; vuelve a leerla antes de confirmar."}));
                    // Un solo «sí»: vale aunque venciera el confirmationId o cambiara el número de revisión, si la propuesta es idéntica a la ofrecida.
                    else if (!boundReview||(!voiceApproved&&!order?.expired)||plan.revision!==callArgs.revision||
                      !saveConsent.matches(plan)||!reviewStands()){
                      output=JSON.stringify({blocked:true,saved:false,message:"La propuesta o el permiso cambió. Lee la revisión vigente y pregunta solo por ella."});
                    }
                    else if (!saveConsent.allows({plan,revision:callArgs.revision,approved:voiceApproved,text:turnAtCall,turn:budgetTurnAtCall,allowText:reviewStands()})) output=JSON.stringify(askVoiceConfirmation(item.name,callArgs,evolutionSaveQuestion(plan)));
                    else {
                      const revision=plan.revision;
                      setManualReview(null);
                      const result=await trace.run("write",async()=>await liveDictationBridge.saveReview({patientId,reviewId,revision,
                        onMarks:(count,checked)=>clinicalMeasure?.marks(count,count,checked),
                         audit:observe,
                         settle:settleSpeech,
                         commitProblem:()=>originScope!==handoffScope.current?"review_scope_changed":
                           patientAtCall!==screenRef.current?.patientId?"review_screen_target":
                           accepted&&!reviewSaveStands(accepted,{turn:budgetTurnRef.current,text:utteranceRef.current,withdrawals:reviewWithdrawalsRef.current})?"review_declined":"review_commit_turn",
                         canCommit:reviewStands,
                         isCurrent:()=>orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===patientId}),v=>v.saved===true?"ok":v.verificationFailed===true?"uncertain":"blocked");
                      if(result.saved===true)trace.add("post_read",result.verified===true?"ok":"uncertain");
                      if(boundReview&&result.saved===true&&result.verified===true)
                        lastDirectSave={patientId,reviewId,revision,permission:boundReview,scope:originScope};
                      // Manos libres: tras «muéstrame» y guardar, vuelve sola a la pantalla del micrófono (lib/live-evolution-return.ts).
                      const view=evolutionSavedView({saved:result.saved===true,windowClosed:result.windowClosed===true,handsFree:floating&&nizaModeRef.current==="manos"&&launcherUsedRef.current,micVisible:launcherRef.current,pendingDraft:!!draftRef.current});
                      if(view.returnToMic){viewingRef.current=false;returnToMicRef.current=false;setLauncher(true);await settle();}
                      const {chartNext,...saved}=result as Record<string,unknown>&{chartNext?:{question:string;needs:string[]}};
                      const chartOrder=[turnAtCall,utteranceRef.current].some(asksChart);
                      dictatedChart=undefined;
                      let follow:Record<string,unknown>={};
                      // Segundo paso, aparte: el odontograma. Si ya ordenó la marca en la misma frase, sigue `nextOrder`; si pidió solo texto, nada.
                      if(chartNext&&!chartOrder&&![turnAtCall,utteranceRef.current].some(textOnly)&&typeof result.evolutionId==="number"){
                        const args={patientId,fullName:plan.patientName??"",changes:[]};
                        const offer=chartNext.question?askVoiceConfirmation("mark_teeth",args,chartNext.question):undefined;
                        if(offer)dictatedChart={id:offer.confirmationId,args,patientId,evolutionId:result.evolutionId,question:chartNext.question};
                        follow={...(offer?{nextQuestion:offer.question,confirmationId:offer.confirmationId,action:"mark_teeth",arguments:args}:{}),message:(result.stage==="verified"?"":`${String(result.message??"")} `)+chartOfferMessage(chartNext.question,chartNext.needs)};
                      }
                      output=JSON.stringify({...saved,...view.fields,...follow});
                    }
                  }
                } else if (item.name === "get_evolution_guide") {
                  output = JSON.stringify(evolutionGuide());
                } else if (item.name === "amend_clinical_review") {
                  const patientId=Number(callArgs.patientId);
                  if(voiceInput&&voiceConfirmations.active()?.name==="save_clinical_review"){
                    voiceConfirmations.revoke();setManualReview(null);
                  }
                  if (callArgs.discard===true) {
                    const pending=liveDictationBridge.pendingReview();
                    output = JSON.stringify(!pending||pending.patientId!==patientId||pending.reviewId!==callArgs.reviewId
                      ? {discarded:false,updated:false,message:"No hay una propuesta sin guardar con ese identificador; no se descartó nada."}
                      : !voiceApproved&&!(sameTurnAtCall()&&asksToDiscard(utteranceRef.current))
                        ? askVoiceConfirmation(item.name,callArgs,`¿Descarto la evolución sin guardar de ${pending.patientName}?`)
                        : await liveDictationBridge.discardReview(patientId,pending.reviewId));
                  } else output = JSON.stringify(Number.isSafeInteger(patientId)&&patientId>0&&screenRef.current?.patientId===patientId&&typeof callArgs.reviewId==="string"&&callArgs.reviewId.length<=80
                    ? callArgs.clinicalDate!==undefined&&!validClinicalDictationDate(callArgs.clinicalDate,santiagoToday())
                      ? {updated:false,message:"La fecha es inválida o futura; no se cambió nada."}
                      : liveDictationBridge.amendReview({patientId,reviewId:callArgs.reviewId,transcript:typeof callArgs.transcript==="string"?dictationWithNumbering(callArgs.transcript):"",...(typeof callArgs.clinicalDate==="string"?{clinicalDate:callArgs.clinicalDate}:{}),...(validAttentionTime(callArgs.clinicalTime)?{clinicalTime:callArgs.clinicalTime}:{})})
                    : {updated:false,message:"Abre la ficha de esa revisión y usa su reviewId exacto; no se cambió nada."});
                } else if (item.name === "get_clinical_review_status") {
                  const args = (clinicalVoice ? callArgs : JSON.parse(item.arguments || "{}")) as {patientId?:unknown;reviewId?:unknown};
                  const patientId = Number(args.patientId);
                  output = JSON.stringify(Number.isSafeInteger(patientId) && patientId > 0 && screenRef.current?.patientId === patientId && typeof args.reviewId === "string" && args.reviewId.length <= 80 ? liveDictationBridge.readReview(patientId,args.reviewId) : {found:false,message:"Indica el ID de revisión exacto y abre su ficha; no se verificó ninguna escritura."});
                } else if (item.name === "get_current_evolution_draft") {
                  const current = draftRef.current;
                  output = JSON.stringify(current ? { found: true, revision: draftRevision.current, patientId: current.args.patientId, fullName: current.args.fullName, clinicalDate: current.date, title: current.title, body: current.body } : liveDictationBridge.isReviewOpen() ? {found:false,reviewInFicha:true,message:"La propuesta está en el revisor de la ficha. Lee look_at_screen; no crees otro borrador."} : { found: false });
                } else if (item.name === "revise_current_draft") {
                  const args = JSON.parse(item.arguments || "{}") as {expectedRevision?:unknown;body?:unknown;title?:unknown};
                  const current = draftRef.current;
                  const problem = liveDraftRevisionError(!!current, saving.current, draftRevision.current, args.expectedRevision);
                  if (problem) {
                    output = JSON.stringify({updated:false,message:problem});
                  } else if (!current || typeof args.body !== "string" || !args.body.trim() || args.body.length > 30000) {
                    output = JSON.stringify({updated:false,message:"No hay borrador visible o el texto corregido no es válido."});
                  } else {
                    replaceDraft({...current,body:args.body,title:typeof args.title === "string" && args.title.trim() ? args.title.slice(0,180) : current.title});
                    setReviewMessage("Borrador corregido. Revisa el texto antes de guardarlo.");
                    output = JSON.stringify({updated:true,message:"Corregí el mismo borrador, sin crear una evolución."});
                  }
                } else if (item.name === "remove_existing_evolution") {
                  const patientId=Number(callArgs.patientId), evolutionId=Number(callArgs.evolutionId), mode=callArgs.mode;
                  const reason=typeof callArgs.reason==="string"?callArgs.reason.trim():"";
                  if(!Number.isSafeInteger(patientId)||patientId<=0||!Number.isSafeInteger(evolutionId)||evolutionId<=0||(mode!=="annul"&&mode!=="delete")||(mode==="annul"&&reason.length<3)||typeof callArgs.expectedBody!=="string"||typeof callArgs.expectedTitle!=="string"){
                    output=JSON.stringify({done:false,message:"Indica ficha, evolución, si quieres anular o quitar y, para anular, el motivo."});
                  } else {
                    const read=async()=>{
                      const response=await commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"get_evolution",args:{patientId,evolutionId}})});
                      if(!response.ok)throw Error("No se pudo leer la evolución.");
                      return await response.json() as {found?:boolean;evolution?:{id:number;patientId:number;title:string;body:string;clinicalDate:string;status:string}};
                    };
                    const before=await read(), note=before.evolution;
                    if(!before.found||!note||note.id!==evolutionId||note.patientId!==patientId||note.status==="anulada")output=JSON.stringify({done:false,message:"No encontré la evolución vigente en esa ficha."});
                    else if(note.body!==callArgs.expectedBody||note.title!==callArgs.expectedTitle)output=JSON.stringify({done:false,message:"La evolución cambió. Relee el registro antes de continuar."});
                    else if(!voiceApproved)output=JSON.stringify(askVoiceConfirmation(item.name,callArgs,`¿Confirmas ${mode==="annul"?"anular":"quitar de la ficha"} la evolución «${note.title}» del ${note.clinicalDate}${mode==="annul"?" por "+reason:""}? Se revisarán los cambios vinculados.`));
                    else {
                      const action=mode==="annul"?"annulEvolution":"deleteEvolution";
                      try{
                        const response=await commandFetch("/api/clinical",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,patientId,evolutionId,expectedBody:note.body,expectedTitle:note.title,...(mode==="annul"?{reason}:{confirm:"eliminar"})})});
                        const result=await response.json() as {error?:string;annulled?:{id:number};deleted?:{id:number};revertedTeeth?:unknown;revertedLinks?:unknown};
                        if(!response.ok)output=JSON.stringify({done:false,message:result.error||"No se pudo completar la acción."});
                        else {
                          const after=await read();
                          const verified=mode==="annul"?after.found===true&&after.evolution?.status==="anulada":after.found===false;
                          window.dispatchEvent(new Event("gd-clinical-updated"));
                          const failedChart=!Array.isArray(result.revertedTeeth), failedLinks=!Array.isArray(result.revertedLinks);
                          const partial=verified&&(failedChart||failedLinks);
                          output=JSON.stringify({done:verified,verified:false,evolutionVerified:verified,partial,uncertain:!verified,mode,
                            message:!verified?"No pude verificar la evolución. Revisa la ficha antes de repetir.":partial
                              ? "La evolución se actualizó y releyó, pero no se pudo completar la reversión de "+[failedChart?"odontograma":"",failedLinks?"registros de especialidades":""] .filter(Boolean).join(" y ")+". Revisa la ficha, el odontograma y las especialidades antes de continuar."
                              : "La evolución se actualizó y releyó. Se solicitaron las reversiones vinculadas; revisa odontograma y especialidades para comprobarlas."});
                        }
                      }catch{output=JSON.stringify({done:false,uncertain:true,message:"No pude verificar el resultado. Revisa la ficha antes de repetir."});}
                    }
                  }
                } else if (item.name === "revise_existing_evolution") {
                  const args = JSON.parse(item.arguments || "{}") as {patientId?:unknown;evolutionId?:unknown;expectedBody?:unknown;body?:unknown;title?:unknown};
                  const patientId = Number(args.patientId), evolutionId = Number(args.evolutionId);
                  if (!Number.isSafeInteger(patientId) || patientId <= 0 || !Number.isSafeInteger(evolutionId) || evolutionId <= 0 || typeof args.expectedBody !== "string" || typeof args.body !== "string" || !args.body.trim() || args.body.length > 30000) {
                    output = JSON.stringify({updated:false,message:"Indica la ficha, el ID de la evolución y su texto íntegro anterior y corregido."});
                  } else {
                    const read = async () => {
                      const response = await trace.run("http",()=>commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"get_evolution",args:{patientId,evolutionId}})}),r=>traceHttp(r.status));
                      if (!response.ok) throw new Error("No se pudo leer la evolución de la ficha.");
                      return await response.json() as {found?:boolean;evolution?:{id:number;title:string;body:string;status:string}};
                    };
                    const previous = await trace.run("pre_read",read,v=>v.found&&v.evolution?.status!=="anulada"?"ok":"failed");
                    if (!previous.found || !previous.evolution || previous.evolution.status === "anulada") throw new Error("No encontré una evolución vigente con ese ID en esta ficha.");
                    if (previous.evolution.id !== evolutionId) throw new Error("La evolución leída no corresponde al registro solicitado.");
                    if (previous.evolution.body !== args.expectedBody) {trace.add("pre_read","blocked");throw new Error("La evolución cambió. Léela otra vez antes de editarla.");}
                    const title = typeof args.title === "string" && args.title.trim() ? args.title.trim().slice(0,180) : previous.evolution.title;
                    const response = await trace.run("write",()=>commandFetch("/api/clinical",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"updateEvolution",patientId,evolutionId,title,body:args.body,expectedBody:args.expectedBody})}),r=>traceHttp(r.status));
                    const result = await response.json() as {error?:string;note?:{id:number}};
                    if (!response.ok || result.note?.id !== evolutionId) throw new Error(result.error || "No se pudo confirmar la corrección.");
                    const verified = await trace.run("post_read",async()=>{try{return await read();}catch{return read();}},v=>v.found&&v.evolution?.id===evolutionId&&v.evolution.status!=="anulada"&&v.evolution.body===args.body&&v.evolution?.title===title?"ok":"failed");
                    if (!verified.found || verified.evolution?.id !== evolutionId || verified.evolution.status === "anulada" || verified.evolution?.body !== args.body || verified.evolution?.title !== title) throw new Error("La corrección no pudo verificarse en la ficha.");
                    window.dispatchEvent(new Event("gd-clinical-updated"));
                    void fetch("/api/drive/sync",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId}),keepalive:true}).catch(() => undefined);
                    setReviewMessage("Evolución corregida en el mismo registro. Revisa el odontograma si cambiaste piezas o procedimientos.");
                    output = JSON.stringify({updated:true,evolutionId,message:"Corregí y releí la evolución existente. No se creó otra."});
                  }
                } else if (item.name === "save_reviewed_evolution") {
                  const args = JSON.parse(item.arguments || "{}") as {expectedRevision?:unknown};
                  const problem = liveDictationBridge.isReviewOpen() ? "La propuesta está en el revisor de la ficha; usa look_at_screen y su guardado tras la confirmación, no este borrador de respaldo." : liveDraftRevisionError(!!draftRef.current, saving.current, draftRevision.current, args.expectedRevision);
                  output = JSON.stringify(problem ? {saved:false,message:problem} : await acceptDraft(false));
                } else {
                  const parsedArgs = callArgs;
                  // Consultas de una ficha sin patientId: se usa la ficha abierta (antes respondía «Ficha inválida»).
                  const scoped = withScreenPatient(item.name, parsedArgs, screenRef.current);
                  const args = scoped.args;
                const writeLabels: Record<string,string> = {set_tooth_status:"Cambiar estado de pieza",set_tooth_surface:"Actualizar superficie dental",update_patient_contact:"Actualizar contacto",create_appointment:"Agendar cita",move_app_appointment:"Mover cita",cancel_app_appointment:"Cancelar cita",cancel_agenda_event:"Cancelar o eliminar cita",move_agenda_event:"Mover cita",set_appointment_status:"Estado de la cita",create_agenda_block:args.editBlockId?"Editar bloqueo":"Bloquear agenda",remove_agenda_block:"Desbloquear agenda",set_agenda_block_reason:"Motivo del bloqueo"};
                const label = writeLabels[item.name];
                const individualMark=item.name==="set_tooth_status"||item.name==="set_tooth_surface";
                if(individualMark)clinicalMeasure?.marks(1,0);
                // Cambios clínicos (pieza, cara, contacto, citas): Niza los describe en voz alta y espera el «sí»; nunca un cuadro en pantalla.
                const approved = !!label && !askInstead && (voiceApproved || directDay || (!patientTasks.awaitingConfirmation(item.name) && (orderIsEnough(item.name, args) || blockOrderIsEnough(item.name, args) || individualMark && chartOrdered([{args}]))) || DIRECT_WRITES.has(item.name));
                if (item.name === "create_appointment" && appointmentMissingFields(args).length) {
                  const missing = appointmentMissingFields(args);
                  output = JSON.stringify({created:false, missing, nextQuestion:"Me falta: " + missing.join(", ") + ". Pregunta solo estos datos juntos; conserva el resto."});
                }
                else if(item.name===BLOCK_REASON&&!lastBlock.target())output=JSON.stringify(missingReasonTarget);
                else if (label && !approved) {
                  const offer=askVoiceConfirmation(item.name, args, describeLiveWrite(item.name, args));
                  output = JSON.stringify(askInstead?{...offer,message:offer.message+" Si lo último que se oyó cambió algún dato, no preguntes: repite la llamada con el dato corregido y sin confirmationId."}:offer);
                  if(startsInChat&&chatOffer&&item.name==="remove_agenda_block")chatOffer.origin=voiceActionKey(item.name,requestedArgs);
                }
                else {
                  const writeArgs = item.name===BLOCK_REASON?{reason:args.reason,...lastBlock.target()}:withoutVoiceConfirmation(args);
                  if(agendaWrite(item.name))clinicalMeasure?.step(item.name==="remove_agenda_block"?"agenda_remove":args.editBlockId?"agenda_edit":"agenda_create","ok");
                  if(individualMark)clinicalMeasure?.marks(1,approved?1:0);
                  // Una sola orden al servidor. Solo las consultas restantes
                  // se recuperan en el cliente. Nunca reintentar una escritura.
                  const serverPreview=!!taskSession&&live12&&!!pilot?.operational()&&!quiet&&item.name==="preview_agenda_block"&&requestedItem?.name===item.name;
                  const executeAction=async(name:string,actionArgs:Record<string,unknown>)=>{
                    const effect=approved&&name===item.name;
                    const live=(effect||serverPreview)&&taskSession?{session:taskSession,call:item.call_id,sideband:live12&&!!pilot?.operational()&&!quiet}:undefined;
                    const response=await trace.run("http",()=>taskFetch("/api/live/action",{
                      method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                      body:JSON.stringify({name,args:actionArgs,approved:effect,...(effect&&agendaWrite(name)?{agendaPermission:voiceApproved?"confirmed":"direct"}:{}),...(effect&&serverDay?{dayOrder:serverDay}:{})})
                    },live),r=>traceHttp(r.status));
                    const body=await response.json().catch(()=>null);
                    recordRoute(response);
                    const delivery=response.headers?.get?.("x-niza-delivery");
                    if(live?.sideband&&(delivery&&delivery!=="client"||(body as {duplicate?:boolean}|null)?.duplicate))serverReturned=true;
                    if(response.ok&&body===null)throw new Error("Respuesta incompleta");
                    return {status:response.status,body,central:!!response.headers?.get?.("x-niza-phase")};
                  };
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel&&
                    (independentRead || item.name === "create_appointment" || patientAtCall===undefined||screenRef.current?.patientId===patientAtCall||
                      (presentedSection!==undefined&&screenRef.current?.section===presentedSection));
                  const reply=(approved||serverPreview)&&current()?await executeAction(item.name,writeArgs):
                    await recoverAction(item.name,writeArgs,executeAction,current);
                  const receipt=item.name==="remove_agenda_block"&&!serverDay?checkedUnlock(writeArgs,reply.body):reply.body;
                  const resultData=reply.status===200?optionalAgendaReason(item.name,receipt):receipt;
                  if(agendaWrite(item.name)&&resultData&&typeof resultData==="object"&&"agendaAuthorized" in resultData)
                    clinicalMeasure?.step("agenda_permit",resultData.agendaAuthorized===true?"ok":"blocked");
                  const data=agendaPath&&reply.status===200&&resultData&&typeof resultData==="object"?{...resultData,nextAction:agendaPath.hint}:resultData;
                  if(item.name==="remove_agenda_block"&&data&&typeof data==="object"&&"verified" in data&&data.verified===true)
                    clinicalMeasure?.step("post_read","ok");
                  if(individualMark&&approved&&data&&typeof data==="object"){
                    if("verified" in data&&data.verified===true)clinicalMeasure?.marks(1,1,1);
                    if("verificationFailed" in data&&data.verificationFailed===true)clinicalMeasure?.step("post_read","failed");
                  }
                  if(item.name==="list_agenda_blocks"&&reply.status===200&&data&&typeof data==="object"&&"blocks" in data&&Array.isArray(data.blocks)&&turnIsCurrent())agendaReadTurn=budgetTurnRef.current;
                  if(item.name==="list_agenda_blocks")listedDay.listed(writeArgs,reply.status===200?data:null,
                    {turn:budgetTurnAtCall,scope:originScope,patient:patientAtCall});
                  if(item.name==="create_agenda_block")listedDay.created(reply.status===200?data:null,
                    {turn:budgetTurnAtCall,scope:originScope,patient:patientAtCall});
                  if(item.name==="remove_agenda_block")listedDay.clear();
                  if(agendaWrite(item.name)&&reply.status===200)lastBlock.observe(item.name,resultData);
                  if(item.name===BLOCK_REASON&&(resultData as {verified?:boolean}|null)?.verified===true)lastBlock.clear();
                  if(item.name==="find_patient" && reply.status===200)rememberSearch(data);
                  if (item.name==="find_patient" && reply.status===200) rememberClinicalSearch(data);
                  if ((item.name === "create_agenda_block" || item.name === "remove_agenda_block") && reply.status >= 200 && reply.status < 300 && data && typeof data === "object" && (data as Record<string, unknown>).verified === true) window.dispatchEvent(new Event(AGENDA_CHANGED));
                  // La ficha y la agenda abiertas se releen para que el cambio se vea sin recargar.
                  if (approved && reply.status >= 200 && reply.status < 300 && data && typeof data === "object" && !("error" in data)) {
                    window.dispatchEvent(new Event("gd-clinical-updated"));
                    if (AGENDA_WRITE_TOOLS.has(item.name) && !item.name.endsWith("_agenda_block")) window.dispatchEvent(new Event(AGENDA_CHANGED));
                  }
                  output=JSON.stringify(scoped.fromScreen && data && typeof data==="object" && !Array.isArray(data) ? { ...data, patientIdFrom:"ficha abierta" } : data??{error:"No se pudo completar la operación."});
                  // Una escritura se relee cuando hay un recibo; nunca se envía de nuevo para recuperarla.
                  if(!("central" in reply&&reply.central)&&reply.status>=200&&reply.status<300&&approved&&verifiedWriteNames.has(item.name)) output = await trace.run("post_read",()=>verifyWrite(item.name,writeArgs,output,async(name,readArgs)=>{
                      const read=await commandFetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,args:readArgs})});
                      return read.ok?await read.json() as unknown:null;
                    }),postReadCode);

                }
                }
                }, typeof callArgs.answer === "string" ? callArgs.answer : undefined);
                // La app quiso preguntar algo (confirm, prompt): no se hizo y la pregunta pasa a Niza para hacerla en voz alta.
                const asked = voiceDialogOutcome(dialogs);
                if (asked.question && !voiceApproved) {
                  const offer=askVoiceConfirmation(item.name,navigationTool ? scopeNavigation() : callArgs,asked.question);
                  promptId=asked.prompt?offer.confirmationId:undefined;
                  output=JSON.stringify(offer);
                }
                else if (asked.question && voiceApproved) output = JSON.stringify({partial:true,additionalQuestion:asked.question,message:"Hay otra pregunta sin autorizar. Revisa el estado antes de continuar. No repitas la operación anterior."});
                else if (asked.notice || missed.question || missed.notice) {
                  let base: unknown = output;
                  try { base = JSON.parse(output); } catch { base = { message: output }; }
                  const notice = [asked.notice, missed.notice, missed.question && "La app preguntó «" + missed.question + "» y quedó sin hacer; si lo quiere, vuelve a pedirlo."].filter(Boolean).join(" ");
                  output = JSON.stringify(base && typeof base === "object" && !Array.isArray(base) ? { ...base, appNotice: notice } : { result: base, appNotice: notice });
                }
              } catch (cause) {
                output=JSON.stringify({updated:false,...(policy.kind==="effect"?{uncertain:true,verificationUnavailable:true}:{}),
                  message:cause instanceof Error?cause.message:"No se pudo verificar el resultado."});
              }
              if(!taskStop&&!retryReasoning&&!engineCall&&!duplicate){
                if(item.name==="manage_clinic_operations"&&!serverReturned)
              output=mailHandoff.afterAdminFailure(output,mailOrder(),mailContext());
            output=checkedAnnouncement(item.name,output,callArgs);
                output=closeDispatch(output,receiptPatient,reservation&&"finish" in reservation?reservation:undefined,{name:item.name,args:callArgs});
                if(turnIsCurrent())dictationAnnouncements.current.observe(budgetTurnRef.current,item.name,output);
                if(turnIsCurrent())announcements.current.observe(budgetTurnRef.current,item.name,output,callArgs);
              }
              // Primero salir del ámbito de diálogos de voz; el motor de preparación continúa en la ficha.
              if(closeAfterHandoff){if(orchestratorRef.current.isCurrent(operationEpoch)&&channelRef.current===channel)finishSession();return;}
              if(!retryReasoning&&!engineCall&&clinicalMeasure){
                if(readOnlyCall(item.name,callArgs)||recoveredRead){
                  try{
                    const reply=JSON.parse(output);
                    const failed=reply?.error||reply?.blocked||reply?.ok===false||reply?.retrieved===false;
                    observe("read_return",failed?"failed":reply&&typeof reply==="object"?"ok":"uncertain");
                  }catch{observe("read_return","uncertain");}
                }
                if(!serverProcessed&&!serverReturned)clinicalMeasure.step("route_device","ok");
                const measure=clinicalMeasure;
                // Comprobar solo el borrador ya montado, sin retrasar la voz ni repetir la modificación.
                const reviewId=callArgs.reviewId,patient=Number(callArgs.patientId);
                let amended=false;
                if(item.name==="amend_clinical_review"){
                  try{const reply=JSON.parse(output);amended=reply.updated===true&&reply.reviewId===reviewId;}catch{/* formato no verificable */}
                }
                if(amended&&typeof reviewId==="string"&&typeof callArgs.transcript==="string"){
                  const expected=dictationWithNumbering(callArgs.transcript);
                  const date=typeof callArgs.clinicalDate==="string"?callArgs.clinicalDate:undefined;
                  const current=()=>orchestratorRef.current.isCurrent(operationEpoch)&&screenRef.current?.patientId===patient;
                  measure.handoff();
                  void waitForReadyPlan(()=>{
                    const plan=liveDictationBridge.inspect(patient,reviewId);
                    return reviewMatches(plan,reviewId,expected,date)?plan:{...plan,ready:false};
                  },{isCurrent:current,timeoutMs:10000,stepMs:250}).then(plan=>{
                    measure.finish({updated:true,amendmentMatched:!!plan&&current()});
                  }).catch(()=>measure.finish({updated:true,amendmentMatched:false}));
                }else measure.finish(output);
              }
              if(channelEpoch===communicationEpoch.current && sameTurnAtCall() && !responseOutdated() &&
                orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current===channel &&
                communicationFinished(item.name,output)){
                communicationEpoch.current++;
                appointmentCommunicationRef.current=null;
                appointmentEmailSession.current.pending=undefined;
                appointmentEmailSession.current.reviews.clear();
                setAppointmentWhatsApp(null);
              }
              finishStep?.(output);
              resumeJournal.current.finished(journalId, output);
              try { stopLedgerRef.current.finished(item.call_id, operationPhase(JSON.parse(output))); } catch { stopLedgerRef.current.finished(item.call_id, undefined); }
              // Una llamada ya iniciada puede terminar después del cierre: no contaminar la sesión siguiente.
              if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
              const mayGuide=!taskStop&&!retryReasoning&&!engineCall&&sameTurnAtCall()&&uninterrupted()&&
                originScope===handoffScope.current&&screenRef.current?.patientId===patientAtCall&&
                taskScopeRef.current===taskScope&&!transcriptFreshRef.current&&!outputAwaitsAnswer(output);
              let guided=false;
              if(mayGuide){
                const guidedOutput=conDemostracion(item.name,output,browserDeveloperRef.current,callArgs);
                if(guidedOutput!==output) {
                  output=guidedOutput;
                  const guide=JSON.parse(output).demonstration;
                  const target=typeof guide?.ref==="string"?elementForRef(guide.ref):null;
                  guided=guide?.visible===true && !!target;
                  if(guided && target && !mobileSession && displayAllowed)void showAct(target,"point");
                }
                const resume=interruptedTask.hint(originScope,budgetTurnRef.current);
                if(resume && policy.kind==="read"){
                  try{
                    const read=JSON.parse(output);
                    if(read && typeof read==="object"&&!Array.isArray(read))output=JSON.stringify({...read,resumeContext:resume});
                  }catch{ /* No alterar resultados sin estructura. */ }
                }
              }
              if(!mobileSession && !startsInChat){
                if(clinicalTookVoice() || guided || taskStop || retryReasoning || engineCall || outputAwaitsAnswer(output))rescue.stop();
                else output=await rescue.outcome(item.name,output,budgetTurnRef.current,()=>
                  !clinicalTookVoice() && sameTurnAtCall() && screenRef.current?.patientId===patientAtCall && !uiPausedRef.current && channelRef.current===channel && channel.readyState==="open" &&
                  orchestratorRef.current.isCurrent(operationEpoch) && voiceStatusRef.current==="connected" &&
                  handoffScope.current===originScope && !chatOpenRef.current, (reason)=>{
                    const search=item.name==="look_at_screen"||item.name==="list_buttons";
                    const stall=monitor.begin(search?"stall_find_ui_element":"stall_"+item.name,mode,performance.now(),()=>[],explicitScope??patientAtCall,{},diagnosticTurn);
                    if(search)stall?.step(item.name==="look_at_screen"?"visual_view":"visual_list","ok");
                    stall?.startStall(reason);
                    return stall;
                  },callArgs,()=>backup.lookup(item.name,callArgs));
                if(!orchestratorRef.current.isCurrent(operationEpoch)||channelRef.current!==channel)return;
              }
              // Una llamada devuelta para pensarla de nuevo no es un resultado: no entra al diagnóstico.
              if(!retryReasoning&&!engineCall)recordNizaDiagnostic(item.name,output,performance.now()-diagnosticStarted);
              if(!taskStop&&!retryReasoning&&!engineCall){
                try{
                  const value=JSON.parse(output);
                  if(value?.ok===true&&value.patientId===screenRef.current?.patientId&&
                    (item.name==="open_budget_draft"||item.name==="make_budget"||item.name==="save_budget_draft"||item.name==="register_budget_payment"))
                    clinicalContext.current.rememberBudget(value.patientId,value.budgetId);
                  if(item.name==="set_tooth_surface"||item.name==="set_tooth_status")
                    clinicalContext.current.remember(screenRef.current?.patientId,value?.verified===true&&callArgs.patientId===screenRef.current?.patientId?[callArgs]:[],"odontograma verificado");
                }catch{ /* Sin recibo estructurado no se infiere una referencia. */ }
              }
              const finishedTrace=trace.finish(output);
              if(!retryReasoning&&!engineCall)recordNizaTrace(finishedTrace);
              const incident=retryReasoning||engineCall?null:incidentFromTrace(finishedTrace,diagnosticSample(item.name,output,performance.now()-diagnosticStarted));
              // Telemetría técnica de mejor esfuerzo: nunca bloquea una respuesta clínica ni reintenta.
              if(incident)void fetch("/api/live/diagnostic-history",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(incident),keepalive:true}).catch(()=>undefined);
              // Tarea en curso: mantiene la llamada abierta y permite retomarla si se corta.
              try {
                const taskArgs = recoverNewBudget ? callArgs : (() => { try { return JSON.parse(item.arguments || "{}") as Record<string, unknown>; } catch { return {}; } })();
                const update = liveTaskUpdate(item.name, output, taskArgs);
                if (update?.action === "start" && update.kind) setTask({ kind: update.kind, at: Date.now() });
                else if (update?.action === "clear" && !(taskRef.current?.kind === "verificacion" && ["press_button","press_key"].includes(item.name))) setTask(null);
              } catch { /* la tarea es una ayuda: nunca debe romper la respuesta */ }
              // Los avisos son de lectura y nunca interrumpen el resultado de la operación.
              // En las evoluciones por voz no se piden ni se dicen avisos clínicos (Luis, 15-dic-2026: «que no las hable, solo que
              // transcriba bien y deje guardar»); además ahorra una consulta de hasta 8 s antes de preguntar si guarda.
              if(!taskStop&&!retryReasoning&&["mark_teeth","complete_budget_treatment"].includes(item.name)){
                const pid=Number(callArgs.patientId);
                if(Number.isSafeInteger(pid)&&screenRef.current?.patientId===pid){
                  try{
                    const value=JSON.parse(output) as Record<string,unknown>;
                    const res=await fetch("/api/niza-clinical-alerts",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
                      body:JSON.stringify({patientId:pid}),signal:AbortSignal.timeout(8000)});
                    if(res.ok&&screenRef.current?.patientId===pid&&orchestratorRef.current.isCurrent(operationEpoch)){
                      const result=await res.json() as {alerts?:unknown[]};
                      if(result.alerts?.length)output=JSON.stringify({...value,clinicalAlerts:result.alerts,alertInstruction:"Menciona brevemente los avisos relevantes y continúa la tarea solicitada."});
                    }
                  }catch{/* La revisión de avisos no impide continuar. */}
                }
              }
              // Estado común, sin sustituir el resultado específico de cada motor ni afirmar verificación inexistente.
              // Evolución y odontograma pedidos juntos: al terminar uno, SpeakDent recuerda el que falta.
              const nextOrder=(value:Record<string,unknown>)=>{
                if(!voiceInput||value.verified!==true||value.saved!==true)return {};
                const pending=["mark_teeth","set_tooth_status","set_tooth_surface"].includes(item.name)?liveDictationBridge.pendingReview():null;
                if(pending&&pending.patientId===screenRef.current?.patientId)return {nextStep:`Falta guardar la evolución: llama ahora get_clinical_review_plan con reviewId ${pending.reviewId} y haz su pregunta.`};
                if(item.name==="save_clinical_review"&&[turnAtCall,utteranceRef.current].some(asksChart))
                  return {nextStep:"También pidió marcar el odontograma: hazlo ahora con mark_teeth y lo que dictó. No es un periodontograma."};
                return {};
              };
              const handChange = retryReasoning || engineCall ? undefined : handWatchRef.current.take();
              // Una decisión previa al envío no es un fallo de escritura. Los dos
              // seguimientos conservan su paso, sin pasar de pendiente a revisar.
              try {
                const value=JSON.parse(output);
                if(value&&typeof value==="object"&&!Array.isArray(value)){
                  const patient=screenRef.current?.patientId;
                  const paused=!!taskStop||!!duplicate;
                  const skip=retryReasoning||engineCall;
                  const visitProgress=skip?undefined:paused?clinicalVisit.paused(patient):
                    clinicalVisit.observe(item.name,value,patient,Date.now(),callArgs.patientId??patientAtCall);
                  const taskProgress=skip?undefined:paused?patientTasks.paused(patient):
                    patientTasks.observe(item.name,callArgs,value,patient);
                  output=JSON.stringify({...value,...(handChange?{handChange}:{}),...nextOrder(value),
                    visitProgress,taskProgress,operationPhase:operationPhase(value)});
                }
              } catch { /* respuesta no estructurada */ }
              if(!retryReasoning&&!engineCall){
                try{
                  const result=outcome(JSON.parse(output));
                  measure("voz",item.name,result,performance.now()-diagnosticStarted);
                  taskMeter.finish(item.name,result,efficiencyRef.current.speech);
                }
                catch{measure("voz",item.name,"error",performance.now()-diagnosticStarted)}
              }
              const failure = liveFailureMessage(output);
              if (failure) {
                const current = screenRef.current;
                recordLiveFailure({ tool: item.name, screen: describeScreen(current), message: failure, names: current?.patient ? [current.patient] : [] });
              }
              // La respuesta que sigue piensa según lo que se hizo (leer = rápido; clínico o ambiguo = con calma).
              if (reasoning && (reasoning.enabled || retryReasoning) && reasoning === reasoningRef.current) {
                const candidate = retryReasoning || !reasoning.enabled ? reasoning.baseline : nextReasoning(item.name, output, reasoning.baseline, hasWriteIntent(utteranceRef.current));
                // Una lectura intermedia no convierte la preparación de una receta en navegación.
                const wanted = candidate==="low" && (pendingPrescription(channel) ||
                  (item.name==="open_patient_record"||item.name==="get_screen_state"||searchingPatient) &&
                  previousUtterances().slice(-2).some(prescriptionSearch)) ? reasoning.baseline : candidate;
                // Si el nivel ya rige no hay session.update que esperar: la respuesta sale de inmediato.
                const change = reasoning.needsChange(wanted);
                for (let waited = 0; change && activeResponseIdsRef.current.size > 0 && waited < 1000; waited += 50) await new Promise(resolve => window.setTimeout(resolve, 50));
                const applied = !change || (activeResponseIdsRef.current.size === 0 && await reasoning.set(wanted));
                if (!applied && retryReasoning) { reasoning.disable(); output = reasoningUnavailableOutput(); }
                if (!orchestratorRef.current.isCurrent(operationEpoch) || channelRef.current !== channel) return;
              }
              if (stepId) setSteps(previous => endStep(previous, stepId, stepState(output)));
              // Anular, mover o emitir piden un «sí» hablado: hasta que conteste, Niza sigue en plena operación.
              if (activityToken && activityToken === activitySequence.current && nizaModeRef.current === "pantalla") {
                const lines = screenReferenceLines(item.name, output);
                if (lines !== undefined) {
                  referenceShown = true;
                  setVisibleActivity(previous => previous ? { ...previous, lines } : null);
                }
              }
              if (mobileStep && orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel) setMobileProgress(mobileToolResult(mobileStep, output));
              const discreet=voiceInput&&(budgetDraftTools.has(item.name)||["search_budget_tariffs","list_budget_protocols","list_patient_budgets","list_budget_treatments","send_budget_email","preview_budget_pdf","print_budget","get_visible_budget_draft"].includes(item.name));
              if(discreet)output=discreetBudgetOutput(output);
              if (outputAwaitsAnswer(output)) awaitingAnswerRef.current = true;
              else if (output.includes('"mailReview":')) awaitingAnswerRef.current = true;
              if (quiet && channelRef.current === channel && sameTurnAtCall() && voiceStatusRef.current === "connected")
                quietQuestions.current?.ask(requiredQuestion(output));
              if(!retryReasoning)output=await reportFailure(output,clinicalMeasure?.terminal);
              let delivered=false;
              if (!serverReturned&&channelRef.current===channel&&orchestratorRef.current.isCurrent(operationEpoch)&&channel.readyState === "open") {
                // Las preguntas que arma otro módulo (documentos, clics, correos) también esperan su respuesta aquí.
                if((voiceInput||startsInChat)&&output.includes('"needsVoiceConfirmation":true'))try{
                  const envelope=JSON.parse(output);
                const nested=(item.name==="make_budget"||item.name==="save_budget_draft")&&
                  envelope.mailReview?.action==="send_budget_email"&&envelope.mailReview.needsVoiceConfirmation===true;
                const asked=nested?envelope.mailReview:envelope;
                  // La acción que pidió confirmación puede llegar anidada al guardar o desde prepare_budget_email.
                  const mailSource=asked.action==="send_budget_email"&&typeof asked.confirmationId==="string"&&typeof asked.question==="string"
                    ?registeredQuestion("send_budget_email",asked.confirmationId,asked.question):undefined;
                  const askedName=mailSource?"send_budget_email":item.name;
                  const askedArgs=mailSource?.args??requestedArgs;
                  const questionScope=mailSource?mailScope:originScope,questionPatient=mailSource?mailPatient:patientAtCall;
                  if(typeof asked.confirmationId==="string"&&typeof asked.question==="string"&&
                    questionScope===handoffScope.current&&questionPatient===screenRef.current?.patientId){
                    if(startsInChat){
                      // También pueden preguntar los ejecutores de documentos y botones.
                      // Solo asociar preguntas realmente registradas por la aplicación.
                      const source=registeredQuestion(askedName,asked.confirmationId,asked.question);
                      if(source&&askedName!=="save_clinical_review"&&askedName!=="discard_budget_draft"){
                        if(!chatOffer||chatOffer.id!==asked.confirmationId)chatOffer={id:asked.confirmationId,name:askedName,args:source.args,
                          question:asked.question,turn:budgetTurnRef.current,scope:questionScope,patient:questionPatient};
                        chatOffer.origin??=voiceActionKey(askedName,askedArgs);
                      }
                    }else{
                      // Identidad interna para el permiso, operación efectiva para interpretar la voz.
                      const offer={needsVoiceConfirmation:true as const,done:false as const,confirmationId:asked.confirmationId,question:asked.question,message:""};
                      const attached=voiceConfirmations.attach(askedName,offer);
                    if(attached||askedName==="send_budget_email"&&!voiceConfirmations.active()?.origin)inputTurns.asked();
                      voiceConfirmations.askedFor(asked.confirmationId,askedName,askedArgs,questionPatient);
                      reviewReplyRef.current.offered(asked.confirmationId,budgetTurnRef.current,asked.question,mailSource?executionPolicy(askedName,askedArgs).tool:policy.tool);
                    }
                  }
                }catch{/* Un texto que no es JSON no trae preguntas. */}
                try{
                  channel.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:item.call_id,output}}));
                  delivered=true;
                }catch(error){
                  const ticket=voiceConfirmations.active();
                  if(ticket?.name==="send_budget_email"&&output.includes(ticket.id))voiceConfirmations.revoke();
                  if(!pilot?.recovering()||!["save_clinical_review","save_budget_draft"].includes(item.name))throw error;
                }
              }
              if(pilot&&!serverReturned)try{
                const target=receiptPatient??patientAtCall;
                pilot.result(item.call_id,item.name,target,output,delivered,()=>
                  voiceInput&&!textTransportRef.current&&!chatOpenRef.current&&!document.hidden&&
                  peerRef.current?.connectionState==="connected"&&voiceStatusRef.current==="connected"&&
                  channelRef.current===channel&&orchestratorRef.current.isCurrent(operationEpoch)&&
                  originScope===handoffScope.current&&patientAtCall===screenRef.current?.patientId&&
                  (patientAtCall===undefined||target===patientAtCall)&&sameTurnAtCall()&&
                  !uiPausedRef.current&&uninterrupted()&&
                  !callResumeConfirmationPendingRef.current&&reviewWithdrawalsRef.current===withdrawalsAtCall&&
                  !duplicate&&!withdrawn()&&!responseOutdated()&&pendingOutputs<=1);
              }catch{/* La entrega secundaria no afecta a la cola. */}
              if(delivered){
                awaitingToolReplyRef.current = true;
                responseBusyRef.current = true;
                continuation.request();
              }
              releaseOutput();
              // La vista de una lectura se abre mientras Niza ya arma la respuesta; la siguiente función espera a que termine (cola).
              if (presentLater && orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel) await presentLater().catch(() => undefined);
            }, !listedAtCall.length && (queued.queueRead || item.name === SELECT_ENGINE)).catch(async () => { clinicalMeasure?.interrupt("queue"); if (orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel) {
              const uncertainOutput = JSON.stringify({error:"Una operación anterior no terminó de responder. Comprueba su estado por lectura antes de repetir una escritura; continúa las tareas independientes.",uncertain:true});
              const output = await reportFailure(uncertainOutput,clinicalMeasure?.terminal);
              if (orchestratorRef.current.isCurrent(operationEpoch) && channelRef.current === channel && channel.readyState === "open") { try { channel.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:item.call_id,output}})); continuation.request(); } catch { /* canal cerrado */ } }
              if (mobileSession) setMobileProgress(previous => mobileResponseFinished(previous, true));
            } }).finally(() => {
              // d26247fc: distinguir el descarte previo al despacho del fallo de una herramienta.
              if(!enteredQueue)clinicalMeasure?.interrupt(!orchestratorRef.current.isCurrent(operationEpoch)||
                channelRef.current!==channel?"closed":channel.readyState!=="open"?"connection":"queue");
              clinicalMeasure?.abandon();
              if (stepId && panelMounted.current) setSteps(previous => endStep(previous, stepId, "failed"));
              if (activityToken && activityToken === activitySequence.current && panelMounted.current) {
                setVisibleActivity(previous => previous ? { ...previous, phase: "finished" } : null);
                activityTimer.current = setTimeout(() => {
                  if (activityToken === activitySequence.current) setVisibleActivity(null);
                }, referenceShown ? 20000 : 4000);
              }
              if (!orchestratorRef.current.isCurrent(operationEpoch)) return;
              releaseOutput();
              pendingCallsRef.current = Math.max(0, pendingCallsRef.current - 1);
              markWork(); // el silencio empieza a contar desde que terminó la función, no desde antes
              lastToolFinishedRef.current = Date.now();
              silenceTraceRef.current.push("fin " + item.name);
            });
          }
          if (inner?.type === "response.completed" || inner?.type === "response.done" || inner?.type === "response.failed" || inner?.type === "response.incomplete" || inner?.type === "response.cancelled" || inner?.type === "response.canceled") {
            if (inner.response?.id) activeResponseIdsRef.current.delete(inner.response.id);
            else activeResponseIdsRef.current.clear();
            if (inner?.type === "response.failed" || inner?.type === "response.incomplete" || inner?.type === "response.cancelled" || inner?.type === "response.canceled") awaitingToolReplyRef.current = false;
            flushContinuation();
            if (mobileSession && pendingCallsRef.current === 0 && !responseBusyRef.current) setMobileProgress(previous => mobileResponseFinished(previous, !["response.completed", "response.done"].includes(inner.type!)));
            if (!responseBusyRef.current && pendingOutputs===0 && pendingCallsRef.current===0)rescue.stop();
            if (!responseBusyRef.current && pendingOutputs===0) completeChat(!["response.completed","response.done"].includes(inner.type!));
            // Terminó la tarea delegada: la siguiente orden parte del nivel base.
            const reasoning = reasoningRef.current;
            if (reasoning?.active && !responseBusyRef.current && pendingCallsRef.current === 0) void reasoning.set(reasoning.baseline);
            markWork();
            sendQueuedChat();
          }
        }
        const wasResumeQuestion = callResumeConfirmationPendingRef.current;
        if (quiet && voiceStatusRef.current === "connected") {
          const questions = quietQuestions.current;
          if (heardWords(message) && !questions?.speaking) questions?.newTurn();
          if (message.type === "session.output_transcript.delta") questions?.output(message.delta, false);
          if (message.type === "session.output_transcript.done" || message.type === "session.output_transcript.completed")
            questions?.output(message.transcript ?? message.text, true);
        }
        if (!chatOpenRef.current) listenForHangUp(message);
        if (message.type==="session.input_transcript.delta" && typeof message.delta==="string" && !chatOpenRef.current) appendChat("user",message.delta,"voice",true);
        if (message.type==="session.output_transcript.delta" && typeof message.delta==="string") {
          priceAudio.current?.output(message.delta);
          if (!startupResponseSeenRef.current && startupTimingRef.current) {
            startupResponseSeenRef.current = true;
            setStartupTiming(startupTimingRef.current.mark("response"));
          }
          if (chatBusyRef.current) chatSpeechRef.current=chatSpeechRef.current+message.delta;
          else if (!chatOpenRef.current) appendChat("assistant",message.delta,"voice",true);
        }
        if (isConversationActivity(message.type)) activityRef.current = true;
        // Voz de cualquiera de los dos o la conversación delegada: reinicia el silencio.
        if (isSilenceBreaker(message.type)) lastActivityAtRef.current = Date.now();
        // Pregunta pendiente: si lo último que dijo Niza fue una pregunta, espera la respuesta; la voz del profesional la resuelve.
        if (message.type === "input_audio_buffer.speech_started" || (typeof message.type === "string" && message.type.startsWith("session.input_transcript."))) userVoiceAtRef.current = Date.now();
        // Solo palabras de verdad responden la pregunta pendiente: un ruido (o el eco de Niza en el parlante) que abre
        // speech_started sin transcripción ya no la borra (antes, tras «¿La envío?», quedaban solo 15 s).
        if (heardWords(message)) { awaitingAnswerRef.current = false; askedByVoiceRef.current = false; userSaidAtRef.current = Date.now(); lastToolFinishedRef.current = null; }
        if (message.type === "input_audio_buffer.speech_started" || (inputEvent.begin && !transcriptFreshRef.current)) { if(message.type==="input_audio_buffer.speech_started"){invalidateRecoveredAuthority(true);transcriptRecovery?.speechStart();} rescue.stop(); preparedOrderRef.current = ""; draftSpeechEndRef.current = 0; speechCountRef.current++; if(message.type==="input_audio_buffer.speech_started"&&typeof message.item_id==="string"&&message.item_id)speechItems.record(message.item_id,speechCountRef.current); clearNoiseTimer(); applyTranscriptTurn(onSpeechStarted); if (!chatOpenRef.current) mobileDisplayRequestRef.current=false; }
        if (message.type === "input_audio_buffer.speech_stopped") {
          // Un ruido sin palabras no puede reanudar la orden anterior tras «detente».
          draftSpeechEndRef.current = Date.now();
          draftEndTurnRef.current = budgetTurnRef.current + (transcriptFreshRef.current ? 1 : 0);
          if (!transcriptFreshRef.current && !budgetTranscriptFinalRef.current && !uiPausedRef.current) prepareOrder(utteranceRef.current);
          // Un ruido o el eco de Niza puede abrir voz sin que llegue ninguna transcripción: no deja la orden vigente en suspenso para siempre.
          clearNoiseTimer();
          if (transcriptFreshRef.current) noiseTimerRef.current = window.setTimeout(() => { noiseTimerRef.current = null; inputTurns.noise(); applyTranscriptTurn(onNoise); }, WORDLESS_NOISE_MS);
        }
        else if (message.type === "session.input_transcript.delta" && typeof message.delta === "string") { const delta=message.delta; if(message.item_id)hearOrderAfterStop(delta,true);else hearOrderAfterStop(delta); if (/[\p{L}\p{N}]/u.test(delta)) clearNoiseTimer(); applyTranscriptTurn(state=>onDelta(state,delta)); const stamp=recoveryStamp();if(stamp)transcriptRecovery?.partial(stamp,inputEvent.begin===true); }
        else if (message.type === "session.input_transcript.done" || message.type === "session.input_transcript.completed") { const said = typeof message.transcript === "string" ? message.transcript : typeof message.text === "string" ? message.text : ""; const nativeDemo=!startsInChat&&!recovered&&!!demoOrder(said)&&browserDeveloperRef.current; let acceptDemo=false; if (isNewFinalTranscript({turn:budgetTurnRef.current,final:transcriptFreshRef.current?heldFinalRef.current:budgetTranscriptFinalRef.current,text:utteranceRef.current,fresh:transcriptFreshRef.current},said)){acceptDemo=nativeDemo;finalTranscriptSeqRef.current++;finalTranscriptItemRef.current=typeof message.item_id==="string"&&message.item_id?message.item_id:null;finalTranscriptOriginRef.current=finalTranscriptItemRef.current?speechItems.get(finalTranscriptItemRef.current)??null:null;} if (/[\p{L}\p{N}]/u.test(said)) clearNoiseTimer(); if(!recovered)orderAfterStopRef.current.complete(said,performance.now()); applyTranscriptTurn(state=>onDone(state,said)); if(nativeDemo){
            interruptedTask.observeOnly(budgetTurnRef.current);
            if(acceptDemo && ordenDemostracion(said,true) && pendingCallsRef.current>0)pauseUiControl("stop_voice");
            return;
          }
          if(budgetTranscriptFinalRef.current&&said.trim())recoveryRevoked=false; if (said.trim()) { const heardTurn = budgetTurnRef.current; recentUtterancesRef.current = [...recentUtterancesRef.current.filter(item => item.turn !== heardTurn), { turn: heardTurn, text: said.trim().slice(-300), at: Date.now() }].slice(-4); if (!startsInChat && resumeOfferedRef.current && classifyCallResumeAnswer(said) === "resume") sendResumeContext(); resumeOfferedRef.current = false; taskMeter.heard(); if (isBudgetDiscardRequest(said)) discardOrderTurnRef.current = budgetTurnRef.current; if(!recovered||!uiPausedRef.current||isStopUiOrder(said))prepareOrder(said); if (!chatOpenRef.current) { mobileDisplayRequestRef.current=explicitMobileDisplay(said); routeCommunication(said,true); setAppointmentWhatsApp(null); } if (!wasResumeQuestion || classifyCallResumeAnswer(said) === "resume") { resumeJournal.current.heard(said); if (agendaWriteIntent(said)) setTask({ kind: "agenda", at: Date.now() }); } if (mobileSession && pendingCallsRef.current === 0) setMobileProgress(mobileThinking()); } }
        // Un «no» también retira la oferta cuando el modelo no invoca la herramienta.
        if(message.type==="input_audio_buffer.speech_started")setManualReview(null);
        if(!startsInChat&&(message.type==="session.input_transcript.done"||message.type==="session.input_transcript.delta")){
          if(inputEvent.begin)setManualReview(null);
          if(inputEvent.begin){
            priorVoiceWords=Date.now()-priorVoiceAt<60000?currentVoiceWords:"";
            voiceCalls.clear();
            window.clearTimeout(replyTimer);
          }
          currentVoiceWords=utteranceRef.current.slice(-600);
          priorVoiceAt=Date.now();
          window.clearTimeout(routeTimer);
          if(routeDoubt(currentVoiceWords,priorVoiceWords)){
            routeTimer=window.setTimeout(()=>{
              if(channelRef.current!==channel||channel.readyState!=="open"||uiPausedRef.current)return;
              setNavigationMessage("¿Qué vía de administración corresponde?");
            },650);
          }
          // En un guardado en la ficha, el «no» lo recuerda `ReviewReply`: la propuesta espera, por si después dice «guárdala».
          const asked=voiceConfirmations.active(),waits=!!asked&&savesToRecord(asked.name);
          if(declinesClinicalWrite(aboutAction(asked?.name??"",utteranceRef.current))){
            if(!waits)voiceConfirmations.revoke();
            setManualReview(null);
            if(clinicalVoice)clearMobileClinicalOffers(waits?asked.id:undefined);
          }
        }
        if(!startsInChat){
          if(message.type==="session.output_transcript.delta"&&typeof message.delta==="string"&&nizaSaidRef.current)
            monitor.voice.reply(message,nizaSaidRef.current.slice(-600));
          if(message.type==="session.output_transcript.done"||message.type==="session.output_transcript.completed"){
            const spoken=message.transcript??message.text;
            const words=typeof spoken==="string"?spoken:nizaSaidRef.current;
            monitor.voice.reply(message,words);
            // WebRTC puede haber reproducido la frase. Aclara el estado en pantalla sin repetir la acción.
            const correction=dictationAnnouncements.current.correction(budgetTurnRef.current,words)??announcements.current.mailCorrection(budgetTurnRef.current,words);
            if(correction)setNavigationMessage(correction);
          }
        }
        if (message.type === "session.output_transcript.completed" || message.type === "session.output_transcript.done") {
          nizaVoiceAtRef.current = Date.now();
          if (message.type === "session.output_transcript.completed" && endsWithQuestion(message.transcript ?? message.text)) awaitingAnswerRef.current = true;
        }
        if (message.type === "session.output_transcript.done" && endsWithQuestion(typeof message.transcript === "string" ? message.transcript : message.text)) awaitingAnswerRef.current = true;
        // GPT-Live puede entregar lo que dice Niza solo por trozos, sin el cierre de la frase (registro del 21-dic-2026: un corte
        // «idle» sin ningún «frase Niza»): la pregunta pendiente se lee también de los trozos.
        if (message.type === "session.output_transcript.delta" && !chatOpenRef.current) {
          askedByVoiceRef.current = endsWithQuestion(nizaSaidRef.current);
          window.clearTimeout(replyTimer);
          const clarification=dictationAnnouncements.current.correction(budgetTurnRef.current,nizaSaidRef.current)??announcements.current.mailCorrection(budgetTurnRef.current,nizaSaidRef.current);
          if(clarification) setNavigationMessage(clarification);
          else if(unconfirmedRetry(nizaSaidRef.current,[...voiceCalls]))replyTimer=window.setTimeout(()=>{
            if(channelRef.current===channel&&channel.readyState==="open"&&unconfirmedRetry(nizaSaidRef.current,[...voiceCalls])&&!responseBusyRef.current&&!pendingCallsRef.current)
              setNavigationMessage("No se detectó la acción anunciada. Comprueba el resultado antes de repetirla.");
          },4200);
        }
        // Niza decidió delegar (buscar, llenar, emitir…): es trabajo aunque el modelo aún no haya creado la respuesta.
        if (message.type === "session.delegation.created") { delegatingRef.current = true; if (mobileSession && pendingCallsRef.current === 0) setMobileProgress(previous => previous?.phase === "working" ? previous : mobileThinking()); markWork(); }
        // Un error (por ejemplo, rechazar un response.create porque ya hay una respuesta en curso) NO termina las respuestas
        // que ya empezaron: esas terminan con su propio response.done/failed. Antes se borraban todas y el reloj contaba
        // silencio mientras Niza seguía trabajando (segundo reporte de Luis, 15-dic-2026). El tope de 3 min cubre lo colgado.
        let recoveredContinuation = false;
        if (message.type === "error") {
          // Los rechazos de ajustes de sesión no son el fin de una delegación independiente.
          const rejectedEvent = liveCommandId(message);
          if (!rejectedLiveSource(message) && (typeof rejectedEvent !== "string" || !/^speakdent_(?:reasoning|engine)_/.test(rejectedEvent))) delegatingRef.current = false;
          recoveredContinuation = continuation.reject(message, activeResponseIdsRef.current.size);
          awaitingToolReplyRef.current = continuation.waiting;
          responseBusyRef.current = activeResponseIdsRef.current.size > 0 || continuation.waiting;
          markWork();
        }
        // session.paused ya no debería llegar (la sesión se crea sin idle_timeout_s); si llega, no se cierra: decide el reloj de silencio.
        if (message.type === "session.started") {
          if (voiceStatusRef.current === "closing") return;
          liveStartedRef.current=true;
          if(recoveryContext&&recoveryContext.state!=="running"){
            monitor.audioObservation(intentMode(),"audio_capture_suspended","uncertain");
            const ctx=recoveryContext;
            void ctx.resume().then(()=>{
              if(channelRef.current===channel&&ctx.state==="running")monitor.audioObservation(intentMode(),"audio_capture_resumed","ok");
            }).catch(()=>undefined);
          }
          if (startupTimerRef.current !== null) window.clearTimeout(startupTimerRef.current);
          startupTimerRef.current = null;
          const timing = startupTimingRef.current?.mark("ready");
          if (timing) setStartupTiming(timing);
          voiceStatusRef.current = "connected";
          setVoiceStatus("connected");
          if(!startsInChat)monitor.intent.voiceSession(intentMode());
          if (!startsInChat) startSilenceClock(); // solo la conversación de voz tiene reloj de silencio
          // Habla primero para que se note que ya está activa (una sola vez por sesión).
          const greeting = greetingRef.current;
          greetingRef.current = "";
          if (!quiet && greeting && !chatOpenRef.current && !greetingSuperseded) {
            // Un receptor puede esperar el primer paquete para emitir playing.
            // Si play ya fue aceptado, no esperar indefinidamente a la propia voz.
            const startedAt=Date.now();
            const sendGreeting=()=>{
              if(channelRef.current!==channel||channel.readyState!=="open"||chatOpenRef.current||
                voiceStatusRef.current!=="connected"||!orchestratorRef.current.isCurrent(operationEpoch))return;
              if(greetOnPlayback){
                const player=audioRef.current;
                if(onGreetingPlayback.current!==sendGreeting||!player?.srcObject||
                  player.srcObject!==remoteStreamRef.current||player.paused||(player.readyState<2&&Date.now()-startedAt<350))return;
                onGreetingPlayback.current=null;
                if(greetingSuperseded||document.hidden||outputEvidence.current.haloAt)return;
              }
              try {
                channel.send(JSON.stringify({ type: "session.instructions.append", event_id: "speakdent_greeting", delegation_id: null, content: greeting }));
                if(greetOnPlayback)monitor.audioObservation(intentMode(),"audio_greeting_sent","ok");
                if(greetOnPlayback&&live12&&peer){
                  const receiver=peer;
                  watchPhoneGreeting({
                    now:()=>performance.now(),delay:(fn,ms)=>{window.setTimeout(fn,ms);},
                    active:()=>channelRef.current===channel&&peerRef.current===receiver&&channel.readyState==="open"&&
                      orchestratorRef.current.isCurrent(operationEpoch)&&voiceStatusRef.current==="connected"&&
                      !chatOpenRef.current&&!document.hidden&&!uiPausedRef.current&&!clinicalVoiceActive()&&!evolutionMicRef.current&&
                      !audioRef.current?.paused&&!!remoteStreamRef.current&&audioRef.current?.srcObject===remoteStreamRef.current,
                    interrupted:()=>professionalStarted||!!pendingCallsRef.current||
                      !!activeResponseIdsRef.current.size||!!voiceConfirmations.active(),
                    busy:()=>performance.now()-speechOpenAt<4000||performance.now()-localVoiceAt<1000,
                    meter:()=>voiceHaloRef.current?.running()??false,
                    generatedAt:()=>greetingTextAt,
                    signal:()=>outputEvidence.current.haloAt>0,
                    sample:async()=>{
                      const rows:Record<string,unknown>[]=[];
                      (await receiver.getStats()).forEach(row=>rows.push(row));
                      return {...audioRtpSample(rows),measures:audioMeasures(rows)};
                    },
                    retry:lost=>{
                      const player=audioRef.current;
                      syncVoiceOutput();
                      if(player?.paused)void player.play().catch(()=>undefined);
                      channel.send(JSON.stringify({type:"session.instructions.append",event_id:"speakdent_greeting_recovery",
                      delegation_id:null,content:lost?GREETING_RESTART:"Se recibió silencio. Si el profesional aún no ha hablado, di ahora únicamente el saludo inicial en voz alta. No uses herramientas ni repitas tareas."}));
                    },
                    ...(androidVoice?{reconnect:()=>{
                      const player=audioRef.current,remote=remoteStreamRef.current;
                      if(!player||!remote)return;
                      player.srcObject=null;player.srcObject=remote;
                      bindVoiceOutput(player,remote);syncVoiceOutput();
                      void player.play().catch(()=>undefined);
                      monitor.audioObservation(intentMode(),"audio_output_rebind","ok");
                    }}:{}),
                    report:(stage,code,sample)=>monitor.audioObservation(intentMode(),stage,code,undefined,sample?.measures),
                  });
                }
              }catch{
                if(greetOnPlayback)monitor.audioObservation(intentMode(),"audio_greeting_sent","failed");
              }
            };
            if(greetOnPlayback)onGreetingPlayback.current=sendGreeting;
            sendGreeting();
            if(onGreetingPlayback.current===sendGreeting){
              window.setTimeout(()=>{if(onGreetingPlayback.current===sendGreeting)sendGreeting();},360);
            }
          }
          sendQueuedChat();
        }
        if (message.type === "error") {
          const detail = message.error && typeof message.error === "object" ? message.error as Record<string, unknown> : {};
          const code = liveProviderErrorCode(detail.code);
          const param = liveProviderErrorField(detail.param);
          const source = rejectedLiveSource(message);
          if (code === "invalid_value" && !source && !liveStartedRef.current && lastActivityAtRef.current === null && !startsInChat) {
            startupRejectedRef.current = true;
          }
          console.warn("[niza-live-event]", { code, param, recoveredContinuation });
          if (!recoveredContinuation) {
            monitor.modelError();
            const safeDetail = [code || "unknown", source, param.replace(/\[\]/g, "")].filter(Boolean).join(" ");
            try { recordLiveFailure({ tool: "error_gpt_live", screen: describeScreen(screenRef.current), message: safeDetail, names: screenRef.current?.patient ? [screenRef.current.patient] : [], technical: true }); } catch { /* el diagnóstico nunca interrumpe la sesión */ }
            if (source !== "motor" && source !== "razonamiento" && source !== "saludo") completeChat(true);
            if (source === "contexto") setError("No se pudo recuperar todo el contexto anterior. Verifica la tarea antes de continuar.");
            else if (selectingTools && enginesRef.current?.updating && mobileSession && !startsInChat &&
                     !source && !detail.code && !detail.param && !detail.event_id && !detail.client_event_id &&
                     !message.client_event_id && taskRef.current?.kind !== "agenda") {
              // Sin identificador no se puede atribuir el aviso a una llamada ni darla por fallida.
              // Conservar el registro y cualquier otro error que tenga su propio motivo.
              loadingWarning = true;
              setError(previous => previous || loadingNotice);
            }
            else if (source !== "motor" && source !== "razonamiento" && source !== "saludo") setError("GPT-Live informó un error." + (code ? " (" + code + ")" : "") + (param ? " Campo: " + param + "." : "") + (taskRef.current?.kind === "agenda" ? " Revisa el resultado en la agenda antes de repetir la operación." : ""));
          }
        }
        if (message.type === "session.usage.updated" || message.type === "session.closed") {
          const normalized = normalizeLiveUsage(message.usage);
          if (normalized) {
            usageRef.current = normalized;
            setUsage(normalized);
            const sessionId = sessionIdRef.current;
            const signature = [normalized.seconds, normalized.active_seconds, normalized.paused_seconds].join(":");
            const isFinal = message.type === "session.closed";
            // Un 202 de /usage significa «gestionado por el servidor». Si el
            // guard está cerrando esta sesión, esperar su acuse explícito.
            if(personalCloseRequestedRef.current||finalizedRef.current)return;
            const reason = typeof message.reason === "string" ? message.reason : "";
            if (sessionId && (signature !== lastReportedRef.current || isFinal)) {
              lastReportedRef.current = signature;
              if (isFinal) finalizedRef.current = true;
              void persistUsage(sessionId, normalized, isFinal, false, reason)
                .then(() => { if (isFinal && sessionIdRef.current===sessionId) { releaseMedia(); setVoiceStatus("closed"); void refreshSummary(); } })
                .catch(() => {
                  if (isFinal && sessionIdRef.current===sessionId) {
                    releaseMedia();
                    setVoiceStatus("unconfirmed");
                    setError("La sesión cerró, pero no se pudo guardar su consumo. Revisa el gasto en OpenAI Platform.");
                  }
                });
            }
          }
        }
      };
      channel.addEventListener("message", event => {
        let parsed:unknown;
        try {parsed=JSON.parse(String(event.data));}catch{return;}
        if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed)){handleMessage(parsed as Record<string,unknown>);speechSignal.notify();}
      });
      if(recoveryContext&&transcriptRecovery){
        const stopCapture=attachTranscriptRecovery(recoveryContext,()=>({
          mic:streamRef.current,remote:remoteStreamRef.current,valid:recoveryValid(),quiet,
          outputOnly:!!review&&captureSessionValid()&&!!halfDuplexRef.current?.muted()&&!evolutionMicRef.current,
        }),transcriptRecovery,librarySession||review?{
          disconnect:only=>review?.disconnect(only),frame:(...args)=>review?.frame(...args),remote:(...args)=>review?.remote(...args)
        }:undefined);
        // Safari puede suspender Web Audio al perder el foco aunque WebRTC continúe.
        const ctx=recoveryContext;
        const resumeCapture=()=>{
          if(channelRef.current!==channel||document.hidden||channel.readyState!=="open"||
             ctx.state==="running"||ctx.state==="closed"||voiceStatusRef.current!=="connected")return;
          monitor.audioObservation(intentMode(),"audio_capture_suspended","uncertain");
          void ctx.resume().then(()=>{
            if(channelRef.current===channel&&ctx.state==="running")monitor.audioObservation(intentMode(),"audio_capture_resumed","ok");
          }).catch(()=>undefined);
        };
        document.addEventListener("visibilitychange",resumeCapture);
        window.addEventListener("focus",resumeCapture);
        const closeCapture=()=>{
          document.removeEventListener("visibilitychange",resumeCapture);
          window.removeEventListener("focus",resumeCapture);
          stopCapture();
        };
        recoveryClose.current=closeCapture;
        channel.addEventListener("close",closeCapture);
      }
      channel.addEventListener("open", () => {if(channelRef.current!==channel || voiceStatusRef.current==="closing")return;startupTrace?.mark("channel");if(liveStartedRef.current)sendQueuedChat();else if(voiceStatusRef.current!=="connected")setVoiceStatus("starting");});
      channel.addEventListener("close",()=>{if(channelRef.current!==channel || voiceStatusRef.current==="closing" || !chatOpenRef.current)return;releaseMedia();voiceStatusRef.current="unconfirmed";setVoiceStatus("unconfirmed");setError("Se cerró el canal de Niza. Tu texto no enviado se conserva; revisa las acciones ya enviadas antes de repetir.");});
      if (channel instanceof NizaTextChannel) { channel.start(); return; }
      if (!peer) throw new Error("No se pudo preparar el canal de voz.");
      const voicePeer = peer;
      voicePeer.addEventListener("connectionstatechange", () => {
        if(peerRef.current!==voicePeer)return;
        if (voicePeer.connectionState === "connected") startupTrace?.mark("connected");
        if(["disconnected","failed","closed"].includes(voicePeer.connectionState))rescue.endCall();
        if (isMobilePhoneBrowser() && document.visibilityState === "hidden" && ["disconnected","failed"].includes(voicePeer.connectionState)) markCallAudioInterrupted();
        // Conexión caída en el teléfono (p. ej. durante una llamada): si no vuelve sola, la conversación se corta y se reconecta al volver.
        if (isMobilePhoneBrowser() && voicePeer.connectionState === "disconnected") scheduleCallDropRef.current();
        if (voicePeer.connectionState === "failed" && !finalizedRef.current && !personalCloseRequestedRef.current) {
          monitor.stop("connection");
          const current = usageRef.current;
          const sessionId = sessionIdRef.current;
          if (current && sessionId) void persistUsage(sessionId, current, false, true, "connection_lost").catch(() => undefined);
          if (isMobilePhoneBrowser() && !chatOpenRef.current) { markCallAudioInterrupted(); callResumePendingRef.current = true; }
          releaseMedia();
          voiceStatusRef.current = "unconfirmed";
          setVoiceStatus("unconfirmed");
          setError("Se perdió la conexión. Puedes retomar la tarea.");
        }
      });

      if (prepared) {
        const error = await prepared.local;
        if (error) throw error;
      } else {
        const offer = await voicePeer.createOffer();
        await voicePeer.setLocalDescription(offer);
      }
      const iceReady = (async () => {
        if (voicePeer.iceGatheringState !== "complete") {
          await new Promise<void>(resolve => {
            function finish() {
              window.clearTimeout(timer);
              voicePeer.removeEventListener("icegatheringstatechange", checkGathering);
              resolve();
            }
            function checkGathering() {
              if (voicePeer.iceGatheringState === "complete") finish();
            }
            const timer = window.setTimeout(finish, 8000);
            voicePeer.addEventListener("icegatheringstatechange", checkGathering);
            checkGathering();
          });
        }
        startupTrace?.mark("ice");
      })();
      if (!micReady) throw new Error("No se pudo iniciar el micrófono.");
      await waitForLiveRequest(micReady, permission, Promise.all([iceReady, previousClose]));
      if (access && !access.allowed()) {
        // El permiso puede revocarse mientras ICE o el cierre anterior siguen pendientes.
        const mic = await micReady;
        if (!mic.ok) throw mic.cause;
      }
      access?.stop();
      if (!orchestratorRef.current.isCurrent(operationEpoch) || peerRef.current !== peer || channelRef.current !== channel) return;
      const localSdp = peer.localDescription?.sdp;
      if (!localSdp || !localSdp.startsWith("v=")) throw new Error("No se pudo preparar una oferta WebRTC válida.");
      const openSession = () => fetch("/api/live/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sdp: localSdp, ...(dcid === undefined ? {} : { dcid }), startupVersion: 1, ...(greetOnPlayback?{greetOnPlayback:true}:{}), enginePlatform:enginePlatform(), resumeCall: resumesMobileCall, offerResume, ...(quiet ? { quietVoice: true } : {}), mode: launcherRef.current || launcherUsedRef.current ? "manos" : nizaModeRef.current, trigger }),
      });
      if (document.hidden) throw new Error("Vuelve a SpeakDent para iniciar la voz.");
      startupTrace?.mark("request");
      let response = await openSession();
      // 409 en reserva de sesión: no se abrió una voz nueva. Solo reintentar ese conflicto explícito,
      // no errores ambiguos de red ni crédito agotado; el guard de servidor sigue siendo obligatorio.
      for (const delay of [1000, 2000, 4000]) {
        if (!resumesMobileCall || response.status !== 409 || !orchestratorRef.current.isCurrent(operationEpoch)) break;
        const failure: unknown = await response.clone().json().catch(() => null);
        if (!failure || typeof failure !== "object" || !("error" in failure) || failure.error !== "No se pudo reservar esta conexión de voz. Vuelve a intentarlo.") break;
        await new Promise(resolve => window.setTimeout(resolve, delay));
        if (!orchestratorRef.current.isCurrent(operationEpoch) || document.visibilityState !== "visible") break;
        response = await openSession();
      }
      startupTrace?.mark("server");
      const data = await response.json() as { serverTasks?:boolean; browserVisualRescue?:boolean; sidebandWatch?:boolean; model?: string; sessionId?: string; sdp?: string; error?: string; greeting?: string; startupSeeded?: boolean; interruptionGreeting?: string; credit?: LiveCredit; serverTiming?: LiveServerTiming; reasoning?: AdaptiveConfig | null; engines?: { tools: { name: string }[]; instructions?: Record<string, string> } | null };
      if(!orchestratorRef.current.isCurrent(operationEpoch)){
        if(data.sessionId)void requestLiveClose(data.sessionId, undefined).catch(()=>undefined);
        return;
      }
      if (data.credit) { personalCreditRef.current=data.credit.period==="saldo"; setCredit(data.credit); }
      if(response.status===401 || response.status===403)rescue.close();
      if (!response.ok || !data.sessionId || !data.sdp) throw new Error(data.error || "No se pudo iniciar GPT-Live.");
      live12=data.model===LIVE_VOICE_12;
      if(data.serverTasks)taskSession=data.sessionId;
      monitor.setCausalModel(data.model);
      if (!startsInChat) setServerTiming(data.serverTiming ?? null);
      // Desde aquí releaseMedia puede cerrar esta sesión incluso si la captura falla.
      sessionIdRef.current = data.sessionId;
      if((data.browserVisualRescue||taskSession)&&live12&&!quiet)try{
        const id=data.sessionId;
        pilotRef.current?.close();
        pilot=pilotRef.current=startSideband(id,()=>sessionIdRef.current===id&&channelRef.current===channel&&
          taskScopeRef.current===taskScope&&orchestratorRef.current.isCurrent(operationEpoch)&&
          !["closing","closed","error","unconfirmed"].includes(voiceStatusRef.current),
          (stage,flow)=>monitor.sideObservation(intentMode(),stage,flow),intentMode()==="hands",data.browserVisualRescue===true&&data.sidebandWatch===true,!!taskSession);
      }catch{/* El piloto nunca condiciona el arranque. */}
      if (data.credit) startCreditTimer(data.credit);
      await waitForLiveTrack(micReady);
      if (!orchestratorRef.current.isCurrent(operationEpoch) || peerRef.current !== peer || sessionIdRef.current !== data.sessionId) return;
      if (document.hidden) throw new Error("Vuelve a SpeakDent para iniciar la voz.");
      const adaptive = data.reasoning;
      // Atado al canal de esta sesión: un aviso tardío de una sesión anterior nunca llega a la siguiente.
      const boundChannel = channelRef.current;
      const sendEvent = (event: unknown) => { if (!boundChannel || channelRef.current !== boundChannel || boundChannel.readyState !== "open") return false; boundChannel.send(JSON.stringify(event)); return true; };
      reasoningRef.current = adaptive ? new AdaptiveReasoning(sendEvent, adaptive.baseline, adaptive.adaptive) : null;
      responseFloorRef.current = adaptive?.baseline ?? "medium";
      enginesRef.current = Array.isArray(data.engines?.tools) && data.engines.tools.length ? new EngineSwitch(sendEvent, data.engines.tools, undefined, data.engines.instructions) : null;
      if(mobileSession)enginesRef.current?.useMobileBudgetPatches();
        enginesRef.current?.observeLoads(reportEngineLoad);
      enginesRef.current?.useChannelLimit(() => voicePeer.sctp?.maxMessageSize);
      callResumeGreetingRef.current = typeof data.interruptionGreeting === "string" ? data.interruptionGreeting : callResumeGreetingRef.current;
      // Servidores anteriores pueden no sembrar el saludo. El respaldo siempre es breve.
      if (!data.startupSeeded) {
        greetingRef.current = resumesMobileCall
          ? guardedCallResumeInstruction(data.interruptionGreeting || "", "")
          : data.greeting || "";
      }
      if (resumesMobileCall) callResumePendingRef.current = false;
      if(isLiveVoiceModel(data.model)){captureModel=data.model;if(review)review.model=data.model;}
      if(browserDeveloperRef.current&&!recoveryContext)monitor.audioObservation(intentMode(),"audio_library_context","uncertain");
      await peer.setRemoteDescription({ type: "answer", sdp: data.sdp });
      if(!mobileSession && peerRef.current===peer && orchestratorRef.current.isCurrent(operationEpoch) && !finalizedRef.current){
        rescue.connect(peer,data.model,content=>{
          try{if(channelRef.current===channel && channel.readyState==="open" && liveStartedRef.current)
            channel.send(JSON.stringify({type:"session.thinking.append",event_id:crypto.randomUUID(),delegation_id:null,content}));}catch{/* El video nunca corta el audio. */}
        },browserDeveloperRef.current && data.browserVisualRescue===true);
        channel.addEventListener("close",()=>{if(channelRef.current===channel)rescue.endCall();});
      }
      startupTrace?.mark("remote");
      if (!liveStartedRef.current && orchestratorRef.current.isCurrent(operationEpoch)) {
        // El plazo empieza después de aplicar el SDP. Una conexión incompleta se cierra y libera su reserva.
        startupTimerRef.current = window.setTimeout(() => {
          startupTimerRef.current = null;
          if (!orchestratorRef.current.isCurrent(operationEpoch) || liveStartedRef.current) return;
          const timing = startupTimingRef.current?.mark("failed");
          if (timing) setStartupTiming(timing);
          releaseMedia();
          voiceStatusRef.current = "error";
          setVoiceStatus("error");
          setError(previous => previous || "GPT-Live no abrió el canal de voz. Vuelve a activar Niza.");
        }, 20000);
      }
    } catch (cause) {
      if(!orchestratorRef.current.isCurrent(operationEpoch))return;
      if (resumesMobileCall) {
        callResumePendingRef.current = true;
        setCallResumePending(false);
      }
      const timing = startupTimingRef.current?.mark("failed");
      if (timing) setStartupTiming(timing);
      releaseMedia();
      voiceStatusRef.current = "error";
      setVoiceStatus("error");
      const startError = cause instanceof Error ? cause.message : "No se pudo iniciar GPT-Live.";
      setError(resumesMobileCall ? startError + " Toca el botón de Niza para volver a intentar." : startError);
    } finally {
      access?.stop();
      if (accessRef.current === access) accessRef.current = null;
    }
  };

  const activeSeconds = usage?.active_seconds ?? usage?.seconds ?? 0;
  const standbySeconds = usage?.paused_seconds ?? 0;
  const liveEstimate = liveUsdFromMicros(estimateLiveCostMicros(activeSeconds, standbySeconds));
  const statusLabel: Record<VoiceStatus, string> = {
    idle: "Listo para probar",
    starting: "Conectando con GPT-Live…",
    connected: clinicalWaiting ? "Niza en espera · motor de voz de SpeakDent activo" : "GPT-Live está escuchando",
    closing: "Cerrando y confirmando el consumo…",
    closed: "Sesión cerrada y consumo registrado",
    unconfirmed: "Cierre sin confirmación final",
    error: "No se pudo iniciar la sesión",
  };

  startSessionRef.current = startSession;
  useEffect(() => {
    if (!isMobilePhoneBrowser()) return;
    let resumeTimer: number | null = null;
    let dropTimer: number | null = null;
    let audioWasInterrupted = false;
    const sessionActive = () => !!sessionIdRef.current || ["starting","connected"].includes(voiceStatusRef.current);
    // Llamada telefónica: si el audio sigue tomado pasado el mínimo que cuenta como llamada, la conversación se corta y suelta el
    // micrófono; al volver el audio, attemptResume la reconecta. Un aviso breve (que vuelve antes) no corta nada.
    const scheduleDrop = () => {
      if (chatOpenRef.current || dropTimer !== null || !sessionActive() || voiceStatusRef.current === "closing") return;
      markCallAudioInterrupted();
      dropTimer = window.setTimeout(() => {
        dropTimer = null;
        const audioSession = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession;
        const tracks = streamRef.current?.getAudioTracks() ?? [];
        if (sessionActive() && callStillInterrupted({ audioSessionState: audioSession?.state, tracks, peerState: peerRef.current?.connectionState })) dropSession();
      }, CALL_DROP_AFTER_MS);
    };
    scheduleCallDropRef.current = scheduleDrop;
    const inspectInterruptedState = () => {
      if (chatOpenRef.current || !sessionActive()) return;
      const audioSession = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession;
      const tracks = streamRef.current?.getAudioTracks() ?? [];
      if (audioSession?.state === "interrupted" || tracks.some(track => track.muted || track.readyState === "ended") || ["disconnected","failed"].includes(peerRef.current?.connectionState ?? "")) { markCallAudioInterrupted(); scheduleDrop(); }
    };
    const attemptResume = () => {
      const audioState = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession?.state;
      if (chatOpenRef.current || !callResumeReadyRef.current || document.visibilityState !== "visible" || audioState === "interrupted") return;
      const status = voiceStatusRef.current;
      if (status === "starting" || status === "closing") return;
      if (status === "connected" && workingNow()) return;
      const interrupted = takeCallInterruptionResume();
      if (!interrupted && !callResumePendingRef.current) { callResumeReadyRef.current = false; return; }
      callResumeReadyRef.current = false;
      setCallResumePending(true);
      // El contexto extenso se entrega solo después de que el profesional confirme retomar.
      const resumePrompt = guardedCallResumeInstruction(callResumeGreetingRef.current, "");
      resumeOfferedRef.current = true;
      resumeContextSentRef.current = false;
      const channel = channelRef.current;
      if (status === "connected" && channel?.readyState === "open") {
        lastActivityAtRef.current = Date.now();
        try { channel.send(JSON.stringify({ type: "session.instructions.append", event_id: "speakdent_call_resume", delegation_id: null, content: resumePrompt })); requestChatResponseRef.current?.(); }
        catch { setError("La conversación se interrumpió. Di «retomemos» para continuar."); }
        return;
      }
      if (["unconfirmed","closed","idle","error"].includes(status)) {
        callResumePendingRef.current = true;
        startSessionRef.current();
        return;
      }
      setCallResumePending(false);
    };
    callResumeCheckRef.current = attemptResume;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        const audioState = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession?.state;
        if (audioState !== "interrupted") {
          markCallAudioResumed();
          callResumeReadyRef.current = true;
          attemptResume();
        }
      }, 900);
    };
    const onHidden = () => {
      if (document.visibilityState !== "hidden" || !sessionActive()) return;
      markCallInterruptionHidden();
      inspectInterruptedState();
    };
    const onAudioSessionState = () => {
      const audioSession = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession;
      if (audioSession?.state === "interrupted") {
        audioWasInterrupted = true;
        if (sessionActive()) { markCallAudioInterrupted(); scheduleDrop(); }
      } else if (audioWasInterrupted && audioSession?.state === "active") {
        audioWasInterrupted = false;
        markCallAudioResumed();
        callResumeReadyRef.current = true;
        attemptResume();
      }
    };
    const onPageHide = () => { if (sessionActive()) { markCallInterruptionHidden(); inspectInterruptedState(); } };
    document.addEventListener("visibilitychange", onHidden);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    window.addEventListener("pagehide", onPageHide);
    const audioSession = (navigator as Navigator & { audioSession?: { state?: string; addEventListener?: (type: "statechange", listener: () => void) => void; removeEventListener?: (type: "statechange", listener: () => void) => void } }).audioSession;
    audioSession?.addEventListener?.("statechange", onAudioSessionState);
    if (document.visibilityState === "visible") onVisible();
    return () => {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      if (dropTimer !== null) window.clearTimeout(dropTimer);
      scheduleCallDropRef.current = () => undefined;
      callResumeCheckRef.current = () => undefined;
      document.removeEventListener("visibilitychange", onHidden);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("pagehide", onPageHide);
      audioSession?.removeEventListener?.("statechange", onAudioSessionState);
    };
  }, [dropSession]);
  const sessionOpen = voiceStatus === "starting" || voiceStatus === "connected" || voiceStatus === "closing";
  useEffect(() => {
    if (!sessionOpen && !chatOpen) { setUiWorking(false); handWatchRef.current.clearPending(); return; }
    const doubleEscape = new DoubleEscape();
    const working = () => pendingCallsRef.current > 0 || chatBusyRef.current;
    const onHuman = (event: Event) => {
      const key = (event as KeyboardEvent).key;
      if (event.type === "keydown" && key === "Escape") {
        if (event.isTrusted && doubleEscape.press(Date.now()) && working()) humanStopRef.current(HUMAN_STOP_NOTICE,"stop_escape");
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (humanTakesOver({ type: event.type, key, isTrusted: event.isTrusted, repeat: (event as KeyboardEvent).repeat }, working(), !!target?.closest('[data-testid^="gpt-live"], [data-testid^="niza-"]'))) humanStopRef.current(HUMAN_STOP_NOTICE,event.type==="pointerdown"?"stop_pointer":"stop_key");
    };
    const types = ["pointerdown", "keydown"] as const;
    for (const type of types) window.addEventListener(type, onHuman, { capture: true, passive: true });
    const timer = window.setInterval(() => setUiWorking(previous => { const next = working() && !uiPausedRef.current; return previous === next ? previous : next; }), 300);
    return () => { for (const type of types) window.removeEventListener(type, onHuman, true); window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionOpen, chatOpen]);
  // «Detener» va en su propia capa, por encima de cualquier ventana y de la pantalla del micrófono.
  useEffect(() => uiWorking ? showStopButton(() => humanStopRef.current(BUTTON_STOP_NOTICE,"stop_button")) : undefined, [uiWorking]);
  useEffect(()=>{if(!chatOpen&&!sessionOpen){attachmentIntake.current.reset();attachedImageRef.current=null;setAttachedImage(null);}},[chatOpen,sessionOpen]);

  // La pantalla del celular no se apaga sola mientras hay conversación: si se apagara, se cortaría la llamada (pedido de Luis, 10-dic-2026).
  // También mientras el teléfono espera «Niza, despierta» en manos libres: con la pantalla apagada el
  // navegador corta el micrófono y no la oiría.
  useKeepAwake(sessionOpen || (phoneWake && anyWakeArmed && handsFreeScreen && pageVisible));
  // El aviso del dictado permanece en pantalla.
  const fragmentNotice=voiceFragment&&voiceStatus==="connected"&&!chatOpen&&
    voiceFragment.scope===JSON.stringify([handoffScope.current,screenRef.current?.patientId??null,navigationRevision()])&&
    <details key={voiceFragment.turn} className="max-w-xs rounded-xl bg-white p-2 text-sm text-[#473a6d] shadow-sm">
      <summary className="cursor-pointer">Revisar dictado interrumpido</summary>
      <p className="mt-1">Fragmento sin confirmar</p>
      <p className="max-h-36 overflow-auto break-words whitespace-pre-wrap">{voiceFragment.text}</p>
    </details>;
  const reviewFallback=manualReview&&manualReview.scope===handoffScope.current&&voiceStatus==="connected"&&!chatOpen&&
    <div className="rounded-lg border border-[#d7cfe6] bg-white p-3 text-sm text-[#392e50]" data-testid="niza-confirmacion-manual">
      <p>Conservé el dictado. Faltó la confirmación completa. Puedes responder por voz o tocar el botón.</p>
      <p className="my-2 break-words">{manualReview.question}</p>
      <button type="button" className="min-h-11 rounded-lg bg-[#584579] px-4 py-2 font-semibold text-white" onClick={event=>{
        if(event.isTrusted)void manualReview.run();
      }}>Guardar esta evolución</button>
    </div>;
  const handoffStatus=handoffNotice&&<div role="status" aria-live="polite" data-testid="niza-dictation-handoff" className="rounded-lg border border-[#e2dfea] bg-white px-3 py-2 text-sm text-[#473a6d]"><p>{HANDOFF_TEXT[handoffNotice.phase]}</p>{handoffNotice.phase!=="processing"&&<button type="button" className="mt-1 underline" onClick={()=>setHandoffNotice(null)}>Cerrar aviso</button>}</div>;
  // Si el <audio> se reemplaza (otra pantalla del panel), se le vuelve a conectar la voz de Niza.
  useEffect(() => {
    const audio = audioRef.current, stream = remoteStreamRef.current;
    if (audio && stream && audio.srcObject !== stream) { audio.srcObject = stream; void audio.play().catch(() => undefined); }
    bindVoiceOutput(audio, stream);
  });
  // App instalada en el teléfono: al abrir desde el ícono (o con el atajo «Hablar con Niza») se ofrece un botón grande.
  // Un toque enciende el micrófono; el teléfono no permite hacerlo sin ese toque.
  const [launcher, setLauncher] = useState(false);
  // Modo de Niza: voz sola (app instalada, conduciendo) o con pantalla (PC o navegador). Se detecta solo y se puede cambiar a mano.
  const [nizaMode, setNizaMode] = useState<NizaMode>("pantalla");
  // Teléfono: una elección de pantalla vale únicamente en este documento/panel; nunca heredarla al abrir de nuevo.
  const phoneVisitModeRef = useRef<NizaMode | null>(null);
  const nizaModeRef = useRef<NizaMode>("pantalla");
  // Zoom de pantalla: botones + / − y rótulo; sigue también lo que Niza cambie por voz (lib/live-zoom.ts).
  const [zoomPercent, setZoomPercent] = useState(100);
  useEffect(() => {
    const sync = (event: Event) => setZoomPercent(typeof (event as CustomEvent).detail === "number" ? (event as CustomEvent<number>).detail : currentZoom());
    window.addEventListener(ZOOM_EVENT, sync);
    return () => window.removeEventListener(ZOOM_EVENT, sync);
  }, []);
  // Volumen propio de la voz de Niza: en Android, con el micrófono abierto, los botones del teléfono mueven el de llamada.
  const [voicePercent, setVoicePercent] = useState(voiceVolume);
  useEffect(() => {
    const sync = (event: Event) => setVoicePercent(typeof (event as CustomEvent).detail === "number" ? (event as CustomEvent<number>).detail : voiceVolume());
    window.addEventListener(VOICE_VOLUME_EVENT, sync);
    return () => window.removeEventListener(VOICE_VOLUME_EVENT, sync);
  }, []);
  // La casilla de botones físicos se eliminó (13-dic-2026): se borra lo que algún equipo hubiera guardado, para que no
  // quede el modo sin eco (media dúplex) activo sin forma de apagarlo. El volumen se ajusta con la barra de Niza.
  useEffect(() => {
    buttonVolumeRef.current = false;
    try { window.localStorage.removeItem(NIZA_BUTTON_VOLUME_KEY); } catch { /* sin almacenamiento */ }
  }, []);
  useEffect(() => { nizaModeRef.current = nizaMode; publishNizaMode(nizaMode); }, [nizaMode]);
  // El puntero y los marcos de Niza solo existen en el computador, con pantalla y conversando.
  useEffect(() => {
    setShowcase(sessionOpen && nizaMode === "pantalla" && !isMobilePhoneBrowser());
    return () => setShowcase(false);
  }, [sessionOpen, nizaMode]);
  // remember=false («Ir a SpeakDent»): solo esta visita; la próxima vez el teléfono vuelve a partir en manos libres.
  const chooseNizaMode = (next: NizaMode, remember = true) => {
    setNizaMode(next);
    nizaModeRef.current = next;
    try {
      if (isPhoneUserAgent(navigator.userAgent)) {
        phoneVisitModeRef.current = next;
        window.sessionStorage.removeItem(NIZA_VISIT_MODE_KEY);
      } else if (remember) { window.localStorage.setItem(NIZA_MODE_KEY, next); window.sessionStorage.removeItem(NIZA_VISIT_MODE_KEY); }
      else window.sessionStorage.setItem(NIZA_VISIT_MODE_KEY, next);
    } catch { /* sin almacenamiento */ }
    // Voz sola = con la pantalla del micrófono (así show_app y «vuelve al micrófono» funcionan); con pantalla = sin ella.
    if (next === "pantalla") { launcherUsedRef.current = false; setLauncher(false); }
    else if (floating) setLauncher(true);
  };
  const sessionOpenRef = useRef(false);
  useEffect(() => { launcherRef.current = launcher; if (launcher) launcherUsedRef.current = true; }, [launcher]);
  // La barra de minutos debe verse al abrir la pantalla del micrófono, antes de tocar hablar (antes solo llegaba al iniciar la sesión).
  useEffect(() => { if (floating && launcher && !sessionOpenRef.current) void refreshSummary(true); }, [floating, launcher, refreshSummary]);
  // Cada vez que vuelve la pantalla del micrófono (colgar, «Ir a SpeakDent» y volver, reabrir la app) se despejan las ventanas emergentes.
  useEffect(() => {
    if (!launcher) return;
    const id = window.setTimeout(() => { if (!handoffInProgress.current) void tidyPopups(); }, 350);
    return () => window.clearTimeout(id);
  }, [launcher]);
  // «Niza, despierta» en el teléfono solo escucha en esta pantalla del micrófono (manos libres).
  useEffect(() => { setHandsFreeScreen(floating && launcher && !draft); }, [floating, launcher, draft]);
  // Franja delgada mientras Niza muestra un resultado. Un aviso de Niza (p. ej. «no tiene correo») se ve en la franja unos segundos, para no perder fallos.
  const compactView = floating && sessionOpen && !launcher && launcherUsedRef.current && !draft && !error && !chatOpen && !appointmentWhatsApp;
  // Filtrar antes de pintar y retirar el aviso para que no reaparezca al volver a la misma pestaña.
  const currentNotice = currentNavigationNotice(navigationNotice, screen, orchestratorRef.current);
  const navigationMessage = typeof currentNotice === "string" ? currentNotice : currentNotice.message;
  useEffect(() => {
    if (currentNotice !== navigationNotice) setNavigationMessage(previous => previous === navigationNotice ? "" : previous);
  }, [currentNotice, navigationNotice]);
  useEffect(() => {
    if (!compactView || !navigationMessage) return;
    const timer = window.setTimeout(() => setNavigationMessage(previous => previous === navigationNotice ? "" : previous), 10_000);
    return () => window.clearTimeout(timer);
  }, [compactView, navigationMessage, navigationNotice]);
  useEffect(() => { sessionOpenRef.current = sessionOpen; }, [sessionOpen]);
  // Manos libres en el auto: si el teléfono se conecta o desconecta del auto (Bluetooth o cable), entra una llamada
  // o se vuelve de otra app, Niza recupera el micrófono y su voz sin cortar la conversación (pedido de Luis, 13-dic-2026).
  useEffect(() => {
    if (!sessionOpen || chatOpen) return;
    setCallAudioSession(true);
    showNizaInMediaSession(true);
    const devices = navigator.mediaDevices;
    const watch = watchAudioRoute({
      stream: () => streamRef.current,
      audio: () => audioRef.current,
      open: () => sessionOpenRef.current && voiceStatusRef.current !== "closing",
      visible: () => document.visibilityState === "visible",
      refreshMutedMic: isMobilePhoneBrowser(),
      onVisibility: listener => { document.addEventListener("visibilitychange", listener); return () => document.removeEventListener("visibilitychange", listener); },
      onDeviceChange: listener => { if (!devices?.addEventListener) return () => {}; devices.addEventListener("devicechange", listener); return () => devices.removeEventListener("devicechange", listener); },
      replaceMic: () => swapMicRef.current(),
      onRecovered: () => setError(""),
      onAudioInterrupted: () => {
        const audioSession = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession;
        if (isMobilePhoneBrowser() && ["starting","connected"].includes(voiceStatusRef.current) && (document.visibilityState === "hidden" || audioSession?.state === "interrupted")) markCallAudioInterrupted();
        if (isMobilePhoneBrowser()) scheduleCallDropRef.current();
      },
      onAudioResumed: () => {
        if (!isMobilePhoneBrowser()) return;
        const audioState = (navigator as Navigator & { audioSession?: { state?: string } }).audioSession?.state;
        if (audioState === "interrupted") return;
        markCallAudioResumed();
        callResumeReadyRef.current = true;
        callResumeCheckRef.current();
      },
      // Sin mensajes de micrófono: si no se pudo recuperar el predeterminado, la conversación se corta sola y queda lista para volver a abrirla.
      onFailed: what => { if (what === "mic") dropSession(); else if (!androidGuard.current) setError("El teléfono pausó la voz de Niza. Toca la pantalla para seguir escuchándola."); },
    });
    audioRouteRef.current = watch;
    return () => { audioRouteRef.current = null; watch.stop(); setCallAudioSession(false); showNizaInMediaSession(false); };
  }, [sessionOpen,chatOpen]);
  useEffect(() => {
    setAudioNotice(null);setAudioRouteReady(false);
    if (voiceStatus !== "connected" || !androidHandsFree(navigator.userAgent, floating, chatOpen)) return;
    const peer = peerRef.current;
    const guard = androidAudioGuard({
      active: () => !!peer && peer === peerRef.current && voiceStatusRef.current === "connected" &&
        !chatOpenRef.current && document.visibilityState === "visible" &&
        (navigator as Navigator & { audioSession?: { state?: string } }).audioSession?.state !== "interrupted",
      mic: () => micSenderRef.current?.track ?? null,
      audio: () => audioRef.current,
      replace: () => swapMicRef.current(),
      notify: setAudioNotice,ready:setAudioRouteReady,
      output:()=>({...outputEvidence.current,now:Date.now(),haloRunning:voiceHaloRef.current?.running()??false}),
      expectedOutput:()=>expectedVoiceAt.current>0&&Date.now()-expectedVoiceAt.current<4500,
      connection:()=>peer?.connectionState,
      sample:async()=>{
        if(!peer||peer!==peerRef.current||typeof peer.getStats!=="function")return {};
        const stats=await peer.getStats();
        const rows:Record<string,unknown>[]=[];
        stats.forEach(row=>rows.push(row));
        return audioRtpSample(rows);
      },
      report:(stage,code)=>monitorRef.current?.audioObservation(nizaModeRef.current==="manos"?"hands":"screen",stage,code),
      amplified:voiceOutputAmplified,
      restoreOutput:fault=>{
        if(peer!==peerRef.current||chatOpenRef.current)return;
        const audio=audioRef.current;
        if(!audio)return;
        let remote=remoteStreamRef.current;
        if(!remote||!remote.getAudioTracks().some(t=>t.readyState==="live")){
          const tracks=peer?.getReceivers?.().map(r=>r.track).filter(t=>t.kind==="audio"&&t.readyState==="live")??[];
          if(tracks.length){remote=new MediaStream(tracks);remoteStreamRef.current=remote;}
        }
        if(!remote)return;
        voiceHaloRef.current?.recover(remote,paintVoiceHalo);
        if(fault==="audio_halo_inactive"||fault==="audio_halo_unconfirmed")return;
        if(audio.srcObject!==remote||fault==="audio_output_clock"||fault==="audio_output_silent"){
          audio.srcObject=null;audio.srcObject=remote;
        }
        remote.getAudioTracks().forEach(track=>{track.enabled=!clinicalVoiceActive();});
        bindVoiceOutput(audio,remote);syncVoiceOutput();
        if(audio.volume===0)audio.volume=1;
        if(!voiceOutputAmplified())audio.muted=false;
      },
      stalled:notice=>{
        if(workingNow()||draftRef.current||saving.current||liveDictationBridge.isReviewOpen()||blockingDialog(document)||clinicalVoiceActive()||evolutionMicRef.current||document.hidden||chatOpenRef.current)return;
        if(voiceStatusRef.current!=="connected")return;
        finishSession();
        setError(notice==="mic"?"Se cerró la sesión porque el micrófono seguía interrumpido. Toca Hablar para volver a conectar.":notice==="connection"?"Se cerró la conexión interrumpida. Toca Hablar para volver a conectar.":"Se cerró la sesión porque la voz seguía interrumpida. Toca Hablar para volver a conectar.");
      },
    });
    androidGuard.current = guard;
    guard.check();
    const timer = window.setInterval(()=>{syncVoiceOutput();guard.check();onGreetingPlayback.current?.();}, 1000);
    return () => { window.clearInterval(timer); guard.stop(); androidGuard.current = null; };
  }, [voiceStatus, floating, chatOpen]);
  // El micrófono llega después de abrir la sesión y el <audio> cambia con la pantalla: se re-enganchan los vigilantes.
  useEffect(() => { audioRouteRef.current?.sync(); });
  // Tras mostrar un resultado, al terminar la conversación se vuelve sola a la pantalla del micrófono.
  // Al terminar la conversación con la pantalla del micrófono, no queda ninguna ventana de resultado encima (p. ej. «✓ Correo enviado»):
  // las ventanas de la app se abren sobre el micrófono y obligaban a tocar «Cerrar» (lib/live-cleanup.ts).
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const ended = wasOpenRef.current && !sessionOpen;
    wasOpenRef.current = sessionOpen;
    if (!sessionOpen && returnToMicRef.current && launcherUsedRef.current) { returnToMicRef.current = false; setLauncher(true); }
    if (ended && launcherUsedRef.current && !handoffInProgress.current && !handoffNotice) void tidyPopups();
  }, [sessionOpen]);
  // Resuelve el modo antes del primer repintado al terminar la carga diferida del panel.
  useLayoutEffect(() => {
    if (!floating) return;
    const installed = isInstalledDisplay(query => window.matchMedia(query).matches, (navigator as Navigator & { standalone?: boolean }).standalone, navigator.userAgent);
    const phone = isPhoneUserAgent(navigator.userAgent);
    const handsFreeHome = installed || phone;
    let stored: string | null = null, visit: string | null = null;
    try { stored = storedNizaMode(window.localStorage.getItem(NIZA_MODE_KEY), window.localStorage.getItem(LEGACY_NIZA_MODE_KEY)); } catch { /* sin almacenamiento */ }
    const freshLogin = cameFromLogin(document.referrer, window.location.origin);
    try {
      visit = phone ? phoneVisitModeRef.current : freshLogin ? null : window.sessionStorage.getItem(NIZA_VISIT_MODE_KEY);
      if (freshLogin || phone) window.sessionStorage.removeItem(NIZA_VISIT_MODE_KEY);
    } catch { /* sin sessionStorage */ }
    const search = window.location.search;
    const explicitLaunch = wantsNizaLaunch(search);
    const mode = explicitLaunch ? "manos" : startupNizaMode({ visit, stored, installed, phone });
    if (!sessionOpenRef.current) { setNizaMode(mode); nizaModeRef.current = mode; }
    if (phone && explicitLaunch) phoneVisitModeRef.current = "manos";
    let shown = false;
    // Safari y Chrome pueden restaurar sessionStorage incluso al reabrir desde el ícono.
    try { if (!phone) shown = sessionStorage.getItem(NIZA_LAUNCHER_KEY) === "1" && !freshLogin; } catch { /* sin sessionStorage: se ofrece igual */ }
    if (!sessionOpenRef.current && !draftRef.current && !handoffInProgress.current &&
        shouldShowNizaLauncher({ search, installed: handsFreeHome && mode === "manos", shownThisVisit: shown })) {
      setLauncher(true);
      if (!phone) try { sessionStorage.setItem(NIZA_LAUNCHER_KEY, "1"); } catch { /* nada */ }
    }
    if (wantsNizaLaunch(search)) window.history.replaceState(window.history.state, "", window.location.pathname + searchWithoutNizaLaunch(search) + window.location.hash);
    let hiddenAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      // Tras un rato fuera vale lo guardado (no el «Ir a SpeakDent» de esa visita): vuelve como si se abriera desde el ícono.
      let remembered: NizaMode | null = null;
      try { remembered = storedNizaMode(window.localStorage.getItem(NIZA_MODE_KEY), window.localStorage.getItem(LEGACY_NIZA_MODE_KEY)); } catch { /* sin almacenamiento */ }
      const homeMode = startupNizaMode({ visit: null, stored: remembered, installed, phone });
      const protectedWork = !!draftRef.current || saving.current || handoffInProgress.current || clinicalVoiceActive() || evolutionMicRef.current || liveDictationBridge.isReviewOpen() || liveDictationBridge.isSaving(screenRef.current?.patientId) || !!blockingDialog(document);
      if (hiddenAt && !handoffInProgress.current && shouldRelaunchNiza({ installed: handsFreeHome && homeMode === "manos", hiddenMs: Date.now() - hiddenAt, nizaOpen: sessionOpenRef.current || voiceStatusRef.current === "starting" || voiceStatusRef.current === "closing", phone, installedPhoneHome: installed && screenRef.current?.section === "Inicio", protectedWork })) {
        if (phone) phoneVisitModeRef.current = null;
        try { window.sessionStorage.removeItem(NIZA_VISIT_MODE_KEY); } catch { /* nada */ }
        setNizaMode("manos"); nizaModeRef.current = "manos";
        setLauncher(true);
      }
      hiddenAt = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [floating]);
  const creditUsed = credit ? credit.usedSeconds + (sessionOpen && !chatOpen ? Math.max(elapsed, usage?.seconds ?? 0) : 0) : 0;
  const creditView = credit ? credit.period === "saldo" ? liveCreditStatusSeconds(credit.totalSeconds ?? 0, creditUsed) : liveCreditStatus(credit.limitMinutes, creditUsed) : null;
  const periodText = credit?.period === "saldo" ? "saldo personal" : credit?.period === "dia" ? "hoy" : credit?.period === "conversacion" ? "esta conversación" : "este mes";
  const creditBar = credit && creditView && <div className="space-y-1.5" data-testid="gpt-live-credit">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
      <span className="font-semibold uppercase text-[#6b6a7c]">Minutos de Niza · {periodText}</span>
      <span className="font-medium text-[#2b2540]">{formatLiveMinutes(creditView.usedSeconds)} de {creditView.limitMinutes} min</span>
    </div>
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ece8f3]" role="progressbar" aria-label={"Minutos de Niza usados " + periodText} aria-valuemin={0} aria-valuemax={creditView.limitMinutes} aria-valuenow={Math.floor(creditView.usedSeconds / 60)} aria-valuetext={formatLiveMinutes(creditView.usedSeconds) + " de " + creditView.limitMinutes + " minutos"}>
      <div className={"h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none " + (creditView.level === "agotado" ? "bg-[#b42332]" : creditView.level === "atencion" ? "bg-amber-500" : "bg-[#3f8f6b]")} style={{ width: creditView.percent + "%" }} />
    </div>
    <p className={"text-xs " + (creditView.level === "agotado" || credit?.blocked ? "font-semibold text-[#b42332]" : "text-[#6b6a7c]" + (launcher ? " [@media(max-height:700px)]:hidden" : ""))}>
      {credit?.blocked ? "Niza está temporalmente bloqueada. Contacta al administrador." : creditView.level === "agotado" && credit?.period === "saldo" ? "Sin minutos disponibles. Solicita una nueva asignación." : creditView.level === "agotado" ? "Se usaron los " + creditView.limitMinutes + " minutos de " + periodText + ". Niza no se activará hasta que se renueven." : "Quedan " + formatLiveRemaining(creditView.remainingSeconds) + " de conversación"}
    </p>
  </div>;
  const waitingToResume = resumePromptVisible && voiceStatus==="connected" && !chatOpen;
  const mobileActivity = waitingToResume ? <div data-testid="niza-call-resume" className="w-full max-w-sm rounded-xl border border-[#e2dfea] bg-white p-3 text-center text-sm text-[#473a6d]">
    <p role="status">La conversación se interrumpió. Di «retomemos» para continuar o «no» para terminar.</p>
  </div> : phoneWake && sessionOpen && mobileProgress && <div role="status" aria-live="polite" data-testid="niza-mobile-progress" className="min-w-0 w-full max-w-sm rounded-xl border border-[#e2dfea] bg-white/95 px-3 py-2 text-left text-[#473a6d]">
    <div className="flex items-center gap-2"><span aria-hidden="true" className={"size-2 shrink-0 rounded-full " + (mobileProgress.phase === "working" || mobileProgress.phase === "thinking" ? "bg-[#594775] motion-safe:animate-pulse" : mobileProgress.phase === "error" ? "bg-[#b42332]" : "bg-[#777777]")}/><p className="break-words text-sm font-semibold">{mobileProgress.label}</p></div>
    <p className="mt-1 break-words text-xs">{mobileProgress.status}</p>
  </div>;
  const expandedChat = floating && launcher && !draft && chatOpen;
  // La caja crece con el texto (hasta 6 líneas) para poder revisar un mensaje hablado.
  const chatRows = Math.min(6, Math.max(expandedChat ? 1 : 2, chatText.split("\n").reduce((rows,line)=>rows+Math.max(1,Math.ceil(line.length/24)),0)));
  const whatsappHandoff = appointmentWhatsApp && <div className="shrink-0 space-y-1 rounded-xl border border-[#25a244]/50 bg-[#f1fbf4] p-3 text-left text-sm text-[#1d6b30]" data-testid="niza-appointment-whatsapp">
    <p className="font-semibold break-words">{appointmentWhatsApp.patientName} · {appointmentWhatsApp.day} · {appointmentWhatsApp.time}</p>
    <a className="block rounded-lg bg-[#1d6b30] px-3 py-2 text-center font-semibold text-white" href={appointmentWhatsApp.url} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
    <p className="text-xs">Mensaje preparado. Pulsa Enviar en WhatsApp; SpeakDent no lo ha enviado ni ha cambiado el estado de la cita.</p>
  </div>;
  const attachmentControl = (chatOpen||sessionOpen) && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white/90 px-2 py-1 text-xs text-[#473a6d]"
    onPaste={event=>{const file=event.clipboardData.files[0];if(file){event.preventDefault();attachImage(file);}}}>
    <label className="cursor-pointer rounded-md border border-[#d9d5e4] px-2 py-1 font-semibold">
      Adjuntar archivo
      <input type="file" className="sr-only" accept={NIZA_ATTACHMENT_ACCEPT}
        onChange={event=>{const file=event.target.files?.[0];if(file)attachImage(file);event.target.value="";}}/>
    </label>
    {attachedImage&&<><span className="break-all">{attachedImage.name}</span><button type="button" onClick={()=>attachImage(null)} className="underline">Quitar</button></>}
  </div>;
  const captureControl=captureStatus!=="off"&&<button type="button" onClick={()=>recording.current?.stop()} className="rounded-lg bg-amber-50 px-2 py-2 text-xs font-semibold text-amber-950">
    {captureStatus==="missing"?"No se guardó el último audio":libraryOn?"● Grabando tus órdenes":captureStatus==="saved"?"Audio de atasco guardado":"Diagnóstico de voz activo"} · {libraryOn?"Detener en esta sesión":"Detener captura"}
  </button>;
  const chatPanel = <div className={expandedChat ? "flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden text-left" : "w-full max-w-sm space-y-2 text-left"} data-testid="niza-chat">
    {captureControl}
    {diagnosticMessage&&<p role="status" data-testid="niza-registration" className="shrink-0 break-words rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">{diagnosticMessage}</p>}
    {!chatOpen && whatsappHandoff}
    {!chatOpen && attachmentControl}
    {!expandedChat && <button type="button" disabled={chatBusy || chatConnecting || voiceStatus==="starting" || voiceStatus==="closing" || (!chatOpen && voiceStatus==="connected")} onClick={()=>setChatMode(!chatOpen)} className="min-h-10 w-full rounded-xl border border-[#d9d5e4] bg-white px-3 py-2 text-sm font-semibold text-[#473a6d] disabled:opacity-50" aria-expanded={chatOpen}>{chatOpen ? "Cerrar chat escrito" : "Escribir a Niza"}</button>}
    {chatOpen && <div className={expandedChat ? "flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#e2dfea] bg-[#f1eae4]" : "space-y-2 rounded-xl border border-[#d9d5e4] bg-white p-3"}>

      <div className="shrink-0 space-y-1 border-b border-[#e2dfea] bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Conversaciones de Niza" value={archive.selected ?? ""} disabled={archive.loading || chatBusy || chatConnecting}
            onChange={async event=>{
              setConfirmDeleteChat(false);
              const id=event.target.value, current=archive.selectedId();
              if(!id||id===current)return;
              if(current)chatDrafts.current.set(current,chatText);
              if(textTransportRef.current)finishSession();
              await archive.select(id);
              setChatText(chatDrafts.current.get(archive.selectedId() ?? "") ?? ""); setError("");
            }} className="min-w-0 flex-1 rounded-lg border border-[#d9d5e4] bg-white px-2 py-1.5 text-sm text-[#473a6d]">
            {!archive.selected && <option value="">Conversaciones</option>}
            {archive.conversations.map(item=><option key={item.id} value={item.id}>{chatStamp(item.updated_at)+" · "+item.title}</option>)}
          </select>
          <button type="button" disabled={archive.loading || chatBusy || chatConnecting} onClick={async()=>{
            setConfirmDeleteChat(false);
            const current=archive.selectedId();if(current)chatDrafts.current.set(current,chatText);
            if(textTransportRef.current)finishSession();
            await archive.newConversation();setChatText(chatDrafts.current.get(archive.selectedId() ?? "") ?? "");setError("");
          }} className="rounded-lg border border-[#d9d5e4] px-2 py-1 text-sm font-semibold text-[#473a6d] disabled:opacity-50">Nuevo</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#594775]">
          {archive.more!==null && <button type="button" disabled={archive.loading} onClick={()=>void archive.loadMore()} className="underline">Más conversaciones</button>}
          {archive.selected && <>
            <a href={"/api/niza/chat/history?id="+encodeURIComponent(archive.selected)+"&export=1"} className="underline">Exportar</a>
            {confirmDeleteChat ? <>
              <span>¿Eliminar permanentemente?</span>
              <button type="button" disabled={archive.loading || chatBusy || chatConnecting} className="font-semibold text-[#b42332] underline" onClick={async()=>{
                if(textTransportRef.current)finishSession();
                const current=archive.selectedId();await archive.remove();
                if(current && current!==archive.selectedId())chatDrafts.current.delete(current);
                setChatText(chatDrafts.current.get(archive.selectedId() ?? "") ?? "");setError("");setConfirmDeleteChat(false);
              }}>Eliminar</button>
              <button type="button" className="underline" onClick={()=>setConfirmDeleteChat(false)}>Cancelar</button>
            </> : <button type="button" disabled={archive.loading || chatBusy || chatConnecting} className="underline" onClick={()=>setConfirmDeleteChat(true)}>Eliminar</button>}
          </>}
        </div>
        {archive.error && <p role="alert" className="text-xs text-[#b42332]">{archive.error} <button type="button" className="underline" onClick={()=>void archive.open()}>Reintentar</button></p>}
      </div>
      <div ref={chatHistoryElement} onScroll={event=>{const el=event.currentTarget;chatFollowLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}} role="log" aria-live="polite" className={expandedChat ? "min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-4" : "max-h-44 space-y-2 overflow-y-auto"} data-testid="niza-chat-history">
        {archive.loading && <p role="status" className="text-xs text-[#473a6d]">Cargando historial…</p>}
        {archive.older!==null && <button type="button" disabled={archive.loading || chatBusy} onClick={()=>void archive.loadOlder()} className="block mx-auto rounded-full bg-white px-3 py-1 text-xs text-[#473a6d]">Ver mensajes anteriores</button>}
        {expandedChat && !archive.loading && chatHistory.length===0 && <p className="mx-auto max-w-xs rounded-lg bg-white/80 px-3 py-2 text-center text-xs text-[#6b6a7c]">Escribe o háblale a Niza. Esta conversación, con tus audios, se guardará en tu historial privado.</p>}
        {chatHistory.map((item,index)=><div key={item.id ?? index} className={"flex "+(item.role==="user"?"justify-end":"justify-start")}><p className={"max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-base leading-relaxed shadow-sm "+(item.role==="user"?"rounded-br-sm bg-[#e4dcef] text-[#2b2540]":"rounded-bl-sm bg-white text-[#2b2540]")}><strong className="mb-0.5 block text-xs text-[#594775]">{item.role==="user"?"Tú":"Niza"}{item.at&&<time dateTime={item.at} className="ml-1.5 font-normal text-[#6b6a7c]">{chatStamp(item.at)}</time>}</strong>{item.audio&&<NizaChatNote note={item.audio}/>}{item.text}</p></div>)}
        {chatConnecting && (nextChat.current
          ? <button type="button" className="min-h-11 px-2 font-medium text-[#473a6d] underline" onClick={()=>{
            pauseUiControl("stop_chat");setUiStopNotice("Orden en espera cancelada. Conservé el texto.");
          }}>Cancelar la orden en espera</button>
          : <p role="status" className="text-xs text-[#473a6d]">Conectando y preparando tu mensaje…</p>)}
        {chatBusy && <p role="status" className="text-xs text-[#473a6d]">Niza está trabajando…</p>}
        {uiStopNotice && <p role="status" className="text-xs text-[#473a6d]">{uiStopNotice}</p>}
      </div>
      {whatsappHandoff}
      {attachmentControl}
      {expandedChat && error && <p role="alert" className="shrink-0 bg-white px-3 py-2 text-sm text-[#b42332]">{error}</p>}
      <form className={expandedChat ? "flex shrink-0 items-end gap-2 border-t border-[#e2dfea] bg-white p-2" : "flex items-end gap-2"} onSubmit={event=>{event.preventDefault();submitChat();}}>
        <NizaChatVoice draft={chatText} conversation={archive.selected} disabled={archive.loading || !archive.selected || chatConnecting || voiceStatus==="closing"} onText={receiveChatVoice} onActivity={()=>{lastActivityAtRef.current=Date.now();}}>
        <textarea rows={chatRows} maxLength={4000} disabled={chatConnecting} value={chatText} onChange={event=>{setChatText(event.target.value);lastActivityAtRef.current=Date.now();}} aria-label="Mensaje para Niza" onPaste={event=>{const file=event.clipboardData.files[0];if(file){event.preventDefault();attachImage(file);}}} enterKeyHint="send" onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();submitChat();}}} placeholder="Escribe tu consulta…" className={expandedChat ? "min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-[#d9d5e4] px-3 py-2.5 text-base" : "min-w-0 flex-1 resize-y rounded-lg border border-[#d9d5e4] p-2 text-base"} />
        <button type="submit" disabled={archive.loading || !archive.selected || (chatBusy && !isStopUiOrder(chatText) && !resumesWork(chatText) && !demoOrder(chatText)) || chatConnecting || voiceStatus==="closing" || !chatText.trim() || chatText.length>4000} data-testid="niza-chat-send" className="min-h-11 shrink-0 rounded-full bg-[#473a6d] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Enviar</button>
        </NizaChatVoice>
      </form>
      {!expandedChat && !sessionOpen && <p className="text-xs text-[#6b6a7c]">Pulsa Enviar para iniciar el chat, sin llamada de voz.</p>}
    </div>}
  </div>;
  // Pantalla del micrófono (app instalada): se queda ahí mientras Niza escucha, para consultar sin tocar la app (p. ej. manejando).
  // Solo «Ir a SpeakDent» (con la conversación terminada) entra a la aplicación.
  const canRescue=browserDeveloper&&!!taskScope&&wakeDevice==="desktop"&&!isMobilePhoneBrowser();
  const rescueControl=wakeDevice==="desktop"&&(canRescue||rescueState!=="off")&&
    <NizaRescueControl rescue={rescue} state={rescueState} developer={canRescue} floating={floating}
      message={backupState.message} until={backupState.until} finish={finishSession}/>;
  if (floating && launcher && !draft) {
    const exhausted = creditView?.level === "agotado";
    const listening = voiceStatus === "connected" && !chatOpen;
    const busyState = voiceStatus === "starting" || voiceStatus === "closing";
    return (
      <div className={expandedChat ? "fixed inset-x-0 top-0 z-50 flex h-dvh min-h-0 flex-col items-center gap-2 overflow-hidden bg-[#f8f2ed] px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-[max(8px,env(safe-area-inset-top))] print:hidden" : "fixed inset-x-0 top-0 z-50 flex h-dvh flex-col items-center gap-[clamp(4px,1dvh,12px)] overflow-hidden bg-[#f8f2ed] px-5 pb-[max(10px,env(safe-area-inset-bottom))] pt-[max(8px,env(safe-area-inset-top))] text-center print:hidden"} style={rescueState==="sharing"?{visibility:"hidden"}:expandedChat && chatViewport ? {height:chatViewport.height,top:chatViewport.top} : undefined} role="region" aria-labelledby="niza-launcher-title" data-testid="niza-launcher">
        {/* Todo cabe sin desplazarse en un celular (22-dic-2026, pedido de Luis): separaciones y micrófono se ajustan al alto. Si un aviso
            largo o un teléfono acostado no caben, se desplaza solo esta zona y «Ir a SpeakDent» sigue fijo abajo. */}
        <div className={expandedChat ? "contents" : "flex min-h-0 w-full flex-1 flex-col items-center justify-center-safe gap-[clamp(6px,1.4dvh,16px)] overflow-y-auto"} data-testid="niza-launcher-body">
        {expandedChat ? <header className="flex w-full max-w-3xl shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-1" data-testid="niza-chat-compact-header">
          <div className="min-w-0 flex-1">
            <h2 id="niza-launcher-title" className="text-lg font-semibold text-[#2b2540]">Niza</h2>
            <p className="text-xs text-[#5d5a6e]" role="status" data-testid="niza-launcher-status">Chat escrito · voz apagada</p>
          </div>
          <button type="button" disabled={chatBusy || chatConnecting || busyState} onClick={()=>{setChatMode(false);chooseNizaMode("pantalla", false);}} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#146b63] bg-[#146b63] px-3 text-sm font-semibold text-white hover:bg-[#10584f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#146b63] disabled:opacity-50" data-testid="niza-chat-open-speakdent">
            <LayoutGrid className="size-4" aria-hidden="true"/> Ir a SpeakDent
          </button>
          <button type="button" disabled={chatBusy || chatConnecting || busyState} onClick={()=>setChatMode(false)} className="flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-[#d6c5b3] bg-white px-3 text-sm font-semibold text-[#473a6d] disabled:opacity-50" aria-label="Cerrar chat escrito y volver al modo de voz" title="Volver al modo de voz (sin activar el micrófono)">
            <Mic className="size-4" aria-hidden="true"/> Hablar
          </button>
          <label className="flex min-h-8 w-full items-center gap-2 text-xs text-[#473a6d]">
            <Volume2 className="size-4 shrink-0" aria-hidden="true"/>
            <input type="range" min={50} max={300} step={5} value={voicePercent} onChange={event=>{void changeVoiceVolume("set",Number(event.currentTarget.value)).then(result=>{if(!result.done)setError(result.message);});}} aria-label="Volumen de la voz de Niza" title="Solo voz de Niza" className="min-w-0 flex-1 accent-[#473a6d]" data-testid="niza-chat-voice-volume"/>
            <span className="w-10 text-right tabular-nums">{voicePercent}%</span>
          </label>
        </header> : <>
        {wakeControl()}
        <div className="space-y-1">
          <h2 id="niza-launcher-title" className="text-2xl font-semibold leading-tight text-[#2b2540]">Hablar con Niza</h2>
          <p className="mx-auto max-w-xs text-base leading-snug text-[#5d5a6e] [@media(max-height:760px)]:max-w-sm [@media(max-height:760px)]:text-sm" role="status" aria-live="polite" data-testid="niza-launcher-status">{chatOpen ? "Chat escrito. La voz está desactivada." : waitingToResume ? "¿Retomamos la conversación?" : listening ? (phoneWake && mobileProgress && ["thinking","working"].includes(mobileProgress.phase) ? "Niza está trabajando en tu solicitud." : "Niza te escucha. Pregunta con calma.") : voiceStatus === "starting" ? "Conectando con Niza…" : voiceStatus === "closing" ? "Cerrando la conversación…" : <>Toca el botón y pregunta, por ejemplo: «¿qué tengo hoy?»<span className="[@media(max-height:600px)]:hidden"> o «¿confirmó la paciente de las diez?»</span>.</>}</p>
        </div>
        <NizaHandsFreeControls volume={<VoiceVolumeBar percent={voicePercent} onChange={(value, dragging) => { void changeVoiceVolume("set", value, { dragging }).then(result => { if (!result.done) setError(result.message); }); }} />}>
        <div className={"relative isolate flex aspect-square w-full max-w-[min(15rem,34dvh)] min-w-0 items-center justify-center justify-self-center " + (listening ? "" : "-my-6")} data-testid="niza-halo-stage">
          {listening && <canvas ref={haloElementRef} aria-hidden="true" data-testid="niza-voice-halo" width={240} height={240} className="pointer-events-none absolute inset-0 size-full" />}
        <button type="button" onPointerDown={event => {
          if (!event.isTrusted || !event.isPrimary || event.button !== 0 || listening || busyState || chatOpen ||
              exhausted || document.hidden || callResumePendingRef.current || !navigator.mediaDevices?.getUserMedia) return;
          localOffer.current ??= new LocalVoiceOffer();
          if(isMobilePhoneBrowser() || isPhoneUserAgent(navigator.userAgent))localOffer.current.prepare();
          else localOffer.current.prepare(()=>desktopTransport(browserDeveloperRef.current));
        }} onPointerCancel={() => localOffer.current?.cancel()}
          onClick={event => listening ? finishSession() : void startSession("button","voice",event.isTrusted)} disabled={chatOpen || busyState || (exhausted && !listening)} aria-label={listening ? "Terminar conversación con Niza" : "Hablar con Niza"} className={"relative z-10 flex aspect-square w-[73.333%] max-w-44 flex-col items-center justify-center gap-1 rounded-full border shadow-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#473a6d] disabled:opacity-60 " + (listening ? "border-[#8f2230] bg-[#b42332] text-white" : "border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] text-[#473a6d] hover:from-[#f6efe7] hover:to-[#e2d2c0]")} data-testid="niza-launcher-start">
          <Mic className="size-10 sm:size-16" aria-hidden="true" />
          <span className="text-lg font-semibold">{listening ? (audioNotice ? "Audio pausado" : typeof navigator!=="undefined" && /Android/i.test(navigator.userAgent) && !audioRouteReady ? "Comprobando audio" : chatOpen ? "Chat activo" : !waitingToResume && !haloSpeaking && phoneWake && mobileProgress && ["thinking","working"].includes(mobileProgress.phase) ? "Trabajando" : haloSpeaking ? "Hablando" : "Escuchando") : "Hablar"}</span>
          {listening && <span className="text-sm [@media(max-height:620px)]:text-xs">Toca para terminar</span>}
          <audio ref={audioRef} autoPlay playsInline onPlaying={()=>onGreetingPlayback.current?.()} className="sr-only" aria-label="Audio de GPT-Live" />
        </button>
        </div>
        </NizaHandsFreeControls>
        {mobileActivity}
        {listening && audioNotice && <button type="button" className="min-h-11 rounded-full bg-[#473a6d] px-4 text-sm font-semibold text-white"
          onClick={() => audioNotice==="connection"?finishSession():androidGuard.current?.retry()}>
          {audioNotice === "mic" ? "Reactivar micrófono" : audioNotice==="connection"?"Cerrar conexión interrumpida":"Reanudar voz de Niza"}
        </button>}
        </>}
        {rescueControl}
        {fragmentNotice}{reviewFallback}
        {chatPanel}
        {!expandedChat && <>
        {error && <div role="alert" className="max-w-xs text-sm text-[#b42332]"><p>{error}</p>{callResumeConfirmationPendingRef.current && <button type="button" className="mt-1 underline" onClick={() => { const audio = audioRef.current; if (audio) void audio.play().then(() => setError(""), () => setError("Toca el botón de Niza para retomar la conversación.")); }}>Reanudar audio</button>}</div>}
        
        {reportMissing && voiceStatus === "connected" && <p role="status" className="max-w-xs rounded-lg bg-white p-2 text-sm text-[#473a6d]">Aún no se oye el resultado. Revisa la pantalla antes de repetir la operación.</p>}
        {idleNotice && !sessionOpen && <p role="status" className="max-w-xs text-sm text-[#473a6d]" data-testid="gpt-live-idle-notice">{idleNotice}</p>}
        {handoffStatus}
        {!chatOpen && startupDetails}
        {!chatOpen && creditBar && <div className="w-full max-w-sm text-left">{creditBar}</div>}
        <p className={"max-w-sm text-xs text-[#6b6a7c]" + (anyWakeArmed ? "" : " [@media(max-height:700px)]:hidden")} data-testid="niza-launcher-screen-note">{phoneWake && claps.armed ? "Los aplausos funcionan con la app abierta y la pantalla encendida." : phoneWake && wake.armed ? "«Niza, despierta» funciona con la app abierta y la pantalla encendida. Al desbloquear el teléfono vuelve a escuchar sola." : "Niza escucha solo con la app abierta y la pantalla encendida."}</p>
        {phoneWake && !sessionOpen && <PhoneLockedGuide />}
        <div className="flex w-full max-w-sm flex-col items-center gap-1" data-testid="niza-launcher-datos"><IndicadoresTicker portada /><ClimaChip /></div>
        {(() => { const stamp = buildStamp(BUILD_TIME); return stamp && <p className="max-w-xs text-xs text-[#6b6a7c] [@media(max-height:600px)]:hidden" data-testid="niza-launcher-updated" title="Versión de la aplicación que está cargada en este teléfono (hora de Chile)">Actualizada el {stamp.day} a las {stamp.time}{startSeconds && ` · Abrió en ${startSeconds} s`}</p>; })()}
        </>}
        </div>
        {!expandedChat && !sessionOpen && <button type="button" onClick={() => chooseNizaMode("pantalla", false)} className="flex min-h-11 w-full max-w-sm shrink-0 items-center justify-center gap-2 rounded-xl border border-[#d3c6e8] bg-[#e6ddf4] px-4 py-2 text-base font-semibold text-[#473a6d] shadow-sm hover:bg-[#dbcfee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]" data-testid="niza-launcher-skip"><LayoutGrid className="size-4" aria-hidden="true"/> Ir a SpeakDent</button>}
      </div>
    );
  }
  // Mostrando un resultado (app instalada): una franja delgada abajo, sin tapar lo que se quiere ver (receta, evolución, agenda).
  if (compactView) {
    // En el teléfono el texto nunca comparte el ancho con los controles.
    if (phoneWake) {
      const notice = waitingToResume ? "Di «retomemos» para continuar o «no» para terminar."
        : navigationMessage || (captureStatus === "missing" ? "No se guardó el último audio" : "");
      const progress = mobileProgress && !notice ? mobileProgress : null;
      const capture = libraryOn ? "Grabando" : "Captura";
      return (
        <div className="fixed bottom-[max(8px,env(safe-area-inset-bottom))] left-[max(8px,env(safe-area-inset-left))] right-[calc(60px+env(safe-area-inset-right))] z-30 w-fit max-w-[calc(100vw-68px-env(safe-area-inset-left)-env(safe-area-inset-right))] rounded-2xl border border-[#e2dfea] bg-white/95 p-1 text-[#473a6d] shadow-lg print:hidden" data-testid="niza-compact">
          <div role="status" aria-live="polite" className="text-xs leading-4">
            {notice && <p className="line-clamp-2 break-words px-2 pb-1 text-[#8f2230]" data-testid="niza-compact-notice">{notice}</p>}
            {progress && <p className={progress.phase === "finished" && !progress.calendarWarning ? "sr-only" : "line-clamp-2 break-words px-2 pb-1"} data-testid="niza-compact-progress">{progress.status}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1 text-xs font-semibold" role="group" aria-label="Niza en manos libres">
            <button type="button" onClick={returnToMicByVoice} aria-label="Volver a Manos libres con Niza" data-testid="niza-compact-return"
              className="flex min-h-11 items-center gap-1 rounded-xl bg-[#f4effb] px-2">
              <Mic className="size-4" aria-hidden="true" /> Niza
            </button>
            {captureStatus !== "off" && <button type="button" onClick={() => recording.current?.stop()}
              aria-label={libraryOn ? "Grabando tus órdenes. Detener en esta sesión" : "Detener captura de diagnóstico de voz"}
              className="min-h-11 rounded-xl bg-amber-50 px-1.5 text-amber-950" data-testid="niza-compact-recording">
              <span className="block">● {capture}</span>Detener
            </button>}
            {attachedImage ? <button type="button" onClick={() => attachImage(null)} aria-label="Quitar archivo adjunto" title={attachedImage.name}
              className="flex size-11 items-center justify-center rounded-full bg-[#e6ddf4]"><X className="size-5" aria-hidden="true" /></button>
              : <label className="flex size-11 cursor-pointer items-center justify-center rounded-full focus-within:ring-2" title="Adjuntar archivo a Niza">
                <Paperclip className="size-5" aria-hidden="true" />
                <input type="file" aria-label="Adjuntar archivo a Niza" className="sr-only" accept={NIZA_ATTACHMENT_ACCEPT}
                  onChange={event=>{const file=event.target.files?.[0];if(file)attachImage(file);event.target.value="";}}/>
              </label>}
            <button type="button" onClick={finishSession} disabled={voiceStatus === "closing"} aria-label="Terminar conversación con Niza"
              className="flex size-11 items-center justify-center rounded-full bg-[#b42332] text-white disabled:opacity-60" data-testid="niza-compact-finish">
              <PhoneOff className="size-5" aria-hidden="true" />
            </button>
          </div>
          <audio ref={audioRef} autoPlay playsInline onPlaying={()=>onGreetingPlayback.current?.()} className="sr-only" aria-label="Audio de GPT-Live" />
        </div>
      );
    }
    return (
      <div className="fixed bottom-[calc(max(8px,env(safe-area-inset-bottom))+4px)] left-3 right-24 z-30 flex items-center gap-2 rounded-full border border-[#e2dfea] bg-white/95 py-1.5 pl-4 pr-1.5 shadow-lg backdrop-blur print:hidden" role="status" aria-live="polite" data-testid="niza-compact">
        {rescueControl&&<div className="absolute bottom-full right-0 mb-2 max-w-xs">{rescueControl}</div>}
        {wakeControl()}
        {captureControl}
        <span className="size-2.5 shrink-0 rounded-full bg-[#3f8f6b] motion-safe:animate-pulse" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-xs leading-4 text-[#473a6d]">{waitingToResume ? <p>Di «retomemos» para continuar o «no» para terminar.</p> : <p><span className="font-semibold">Niza escucha.</span> Di «vuelve al micrófono».</p>}{navigationMessage && <p className="mt-0.5 line-clamp-2 font-medium text-[#8f2230]" data-testid="niza-compact-notice">{navigationMessage}</p>}</div>
        <label className="cursor-pointer shrink-0 rounded-full border border-[#d9d5e4] px-2 py-2 text-xs font-semibold text-[#473a6d]" title={attachedImage?.name || "Adjuntar archivo a Niza"}>
          {attachedImage ? "Adjunto" : "Adjuntar"}
          <input type="file" className="sr-only" accept={NIZA_ATTACHMENT_ACCEPT} onChange={event=>{const file=event.target.files?.[0];if(file)attachImage(file);event.target.value="";}}/>
        </label>
        {attachedImage&&<button type="button" onClick={()=>attachImage(null)} aria-label="Quitar archivo adjunto" className="shrink-0 text-xs text-[#473a6d]">×</button>}
        <button type="button" onClick={finishSession} disabled={voiceStatus === "closing"} className="min-h-11 shrink-0 rounded-full bg-[#b42332] px-4 text-sm font-semibold text-white disabled:opacity-60" data-testid="niza-compact-finish">Terminar</button>
        <audio ref={audioRef} autoPlay playsInline onPlaying={()=>onGreetingPlayback.current?.()} className="sr-only" aria-label="Audio de GPT-Live" />
      </div>
    );
  }
  if (floating && !sessionOpen && !draft && !error && !chatOpen) {
    const idleControls = <>
        {rescueControl}
        {fragmentNotice}{reviewFallback}{handoffStatus}
        {DESKTOP_QUIET_VOICE_AVAILABLE && wakeDevice === "desktop" && taskScope && nizaMode === "pantalla" &&
          <NizaDesktopTask start={() => { quietRequested.current = true; void startSession(); }} />}
        {idleNotice && <p role="status" className="rounded-xl border border-[#e2dfea] bg-white px-3 py-2 text-sm text-[#473a6d] shadow-md" data-testid="gpt-live-idle-notice">{idleNotice}</p>}
        <div className="niza-scale flex flex-col items-center rounded-full border border-[#e2dfea] bg-white/95 p-px shadow-sm sm:flex-row" role="group" aria-label="Tamaño de la pantalla y de la imagen abierta" data-testid="niza-zoom">
          <button type="button" onClick={() => { changeZoom("in"); void zoomScreenWithImage("in"); }} aria-label="Agrandar la pantalla y la imagen abierta" title="Agrandar la pantalla y la imagen abierta" className="flex size-7 items-center justify-center rounded-full text-sm font-semibold text-[#473a6d] hover:bg-[#f3eef9] disabled:opacity-40" data-testid="niza-zoom-in">+</button>
          <button type="button" onClick={() => { changeZoom("reset"); void zoomScreenWithImage("reset"); }} aria-label={"Tamaño normal. Ahora " + zoomPercent + " por ciento"} title="Volver al tamaño normal" className="min-w-7 rounded-full px-0.5 text-[10px] font-medium leading-4 text-[#473a6d] hover:bg-[#f3eef9]" data-testid="niza-zoom-reset">{zoomPercent}%</button>
          <button type="button" onClick={() => { changeZoom("out"); void zoomScreenWithImage("out"); }} aria-label="Achicar la pantalla y la imagen abierta" title="Achicar la pantalla y la imagen abierta" className="flex size-7 items-center justify-center rounded-full text-sm font-semibold text-[#473a6d] hover:bg-[#f3eef9] disabled:opacity-40" data-testid="niza-zoom-out">−</button>
        </div>
        {/* En el teléfono, el micrófono y «Niza manos libres» llevaban a lo mismo (Luis, 23-dic-2026): queda un solo botón, que siempre abre la pantalla del micrófono. */}
        {phoneWake ? <button type="button" onClick={() => chooseNizaMode("manos")} title="Conversar con Niza por voz" className="niza-hands-free flex min-h-11 items-center gap-1.5 rounded-full border border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] px-3.5 text-sm font-semibold text-[#473a6d] shadow-lg hover:from-[#f6efe7] hover:to-[#e2d2c0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]" data-testid="niza-phone-hands-free">
          <Mic className="size-5" aria-hidden="true" /> Niza manos libres
        </button> : <>
          <button type="button" onClick={() => chooseNizaMode(nizaMode === "pantalla" ? "manos" : "pantalla")} aria-pressed={nizaMode === "manos"} data-testid="niza-mode-toggle" title={nizaMode === "pantalla" ? "Activar Niza manos libres: conversa sin abrir pantallas automáticamente." : "Niza manos libres está activa: conversa sin abrir pantallas automáticamente. Toca para volver al modo con pantalla."} className="min-h-8 rounded-full border border-[#e2dfea] bg-white/95 px-2.5 text-[11px] font-medium text-[#473a6d] shadow-sm hover:bg-white">Niza manos libres</button>
          <button type="button" onClick={event => void startSession("button","voice",event.isTrusted)} aria-label="Iniciar Niza, asistente de voz" title="Conversa con Niza e interactúa con SpeakDent mediante la voz." className="flex size-10 items-center justify-center rounded-full border border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] text-[#473a6d] shadow-lg hover:from-[#f6efe7] hover:to-[#e2d2c0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d] sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold" data-testid="gpt-live-floating-start">
            <Mic className="size-5 sm:size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Niza · asistente de voz</span>
          </button>
        </>}
        <button type="button" onClick={()=>{chooseNizaMode("manos");setChatMode(true);}} className="niza-write min-h-8 rounded-full border border-[#e2dfea] bg-white/95 px-2.5 text-[11px] font-medium text-[#473a6d] shadow-sm">Escribir a Niza</button>
        {wakeControl(!desktopDock)}
    </>;
    const idleAudio = <audio ref={audioRef} autoPlay playsInline onPlaying={()=>onGreetingPlayback.current?.()} className="sr-only" aria-label="Audio de GPT-Live" />;
    // En el PC de SpeakDent queda un único acceso compacto sobre Ayuda.
    // El menú se abre hacia arriba y no modifica los detectores de voz.
    if (wakeDevice !== "phone" && desktopDock !== undefined) {
      return <>{idleAudio}{desktopDock && createPortal(
        <NizaDesktopDock armed={anyWakeArmed} rescueReady={backupState.until > Date.now()}
          notice={!!(idleNotice || handoffNotice)} forceOpen={rescueState === "asking" || rescueState === "sharing"}>
          {idleControls}
        </NizaDesktopDock>, desktopDock)}</>;
    }
    return (
      <div className={phoneWake ? "niza-phone-tools fixed z-30 print:hidden" :
        "fixed bottom-[calc(max(16px,env(safe-area-inset-bottom))+44px)] right-4 z-30 flex max-w-[min(calc(100vw-2rem),260px)] flex-col items-end gap-1 print:hidden"}>
        {idleAudio}{idleControls}
      </div>
    );
  }

  return (
    <section style={floating && rescueState==="sharing"?{visibility:"hidden"}:undefined} className={floating ? "fixed bottom-[calc(max(8px,env(safe-area-inset-bottom))+52px)] right-3 z-30 max-h-[min(46dvh,420px)] w-[min(calc(100vw-5.5rem),300px)] space-y-2.5 overflow-y-auto rounded-xl border border-[#e2dfea] bg-white p-3 shadow-xl print:hidden sm:bottom-[calc(max(16px,env(safe-area-inset-bottom))+60px)] sm:right-4 sm:max-h-[70vh] sm:w-[min(calc(100vw-2rem),380px)] sm:space-y-3 sm:p-4" : "space-y-4 rounded-xl border border-[#e2dfea] bg-white p-5"} aria-labelledby="gpt-live-title" data-testid={floating ? "gpt-live-floating" : "gpt-live-panel"}>
      {wakeControl()}
      {rescueControl}
      {floating ? <><h2 id="gpt-live-title" className="text-sm font-semibold text-[#2b2540]">{chatOpen ? "Chat escrito con Niza" : quietQuestions.current ? "Niza · solo preguntas" : "Asistente de voz"}</h2>{sessionOpen && !chatOpen && !launcher && launcherUsedRef.current && <p role="status" className="rounded-lg bg-[#f3eae0] px-3 py-2 text-sm font-medium text-[#473a6d]" data-testid="niza-return-hint">{VIEW_RETURN_HINT}</p>}{!chatOpen && creditBar}</> : <><div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="gpt-live-title" className="text-lg font-semibold text-[#2b2540]">Niza · mi consumo</h2>
          <p className="mt-1 text-sm text-[#6b6a7c]">Consulta fichas, historial clínico y agenda por voz. Sin ventanas: Niza te dice qué hará y espera tu «sí» hablado.</p>
        </div>
        <button type="button" onClick={() => void refreshSummary()} disabled={loadingSummary} className="rounded-lg border border-[#d9d5e4] px-3 py-2 text-sm font-medium text-[#473a6d] disabled:opacity-50">
          {loadingSummary ? "Actualizando…" : "Actualizar consumo"}
        </button>
      </div>

      <div className="grid gap-3">
        <div className="rounded-lg bg-[#f7f6fa] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6a7c]">Estimación de SpeakDent · {summary?.month ?? "mes en curso"}</p>
          <p className="mt-1 text-2xl font-semibold text-[#2b2540]">{money(summary?.appEstimate.amountUsd ?? 0)}</p>
          <p className="mt-1 text-xs text-[#6b6a7c]">{summary?.appEstimate.sessions ?? 0} sesiones · {duration(summary?.appEstimate.seconds ?? 0)} facturables</p>
        </div>

      </div>

      <div className="space-y-2 rounded-lg border border-[#e2dfea] p-4">
        {creditBar}
        <p className="text-xs text-[#6b6a7c]">Al agotarse los minutos, Niza se corta sola y no se activa hasta que se renueven; avisa a los 5 minutos y a 1 minuto del corte.</p>
      </div>

      <Suspense fallback={<p role="status" className="text-sm text-[#6b6a7c]">Cargando historial de audio…</p>}>
        <NizaVoiceIncidents key={taskScope} active={captureStatus!=="off"} />
      </Suspense>
      <Suspense fallback={<p role="status" className="text-sm text-[#6b6a7c]">Cargando diagnóstico de Niza…</p>}>
        <NizaDiagnostics />
      </Suspense>
      </>}

      {!chatOpen && <div className="flex flex-wrap items-center gap-3">
        {voiceStatus === "connected" || voiceStatus === "closing"
          ? <button type="button" onClick={finishSession} disabled={voiceStatus === "closing"} className="rounded-lg bg-[#b42332] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">Finalizar conversación</button>
          : <button type="button" onClick={event => void startSession("button","voice",event.isTrusted)} disabled={voiceStatus === "starting"} className="rounded-lg bg-[#473a6d] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">Iniciar asistente de voz</button>}
        <span className="text-sm text-[#4f4e62]" role="status" aria-live="polite">{statusLabel[voiceStatus]}</span>
        
        {usage && <span className="text-sm font-medium text-[#473a6d]">{duration(usage.seconds)} · voz estimada {money(liveEstimate)}</span>}
      </div>}

      {draft && <fieldset disabled={busy} className="space-y-3 rounded-xl border p-4">
        <legend>Revisar evolución</legend>
        <p>{String(draft.args.fullName || "Paciente")} · Ficha {String(draft.args.patientId ?? "")}</p>
        <label className="block">Fecha de atención<input type="date" disabled={busy} className="block border" value={draft.date} onChange={e=>replaceDraft({...draft,date:e.target.value})}/></label>
        <label className="block">Título<input disabled={busy} className="block w-full border" maxLength={180} value={draft.title} onChange={e=>replaceDraft({...draft,title:e.target.value})}/></label>
        <label className="block">Evolución<textarea disabled={busy} className="block w-full rounded border p-2" rows={8} maxLength={30000} value={draft.body} onChange={e=>replaceDraft({...draft,body:e.target.value})}/></label>
        <button type="button" className="mr-3" onClick={()=>{if (!window.speechSynthesis) {setReviewMessage("La lectura en voz alta no está disponible en este navegador.");return;} window.speechSynthesis.cancel(); const reading = new SpeechSynthesisUtterance(draft.body); reading.lang="es-CL"; window.speechSynthesis.speak(reading);}}>Releer en voz alta</button>
        <button type="button" disabled={busy || !draft.body.trim() || !draft.date} onClick={()=>void acceptDraft()} className="rounded bg-[#473a6d] px-4 py-2 text-white">{busy ? "Guardando…" : "Aceptar y guardar evolución"}</button>
        <button type="button" className="ml-3" disabled={busy} onClick={()=>{replaceDraft(null);setReviewMessage("Borrador descartado.");}}>Descartar</button>
      </fieldset>}
      {reportMissing && voiceStatus === "connected" && !floating && <p role="status" className="max-w-xs rounded-lg bg-white p-2 text-sm text-[#473a6d]">Aún no se oye el resultado. Revisa la pantalla antes de repetir la operación.</p>}
        {idleNotice && !sessionOpen && !floating && <p role="status" className="text-sm text-[#473a6d]" data-testid="gpt-live-idle-notice">{idleNotice}</p>}
      {creditNotice && sessionOpen && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="gpt-live-credit-notice">{creditNotice}</p>}
      {navigationMessage && <p className="text-sm text-[#473a6d]" data-testid="gpt-live-navigation">{navigationMessage}</p>}
      {uiStopNotice && !chatOpen && <p role="status" className="text-xs text-[#473a6d]" data-testid="niza-stop-notice">{uiStopNotice}</p>}
      {chatPanel}
      {mobileActivity}
      {nizaMode === "pantalla" && (visibleActivity || sessionOpen && steps.length > 0) && <div role="status" aria-live="polite" data-testid="niza-screen-activity" className="rounded-lg border border-[#d9d5e4] bg-[#f7f6fa] px-3 py-2 text-sm text-[#473a6d]">
        <p className="text-xs font-semibold">{visibleActivity?.phase === "working" || steps.at(-1)?.state === "working" ? "Niza está trabajando" : "Lo que hizo Niza"}</p>
        {sessionOpen && steps.length > 0
          ? <ol className="mt-1 space-y-1" data-testid="niza-steps">{steps.map(step => <li key={step.id} data-state={step.state} className={"flex items-start gap-2 " + (step.state === "working" ? "font-semibold" : "")}>
              <span aria-hidden="true" className={"mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white " + (step.state === "working" ? "bg-[#594775] motion-safe:animate-pulse" : step.state === "done" ? "bg-[#146b63]" : step.state === "ask" ? "bg-[#9a5b00]" : "bg-[#b42332]")}>{step.state === "working" ? "…" : step.state === "done" ? "✓" : step.state === "ask" ? "?" : "!"}</span>
              <span className="min-w-0 break-words">{step.label}{step.detail && <span className="text-[#6b6a7c]"> · {step.detail}</span>}{step.state === "ask" && <span className="text-[#9a5b00]"> · espera tu respuesta</span>}{step.state === "failed" && <span className="text-[#8f2230]"> · no se completó</span>}</span>
            </li>)}</ol>
          : visibleActivity && <p>{visibleActivity.label}</p>}
        {visibleActivity && <>
        {visibleActivity.notice && <p className="mt-1 text-xs text-[#8f2230]">{visibleActivity.notice}</p>}
        {visibleActivity.lines && <div className="mt-2 space-y-1">
          {visibleActivity.lines.length ? <ul className="list-disc pl-4">{visibleActivity.lines.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p>Sin coincidencias.</p>}
          <button type="button" className="text-xs underline" onClick={() => setVisibleActivity(null)}>Cerrar resultados</button>
        </div>}
        </>}
      </div>}
      {fragmentNotice}{reviewFallback}{handoffStatus}
      {reviewMessage && <p role="status">{reviewMessage}</p>}
      {!chatOpen && startupDetails}
      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>{error}</p>{callResumeConfirmationPendingRef.current && <button type="button" className="mt-1 underline" onClick={() => { const audio = audioRef.current; if (audio) void audio.play().then(() => setError(""), () => setError("Toca el botón de Niza para retomar la conversación.")); }}>Reanudar audio</button>}</div>}
      <audio ref={audioRef} autoPlay playsInline onPlaying={()=>onGreetingPlayback.current?.()} className="sr-only" aria-label="Audio de GPT-Live" />
    </section>
  );
}

// Con el teléfono bloqueado ninguna página puede escuchar: se abre Niza con el asistente del teléfono.
function PhoneLockedGuide() {
  // Solo se monta en el cliente (tras detectar el teléfono): se puede leer el navegador al iniciar.
  const [kind] = useState(() => phoneKind(navigator.userAgent));
  const [url] = useState(() => nizaShortcutUrl(window.location.origin));
  return (
    <details className="relative w-full max-w-sm shrink-0 rounded-lg bg-white/70 px-3 py-2 text-left text-xs text-[#473a6d]" data-testid="niza-locked-guide">
      <summary className="cursor-pointer font-medium">¿Teléfono bloqueado o en el bolsillo?</summary>
      {/* Se abre hacia arriba, sobre la pantalla, para no empujar el contenido ni obligar a desplazarse. */}
      <div className="absolute inset-x-0 bottom-full z-30 mb-1 space-y-2 rounded-lg border border-[#ded8e6] bg-white p-3 shadow-lg">
        {kind !== "android" && <div>
          <p className="font-semibold">iPhone · «Oye Siri, Niza»</p>
          <ol className="ml-4 list-decimal space-y-0.5">
            <li>Abre la app Atajos y toca «+».</li>
            <li>Agrega la acción «Abrir URL» con <span className="break-all font-mono">{url}</span></li>
            <li>Nombra el atajo «Niza».</li>
          </ol>
          <p className="mt-1">Di «Oye Siri, Niza»: desbloquea con la cara y se abre Niza en Safari (inicia sesión ahí una vez).</p>
        </div>}
        {kind !== "iphone" && <div>
          <p className="font-semibold">Android · «Hey Google, abre SpeakDent»</p>
          <p>Con la app instalada en el teléfono, el asistente la abre y aparece esta pantalla escuchando «Niza, despierta».</p>
        </div>}
        <p>Manejando: solo voz, con el teléfono fijo en un soporte; no mires ni toques la pantalla.</p>
      </div>
    </details>
  );
}

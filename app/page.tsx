"use client";
import {DemoControl} from "@/components/niza-demonstration";
import {commandFetch} from "@/lib/niza-task-client";
import { keepKnown, replaceOwned } from "@/lib/patient-load";
import { QuickEvolutionRequests } from "@/lib/quick-evolution-retry";
import { intakeInviteMessage } from "@/lib/intake-invite";
import {FlowMeter,measure,ranked,remember,resetSequence} from "@/lib/visit-usage";
import { SPEAKDENT_TITLE, speakDentTabTitle } from "@/lib/browser-title";
import { sectionLabel } from "@/lib/speakdent-map";
import { selectTreatment, treatmentRefs, treatmentIndex } from "@/lib/live-clinical-visit";

import { TramoFields } from "@/components/tramo-fields";
import { changedMinutes, endOf, tramoMinutes } from "@/lib/tramo";
import { DeleteAppointmentDialog } from "@/components/delete-appointment-dialog";
import { DeletePatientDialog, type PacientePorEliminar } from "@/components/delete-patient-dialog";
import { citaFichaPorBorrar, eventoPorBorrar, type CitaPorBorrar } from "@/lib/borrar-cita";
import { CelularWarning } from "@/components/celular-warning";
import { FichasMenu, PreingresoMenu } from "@/components/patient-toolbar";
import type { HelpGo } from "@/lib/help-guide";
import { chartLosses, implantMarkDate } from "@/lib/implants";
import { canEvolveZone, evolveBlocker, evolveDestination, evolveSummary, type EvolveInput, type EvolveTarget } from "@/lib/tooth-evolve";
import { zoneSummary } from "@/lib/treatment-zones";
import { appointmentsAsEvents, chileLocalToIso, uniqueAgendaEvents, mergeAgendaEvents, attendanceForAgenda, marksForAgenda } from "@/lib/appointment-events";
import { useAppointmentConfirmations } from "@/hooks/use-appointment-confirmations";
import { TodayPanel } from "@/components/today-panel";
import { AGENDA_CHANGED, ControlsHomeCard, ReconnectCalendarButton, PatientNextControl, ScheduleControlForm, scheduleNewControl, type ControlStart } from "@/components/next-controls";
import { ControlsSection } from "@/components/controls-section";
import type { DocumentStart } from "@/components/documentation-panel";
import { draftItemFor, evolutionDiagnosis, evolutionItems, evolutionTeeth, pendingItems, teethLabel, type RailItem } from "@/lib/evolution-rail";
import { addDays, whatsappNumber } from "@/lib/agenda-box";
import { canMarkConfirmed, statusAfterAsking } from "@/lib/confirmacion-whatsapp";
import type { ConfirmationVia } from "@/lib/confirmation-channel";
import { AppointmentWhatsApp } from "@/components/appointment-whatsapp";
import { useAgendaRefresh } from "@/components/use-agenda-refresh";
import { refOfEventId } from "@/lib/enlace-confirmacion";
import { DEFAULT_BUDGET_VALIDITY_DAYS } from "@/lib/budget-status";
import { ATTENDANCE_LABEL, ATTENDANCE_STATUSES, type AttendanceStatus } from "@/lib/dashboard";
import { patientForEvent, phoneForEvent } from "@/lib/today-agenda";
import { IndicadoresSetting, IndicadoresTicker } from "@/components/indicadores-ticker";
import { ClimaEncabezado, ClimaSetting } from "@/components/clima-encabezado";
import { CLIMA_RECARGAR_EVENT } from "@/lib/clima";
import { PatientSearch } from "@/components/patient-search";
import { ClinicalModuleMenu } from "@/components/clinical-module-menu";
import { scrollBelowHeader } from "@/lib/scroll-below-header";
import { RecentPatientsDropdown } from "@/components/recent-patients-dropdown";
import "@/lib/window-origin";
import { endoMilestones, evolutionMilestones } from "@/lib/tooth-evolution-milestones";
import { removableEvents, toothNotes, toothOfTitle } from "@/lib/tooth-clear";
import { toothTreatments } from "@/lib/tooth-treatments";
import type { ToothDictationOperation } from "@/lib/dictation/tooth-mode";
import { procedureSessions } from "@/lib/tooth-evolution-milestones";
import { chileTodayIso } from "@/lib/dictation/voice-command";
import { OdontogramDateBar } from "@/components/odontogram-date-bar";
import { EvolutionChangesSheet, type ChangesDecision } from "@/components/evolution-changes-sheet";
import type { ChangeCard } from "@/lib/evolution-changes";
import { chartAt, chartDates, eventDate } from "@/lib/odontogram-timeline";
import { BUILD_TIME, buildStamp } from "@/lib/build-info";
import { COMPANY_NAME } from "@/lib/company";
import { ContactDialog } from "@/components/contact-dialog";
import { NoteDialog } from "@/components/note-dialog";
import { emptyAddress, formatAddress, type PatientAddress } from "@/lib/patient-address";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { viewerInitials } from "@/app/access-owners";
import { displayName as clinicianDisplayName } from "@/lib/clinician-profile";
import { Activity, Inbox, ClipboardPlus, ArrowLeft, Banknote, BarChart3, BellRing, Boxes, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Home as HomeIcon, FilePlus2, FileText, LayoutDashboard, CreditCard, LogOut, Menu, CalendarClock, Mail, Mic, Pencil, Plus, Search, Trash2, Receipt, ScrollText, Settings, UserRound, Users, Wallet, X, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deleteBudgetWarning } from "@/lib/budget-trash";
import type { TrashedBudget } from "@/components/budget-trash";
import { deriveMedicalAlerts } from "@/lib/patient-alerts";
import { ACCESS_ROLE_LABEL, firstTab, isStaffRole, navAllowed, selectableStatuses, tabAllowed, writesClinical, type AccessRole } from "@/lib/role-policy";
import { SpaceRoleContext } from "@/components/space-role";
import { Input } from "@/components/ui/input";
import { CountryPhoneInput } from "@/components/country-phone-input";
import { PredictiveInput } from "@/components/predictive-input";
import { intakeRutProblem, sameRut } from "@/lib/live-rut-field";
import { PatientDocumentField } from "@/components/patient-document-field";
import { emptyProfile, profilePhonesValid, type PatientProfile } from "@/lib/patient-profile";
import { DOCUMENT_SHORT_LABEL, asDocumentType, displayDocument, documentTypeOf, isValidDocument, patientDocumentText, type DocumentType } from "@/lib/patient-document";
import { Textarea } from "@/components/ui/textarea";
import type { AnnulReplacement, RemovalMode } from "@/components/evolution-annul";
import { ClinicSpaceBar, EquipoPanel } from "@/components/equipo-panel";
import type { NewPatientFields } from "@/components/global-dictation";
import type { BudgetPlan } from "@/components/budget-plan";
import type { ManualPaymentInput } from "@/components/budget-payment-dialog";
import { PatientPaymentsTab } from "@/components/patient-payments-tab";
import type { PaymentSchedule, PaymentScheduleAllocation } from "@/lib/payment-schedule";
import { PatientFinanceSummary } from "@/components/patient-finance-summary";
import { beginBudgetCreation, readPendingBudgetCreation, clearBudgetCreation, beginToothDictation, clearToothDictation } from "@/lib/budget-creation-client";
import { validIsoDate, budgetVersionData, sameBudgetContents, budgetItemsProblem, budgetTotals, normalizeBudgetItems, plannedByTooth, withoutBlankBudgetRows } from "@/lib/budget-plans";
import { cartola, splitAcross, type Allocation } from "@/lib/payment-allocation";
import { useDentalNumbering } from "@/components/dental-numbering-settings";
import { dictationWithNumbering, nizaToothLabel, numberingMatters } from "@/lib/dental-numbering-preference";
import { applyVoiceProtocol, draftBudgetView, editVoiceBudget, prepareVoiceBudgetSave, type VoiceTariff } from "@/lib/live-budget";
import { budgetDraftTools } from "@/lib/niza-budget-presentation";
import { localBudgetRows } from "@/lib/niza-budget-revision";
import { editorInFront, detachEditor, draftDisplayBlock, matchesDraftWindow, otherDraftWindow, verifyDraftEditor, verifyEditor } from "@/lib/niza-window-proof";
import { DRAFT_TOOL_OPS, draftItems, draftRequest, type DraftResponse } from "@/lib/budget-draft-client";
import { readDocumentProof, verifyBudgetDocument } from "@/lib/budget-document-proof";
import { printBudgetLocally } from "@/lib/live-local-print";
import { NizaBudgetMail } from "@/lib/niza-budget-mail";
import { buildAppUrl, parseAppUrl, resolveAppUrl, type ParsedAppUrl } from "@/lib/app-url";
const Periodontogram = lazy(() => import("@/components/periodontogram").then(module => ({ default: module.Periodontogram })));
const Odontogram = lazy(() => import("@/components/odontogram").then(module => ({ default: module.Odontogram })));
import { StorageQuotaBar } from "@/components/storage-quota-bar";
const DentalNumberingSettings = lazy(() => import("@/components/dental-numbering-settings").then(module => ({ default: module.DentalNumberingSettings })));
const ConfiguracionPanel = lazy(() => import("@/components/configuracion-panel").then(module => ({ default: module.ConfiguracionPanel })));
const ArancelesPanel = lazy(() => import("@/components/aranceles").then(module => ({ default: module.ArancelesPanel })));
const PaymentLinkPanel = lazy(() => import("@/components/payment-link-panel").then(module => ({ default: module.PaymentLinkPanel })));
const DashboardPanel = lazy(() => import("@/components/dashboard-panel").then(module => ({ default: module.DashboardPanel })));
const InventoryPanel = lazy(() => import("@/components/inventory-panel").then(module => ({ default: module.InventoryPanel })));
const DocumentationPanel = lazy(() => import("@/components/documentation-panel").then(module => ({ default: module.DocumentationPanel })));
import type { CartItem } from "@/components/aranceles";
/** Paneles y diálogos que no hacen falta para pintar la portada: se cargan aparte (JS inicial más liviano). */
const ClinicalDictation = lazy(() => import("@/components/clinical-dictation").then(module => ({ default: module.ClinicalDictation })));
const GlobalDictation = lazy(() => import("@/components/global-dictation").then(module => ({ default: module.GlobalDictation })));
const ProfessionalsPanel = lazy(() => import("@/components/professionals-panel").then(module => ({ default: module.ProfessionalsPanel })));
const BoxPanel = lazy(() => import("@/components/box-panel").then(module => ({ default: module.BoxPanel })));
const BudgetFormatPanel = lazy(() => import("@/components/budget-format-panel").then(module => ({ default: module.BudgetFormatPanel })));
const ImprovementPanel = lazy(() => import("@/components/improvement-panel").then(module => ({ default: module.ImprovementPanel })));
const AgendaBoxDay = lazy(() => import("@/components/agenda-box-day").then(module => ({ default: module.AgendaBoxDay })));
const CalendarSources = lazy(() => import("@/components/calendar-sources").then(module => ({ default: module.CalendarSources })));
const AppointmentMailSettings = lazy(() => import("@/components/appointment-mail-settings").then(module => ({ default: module.AppointmentMailSettings })));
const SystemStatus = lazy(() => import("@/components/system-status").then(module => ({ default: module.SystemStatus })));
const loadLivePanel = () => import("@/components/gpt-live-panel").then(module => ({ default: module.GptLivePanel }));
const GptLivePanel = lazy(loadLivePanel);
const AgendaDigestSettings = lazy(() => import("@/components/agenda-digest-settings").then(module => ({ default: module.AgendaDigestSettings })));
const ProfileDialog = lazy(() => import("@/components/profile-dialog").then(module => ({ default: module.ProfileDialog })));
const ClinicDialog = lazy(() => import("@/components/clinic-dialog").then(module => ({ default: module.ClinicDialog })));
const ProfessionalRegistration = lazy(() => import("@/components/professional-registration").then(module => ({ default: module.ProfessionalRegistration })));
const BudgetPrintDialog = lazy(() => import("@/components/budget-print-dialog").then(module => ({ default: module.BudgetPrintDialog })));
const BudgetTrash = lazy(() => import("@/components/budget-trash").then(module => ({ default: module.BudgetTrash })));
const BudgetOpenDrafts = lazy(() => import("@/components/budget-open-drafts").then(module => ({ default: module.BudgetOpenDrafts })));
const QuickBudgetDialog = lazy(() => import("@/components/quick-budget-dialog").then(module => ({ default: module.QuickBudgetDialog })));
const BudgetPaymentDialog = lazy(() => import("@/components/budget-payment-dialog").then(module => ({ default: module.BudgetPaymentDialog })));
const AnnulEvolutionDialog = lazy(() => import("@/components/evolution-annul").then(module => ({ default: module.AnnulEvolutionDialog })));
const AnamnesisButton = lazy(() => import("@/components/anamnesis-dialog").then(module => ({ default: module.AnamnesisButton })));
const BudgetCard = lazy(() => import("@/components/budget-plan").then(module => ({ default: module.BudgetCard })));
const BudgetItemsEditor = lazy(() => import("@/components/budget-plan").then(module => ({ default: module.BudgetItemsEditor })));
const BudgetCardsBoard = lazy(() => import("@/components/budget-cards-board").then(module => ({ default: module.BudgetCardsBoard })));
const BudgetTree = lazy(() => import("@/components/budget-tree").then(module => ({ default: module.BudgetTree })));
const ReceivedImagingSection = lazy(() => import("@/components/received-imaging").then(module => ({ default: module.ReceivedImagingSection })));
const FinancePanel = lazy(() => import("@/components/finance-panel").then(module => ({ default: module.FinancePanel })));
const CashRegisterSection = lazy(() => import("@/components/cash-register").then(module => ({ default: module.CashRegisterSection })));
const EvolutionHistory = lazy(() => import("@/components/evolution-history").then(module => ({ default: module.EvolutionHistory })));
const PatientTimeline = lazy(() => import("@/components/patient-timeline").then(module => ({ default: module.PatientTimeline })));
const GoogleDriveBackup = lazy(() => import("@/components/google-drive-backup").then(module => ({ default: module.GoogleDriveBackup })));
const PatientIntakeDialog = lazy(() => import("@/components/patient-intake-dialog").then(module => ({ default: module.PatientIntakeDialog })));
const PatientIntakeSendsDialog = lazy(() => import("@/components/patient-intake-sends-dialog").then(module => ({ default: module.PatientIntakeSendsDialog })));
const PatientIntakePublicDialog = lazy(() => import("@/components/patient-intake-public-dialog").then(module => ({ default: module.PatientIntakePublicDialog })));
const AuditNotice = lazy(() => import("@/components/audit-panel").then(module => ({ default: module.AuditNotice })));
const AuditPanel = lazy(() => import("@/components/audit-panel").then(module => ({ default: module.AuditPanel })));
const AddressExtras = lazy(() => import("@/components/patient-profile-fields").then(module => ({ default: module.AddressExtras })));
const CarePanel = lazy(() => import("@/components/patient-profile-fields").then(module => ({ default: module.CarePanel })));
const IdentityExtras = lazy(() => import("@/components/patient-profile-fields").then(module => ({ default: module.IdentityExtras })));
const PatientAlertsBar = lazy(() => import("@/components/patient-alerts-bar").then(module => ({ default: module.PatientAlertsBar })));
const PatientAnamnesisSummary = lazy(() => import("@/components/patient-anamnesis-summary").then(module => ({ default: module.PatientAnamnesisSummary })));
const EvolutionRail = lazy(() => import("@/components/evolution-rail").then(module => ({ default: module.EvolutionRail })));
const EndodonticsPanel = lazy(() => import("@/components/endodontics").then(module => ({ default: module.EndodonticsPanel })));
/** Debe coincidir, en orden y nombre, con lib/speakdent-map.ts (el mapa de Niza); tests/niza-mapa-estado.test.mjs lo comprueba.
 * Cada pestaña clínica tiene su propio tono lila para reconocerla de un vistazo; la activa va con fondo sólido y letra blanca. */
const PATIENT_TABS=[
  {value:"evoluciones",label:"Evoluciones",style:"border-[#eae1d9]! bg-[#f9f4ef]! text-[#6c5489]! hover:bg-[#f1ebe6]! data-[state=active]:border-[#9d94af]! data-[state=active]:bg-[#9d94af]! data-[state=active]:text-white!"},
  {value:"historial",label:"Historial",style:"border-[#dfd8d2]! bg-[#f7f1eb]! text-[#624a7d]! hover:bg-[#eee7e1]! data-[state=active]:border-[#937fab]! data-[state=active]:bg-[#937fab]! data-[state=active]:text-white!"},
  {value:"odontograma",label:"Odontograma",style:"border-[#ddd4cd]! bg-[#f1ece7]! text-[#644d7d]! hover:bg-[#ebe3dc]! data-[state=active]:border-[#9179ac]! data-[state=active]:bg-[#9179ac]! data-[state=active]:text-white!"},
  {value:"periodontograma",label:"Periodontograma",style:"border-[#e4d9d0]! bg-[#f6efe8]! text-[#634c7c]! hover:bg-[#ede6df]! data-[state=active]:border-[#886da6]! data-[state=active]:bg-[#886da6]! data-[state=active]:text-white!"},
  {value:"imagenes",label:"Imagenología",style:"border-[#e5dad1]! bg-[#f6efe9]! text-[#434394]! hover:bg-[#eee8e2]! data-[state=active]:border-[#6967ca]! data-[state=active]:bg-[#6967ca]! data-[state=active]:text-white!"},
  {value:"cadcam",label:"CAD/CAM",style:"border-[#ddd6cf]! bg-[#f2ede8]! text-[#564495]! hover:bg-[#ece4dd]! data-[state=active]:border-[#715ab6]! data-[state=active]:bg-[#715ab6]! data-[state=active]:text-white!"},
  {value:"productos",label:"Productos",style:"border-[#b9dccb]! bg-[#e0f5ea]! text-[#1f6e4d]! hover:bg-[#d2eedf]! data-[state=active]:border-[#2f9e6e]! data-[state=active]:bg-[#2f9e6e]! data-[state=active]:text-white!"},
  {value:"endodoncia",label:"Endodoncia",style:"border-[#d4cac2]! bg-[#eae2db]! text-[#5b4673]! hover:bg-[#dfd8d2]! data-[state=active]:border-[#594775]! data-[state=active]:bg-[#594775]! data-[state=active]:text-white!"},
  {value:"implantologia",label:"Implantología",style:"border-[#dad1c9]! bg-[#f1ebe6]! text-[#603d7e]! hover:bg-[#eae1da]! data-[state=active]:border-[#775397]! data-[state=active]:bg-[#775397]! data-[state=active]:text-white!"},
  {value:"ortodoncia",label:"Ortodoncia",style:"border-[#dbd3cc]! bg-[#f6eee7]! text-[#5f4977]! hover:bg-[#ece5de]! data-[state=active]:border-[#8265a2]! data-[state=active]:bg-[#8265a2]! data-[state=active]:text-white!"},
  {value:"presupuestos",label:"Presupuestos",style:"border-[#c2bdcd]! bg-[#e6dbd2]! text-[#533f68]! hover:bg-[#dbd2ca]! data-[state=active]:border-[#594775]! data-[state=active]:bg-[#594775]! data-[state=active]:text-white!"},
  {value:"pagos",label:"Pagos",style:"border-[#d4cac1]! bg-[#efe9e3]! text-[#594775]! hover:bg-[#e8dfd7]! data-[state=active]:border-[#594775]! data-[state=active]:bg-[#594775]! data-[state=active]:text-white!"},
  {value:"aranceles",label:"Aranceles",style:"border-[#bfb9ca]! bg-[#ebe2db]! text-[#55426b]! hover:bg-[#dfd8d2]! data-[state=active]:border-[#664e80]! data-[state=active]:bg-[#664e80]! data-[state=active]:text-white!"},
] as const;
// «Exámenes y pases» no es una pestaña de la ficha: desde el acceso rápido abre su sección, igual que el menú lateral.
const EXAMS_TILE_STYLE="border-[#e4d9d0]! bg-[#fdf1ea]! text-[#9a4a2a]! hover:bg-[#fbe6da]!";
const HelpPanel = lazy(() => import("@/components/help-panel").then(module => ({ default: module.HelpPanel })));
const ImplantologyPanel = lazy(() => import("@/components/implantology").then(module => ({ default: module.ImplantologyPanel })));
const BiomedicalProducts = lazy(() => import("@/components/biomedical-products").then(module => ({ default: module.BiomedicalProducts })));
const OrthodonticsPanel = lazy(() => import("@/components/orthodontics").then(module => ({ default: module.OrthodonticsPanel })));
const CadcamPanel = lazy(() => import("@/components/cadcam-panel").then(module => ({ default: module.CadcamPanel })));
const PatientImages = lazy(() => import("@/components/patient-images").then(module => ({ default: module.PatientImages })));
import { emptyOdontogram, formatFdi, summarizePerio, type ClinicalImage, type OdontogramData, type OdontogramSurface, type PerioExam, type PerioTooth, type SurfaceFinding, type ToothHistoryEvent } from "@/app/clinical-data";
import { installedImplantTeeth } from "@/app/implant-evidence";
import { cariesDetail } from "@/lib/caries";
import { cementedCrownFromEvolution } from "@/app/crown-evidence";
import { bestStoredNameMatches, hasMinimumPatientName, normalizePatientName, pendingPatientData } from "@/app/patient-identity";
import type { DictatedIdentity } from "@/lib/dictation/patient-identify";
import { nameSimilarity } from "@/lib/dictation/name-similarity";
import { endoMarksByTooth, priorCase, type EndoData } from "@/lib/endodontics";
import { endoFromDictation, applyEndoDictation } from "@/lib/tooth-performed";
import { addDays as addControlDays, addMonths } from "@/lib/next-control";
import { agendaWeekDays, agendaWeekRangeLabel, mondayOfAgendaWeek, santiagoDateISO, shiftAgendaWeek } from "@/app/agenda-week";
import { AppointmentWeekMini } from "@/components/appointment-week-mini";
import { AppointmentBlockNotice } from "@/components/appointment-block-notice";
import { AgendaBlockDialog, type AgendaBlockSeed } from "@/components/agenda-block-dialog";
import { useAgendaBlocks, agendaBlockLabel } from "@/components/use-agenda-blocks";
import { blocksOn } from "@/lib/agenda-box";
import { NO_PRIORITY, PriorityDialog, PriorityEditField, PriorityField, PriorityList, sendPriority, usePriorities, type PriorityChoice, type PriorityTarget } from "@/components/priority";
import { priorityChange, priorityDraft, priorityText, type PriorityDraft, type PriorityItem } from "@/lib/priority";
import type { LiveNavigation } from "@/lib/live-navigation";
import { liveProfilePatch } from "@/lib/live-patient-profile";
import type { Observe } from "@/lib/niza-operation-voice";
import { autoSkippedNote, inferredGenderNote, livePatientPending, namesMatch, newPatientGuide, settleProfileMisses, registeredMatches, registeredNameMessage, type LivePatientIntake, type NewPatientStepKey } from "@/lib/live-patient-intake";
import { imageForVoice } from "@/lib/image-tree";
import { isPhoneUserAgent } from "@/lib/niza-wake-phone";
import { INSTALLED_APP_COOKIE_VALUE, isInstalledDisplay, NIZA_LAUNCHER_KEY } from "@/lib/install-app";
import { addDismissed, INTAKE_ALERT_DISMISSED_KEY, INTAKE_ALERT_SOUND_KEY, intakesToAnnounce, newArrivals, playIntakeChime, readDismissed, type IntakeAlertItem } from "@/lib/intake-alert";
import { IntakeAlertBanner } from "@/components/intake-alert-banner";
import { LegacyAutoRemindersCleanup, ReminderAlert, ReminderPostIt, RemindersPanel, useReminders } from "@/components/reminders";

type Patient = { id:number; name:string; birthDate:string; rut:string; phone:string; email:string; reason:string; status:string; allergies:string; history:string; intakeCompleted?:boolean; address?:PatientAddress; profile?:PatientProfile };
type NoteDiagnosis = { id?:number; code:string; title:string; tooth:number|null; findings:string; suggestedFrom?:string|null };
type Note = { id:number; patientId:number; date:string; title:string; body:string; backupStatus?:string; sourceDocumentId?:string|null; recordedAt?:string; clinicalDate?:string; diagnoses?:NoteDiagnosis[]; status?:string; annulledAt?:string|null; annulledBy?:string|null; annulReason?:string|null; replacesId?:number|null; authorName?:string; authorEmail?:string; mine?:boolean };
type Budget = BudgetPlan & { paymentSchedules?: PaymentSchedule[] };
type BudgetDraftOrigin = Readonly<{editorKey:string;scope:string;patientId:number;mode:"budget"|"editBudget";budgetId:number|null;parentId:number|null;version:string|null}>;
const DRAFT_IDENTITY_ERROR="El borrador pertenece a otra ficha o espacio. Vuelve a su origen o descártalo explícitamente; no se guardó en esta ficha.";
type Payment = { hasReceipt?:boolean; id:number; patientId:number; budgetId:number|null; amount:number; method:string; concept:string; paidOn:string; date:string; allocations?:{index:number;label:string;amount:number}[]; scheduleAllocations?:PaymentScheduleAllocation[] };
type Appointment = { id:number; patientId:number; day:string; time:string; reason:string; minutes?:number };
type AgendaSync = { needsPatient:number[]; pendingAppointments:number[]; pendingEvents:number[] };
type CalendarEvent = { id:number; title:string; startAt:string; endAt:string; sourceTimeZone:string; htmlLink:string|null; status:string; allDay:boolean; patientId:number|null; appointmentId?:number };
type WeekDay = { key:string; label:string; date:number };
type Modal = "patient"|"editPatient"|"note"|"budget"|"editBudget"|"appointment"|"editAppointment"|null;
type PatientDraft = { name:string; birthDate:string; rut:string; docType?:DocumentType; phone:string; email:string; reason:string };
type PendingPatientIntake = { id:number; name:string; birthDate:string; rut:string; phone:string; email:string; receivedAt:string; extra?:{commune:string;region:string;city:string;occupation:string;nationality:string}|null; health?:{declaredAt:string;signer:string;highlights:string[]}|null };
type PatientDraftValidation = { missingFields:string[]; invalidFields:string[]; valid:boolean };
// Una pieza puede tener solo movilidad, furcación o índice gingival. No inferir sitios medidos.
function displayExam(exam:PerioExam):PerioExam {
  if(Object.values(exam.teeth).every(t=>t.sites))return exam;
  return {...exam,teeth:Object.fromEntries(Object.entries(exam.teeth).map(([key,t])=>[key,{...t,sites:t.sites??{}}]))};
}
function displayExams(exams:Record<number,PerioExam[]>) {
  return Object.fromEntries(Object.entries(exams).map(([key,values])=>[key,values.map(displayExam)]));
}
type ClinicalLoadResponse = { error?:string; onlyPatient?:number; viewer?:{budgetCreationScope?:string;name?:string;email?:string;registered?:boolean;clinicName?:string;developer?:boolean;spaceRole?:string}; patients:Patient[]; pendingPatientIntakes?:PendingPatientIntake[]; notes:Note[]; budgets:Budget[]; payments?:Payment[]; appointments:Appointment[]; agendaSync?:AgendaSync; calendarEvents:CalendarEvent[]; calendarSnapshotAt?:string|null; calendarSyncedAt?:string|null; calendarCoverage?:"partial"|"complete"|"none"|"unknown"; periodontalExams:Record<number,PerioExam[]>; toothStatuses:Record<number,OdontogramData>; clinicalImages:ClinicalImage[] };
type ClinicalMutationResponse = { error?:string; calendar?:string; odontogram:OdontogramData; exam:PerioExam; deleted?:boolean; patient:Patient; note:Note; budget:Budget; budgets?:Budget[]; payment?:Payment; paymentSchedule?:PaymentSchedule; appointment:Appointment; image:ClinicalImage; chart?:{odontogram?:OdontogramData;updatedTeeth?:number[];warning?:string} };
type ClinicalReview = { operation?:string; patientId:number; heading:string; details:string[]; body?:string };
type WebMcpRegistry = { registerTool(tool:{name:string;title?:string;description:string;inputSchema:object;execute:(input:unknown)=>unknown|Promise<unknown>},options?:{signal?:AbortSignal}):void|Promise<void> };
const initialPatients:Patient[] = [];
const initialNotes:Note[] = [];
const initialBudgets:Budget[] = [];
const initialAppointments:Appointment[] = [];
const initialCalendarEvents:CalendarEvent[] = [];
const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format;
const initials=(s:string)=>s.trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()).join("");
/** Celular chileno legible: +56 9 8265 9271 (solo para mostrar; no cambia el dato guardado). */
const displayPhone=(value:string)=>{const d=value.replace(/\D/g,"");const n=d.startsWith("56")&&d.length===11?d.slice(2):d;return /^9\d{8}$/.test(n)?`+56 9 ${n.slice(1,5)} ${n.slice(5)}`:value};
/** «✓ Confirmó por correo · 09/12 14:30»: por dónde y cuándo; sin canal conocido queda «✓ Confirmada». */
const confirmedLine=(via:ConfirmationVia|undefined,at:string)=>{const when=Number.isNaN(Date.parse(at))?"":` · ${sentLabel(at)}`;return via==="correo"?`✓ Confirmó por correo${when}`:via==="whatsapp"?`✓ Confirmó por WhatsApp${when}`:via==="manual"?`✓ Confirmada (marcada a mano)`:"✓ Confirmada"};
const sentLabel=(iso:string)=>new Intl.DateTimeFormat("es-CL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Santiago"}).format(new Date(iso)).replace(",","");
const chileTimeToday=()=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Santiago",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
const chileDate = santiagoDateISO;
const chileToday=()=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value);return {year:get("year"),month:get("month"),day:get("day")}};
const ageFromBirthDate=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const [year,month,day]=value.split("-").map(Number),date=new Date(Date.UTC(year,month-1,day));if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;const now=chileToday();const age=now.year-year-((now.month<month||(now.month===month&&now.day<day))?1:0);return age>=0&&age<=125?age:null};
const rutParts=(value:string)=>value.toUpperCase().replace(/[^0-9K]/g,"");
const validRut=(value:string)=>{const clean=rutParts(value),body=clean.slice(0,-1),dv=clean.slice(-1);if(!/^\d{1,9}$/.test(body)||!/[0-9K]/.test(dv))return false;let sum=0,multiplier=2;for(let i=body.length-1;i>=0;i--){sum+=Number(body[i])*multiplier;multiplier=multiplier===7?2:multiplier+1}const result=11-sum%11;return (result===11?"0":result===10?"K":String(result))===dv};
const formatRut=(value:string)=>{const clean=rutParts(value),body=clean.slice(0,-1),dv=clean.slice(-1);return body?`${Number(body).toLocaleString("es-CL")}-${dv}`:value};
const validPhone=(value:string)=>!value||(/^[+\d()\s.-]{7,24}$/.test(value)&&value.replace(/\D/g,"").length>=8);
const validEmail=(value:string)=>!value||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validExistingPatientName=(value:string,stored:string)=>{const clean=value.trim(),normalized=normalizePatientName(clean);return Boolean(normalized)&&clean.length<=180&&(normalized===normalizePatientName(stored)||normalized.split(/\s+/).filter(Boolean).length>=2)};
const validatePatientDraft=(draft:PatientDraft):PatientDraftValidation=>{const missingFields:string[]=[],invalidFields:string[]=[];if(!hasMinimumPatientName(draft.name))missingFields.push("Nombre y un apellido");if(draft.birthDate.trim()&&ageFromBirthDate(draft.birthDate)===null)invalidFields.push("Fecha de nacimiento");if(draft.rut.trim()&&!isValidDocument(draft.rut,draft.docType??"rut"))invalidFields.push("RUN / RUT");if(!validPhone(draft.phone.trim()))invalidFields.push("Teléfono");if(!validEmail(draft.email.trim()))invalidFields.push("Correo electrónico");return {missingFields,invalidFields,valid:missingFields.length===0&&invalidFields.length===0}};
const patientValidationMessage=(validation:PatientDraftValidation)=>[validation.missingFields.length?"Falta completar: "+validation.missingFields.join(", ")+".":"",validation.invalidFields.length?"Revisa: "+validation.invalidFields.join(", ")+".":""].filter(Boolean).join(" ");
function Info({label,value}:{label:string;value:string}){return <div><p className="text-xs font-medium uppercase tracking-wide text-[#8f8da1]">{label}</p><p className="mt-1 text-sm font-medium">{value}</p></div>}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="block space-y-1.5 text-sm font-medium">{label}{children}</label>}
function Empty({text}:{text:string}){return <p className="rounded-xl border border-dashed border-[#e9e0d8] p-6 text-center text-sm text-[#6e6b7b]">{text}</p>}
function requestDriveBackup(patientId:number){
  if(!Number.isSafeInteger(patientId)||patientId<=0)return;
  void fetch("/api/drive/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId}),keepalive:true})
    .then(async response=>{const result=await response.json() as Record<string,unknown>;window.dispatchEvent(new CustomEvent("gestion-dental:drive-backup",{detail:result}))})
    .catch(()=>window.dispatchEvent(new CustomEvent("gestion-dental:drive-backup",{detail:{configured:true,connected:true,results:[{saved:false}]}})));
}
function AgendaWeekControls({weekStart,onPrevious,onNext,onCurrent}:{weekStart:string;onPrevious:()=>void;onNext:()=>void;onCurrent:()=>void}) {
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" variant="outline" size="sm" onClick={onPrevious} aria-label="Semana anterior"><ChevronLeft className="mr-1 size-4"/>Anterior</Button>
    <Button type="button" variant="outline" size="sm" onClick={onCurrent}>Esta semana</Button>
    <Button type="button" variant="outline" size="sm" onClick={onNext} aria-label="Semana siguiente">Siguiente<ChevronRight className="ml-1 size-4"/></Button>
    <span className="text-xs font-medium text-[#6e6b7b]">{agendaWeekRangeLabel(weekStart)}</span>
  </div>;
}
/** Aviso cuando la agenda importada de Google Calendar lleva más de 36 horas sin actualizarse (la sincronización automática puede haberse detenido). */
function CalendarFreshness({syncedAt,coverage,staff=false}:{coverage?:ClinicalLoadResponse["calendarCoverage"];syncedAt:string|null|undefined;staff?:boolean}) {
  const [now]=useState(()=>Date.now());
  if(coverage==="partial"||coverage==="unknown"||(syncedAt&&!Number.isFinite(Date.parse(syncedAt))))return <p role="status" className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{coverage==="partial"?"Sincronización incompleta. Hay calendarios de Google sin actualizar.":"No se pudo comprobar la sincronización de Google Calendar."} Verifica la disponibilidad antes de agendar.</p>;
  // Conectar o reconectar Google es tarea del dueño: al personal no se le muestran estos avisos.
  if(staff&&(!syncedAt||now-Date.parse(syncedAt)>36*3600*1000)) return null;
  if(!syncedAt) return <p role="status" className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">La agenda aún no está conectada: usa «Conectar con Google» aquí abajo.</p>;
  const when=new Intl.DateTimeFormat("es-CL",{dateStyle:"short",timeStyle:"short",timeZone:"America/Santiago"}).format(new Date(syncedAt));
  const stale=now-Date.parse(syncedAt)>36*3600*1000;
  return stale
    ? <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">La agenda no se actualiza desde el {when}. Las citas nuevas pueden no aparecer: conecta tu Google Calendar con el botón de abajo.</p>
    : <p className="mt-2 text-xs text-[#6e6b7b]">Agenda sincronizada con Google Calendar el {when}.</p>;
}
/** Clave del estado de una cita: eventos de Google Calendar (id > 0) o citas de la ficha (id < 0). */
const attendanceKey=(event:CalendarEvent)=>event.id>0?`cal:${event.id}`:`app:${-event.id}`;
function AgendaPatientTitle({event,patient,onOpenPatient}:{event:CalendarEvent;patient:Patient;onOpenPatient:(id:number)=>void}) {
  const start=event.title.toLocaleLowerCase("es-CL").indexOf(patient.name.toLocaleLowerCase("es-CL"));
  const link=(label:string)=><button type="button" onClick={()=>onOpenPatient(patient.id)} aria-label={`Abrir ficha clínica de ${patient.name}`} title="Abrir ficha clínica" data-testid="agenda-open-patient" className="rounded-sm underline decoration-dotted underline-offset-2 hover:text-[#594775] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#594775]">{label}</button>;
  if(start<0)return <>{link(patient.name)}{event.title.trim()&&<span className="ml-1 font-normal">{event.title}</span>}</>;
  return <>{event.title.slice(0,start)}{link(event.title.slice(start,start+patient.name.length))}{event.title.slice(start+patient.name.length)}</>;
}
function WeeklyAgendaMosaic({days,events,onEdit,onDelete,onMail,marks,statuses,sync,patients,onOpenPatient,spaceRole,clinicName,onWhatsApp,onPickDay,onBlockDay,onStar,priorities}:{onBlockDay?:(day:string)=>void;onPickDay?:(day:string)=>void;onOpenPatient?:(id:number)=>void;onStar?:(event:CalendarEvent)=>void;priorities?:PriorityItem[];clinicName?:string;onWhatsApp?:(event:CalendarEvent)=>void;spaceRole?:string;days:WeekDay[];events:CalendarEvent[];onEdit?:(event:CalendarEvent)=>void;onDelete?:(event:CalendarEvent)=>void;onMail?:(event:CalendarEvent)=>void;marks?:{confirmed:Record<number,string>;declined:number[];sent:Record<number,string>;hints?:Record<number,string>;via?:Record<number,ConfirmationVia>};statuses?:Record<string,AttendanceStatus>;sync?:AgendaSync|null;patients?:Patient[]}) {
  const blocked = useAgendaBlocks(days[0]?.key ?? "", days[days.length-1]?.key ?? "");
  const priorityOf=(event:CalendarEvent)=>priorities?.find(item=>item.eventIds.includes(event.id));
  const pendingSync=(event:CalendarEvent)=>!!sync&&(event.id>0?sync.pendingEvents.includes(event.id):sync.pendingAppointments.includes(-event.id));
  const needsPatient=(event:CalendarEvent)=>!!sync&&event.id>0&&event.patientId===null&&sync.needsPatient.includes(event.id);
  const timedAppointments=events.filter(event=>event.status==="confirmed"&&!event.allDay);
  const time=(value:string)=>new Intl.DateTimeFormat("es-CL",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Santiago"}).format(new Date(value));
  /** Confirmación por WhatsApp en la tarjeta: citas que no han terminado y siguen sin confirmar. Si no se reconoce al paciente, el chat se elige en WhatsApp. */
  const whatsapp=(event:CalendarEvent)=>{if(!onWhatsApp||new Date(event.endAt).getTime()<=Date.now()||marks?.declined.includes(event.id))return null;const status=statuses?.[attendanceKey(event)]??"agendada";/* confirmada: el botón sigue, para recordar la hora sin pedir otra confirmación */const confirmed=Boolean(marks?.confirmed[event.id])||["confirmada","confirmada_email","confirmada_whatsapp"].includes(status);if(!confirmed&&!canMarkConfirmed(status))return null;const hint=marks?.hints?.[event.id];const linked=needsPatient(event)?null:patientForEvent(event,patients??[],hint);return <AppointmentWhatsApp compact phone={phoneForEvent(event.title,linked,hint)} patientName={linked?.name??""} day={chileDate(new Date(event.startAt))} start={time(event.startAt)} clinicName={clinicName} sent={status==="notificada_whatsapp"} confirmed={confirmed} appointment={refOfEventId(event.id)} onOpen={()=>onWhatsApp(event)}/>};
  const mailLabel=(event:CalendarEvent)=>{
    const sent=marks?.sent[event.id];
    if(Date.parse(event.endAt)<=Date.now())return sent?"Activar reenvío de confirmación":"Activar envío de confirmación";
    return sent?"Reenviar correo":"Enviar correo de confirmación";
  };
  return <div className="space-y-2"><div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{days.map(day=><section key={day.key} className="min-h-36 rounded-xl border border-[#efe9e3] bg-white"><header className="border-b border-[#f5ede6] text-center">{(()=>{const heading=<><span className="block text-xs font-semibold uppercase text-[#6e6b7b]">{day.label}</span><span className="mt-1 block text-lg font-semibold text-[#37353e]">{day.date}</span></>;return onPickDay&&day.key>=chileDate(new Date())?<button type="button" onClick={()=>onPickDay(day.key)} aria-label={`Agendar el ${day.label} ${day.date}`} className="block w-full rounded-t-xl px-2 py-3 hover:bg-[#fbf7f3]">{heading}</button>:<div className="px-2 py-3">{heading}</div>})()}</header><div className="flex min-h-24 flex-col gap-2 p-2">{blocksOn(blocked.blocks,day.key).map(b=><article key={`block-${b.id}`} className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-900" data-testid="weekly-agenda-block"><strong>{b.start}–{b.end} · {b.reason}</strong><p>{agendaBlockLabel(b,blocked.boxes,blocked.professionals)}</p></article>)}{onBlockDay&&day.key>=chileDate(new Date())&&<button type="button" onClick={()=>onBlockDay(day.key)} className="min-h-9 rounded-lg border border-red-200 px-2 text-xs font-semibold text-red-800 hover:bg-red-50" data-testid="agenda-day-block">Bloquear / desbloquear</button>}{timedAppointments.filter(event=>chileDate(new Date(event.startAt))===day.key).map(event=><article key={event.id} className={"rounded-lg px-2 py-2 text-[#4b3f5e] "+(priorityOf(event)?"border border-amber-300 bg-amber-50":"bg-[#f6ede6]")}><p className="break-words text-sm font-semibold leading-5">{priorityOf(event)&&<Star className="mr-1 inline size-3.5 fill-amber-400 text-amber-500" aria-label="Prioritaria"/>}{(()=>{const linked=patientForEvent(event,patients??[],marks?.hints?.[event.id]??"");return linked&&onOpenPatient?<AgendaPatientTitle event={event} patient={linked} onOpenPatient={onOpenPatient}/>:event.title})()}</p>{(()=>{const mark=priorityOf(event);return mark?<p className="mt-1 break-words text-xs font-semibold text-amber-900">{priorityText(mark)||"Prioritaria"}{mark.readyAt?" · ✓ listo":""}</p>:null})()}<p className="mt-1 text-xs font-medium">{time(event.startAt)}–{time(event.endAt)}</p>{pendingSync(event)&&<p className="mt-1 text-[11px] font-semibold text-amber-800" title="No se pudo escribir en Google Calendar; se reintenta solo." data-testid="agenda-pending-sync">⟳ pendiente de sincronizar</p>}{marks?.declined.includes(event.id)?<p className="mt-1 text-xs font-semibold text-[#a43542]">✗ Avisó que no asistirá</p>:marks?.confirmed[event.id]?<p className="mt-1 text-xs font-semibold text-emerald-800" data-testid="agenda-confirmada">{confirmedLine(marks.via?.[event.id],marks.confirmed[event.id])}</p>:null}{marks?.sent[event.id]&&!marks?.confirmed[event.id]&&!marks?.declined.includes(event.id)&&<p className="mt-1 text-[11px] font-medium text-[#594775]" data-testid="agenda-correo-sin-respuesta">✉ Correo enviado {sentLabel(marks.sent[event.id])} · sin respuesta</p>}{!marks?.confirmed[event.id]&&!marks?.declined.includes(event.id)&&statuses?.[attendanceKey(event)]==="notificada_whatsapp"&&<p className="mt-1 text-[11px] font-medium text-[#1d6b30]">WhatsApp enviado · sin respuesta</p>}{whatsapp(event)}{(onEdit||onDelete||onMail||onStar)&&<div className="mt-1 flex flex-wrap items-center gap-1">{onStar&&event.id!==0&&!["atendida","inasistida","cancelada"].includes(statuses?.[attendanceKey(event)]??"")&&new Date(event.endAt).getTime()>Date.now()&&<button type="button" onClick={()=>onStar(event)} aria-label={`Prioridad de ${event.title}`} title="Cita prioritaria" className="rounded p-1.5 hover:bg-white/70"><Star className={"size-4 "+(priorityOf(event)?"fill-amber-400 text-amber-500":"")}/></button>}{onMail&&event.id!==0&&!["cancelada","reagendada"].includes(statuses?.[attendanceKey(event)]??"")&&Number.isFinite(Date.parse(event.endAt))&&<button type="button" onClick={()=>onMail(event)} aria-label={`${mailLabel(event)} de ${event.title}`} title={mailLabel(event)} className="inline-flex items-center gap-1 rounded border border-[#e6dcd3] bg-white/70 px-1.5 py-0.5 text-[11px] font-medium hover:bg-white"><Mail className="size-3 shrink-0"/>{mailLabel(event)}</button>}{onEdit&&event.id!==0&&!["atendida","inasistida","cancelada"].includes(statuses?.[attendanceKey(event)]??"")&&new Date(event.endAt).getTime()>Date.now()&&<button type="button" onClick={()=>onEdit(event)} aria-label={`Cambiar la hora de ${event.title}`} title="Cambiar hora" data-testid="agenda-cambiar-hora" className="inline-flex min-h-8 items-center gap-1 rounded border border-[#e6dcd3] bg-white/70 px-2 text-xs font-semibold hover:bg-white"><CalendarClock className="size-3.5"/>Cambiar hora</button>}{onEdit&&<button type="button" onClick={()=>onEdit(event)} aria-label={`Editar cita ${event.title}`} title="Editar" className="inline-flex min-h-8 items-center gap-1 rounded px-2 text-xs font-semibold hover:bg-white/70"><Pencil className="size-3.5"/>Editar</button>}{onDelete&&<button type="button" onClick={()=>onDelete(event)} aria-label={`Borrar cita ${event.title}`} title="Borrar" className="inline-flex min-h-8 items-center gap-1 rounded px-2 text-xs font-semibold text-[#a43542] hover:bg-white/70"><Trash2 className="size-3.5"/>Eliminar</button>}</div>}</article>)}{onPickDay&&day.key>=chileDate(new Date())&&<button type="button" onClick={()=>onPickDay(day.key)} aria-label={`Agendar cita el ${day.label} ${day.date}`} data-testid="agenda-day-add" className="flex min-h-11 w-full flex-1 items-center justify-center gap-1 rounded-lg border border-dashed border-[#e6dcd3] text-xs font-semibold text-[#594775] hover:bg-[#fbf7f3]"><Plus className="size-3.5"/>Agendar</button>}</div></section>)}</div>{blocked.error&&<p role="alert" className="text-sm text-red-800">No se pudieron consultar los bloqueos: {blocked.error}</p>}{timedAppointments.length===0&&<p className="mt-3 text-center text-sm text-[#6e6b7b]">No hay citas importadas para esta semana.</p>}</div>;
}
export default function Home(){
  const [apptNote,setApptNote]=useState("");
  const [apptPriority,setApptPriority]=useState<PriorityChoice>(NO_PRIORITY),[priorityTarget,setPriorityTarget]=useState<PriorityTarget|null>(null);
  const [patients,setPatients]=useState(initialPatients),[notes,setNotes]=useState(initialNotes),[budgets,setBudgets]=useState(initialBudgets),[payments,setPayments]=useState<Payment[]>([]),[appointments,setAppointments]=useState(initialAppointments),[calendarEvents,setCalendarEvents]=useState(initialCalendarEvents);
  const [agendaSync,setAgendaSync]=useState<AgendaSync|null>(null);
  const [calendarCoverage,setCalendarCoverage]=useState<ClinicalLoadResponse["calendarCoverage"]>();
  const [calendarSnapshotAt,setCalendarSnapshotAt]=useState<string|null>(null),[calendarSyncedAt,setCalendarSyncedAt]=useState<string|null>(null);
  const [viewerName,setViewerName]=useState(""),[viewerEmail,setViewerEmail]=useState(""),[clinicName,setClinicName]=useState(""),[needsRegistration,setNeedsRegistration]=useState(false),[isDeveloper,setIsDeveloper]=useState(false),[resettingPatient,setResettingPatient]=useState(false),[contactOpen,setContactOpen]=useState(false),[contactPending,setContactPending]=useState(0),[clinicOpen,setClinicOpen]=useState(false),[clinicLogo,setClinicLogo]=useState(""),[profileOpen,setProfileOpen]=useState(false);
  const [periodontalExams,setPeriodontalExams]=useState<Record<number,PerioExam[]>>({}),[clinicalImages,setClinicalImages]=useState<ClinicalImage[]>([]);
  const [weekStart,setWeekStart]=useState(()=>mondayOfAgendaWeek(santiagoDateISO(new Date())));
  const [voiceAgendaDay,setVoiceAgendaDay]=useState(()=>santiagoDateISO(new Date()));
  const weekEnd=shiftAgendaWeek(weekStart,1);
  const weekDays:WeekDay[]=useMemo(()=>agendaWeekDays(weekStart),[weekStart]);
  const showCurrentAgendaWeek=()=>{const today=santiagoDateISO(new Date());setVoiceAgendaDay(today);setWeekStart(mondayOfAgendaWeek(today))};
  const moveAgendaWeek=(direction:number)=>{setWeekStart(current=>shiftAgendaWeek(current,direction));setVoiceAgendaDay(current=>shiftAgendaWeek(current,direction))};

  const [selectedId,setSelectedIdState]=useState(0),[section,setSection]=useState("Inicio"),[modal,setModalState]=useState<Modal>(null),[search,setSearch]=useState(""),[budgetSearch,setBudgetSearch]=useState(""),[mobileNav,setMobileNav]=useState(false);
  const [paymentLinkPatientId,setPaymentLinkPatientId]=useState<number|null>(null),[paymentLinkBudgetId,setPaymentLinkBudgetId]=useState<number|null>(null);
  const [imagingInboxCount,setImagingInboxCount]=useState(0);
  const [medicalInboxCount,setMedicalInboxCount]=useState(0);
  const [recentPatientSearchOpen,setRecentPatientSearchOpen]=useState(false);
  useEffect(()=>{if(!mobileNav)return;const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!e.defaultPrevented)setMobileNav(false)};document.addEventListener("keydown",onKey);return()=>document.removeEventListener("keydown",onKey)},[mobileNav]);
  useEffect(()=>{setApptNote("")},[selectedId]);
  useEffect(()=>{if(modal!=="appointment")setApptPriority(NO_PRIORITY)},[modal]);
  // La respuesta inicial fija el rol y el espacio. Evita arrancar Niza dos veces con claves distintas.
  const [phoneDevice, setPhoneDevice] = useState<boolean | null>(null);
  const [nizaDesktopDock, setNizaDesktopDock] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const mobile = isPhoneUserAgent(navigator.userAgent);
    setPhoneDevice(mobile);
    if (mobile) void loadLivePanel().catch(() => {}); // En paralelo con la ficha. Suspense carga el panel al resolver el rol.
  }, []);
  const nizaStart = phoneDevice === false ? null : (
    <div role="status" data-testid="niza-starting"
      className={"fixed inset-0 z-50 flex-col items-center justify-center gap-3 bg-[#f8f2ed] text-[#594775] print:hidden " +
        (phoneDevice ? "flex" : "hidden [@media(pointer:coarse)_and_(hover:none)]:flex")}>
      <Mic aria-hidden="true" className="size-14" />
      <span className="text-2xl font-semibold">Manos libres</span>
      <span className="text-sm">Cargando Niza…</span>
      {/* Lo escribe el script del layout, que corre antes de que arranque la app. Va en un atributo: un texto agregado haría que React redibuje toda la página. */}
      <span aria-hidden="true" data-niza-seconds="" suppressHydrationWarning className="h-7 text-lg font-semibold tabular-nums after:content-[attr(data-niza-seconds)]" />
    </div>
  );
  // Abierta desde el ícono del teléfono: se marca para que la sesión aguante 12 h sin uso (en vez de 3 h). Ver lib/install-app.ts.
  useEffect(()=>{if(isInstalledDisplay(query=>window.matchMedia(query).matches,(navigator as Navigator&{standalone?:boolean}).standalone,navigator.userAgent))document.cookie=INSTALLED_APP_COOKIE_VALUE},[]);
  // Sesión cerrada por inactividad (celular 3 h, computador 2 h) o desde otro equipo: la API responde 401 y se vuelve a la portada para entrar de nuevo (Google + código).
  // Se borra la marca de Niza: tras entrar con la huella, la app instalada vuelve a ofrecer «Hablar con Niza».
  useEffect(()=>{const original=window.fetch;let leaving=false;window.fetch=async(...args)=>{const response=await original(...args);try{const url=new URL(response.url||"",window.location.href);if(response.status===401&&url.origin===window.location.origin&&url.pathname.startsWith("/api/")&&!leaving){leaving=true;try{sessionStorage.removeItem(NIZA_LAUNCHER_KEY)}catch{/* nada */}window.location.assign("/")}}catch{/* sin URL: nada que hacer */}return response};return()=>{window.fetch=original}},[]);
  useEffect(()=>{if(!viewerEmail||needsRegistration)return;let live=true;fetch("/api/clinica",{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{clinic?:{logo?:string}}>:null).then(d=>{if(live&&d?.clinic?.logo)setClinicLogo(d.clinic.logo)}).catch(()=>undefined);return()=>{live=false}},[viewerEmail,needsRegistration]);
  const [navigationHistory,setNavigationHistory]=useState<Array<{section:string;patientId:number;tab:string}>>([]);
  const modalRef=useRef<Modal>(null);
  const setModal=useCallback((next:Modal)=>{modalRef.current=next;setModalState(next)},[]);
  const selectedIdRef=useRef(0);
  const budgetScopeRef=useRef("");
  const budgetOriginRef=useRef<BudgetDraftOrigin|null>(null);
  const [budgetOrigin,setBudgetOrigin]=useState<BudgetDraftOrigin|null>(null);
  const budgetHiddenRef=useRef(false);
  const budgetFromNizaRef=useRef(false);
  const [budgetHidden,setBudgetHiddenState]=useState(false);
  const setBudgetHidden=(hidden:boolean)=>{budgetHiddenRef.current=hidden;setBudgetHiddenState(hidden);};
  const invalidateBudgetReview=()=>{budgetVoiceRevision.current={snapshot:"",revision:""};};
  const parkBudgetDraft=()=>{if(shownDraft.current){releaseShownDraft();return;}if(budgetOriginRef.current){invalidateBudgetReview();if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);}};
  const setSelectedId=(id:number)=>{if(selectedIdRef.current!==id){parkBudgetDraft();selectedIdRef.current=id;}setSelectedIdState(id);};
  // Aviso para el desarrollador: mensajes de «Contáctanos» sin responder.
  useEffect(()=>{if(!isDeveloper)return;let live=true;fetch("/api/desarrollador/mensajes?resumen=1",{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{pending?:number}>:null).then(d=>{if(live&&d)setContactPending(Number(d.pending)||0)}).catch(()=>undefined);return()=>{live=false}},[isDeveloper]);
  const [activeTab,setActiveTab]=useState("evoluciones");
  const [evolutionFocus,setEvolutionFocus]=useState<{ids:number[];all?:boolean;nonce:number}|null>(null);
  const [voiceImageFocus,setVoiceImageFocus]=useState<{patientId:number;imageId:number;nonce:number}|null>(null);
  const [voiceToothFocus,setVoiceToothFocus]=useState<{patientId:number;tab:string;tooth:number;nonce:number}|null>(null);
  const [voiceInboxFocus,setVoiceInboxFocus]=useState<{imageId:number;mode:"medico"|"imagen";nonce:number}|null>(null);
  // Rol en la clínica (Recepción / Asistente ven menos; el servidor además lo impide).
  const [spaceRole,setSpaceRole]=useState("titular");
  const [budgetCreationScope,setBudgetCreationScopeState]=useState("");
  const [personalMenu,setPersonalMenu]=useState<{scope:string;history:string[]}>({scope:"",history:[]});
  useEffect(()=>{
    resetSequence();
    setPersonalMenu({scope:budgetCreationScope,history:remember(budgetCreationScope)});
  },[budgetCreationScope,viewerEmail]);
  const chooseModule=(tab:string)=>{
    measure("menu",tab,"abrir");
    const history=remember(budgetCreationScope,tab);
    setPersonalMenu({scope:budgetCreationScope,history});
  };
  const setBudgetCreationScope=(scope:string)=>{if(budgetScopeRef.current!==scope){parkBudgetDraft();budgetScopeRef.current=scope;}setBudgetCreationScopeState(scope);};
  const refreshImagingInboxCount=useCallback(async()=>{
    try{const response=await fetch("/api/inbox?summary=1",{cache:"no-store"});if(!response.ok)return;const data=await response.json() as {count?:number;medical?:number};setImagingInboxCount(Math.max(0,Math.trunc(Number(data.count)||0)));setMedicalInboxCount(Math.max(0,Math.trunc(Number(data.medical)||0)))}catch{/* El contador se recupera en la siguiente actualización. */}
  },[]);
  useEffect(()=>{
    if(!viewerEmail||!navAllowed(spaceRole,"Imagenología recibida")){setImagingInboxCount(0);setMedicalInboxCount(0);return}
    let active=true;
    const refresh=async()=>{if(document.visibilityState!=="visible")return;try{const response=await fetch("/api/inbox?summary=1",{cache:"no-store"});if(!response.ok)return;const data=await response.json() as {count?:number;medical?:number};if(active){setImagingInboxCount(Math.max(0,Math.trunc(Number(data.count)||0)));setMedicalInboxCount(Math.max(0,Math.trunc(Number(data.medical)||0)))}}catch{/* Se reintenta al siguiente ciclo. */}};
    void refresh();
    const timer=window.setInterval(()=>void refresh(),30000);
    const onFocus=()=>void refresh();
    const onVisibility=()=>{if(document.visibilityState==="visible")void refresh()};
    window.addEventListener("focus",onFocus);document.addEventListener("visibilitychange",onVisibility);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onVisibility)};
  },[viewerEmail,spaceRole]);
  const shownTab=tabAllowed(spaceRole,activeTab)?activeTab:firstTab(spaceRole);
  const [docsOpenFor,setDocsOpenFor]=useState<number|null>(null);
  const [patientIntakeOpen,setPatientIntakeOpen]=useState(false);
  const [patientIntakePublicOpen,setPatientIntakePublicOpen]=useState(false);
  const [patientIntakeSendsOpen,setPatientIntakeSendsOpen]=useState(false);
  const [pendingPatientIntakes,setPendingPatientIntakes]=useState<PendingPatientIntake[]>([]),[selectedPatientIntakeId,setSelectedPatientIntakeId]=useState<number|null>(null),[refreshingPatientIntakes,setRefreshingPatientIntakes]=useState(false);
  const [arancelCart,setArancelCart]=useState<{patientId:number;items:CartItem[]}>({patientId:0,items:[]});
  const [specialtyRevision,setSpecialtyRevision]=useState<Record<string,number>>({});
  const [endoByPatient,setEndoByPatient]=useState<Record<number,EndoData>>({}),[endoFocus,setEndoFocus]=useState<number|null>(null),[endoError,setEndoError]=useState("");
  useEffect(()=>{
    const update=(event:Event)=>{
      const detail=(event as CustomEvent<{patientId?:number;specialty?:string}>).detail;
      if(!detail?.patientId)return;
      if(detail.specialty==="endodoncia"){
        const patientId=detail.patientId;
        void fetch("/api/endodontics?patientId="+patientId,{cache:"no-store"}).then(r=>r.json()).then(raw=>{
          const r=raw as {data?:EndoData};
          if(r.data)setEndoByPatient(previous=>({...previous,[patientId]:r.data!}));
        }).catch(()=>undefined);
      }
      // Solo se vuelve a leer la especialidad que cambió: lo escrito sin guardar en otra se conserva.
      const changed=detail.specialty;if(changed)setSpecialtyRevision(all=>({...all,[changed]:(all[changed]??0)+1}));
    };
    window.addEventListener("gd-specialty-updated",update);
    return ()=>window.removeEventListener("gd-specialty-updated",update);
  },[]);

  useEffect(()=>{
    if(!selectedId||endoByPatient[selectedId])return;
    let active=true;const patientId=selectedId;setEndoError("");
    void fetch(`/api/endodontics?patientId=${patientId}`,{cache:"no-store"}).then(async response=>{const result=await response.json() as {data?:EndoData;error?:string};if(!response.ok||!result.data)throw new Error(result.error||"No se pudo leer el endograma.");if(active)setEndoByPatient(previous=>({...previous,[patientId]:result.data!}));}).catch(e=>{if(active)setEndoError(e instanceof Error?e.message:"No se pudo leer el endograma.")});
    return()=>{active=false};
  },[selectedId,endoByPatient]);
  const [toothStatuses,setToothStatuses]=useState<Record<number,OdontogramData>>({});
  const [name,setName]=useState(""),[birthDate,setBirthDate]=useState(""),[rut,setRut]=useState(""),[docType,setDocType]=useState<DocumentType>("rut"),[phone,setPhone]=useState(""),[email,setEmail]=useState(""),[reason,setReason]=useState(""),[allergies,setAllergies]=useState(""),[history,setHistory]=useState(""),[patientError,setPatientError]=useState(""),[address,setAddress]=useState<PatientAddress>(emptyAddress());
  const addressRef=useRef<PatientAddress>(emptyAddress());
  const changeAddress=(patch:Partial<PatientAddress>)=>{const next={...addressRef.current,...patch};addressRef.current=next;setAddress(next)};
  const [profile,setProfile]=useState<PatientProfile>(emptyProfile());const profileRef=useRef<PatientProfile>(emptyProfile());
  const changeProfile=(patch:Partial<PatientProfile>)=>{const next={...profileRef.current,...patch};profileRef.current=next;setProfile(next)};
  // Sucursal y tratante se proponen solos (la app propone, el profesional confirma).
  useEffect(()=>{if(modal!=="patient")return;const next={...profileRef.current};let changed=false;if(!next.branch&&clinicName){next.branch=clinicName;changed=true}if(!next.attendingDentist&&viewerName){next.attendingDentist=viewerName;changed=true}if(changed){profileRef.current=next;setProfile(next)}},[modal,clinicName,viewerName]);
  const [patientAttemptedSave,setPatientAttemptedSave]=useState(false);
  const nameRef=useRef<HTMLInputElement|null>(null),birthDateRef=useRef<HTMLInputElement|null>(null),rutRef=useRef<HTMLInputElement|null>(null);
  const patientDraftRef=useRef<PatientDraft>({name:"",birthDate:"",rut:"",phone:"",email:"",reason:""});
  const [formError,setFormError]=useState("");
  // Prestación que impidió guardar el plan: se marca en rojo en el editor hasta que se corrige.
  const [budgetProblemIndex,setBudgetProblemIndex]=useState<number|null>(null);
  const budgetTitleRef=useRef<HTMLInputElement>(null);
  const [chartMessage,setChartMessage]=useState("");
  const [saving,setSaving]=useState(false),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState("");
  // En el teléfono, Manos libres aparece al conocer el rol (`accessReady`); Niza espera las fichas (`recordsReady`) antes de operar.
  const [accessReady,setAccessReady]=useState(false),[recordsReady,setRecordsReady]=useState(false);
  const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState("");
  const savingRef=useRef(false);
  const newPatientSkippedRef=useRef<NewPatientStepKey[]>([]);const newPatientQuickRef=useRef(false);
  const newPatientMissRef=useRef<Record<string,number>>({});
  // Ingreso por voz: la ficha se crea apenas hay nombre y apellido y luego se actualiza con cada dato que Niza anota.
  const liveIntakeRef=useRef<{id:number;at:number;reasonSet:boolean}|null>(null);
  const requestIdRef=useRef("");
  const [clinicalReview,setClinicalReview]=useState<ClinicalReview|null>(null);
  const reviewResolver=useRef<((confirmed:boolean)=>void)|null>(null);
  const [changesAsk,setChangesAsk]=useState<{cards:ChangeCard[];extra:string[];resolve:(decision:ChangesDecision)=>void}|null>(null);
  const askChanges=(cards:ChangeCard[],extra:string[])=>new Promise<ChangesDecision>(resolve=>setChangesAsk({cards,extra,resolve:decision=>{setChangesAsk(null);resolve(decision)}}));
  const finishReview=(confirmed:boolean)=>{reviewResolver.current?.(confirmed);reviewResolver.current=null;setClinicalReview(null)};
  const reviewChange=(review:ClinicalReview)=>new Promise<boolean>(resolve=>{
    if(reviewResolver.current){resolve(false);return}
    reviewResolver.current=resolve;setClinicalReview(review);
  });
  useEffect(()=>()=>{reviewResolver.current?.(false);reviewResolver.current=null},[]);
  useEffect(()=>{
    let active=true,requestRunning=false,recordsLoaded=false;
    const readAccess=async()=>{
      try{
        const response=await fetch("/api/clinical?acceso=1",{cache:"no-store",signal:AbortSignal.timeout(15000)});
        const viewer=response.ok?(await response.json() as Pick<ClinicalLoadResponse,"viewer">).viewer:undefined;
        // La carga completa manda: si llegó antes, esta respuesta ya no aporta nada. El registro pendiente también la espera.
        if(!active||recordsLoaded||!viewer?.budgetCreationScope||typeof viewer.spaceRole!=="string"||viewer.registered===false)return;
        setBudgetCreationScope(viewer.budgetCreationScope);setIsDeveloper(viewer.developer===true);setSpaceRole(viewer.spaceRole);setAccessReady(true);
      }catch{/* La carga completa resuelve el rol o muestra el error. */}
    };
    const refresh=async()=>{
      if(requestRunning)return;
      requestRunning=true;
      try{
        // Si la respuesta no llega en 15 s, se avisa con «Reintentar» en vez de quedarse en «Cargando fichas…».
        const response=await fetch("/api/clinical",{cache:"no-store",signal:AbortSignal.timeout(15000)});
        const data=await response.json().catch(()=>({error:"La sesión pudo haber expirado: recarga la página."})) as ClinicalLoadResponse;
        if(!response.ok)throw new Error(data.error||"No se pudo abrir la base de datos.");
        if(!active)return;
        recordsLoaded=true;
        setPatients(data.patients);setNotes(data.notes);setBudgets(data.budgets);setPayments(data.payments??[]);setAppointments(data.appointments);setAgendaSync(data.agendaSync??null);setCalendarEvents(data.calendarEvents||[]);setCalendarSnapshotAt(data.calendarSnapshotAt||null);setCalendarSyncedAt(data.calendarSyncedAt||null);setCalendarCoverage(data.calendarCoverage);setPendingPatientIntakes(data.pendingPatientIntakes??[]);setViewerName(data.viewer?.name||"");setClinicName(data.viewer?.clinicName||"");setViewerEmail(data.viewer?.email||"");setBudgetCreationScope(data.viewer?.budgetCreationScope||"");setNeedsRegistration(data.viewer?.registered===false);setSpaceRole(typeof data.viewer?.spaceRole==="string"?data.viewer.spaceRole:"titular");setIsDeveloper(data.viewer?.developer===true);
        setPeriodontalExams(displayExams(data.periodontalExams));setToothStatuses(data.toothStatuses);setClinicalImages(data.clinicalImages);setLoadError("");
      }catch(e){if(active)setLoadError(e instanceof DOMException&&(e.name==="TimeoutError"||e.name==="AbortError")?"La carga de fichas está tardando demasiado (conexión lenta o sin señal). Tus fichas están a salvo.":e instanceof Error&&e.message!=="Failed to fetch"&&e.message!=="Load failed"?e.message:(typeof navigator!=="undefined"&&navigator.onLine?"La sesión pudo haber vencido (se renueva cada cierto tiempo). Pulsa «Reintentar» para volver a entrar. Tus fichas están a salvo.":"No se pudo conectar con la aplicación. Revisa la conexión. Tus fichas están a salvo."));}
      finally{requestRunning=false;if(active)setLoading(false)}
    };
    (window as unknown as {__gdReady?:boolean}).__gdReady=true;
    const onFocus=()=>{void refresh()};
    const onVisibility=()=>{if(document.visibilityState==="visible")void refresh()};
    if(isPhoneUserAgent(navigator.userAgent))void readAccess();
    void refresh();
    window.addEventListener("focus",onFocus);
    document.addEventListener("visibilitychange",onVisibility);
    return ()=>{active=false;window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onVisibility)};
  },[]);
  const formMeter=useRef(new FlowMeter());
  const persist=useCallback(async(input:Record<string,unknown>,beforePost?:()=>void)=>{
    const fromItems=input.action==="addBudgetItems"&&(input.budgetId===undefined||input.budgetId===null||input.budgetId==="");
    const creationInput=fromItems?{...input,title:typeof input.title==="string"&&input.title.trim()?input.title:"Presupuesto"}:input;
    const creation=input.action==="addBudget"||fromItems?await beginBudgetCreation(budgetCreationScope,Number(input.patientId),creationInput):null;
    if(creation)input={...input,creationRequestId:creation.id};
    if(input.action==="addBudget"||input.action==="addBudgetItems"||input.action==="updateBudget")input={...input,expectedBudgetScope:input.expectedBudgetScope??budgetCreationScope};
    const started=performance.now();
    try{
    beforePost?.();
    const response=await commandFetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
    const data=await response.json() as ClinicalMutationResponse;
    if(!response.ok)throw new Error(data.error||"No se pudo guardar.");
    if(creation){if(!data.budget?.id||data.budget.patientId!==Number(input.patientId))throw new Error("No se pudo verificar el folio. Revisa el guardado pendiente.");clearBudgetCreation(budgetCreationScope,Number(input.patientId),creation.id);}
    const patientId=Number(input.patientId||((data as {patient?:{id?:number}}).patient?.id)||0);
    requestDriveBackup(patientId);
    formMeter.current.accept(input.action);
    measure("api",input.action,"aceptado",performance.now()-started);
    return data;
    }catch(error){
      measure("api",input.action,"error",performance.now()-started);
      throw error;
    }
  },[budgetCreationScope]);
  const refreshTick=useAgendaRefresh(),attendanceWrites=useRef({pending:0,version:0});
  const [marksNonce, setMarksNonce] = useState(0);
  const storedMarks = useAppointmentConfirmations(budgetCreationScope, calendarEvents, appointments, marksNonce, refreshTick);
  // Agenda: «Día por box» (estilo Dentalsoft) o «Semana» (mosaico de siempre); se recuerda en este equipo.
  const [agendaView,setAgendaView]=useState<"box"|"semana"|"vip">("box");
  useEffect(()=>{try{const saved=window.localStorage.getItem("gd-agenda-view");if(saved==="semana"||saved==="box")setAgendaView(saved)}catch{/* Safari privado */}},[]);
  const chooseAgendaView=(view:"box"|"semana"|"vip")=>{setAgendaView(view);if(view==="vip")return;/* mirar las prioritarias no cambia la vista preferida */try{window.localStorage.setItem("gd-agenda-view",view)}catch{/* Safari privado */}};
  const [storedAttendance,setAttendance]=useState<Record<string,AttendanceStatus>>({}),[attendanceError,setAttendanceError]=useState("");
  const patientsById = useMemo(() => new Map(patients.map(p => [p.id, p])), [patients]);
  const calendarIds = useMemo(() => new Set(calendarEvents.map(e => e.id)), [calendarEvents]);
  const localEvents = useMemo(() =>
    appointmentsAsEvents(appointments, id => patientsById.get(id)?.name || "Paciente", []),
    [appointments, patientsById]);
  const agendaEvents = useMemo(() => {
    const mergedEvents = mergeAgendaEvents(calendarEvents, localEvents, {
      patientOf: event => (event.patientId !== null && patientsById.has(event.patientId))
        ? event.patientId : patientForEvent(event, patients)?.id ?? null,
      attendance: storedAttendance, pending: agendaSync?.pendingEvents,
    });
    return uniqueAgendaEvents(mergedEvents,attendanceForAgenda(mergedEvents,storedAttendance));
  }, [calendarEvents, localEvents, patients, patientsById, storedAttendance, agendaSync?.pendingEvents]);
  const attendance = useMemo(() => attendanceForAgenda(agendaEvents, storedAttendance), [agendaEvents, storedAttendance]);
  const agendaMarks = useMemo(() => marksForAgenda(agendaEvents, storedMarks), [agendaEvents, storedMarks]);
  const weekCalendarEvents = useMemo(() => agendaEvents.filter(event => {
    const day = chileDate(new Date(event.startAt));
    return day >= weekStart && day < weekEnd;
  }), [agendaEvents, weekStart, weekEnd]);
  useEffect(()=>{let alive=true;const version=attendanceWrites.current.version;void fetch("/api/asistencia",{cache:"no-store"}).then(async response=>{if(alive&&response.ok){const data=await response.json() as {statuses?:Record<string,AttendanceStatus>};const writes=attendanceWrites.current;/* una lectura anterior a un cambio en curso no lo pisa */if(!writes.pending&&writes.version===version)setAttendance(data.statuses??{})}}).catch(()=>{});return()=>{alive=false}},[refreshTick]);
  const setAgendaStatus=async(event:CalendarEvent,status:AttendanceStatus)=>{
    // Una tarjeta unida guarda el estado en el evento de Google y en la cita de la ficha.
    const targets=[{source:event.id>0?"cal":"app",refId:Math.abs(event.id)},...(event.id>0&&event.appointmentId?[{source:"app",refId:event.appointmentId}]:[])],previous=targets.map(t=>storedAttendance[`${t.source}:${t.refId}`]);
    const apply=(values:(AttendanceStatus|undefined)[])=>setAttendance(current=>{const next={...current};targets.forEach((t,i)=>{const value=values[i];if(value&&value!=="agendada")next[`${t.source}:${t.refId}`]=value;else delete next[`${t.source}:${t.refId}`]});return next});
    setAttendanceError("");attendanceWrites.current.pending++;attendanceWrites.current.version++;apply(targets.map(()=>status));
    try{for(const target of targets){const response=await fetch("/api/asistencia",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({...target,status})});if(!response.ok)throw new Error(((await response.json().catch(()=>({}))) as {error?:string}).error||"No se pudo guardar el estado de la cita.")}setMarksNonce(n=>n+1);return ""}
    catch(cause){apply(previous);const message=cause instanceof Error?cause.message:"No se pudo guardar el estado de la cita.";setAttendanceError(message);return message}
    finally{attendanceWrites.current.pending--;attendanceWrites.current.version++}
  };
  type MailPreview={past:boolean;eventId:number;patientId:number;startAt:string;patientName:string;email:string;day:string;time:string;from:string;previousSentAt:string|null;previousResponse:string|null};
  const [mailDialog,setMailDialog]=useState<{event:CalendarEvent;loading:boolean;preview?:MailPreview;error?:string;sent?:string;needsSender?:boolean;canConnect?:boolean}|null>(null);
  /** Evento de la agenda que corresponde a una cita de la ficha (mismo paciente y misma hora). */
  /** «Próximas citas»: solo las que aún no terminan; las pasadas no se listan aquí. */
  /** «vie, 11 jun 2027» a partir de «11-06-2027». */
  const fichaCitaFecha=(day:string)=>{const [d,m,y]=day.split("-");return new Intl.DateTimeFormat("es-CL",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(`${y}-${m}-${d}T12:00:00Z`))};
  /** «15:00–15:30 · 30 min»: la duración sale de la cita o, si no la tiene, del evento de la agenda. */
  const fichaCitaHorario=(a:Appointment,event?:{startAt:string;endAt:string})=>{const fromEvent=event?Math.round((new Date(event.endAt).getTime()-new Date(event.startAt).getTime())/60000):0;const minutes=a.minutes||(fromEvent>0?fromEvent:30);const [h,m]=a.time.split(":").map(Number);const end=h*60+m+minutes;const clock=`${String(Math.floor(end/60)%24).padStart(2,"0")}:${String(end%60).padStart(2,"0")}`;const label=minutes>=60&&minutes%60===0?`${minutes/60} h`:minutes>60?`${Math.floor(minutes/60)} h ${minutes%60} min`:`${minutes} min`;return `${a.time}–${clock} · ${label}`};
  const upcomingAppointmentsFor=(patientId:number)=>appointments.filter(a=>{if(a.patientId!==patientId)return false;const iso=chileLocalToIso(a.day,a.time);return !iso||new Date(iso).getTime()+(a.minutes||60)*60000>Date.now()});
  const agendaEventFor=(a:Appointment)=>{const iso=chileLocalToIso(a.day,a.time)?.slice(0,16);const name=patients.find(p=>p.id===a.patientId)?.name||"";return agendaEvents.find(e=>e.appointmentId===a.id)??(iso?agendaEvents.find(e=>e.startAt.slice(0,16)===iso&&(e.patientId===a.patientId||(!!name&&e.title.startsWith(name)))):undefined)};
  /** Citas de Google Calendar que se reconocen como de este paciente (por nombre, celular o correo) y aún no ocurren; así la ficha las muestra aunque se hayan agendado directo en Calendar. */
  const calendarUpcomingFor=(patientId:number)=>{const own=new Set(appointments.filter(a=>a.patientId===patientId).map(a=>agendaEventFor(a)?.id).filter((id):id is number=>id!==undefined));return agendaEvents.filter(e=>calendarIds.has(e.id)&&e.status==="confirmed"&&!e.allDay&&new Date(e.endAt).getTime()>Date.now()&&!own.has(e.id)&&patientForEvent(e,patients)?.id===patientId).sort((a,b)=>a.startAt.localeCompare(b.startAt))};
  /** Al abrir WhatsApp desde la ficha, la cita «Agendada» pasa a «Notificada por WhatsApp», igual que en la agenda. */
  const askedByWhatsApp=(event?:CalendarEvent)=>{if(!event||agendaMarks.confirmed[event.id]||agendaMarks.declined.includes(event.id))return;const next=statusAfterAsking(attendance[attendanceKey(event)]??"agendada");if(next&&selectableStatuses(spaceRole,[next]).length)void setAgendaStatus(event,next)};
  /** Solo quien puede avisar por WhatsApp incluye el enlace «Confirmar / Anular». */
  const canAskByLink=selectableStatuses(spaceRole,["notificada_whatsapp"] as AttendanceStatus[]).length>0;
  const whatsappStatusLine=(event?:CalendarEvent,fromCalendar=false)=>{if(event&&agendaMarks.declined.includes(event.id))return event.id<0||fromCalendar?<p className="mt-2 text-xs font-semibold text-[#a43542]" data-testid="ficha-cita-anulo">✗ Avisó que no asistirá</p>:null;const status=event?attendance[attendanceKey(event)]:undefined;return status==="confirmada_whatsapp"?<p className="mt-2 text-xs font-semibold text-emerald-800">✓ Confirmada por WhatsApp</p>:status==="notificada_whatsapp"?<p className="mt-2 text-xs font-medium text-[#1d6b30]">Notificada por WhatsApp</p>:null};
  /** Botón de una cita futura de la ficha (día DD-MM-AAAA): mensaje con el día y la hora para el paciente abierto. */
  const whatsappForAppointment=(day:string,time:string,event?:CalendarEvent)=>{const iso=chileLocalToIso(day,time);if(!patient||!iso||new Date(iso).getTime()<=Date.now())return null;return <AppointmentWhatsApp phone={patient.phone} patientName={patient.name} day={chileDate(new Date(iso))} start={time} clinicName={clinicName} appointment={event&&canAskByLink?refOfEventId(event.id):undefined} onOpen={()=>askedByWhatsApp(event)}/>};
  const mailAgendaEvent=async(event:CalendarEvent)=>{
    const past=Date.parse(event.endAt)<=Date.now();
    if(event.id<0&&calendarEvents.some(item=>item.id===event.id)){
      setMailDialog({event,loading:false,error:"No se puede enviar el correo de esta cita."});
      return;
    }
    const pending={event,loading:true};
    setMailDialog(pending);
    try{
      const response=await fetch(`/api/appointment-mail?eventId=${event.id}${past?"&past=1":""}`,{cache:"no-store"});
      const data=await response.json().catch(()=>({})) as {preview?:MailPreview;error?:string;needsSender?:boolean;canConnect?:boolean};
      const preview=data.preview;
      const changed=preview&&(preview.eventId!==event.id||preview.past!==past||Date.parse(preview.startAt)!==Date.parse(event.startAt)||
        event.patientId!=null&&preview.patientId!==event.patientId);
      const result=changed?{error:"La cita cambió. Actualiza la agenda antes de enviar."}:response.ok&&preview?{preview}:
        data.needsSender?{needsSender:true,canConnect:data.canConnect===true}:{error:data.error||"No se pudo preparar el correo."};
      setMailDialog(open=>open===pending?{event,loading:false,...result}:open);
    }catch{setMailDialog(open=>open===pending?{event,loading:false,error:"No se pudo preparar el correo."}:open);}
  };
  const sendMailDialog=async()=>{
    if(!mailDialog?.preview||mailDialog.loading||mailDialog.sent)return;
    const {preview,event}=mailDialog;
    const pending={...mailDialog,loading:true};
    setMailDialog(pending);
    try{
      const response=await fetch("/api/appointment-mail",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        eventId:event.id,past:preview.past,
        expected:{patientId:preview.patientId,startAt:preview.startAt,email:preview.email,from:preview.from,previousSentAt:preview.previousSentAt},
        ...(preview.previousSentAt?{resend:true,previousSentAt:preview.previousSentAt}:{})
      })});
      const data=await response.json().catch(()=>({})) as {detail?:string;error?:string;preview?:MailPreview;delivery?:string};
      const verified=response.ok&&data.preview?.previousSentAt&&data.delivery==="gmail_accepted";
      const result=verified?{preview:data.preview,sent:data.detail||"Gmail aceptó el correo; registrado en SpeakDent"}:
        {error:data.error||"No se pudo verificar el envío. Revisa la cita antes de reenviar."};
      setMailDialog(open=>open===pending?{event,loading:false,...result}:open);
      if(verified)setMarksNonce(n=>n+1);
    }catch{setMailDialog(open=>open===pending?{event,loading:false,error:"No se pudo verificar el envío. Revisa la cita antes de reenviar."}:open);}
  };
  const [agendaEdit,setAgendaEdit]=useState<{event:CalendarEvent;title:string;day:string;time:string;end:string;was:number|null;initial:string}|null>(null),[agendaError,setAgendaError]=useState(""),[agendaBusy,setAgendaBusy]=useState(false);
  const reloadAgenda=async()=>{const response=await fetch("/api/clinical",{cache:"no-store"});if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)};
  /** Un próximo control nuevo o cambiado crea/mueve su cita: se recarga la agenda para verla de inmediato. */
  const reloadAgendaRef=useRef(reloadAgenda);
  useEffect(()=>{reloadAgendaRef.current=reloadAgenda});
  /** Drive confirmó el respaldo: se vuelve a leer la ficha para que «respaldo en Drive pendiente» se actualice solo. Solo con respaldo comprobado (saved). */
  useEffect(()=>{const onBackup=(event:Event)=>{const detail=(event as CustomEvent<{results?:Array<{saved?:boolean}>}>).detail;if(detail?.results?.[0]?.saved===true)void reloadAgendaRef.current().catch(()=>undefined)};window.addEventListener("gestion-dental:drive-backup",onBackup);return()=>window.removeEventListener("gestion-dental:drive-backup",onBackup)},[]);
  useEffect(()=>{const onControls=()=>{void reloadAgendaRef.current().catch(()=>undefined)};window.addEventListener("gd-controls-changed",onControls);window.addEventListener("gd-agenda-synced",onControls);window.addEventListener(AGENDA_CHANGED,onControls);return()=>{window.removeEventListener("gd-controls-changed",onControls);window.removeEventListener("gd-agenda-synced",onControls);window.removeEventListener(AGENDA_CHANGED,onControls)}},[]);
  const callAgenda=async(body:Record<string,unknown>,onData?:(data:{eventId?:number})=>void)=>{setAgendaBusy(true);setAgendaError("");try{const response=await fetch("/api/calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await response.json().catch(()=>({})) as {error?:string;eventId?:number};if(!response.ok)throw new Error(data.error||"No se pudo completar la acción.");onData?.(data);await reloadAgenda();window.dispatchEvent(new Event(AGENDA_CHANGED));return ""}catch(cause){const message=cause instanceof Error?cause.message:"No se pudo completar la acción.";setAgendaError(message);return message}finally{setAgendaBusy(false)}};
  const [pendingDelete,setPendingDelete]=useState<(CitaPorBorrar&{run:()=>Promise<void>})|null>(null);
  const deleteAgendaEvent=(event:CalendarEvent)=>setPendingDelete({...eventoPorBorrar(event),run:async()=>{const failure=await callAgenda({action:"deleteEvent",eventId:event.id});if(failure)window.alert(failure)}});
  const startEditAgendaEvent=(event:CalendarEvent)=>{const start=new Date(event.startAt);const day=chileDate(start);const time=new Intl.DateTimeFormat("es-CL",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Santiago"}).format(start);setAgendaError("");setEditPriority(null);const lasts=Math.round((Date.parse(event.endAt)-start.getTime())/60000);const end=endOf(time,!event.allDay&&lasts>0?lasts:30);setAgendaEdit({event,title:event.title,day,time,end,was:tramoMinutes(time,end),initial:`${event.title}|${day}|${time}|${end}`})};
  const priorities=usePriorities(Boolean(viewerEmail)&&!needsRegistration,agendaEvents.map(event=>`${event.id}:${event.startAt}`).join()+JSON.stringify(attendance));
  // Sin haber leído las marcas, guardar podría pisar la nota que ya existe.
  const starTarget=(target:{eventId:number;title:string;day?:string})=>{if(!priorities.loaded){window.alert(priorities.error||"Las citas prioritarias aún se están cargando. Inténtalo en unos segundos.");return}setPriorityTarget({...target,current:priorities.items.find(item=>item.eventIds.includes(target.eventId))})};
  const starEvent=(event:CalendarEvent)=>starTarget({eventId:event.id,title:event.title,day:chileDate(new Date(event.startAt))});
  const editPriority=(item:PriorityItem)=>setPriorityTarget({eventId:item.eventId,title:item.who,current:item});
  // Prioridad en «Editar cita» (agenda y ficha): `null` = no se tocó.
  const [priorityEdit,setEditPriority]=useState<PriorityDraft|null>(null);
  const priorityOfId=(eventId:number)=>priorities.items.find(item=>item.eventIds.includes(eventId));
  const saveEditedPriority=async(eventId:number)=>{const change=priorityChange(priorityEdit,priorityOfId(eventId));if(!change)return;try{const {method,...values}=change as {method:"PUT"|"DELETE";note?:string;remindDays?:number;repeatEvery?:number};await sendPriority(method,{eventId,...values})}catch{window.alert("La cita se guardó, pero no se pudo cambiar la prioridad. Hazlo con la estrella en la agenda.")}};
  const priorityEditor=(eventId:number,day?:string)=>spaceRole==="asistente"||eventId===0?null:!priorities.loaded?<p className="text-xs text-[#6e6b7b]">{priorities.error||"Cargando la prioridad…"}</p>:<PriorityEditField value={priorityEdit??priorityDraft(priorityOfId(eventId))} day={day} onChange={setEditPriority}/>;
  const [boxes,setBoxes]=useState<string[]>([]);
  const [newBoxName,setNewBoxName]=useState<string|null>(null);
  const createBoxHere=async()=>{
    const name=(newBoxName??"").trim();if(!name)return;
    try{
      const response=await fetch("/api/box",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"crear",name})});
      const data=await response.json().catch(()=>({})) as {boxes?:{name:string;enabled:boolean}[];error?:string};
      if(!response.ok||!data.boxes)throw new Error(data.error||"No se pudo crear el box.");
      setBoxes(data.boxes.filter(b=>b.enabled).map(b=>b.name));
      setNewAppt(current=>current?{...current,box:name}:current);
      setNewBoxName(null);setAgendaError("");
    }catch(error){setAgendaError(error instanceof Error?error.message:"No se pudo crear el box.")}
  };
  // «Ampliar» la semana del diálogo «Agendar cita»: el diálogo se ensancha casi a pantalla completa.
  const [apptWeekWide,setApptWeekWide]=useState(false);
  const [blockSeed,setBlockSeed]=useState<AgendaBlockSeed|null>(null);
  const openBlockDay=(day:string)=>setBlockSeed({day});
  const [newAppt,setNewAppt]=useState<{name:string;phone:string;reason:string;day:string;time:string;minutes:number;patientId:number|null;search:string;box:string;professionalId?:number;priority:PriorityChoice;control?:{evolutionId:number|null}}|null>(null);
  const monitoredForm=newAppt?"addAppointment":modal==="patient"?"createPatient":modal==="note"?"addNote":modal==="budget"?"addBudget":modal==="editBudget"?"updateBudget":null;
  useEffect(()=>{
    if(!monitoredForm)return;
    const meter=formMeter.current;
    meter.open(monitoredForm);
    const click=(event:MouseEvent)=>{if(event.isTrusted)meter.touch()};
    document.addEventListener("click",click,true);
    return ()=>{document.removeEventListener("click",click,true);meter.close()};
  },[monitoredForm,budgetCreationScope]);

  const appointmentBlockData=useAgendaBlocks(newAppt?.day??"",newAppt?.day??"",Boolean(newAppt));
  const openNewAppt=()=>{setNewBoxName(null);fetch("/api/box",{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{boxes:{name:string;enabled:boolean}[]}>:null).then(d=>{if(d)setBoxes(d.boxes.filter(b=>b.enabled).map(b=>b.name))}).catch(()=>{});setAgendaError("");setNewAppt({name:"",phone:"",reason:"",day:chileTodayIso(),time:"",minutes:30,patientId:null,search:"",box:"",priority:NO_PRIORITY})};
  /** Tocar un día en la semana abre «Agendar cita» con esa fecha puesta. */
  const openNewApptOn=(day:string)=>{openNewAppt();setNewAppt(current=>current?{...current,day}:current)};
  const openNewApptFor=(target:{id:number;name:string;phone:string},reason:string)=>{openNewAppt();setNewAppt(current=>({...(current??{name:"",phone:"",reason:"",day:chileTodayIso(),time:"",minutes:30,patientId:null,search:"",box:"",priority:NO_PRIORITY}),patientId:target.id,search:target.name,name:target.name,phone:target.phone||"",reason:reason.slice(0,150)}))};
  /** «Programar próxima cita»: el mismo diálogo de la agenda (duración, box y semana a la vista), guardado como control del paciente. */
  const openControlAppt=(target:{id:number;name:string;phone:string},evolutionId:number|null)=>{openNewApptFor(target,"Control");setNewAppt(current=>current?{...current,control:{evolutionId}}:current)};
  const savingAppt=useRef(false);
  const saveNewAppt=async()=>{if(!newAppt||savingAppt.current)return;savingAppt.current=true;
    // La cita ya quedó agendada: la ventana se cierra antes de poner la estrella, para que no se pueda agendar dos veces.
    const star=async(eventId:number|undefined)=>{if(!newAppt.priority.on)return;try{if(!eventId)throw new Error();await sendPriority("PUT",{eventId,note:newAppt.reason.trim(),remindDays:newAppt.priority.remindDays,repeatEvery:newAppt.priority.repeatEvery})}catch{window.alert("La cita quedó agendada, pero no se pudo marcar como prioritaria. Márcala con la estrella en la agenda.")}};
    try{
      // Paciente que ya está en la base: la cita queda en su ficha y se envía a Google Calendar con su nombre.
      if(newAppt.patientId!==null&&newAppt.control){
        setAgendaBusy(true);setAgendaError("");
        try{
          const saved=await scheduleNewControl({patientId:newAppt.patientId,dueOn:newAppt.day,reason:newAppt.reason.trim()||"Control",time:newAppt.time,minutes:newAppt.minutes,evolutionId:newAppt.control.evolutionId,...(newAppt.box?{box:newAppt.box}:{})});
          const who=patients.find(p=>p.id===newAppt.patientId)?.name||"el paciente";
          const label=new Intl.DateTimeFormat("es-CL",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(`${newAppt.day}T12:00:00Z`)).replace(",","");
          setApptNote(JSON.stringify({iso:newAppt.day,text:`✓ Control agendado para ${who}: ${label} a las ${newAppt.time} (${newAppt.minutes} min). Ya aparece en la agenda`+(saved.calendar==="ok"?" y en tu Google Calendar.":saved.calendar==="solo-lectura"?". Tu Google Calendar está solo para lectura: reconéctalo en Agenda para que también se escriba allá.":saved.calendar==="error"?", pero no se pudo escribir en Google Calendar.":".")}));
          setNewAppt(null);
          if(saved.control.appointmentId)await star(-saved.control.appointmentId);
          await reloadAgenda().catch(()=>{});
          window.dispatchEvent(new Event(AGENDA_CHANGED));
        }catch(error){setAgendaError(error instanceof Error?error.message:"No se pudo agendar el control.")}
        finally{setAgendaBusy(false)}
        return;
      }
      if(newAppt.patientId!==null){
        setAgendaBusy(true);setAgendaError("");
        try{
          const data=await persist({action:"addAppointment",patientId:newAppt.patientId,day:newAppt.day,time:newAppt.time,minutes:newAppt.minutes,reason:newAppt.reason.trim()||"Control",...(newAppt.box?{box:newAppt.box}:{}),...(newAppt.professionalId?{professionalId:newAppt.professionalId}:{})});
          setAppointments(previous=>[data.appointment,...previous]);
          setNewAppt(null);
          await star(-data.appointment.id);
          await reloadAgenda().catch(()=>{});
          window.dispatchEvent(new Event(AGENDA_CHANGED));
        }catch(error){setAgendaError(error instanceof Error?error.message:"No se pudo agendar la cita.")}
        finally{setAgendaBusy(false)}
        return;
      }
      const title=[(newAppt.name.trim()||"Paciente nuevo")+(newAppt.phone.trim()?` ${newAppt.phone.trim()}`:""),newAppt.reason.trim()].concat(newAppt.box?[newAppt.box]:[]).filter(Boolean).join(" · ");
      let saved=false,created:number|undefined;
      await callAgenda({action:"createEvent",title,day:newAppt.day,time:newAppt.time,minutes:newAppt.minutes},data=>{saved=true;created=data.eventId;setNewAppt(null)});
      if(saved)await star(created);
    }finally{savingAppt.current=false}};
  const saveAgendaEdit=async()=>{if(!agendaEdit)return;const {event,title,day,time,end,was,initial}=agendaEdit;
    // Si solo cambió la prioridad, la cita no se vuelve a escribir (ni en Google Calendar).
    const onlyPriority=`${title}|${day}|${time}|${end}`===initial&&priorityChange(priorityEdit,priorityOfId(event.id))!==null;
    if(!onlyPriority&&await callAgenda({action:"updateEvent",eventId:event.id,title,day,time,...changedMinutes(was,time,end)}))return;
    setAgendaEdit(null);await saveEditedPriority(event.id)};
  const applyClinicalLoad=useCallback((data:ClinicalLoadResponse)=>{
    if(data.viewer?.budgetCreationScope!==undefined)setBudgetCreationScope(data.viewer.budgetCreationScope);
    setPatients(data.patients);setNotes(data.notes);setBudgets(data.budgets);setPayments(data.payments??[]);setAppointments(data.appointments);setAgendaSync(data.agendaSync??null);setCalendarEvents(data.calendarEvents||[]);setCalendarSnapshotAt(data.calendarSnapshotAt||null);setCalendarSyncedAt(data.calendarSyncedAt||null);setCalendarCoverage(data.calendarCoverage);
    setPendingPatientIntakes(data.pendingPatientIntakes??[]);
    setPeriodontalExams(displayExams(data.periodontalExams));setToothStatuses(data.toothStatuses);setClinicalImages(data.clinicalImages);setLoadError("");
  },[]);
  // Tras guardar por voz se relee solo esa ficha: se actualiza en pantalla sin tocar a los demás pacientes ni la agenda.
  const applySaved=useCallback((data:ClinicalLoadResponse)=>{
    const id=data.onlyPatient;
    if(id===undefined)return applyClinicalLoad(data);
    const later=(a:string|undefined,b:string|undefined)=>(b??"").localeCompare(a??""),iso=(day:string)=>day.split("-").reverse().join("-");
    setPatients(all=>{const [row]=keepKnown(all,data.patients);return row?all.map(p=>p.id===id?row:p):all});
    setNotes(all=>replaceOwned(all,id,data.notes,(a,b)=>later(a.clinicalDate,b.clinicalDate)||later(a.recordedAt,b.recordedAt)));
    setBudgets(all=>replaceOwned(all,id,data.budgets,(a,b)=>b.id-a.id));
    setPayments(all=>replaceOwned(all,id,data.payments??[],(a,b)=>later(a.paidOn,b.paidOn)||b.id-a.id));
    setAppointments(all=>replaceOwned(all,id,keepKnown(all,data.appointments),(a,b)=>iso(a.day).localeCompare(iso(b.day))));
    setPeriodontalExams(all=>({...all,...displayExams(data.periodontalExams)}));setToothStatuses(all=>({...all,...data.toothStatuses}));setLoadError("");
  },[applyClinicalLoad]);
  // La agenda semanal y la ficha comparten una lectura fresca de citas y eventos de Calendar.
  useEffect(()=>{if(section!=="Agenda")return;let alive=true;void fetch("/api/clinical",{cache:"no-store"}).then(async response=>{if(alive&&response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)}).catch(()=>undefined);return()=>{alive=false}},[section,refreshTick,applyClinicalLoad]);
  // Pacientes importados desde Configuración: se recarga la lista sin recargar la página.
  useEffect(()=>{const onImported=()=>{void fetch("/api/clinical",{cache:"no-store"}).then(async response=>{if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)}).catch(()=>undefined)};window.addEventListener("gd-patients-imported",onImported);window.addEventListener("gd-clinical-updated",onImported);return()=>{window.removeEventListener("gd-patients-imported",onImported);window.removeEventListener("gd-clinical-updated",onImported)}},[applyClinicalLoad]);

  const downloadClinicalRecords=useCallback(async(format:"json"|"md"="json")=>{
    setExporting(true);setExportError("");
    try{
      const response=await fetch(format==="md"?"/api/clinical/export?format=md":"/api/clinical/export",{cache:"no-store"});
      if(!response.ok){const data=await response.json() as {error?:string};throw new Error(data.error||"No se pudieron descargar las fichas.")}
      const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");
      link.href=url;link.download=`gestion-dental-pacientes-${chileToday().year}-${String(chileToday().month).padStart(2,"0")}-${String(chileToday().day).padStart(2,"0")}.${format}`;
      document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){setExportError(error instanceof Error?error.message:"No se pudieron descargar las fichas.")}
    finally{setExporting(false)}
  },[]);
  const [noteTitle,setNoteTitle]=useState(""),[noteBody,setNoteBody]=useState("");
  const [treeOpen,setTreeOpen]=useState(false),[controlFor,setControlFor]=useState<number|null>(null);
  const [dictationRequest,setDictationRequest]=useState<{nonce:number;text:string;patientId:number;ignoreCommand?:boolean;incorporate?:boolean}|null>(null);
  const editEvolution=useCallback(async(note:Note,title:string,body:string)=>{
    await persist({action:"updateEvolution",patientId:note.patientId,evolutionId:note.id,title,body});
    setNotes(previous=>previous.map(n=>n.id===note.id?{...n,title,body}:n));
    setChartMessage("Evolución corregida. El odontograma no cambia solo: revísalo si corregiste piezas.");
  },[persist]);
  const [showAnnulled,setShowAnnulled]=useState(false),[annulTarget,setAnnulTarget]=useState<Note|null>(null);
  /** Elimina definitivamente o anula (y opcionalmente reemplaza) una evolución tras la confirmación explícita del dentista. */
  const annulEvolution=useCallback(async(patientId:number,evolutionId:number,mode:RemovalMode,reason:string,replacement:AnnulReplacement|null)=>{
    const extra=replacement?{replacementTitle:replacement.title,replacementBody:replacement.body}:{};
    const result=await persist(mode==="delete"?{action:"deleteEvolution",patientId,evolutionId,confirm:"eliminar",...extra}:{action:"annulEvolution",patientId,evolutionId,reason,...extra}) as {revertedTeeth?:number[]|null;revertedLinks?:string[]|null};
    const response=await fetch("/api/clinical",{cache:"no-store"});
    if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse);
    const done=mode==="delete"?"Evolución eliminada":"Evolución anulada (visible con «Ver anuladas»)";
    const teeth=result?.revertedTeeth;
    const chartNote=teeth===null?" No se pudo verificar el odontograma: revísalo.":teeth?.length?` Se deshicieron sus cambios en el odontograma (${teeth.map(formatFdi).join(", ")}).`:"";
    const links=(result as {revertedLinks?:string[]|null})?.revertedLinks;
    const linkNote=links===null?" No se pudo verificar el endograma ni el periodontograma: revísalos.":links?.length?` También se deshizo lo que registró en: ${links.join(", ")}.`:"";
    setChartMessage(`${done}${replacement?" y nueva evolución guardada":""}.${chartNote}${linkNote} Los pagos no cambian solos.`);
    if(links?.some(item=>item.startsWith("endograma")))setEndoByPatient(previous=>{const next={...previous};delete next[patientId];return next});
  },[persist,applyClinicalLoad]);
  // Fecha para ver el odontograma «al día X» (null = hoy, editable). Se vuelve a hoy al cambiar de paciente.
  const [chartDate,setChartDate]=useState<string|null>(null);
  const [perioDate,setPerioDate]=useState<string|null>(null);
  const [endoDate,setEndoDate]=useState<string|null>(null),[endoDays,setEndoDays]=useState<string[]>([]),[endoPast,setEndoPast]=useState<EndoData|null>(null);
  useEffect(()=>{setChartDate(null);setPerioDate(null);setEndoDate(null);setEndoPast(null);setEndoDays([])},[selectedId]);
  useEffect(()=>{
    if(activeTab!=="endodoncia"||!selectedId)return;
    let live=true;
    fetch(`/api/endodontics?patientId=${selectedId}&versions=1`,{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{days?:string[]}>:null).then(r=>{if(live&&r?.days)setEndoDays(r.days)}).catch(()=>{});
    return()=>{live=false};
  },[activeTab,selectedId,endoByPatient]);
  useEffect(()=>{
    if(!endoDate||!selectedId){setEndoPast(null);return}
    let live=true;setEndoPast(null);
    fetch(`/api/endodontics?patientId=${selectedId}&at=${endoDate}`,{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{data?:EndoData}>:null).then(r=>{if(live&&r?.data)setEndoPast(r.data)}).catch(()=>{});
    return()=>{live=false};
  },[endoDate,selectedId]);
  const perioDay=(exam:PerioExam)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(exam.recordedAt));
  const readOnlyChart=useCallback(async()=>{throw new Error("Estás viendo una fecha pasada. Vuelve a «Hoy» para editar el odontograma.")},[]);
  const [voiceToolsReady,setVoiceToolsReady]=useState(false);
  const {numbering:voiceNumbering}=useDentalNumbering();
  const budgetVoiceRevision=useRef({snapshot:"",revision:""});
  const budgetVoiceOriginal=useRef<{budgetId:number;version:string}|null>(null);
  const budgetVoiceRequest=useRef<{revision:string;id:string;uncertain:boolean}|null>(null);
  const voicePaymentReview=useRef<{id:string;scope:string;patientId:number;budgetId:number;title:string;patientName:string;version:string;amount:number;method:string;concept:string;paidOn:string;paid:number;count:number;total:number;allocations:Allocation[];expires:number;stage:"ready"|"saving"|"uncertain"}|null>(null);

  const [budgetTitle,setBudgetTitle]=useState(""),[budgetItems,setBudgetItems]=useState<BudgetPlan["items"]>([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);
  const [budgetValidityDays,setBudgetValidityDays]=useState(DEFAULT_BUDGET_VALIDITY_DAYS);
  useEffect(()=>{let live=true;fetch("/api/preferencias",{cache:"no-store"}).then(r=>r.ok?r.json() as Promise<{budgetValidityDays?:number}>:null).then(d=>{if(live&&d?.budgetValidityDays)setBudgetValidityDays(d.budgetValidityDays)}).catch(()=>undefined);return ()=>{live=false}},[]);
  const [editingBudgetId,setEditingBudgetId]=useState<number|null>(null);
  const [alternativeParentBudgetId,setAlternativeParentBudgetId]=useState<number|null>(null);
  const bindBudgetDraft=(mode:BudgetDraftOrigin["mode"],budgetId:number|null=null,parentId:number|null=null,version:string|null=null,recover=false,voicePatientId?:number)=>{
    const owner=voicePatientId??selectedId;
    if(!/^[a-f0-9]{64}$/.test(budgetCreationScope)||budgetScopeRef.current!==budgetCreationScope||
      (voicePatientId===undefined ? selectedIdRef.current!==selectedId||!selectedId : !patients.some(p=>p.id===owner))){setChartMessage(DRAFT_IDENTITY_ERROR);return false;}
    if(quickBudgetOrigin.current||budgetOriginRef.current&&!(recover&&budgetOriginRef.current.patientId===selectedId&&budgetOriginRef.current.scope===budgetCreationScope)){setChartMessage("Hay un borrador conservado. Reanúdalo o descártalo antes de abrir otro.");return false;}
    const origin:BudgetDraftOrigin=Object.freeze({editorKey:crypto.randomUUID(),scope:budgetCreationScope,patientId:owner,mode,budgetId,parentId,version});
    budgetOriginRef.current=origin;setBudgetOrigin(origin);invalidateBudgetReview();budgetVoiceRequest.current=null;setFormError("");return true;
  };
  const checkDraftOrigin=(origin:BudgetDraftOrigin|null=budgetOriginRef.current)=>{
    if(!origin||budgetOriginRef.current!==origin||origin.scope!==budgetScopeRef.current||
      (budgetHiddenRef.current ? modalRef.current!==null : origin.patientId!==selectedIdRef.current||origin.mode!==modalRef.current))throw new Error(DRAFT_IDENTITY_ERROR);
    return origin;
  };
  const clearDraftOrigin=()=>{budgetOriginRef.current=null;budgetFromNizaRef.current=false;setBudgetOrigin(null);setBudgetHidden(false);invalidateBudgetReview();budgetVoiceOriginal.current=null;budgetVoiceRequest.current=null;};
  const [printingBudgetId,setPrintingBudgetId]=useState<number|null>(null);
  const [quickBudgetOpen,setQuickBudgetOpenState]=useState(false);
  const quickBudgetOrigin=useRef<{scope:string;patientId:number}|null>(null);
  const setQuickBudgetOpen=(open:boolean)=>{
    if(open){if(budgetOriginRef.current||quickBudgetOrigin.current){setChartMessage("Reanuda o descarta el borrador anterior antes de abrir otro.");return;}if(!/^[a-f0-9]{64}$/.test(budgetScopeRef.current)||selectedIdRef.current!==selectedId||!selectedId){setChartMessage(DRAFT_IDENTITY_ERROR);return;}quickBudgetOrigin.current={scope:budgetScopeRef.current,patientId:selectedId};}
    else quickBudgetOrigin.current=null;
    setQuickBudgetOpenState(open);
  };
  // A real space switch reloads the app. Ask before discarding unsaved content; never persist clinical drafts to browser storage.
  const prepareBudgetSpaceChange=useCallback(()=>{
    const draft=budgetOriginRef.current,quick=quickBudgetOrigin.current;
    if(savingRef.current){window.alert("Hay un guardado en curso. Comprueba su resultado antes de cambiar de clínica.");return false as const;}
    // Un borrador de Niza ya está en el servidor: cambiar de clínica no lo pierde, salvo cambios a mano aún sin llevar.
    const shown=shownDraft.current,persisted=!!shown&&draftSnapshot(budgetFormRef.current.title,budgetFormRef.current.items)===shown.snapshot;
    if(((draft&&!persisted)||quick)&&!window.confirm("Cambiar de clínica recarga la aplicación. ¿Descartar el borrador no guardado y cambiar? Los presupuestos guardados se conservan."))return false as const;
    return ()=>{
      if(draft&&budgetOriginRef.current===draft){clearDraftOrigin();if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);}
      if(quick&&quickBudgetOrigin.current===quick){quickBudgetOrigin.current=null;setQuickBudgetOpenState(false);}
    };
  },[]);
  useEffect(()=>{const onLeave=(event:BeforeUnloadEvent)=>{if(budgetOriginRef.current||quickBudgetOrigin.current){event.preventDefault();event.returnValue="";}};window.addEventListener("beforeunload",onLeave);return()=>window.removeEventListener("beforeunload",onLeave)},[]);
  const [trashVersion,setTrashVersion]=useState(0);
  const [paymentBudgetId,setPaymentBudgetId]=useState<number|null>(null),[paymentPreselect,setPaymentPreselect]=useState<number[]>([]);
  const [editingAppointmentId,setEditingAppointmentId]=useState<number|null>(null);
  const [apptDate,setApptDate]=useState(""),[apptTime,setApptTime]=useState(""),[apptReason,setApptReason]=useState("");
  const [apptEnd,setApptEnd]=useState<{end:string;was:number|null}>({end:"",was:null});
  const apptDateRef=useRef<HTMLInputElement|null>(null),apptTimeRef=useRef<HTMLInputElement|null>(null);
  const patient=patientsById.get(selectedId)??null;
  const paymentLinkPatient=paymentLinkPatientId===null?null:patientsById.get(paymentLinkPatientId)??null;
  const paymentLinkBudgets = useMemo(() => paymentLinkPatient?budgets.filter(b=>b.patientId===paymentLinkPatient.id&&!b.isAlternative&&!/anul|rechaz/i.test(b.status)).sort((a,b)=>b.id-a.id).map(b=>({id:b.id,patientId:b.patientId,title:b.title,date:b.date,status:b.status,items:b.items,isAlternative:b.isAlternative,parentBudgetId:b.parentBudgetId,paid:payments.filter(payment=>payment.patientId===b.patientId&&payment.budgetId===b.id).reduce((total,payment)=>total+payment.amount,0)})):[], [paymentLinkPatient, budgets, payments]);
  const patientValidation=validatePatientDraft({name,birthDate,rut,docType,phone,email,reason});
  const selectedPerio = useMemo(() => summarizePerio(periodontalExams[selectedId]?.[0]), [periodontalExams, selectedId]);
  const {patientImages, orthoImages, endoImages} = useMemo(() => {
    const patientImages: ClinicalImage[] = [], orthoImages: ClinicalImage[] = [], endoImages: ClinicalImage[] = [];
    for (const image of clinicalImages) {
      if (image.patientId !== selectedId) continue;
      if (image.kind.endsWith("ortodoncia")) orthoImages.push(image);
      else if (image.kind === "RX endodoncia") endoImages.push(image);
      else patientImages.push(image);
    }
    return {patientImages, orthoImages, endoImages};
  }, [clinicalImages, selectedId]);
  const endoData=endoByPatient[selectedId];
  const endoMarks=useMemo(()=>endoData?endoMarksByTooth(endoData):{},[endoData]);
  const perioAlerts = useMemo(() => patients.map(p=>({patient:p,summary:summarizePerio(periodontalExams[p.id]?.[0]),date:periodontalExams[p.id]?.[0]?.recordedAt})).filter(item=>item.summary.attention>0), [patients, periodontalExams]);
  const matchPatients=(text:string)=>{
    const query=text.trim();
    if(!query)return patients;
    const nameQuery=query.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es");
    const rutQuery=/\d/.test(query)?rutParts(query):"";
    const bestNameMatches=bestStoredNameMatches(query,patients);
    if(!rutQuery&&bestNameMatches.length)return bestNameMatches;
    return patients.filter(p=>p.name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es").includes(nameQuery)||(rutQuery!==""&&p.rut!==""&&rutParts(p.rut).includes(rutQuery)));
  };
  const filteredPatients=useMemo(()=>matchPatients(search),[patients,search]);
  const budgetPatients=useMemo(()=>matchPatients(budgetSearch),[patients,budgetSearch]);
  // Las anuladas (error clínico) se ocultan y se ven tachadas con «Ver anuladas»; las eliminadas por error del sistema ya no existen.
  const liveNotes=useMemo(()=>notes.filter(n=>n.status!=="anulada"),[notes]);
  const patientNotesAll = useMemo(() => notes.filter(n => n.patientId === selectedId), [notes, selectedId]);
  const patientNotes = useMemo(() => patientNotesAll.filter(n => n.status !== "anulada"), [patientNotesAll]);
  const annulledCount = patientNotesAll.length - patientNotes.length;
  const patientBudgets = useMemo(() => budgets.filter(b => b.patientId === selectedId), [budgets, selectedId]);
  const patientPayments = useMemo(() => payments.filter(p => p.patientId === selectedId), [payments, selectedId]);
  const printingBudget=patientBudgets.find(b=>b.id===printingBudgetId)??null;
  const plannedTeeth = useMemo(() => plannedByTooth(patientBudgets), [patientBudgets]);
  const milestones = useMemo(() => evolutionMilestones(patientNotes), [patientNotes]);
  // Tratamientos por pieza con estado (planificado / en curso / realizado), derivados del plan y de los procedimientos de las evoluciones.
  const toothTreatmentMap = useMemo(() => toothTreatments(milestones.filter(e=>/:proc\d+$/.test(e.id)).map(e=>({tooth:e.tooth,date:e.clinicalDate,text:e.detail??e.title??"",noteId:e.sourceEvolutionId})),Object.entries(plannedTeeth).flatMap(([tooth,items])=>items.map(item=>({...item,tooth:Number(tooth)})))), [milestones, plannedTeeth]);
  const paymentTargetBudget=patientBudgets.find(b=>b.id===paymentBudgetId)??null;
  const paymentTargetPaid=paymentTargetBudget?patientPayments.filter(p=>p.budgetId===paymentTargetBudget.id).reduce((sum,p)=>sum+p.amount,0):0;
  const ownNoteTeeth = useMemo(() => [...new Set(patientNotes.flatMap(note=>toothOfTitle(note.title)??[]))].filter(tooth=>toothNotes(patientNotes,tooth,toothStatuses[selectedId]?.history??[]).own.length>0), [patientNotes, toothStatuses, selectedId]);
  const toothEvolutionHistory = useMemo<ToothHistoryEvent[]>(() => (patientNotes.flatMap(note=>(note.diagnoses??[]).filter(diagnosis=>diagnosis.tooth!==null).map((diagnosis,index)=>({
    id:`diagnosis:${note.id}:${diagnosis.id??index}`,
    tooth:diagnosis.tooth as number,
    recordedAt:note.recordedAt??(note.clinicalDate?`${note.clinicalDate}T12:00:00.000Z`:""),
    clinicalDate:note.clinicalDate,
    eventType:"diagnosis" as const,
    source:"evolution" as const,
    sourceEvolutionId:note.id,
    title:diagnosis.title,
    detail:[diagnosis.code?`CIE-11 ${diagnosis.code}`:"",(diagnosis as {icd10?:string}).icd10?`CIE-10 ${(diagnosis as {icd10?:string}).icd10}`:"",diagnosis.findings].filter(Boolean).join(" · "),
  }))) as ToothHistoryEvent[]).concat(milestones,endoMilestones(endoData?.cases??[],patientNotes)), [patientNotes, milestones, endoData]);
  // Mismo orden y nombres que el mapa de pantallas (lib/speakdent-map.ts); tests/niza-mapa-estado.test.mjs lo comprueba.
  const nav=([{name:"Inicio",icon:HomeIcon},{name:"Resumen",icon:LayoutDashboard},{name:"Dashboard",icon:BarChart3},{name:"Pacientes",icon:Users},{name:"Agenda",icon:CalendarDays},{name:"Controles",icon:BellRing},{name:"Presupuestos",icon:Wallet},{name:"Caja",icon:Banknote},{name:"Finanzas y Auditoría",icon:BarChart3},{name:"Pagos",icon:CreditCard},{name:"Imagenología recibida",icon:Inbox},{name:"Exámenes y pases",icon:ClipboardPlus},{name:"Aranceles",icon:Receipt},{name:"Configuración",icon:Settings},{name:"Documentación",icon:FileText},{name:"Inventario",icon:Boxes}]).filter(item=>navAllowed(spaceRole,item.name));
  const goHome=()=>{setSection("Inicio");setNavigationHistory([]);setMobileNav(false)};
  const navigateTo=(destination:string,id=selectedId,tab=activeTab)=>{
    setLinkNotice("");
    const next=destination==="Ficha clínica"&&!patients.some(item=>item.id===id)?"Pacientes":destination;
    if(section!==next||next==="Ficha clínica"&&(selectedId!==id||activeTab!==tab))setNavigationHistory(previous=>[...previous.slice(-19),{section,patientId:selectedId,tab:activeTab}]);
    setSelectedId(id);setActiveTab(tab);setSection(next);setMobileNav(false);
  };
  const openSection=(destination:string)=>{if(destination==="Pagos"){if(section==="Ficha clínica"&&patient)setPaymentLinkPatientId(patient.id);else if(section!=="Pagos")setPaymentLinkPatientId(null);setPaymentLinkBudgetId(null)}if(destination==="Imagenología recibida"||destination==="Exámenes y pases")void refreshImagingInboxCount();return destination==="Inicio"?goHome():navigateTo(destination)};
  const openPatient=(id:number,tab="evoluciones")=>navigateTo("Ficha clínica",id,tab);
  const openAgendaPatient=(id:number)=>{openPatient(id);window.requestAnimationFrame(()=>window.scrollTo(0,0))};
  // Pantalla actual para Niza: cada herramienta le devuelve dónde quedó (sección, pestaña y ficha).
  const liveScreen=section==="Ficha clínica"&&patient?{section,tab:PATIENT_TABS.find(item=>item.value===activeTab)?.label??activeTab,patient:patient.name,patientId:patient.id,patientSafety:{birthDate:patient.birthDate,allergies:patient.allergies,history:patient.history}}:{section};
  // Asistente de voz: muestra la sección o la ficha pedida, con los mismos permisos que el menú.
  const liveNavigate=(target:LiveNavigation)=>{
    if(target.kind==="received_file"){
      const section=target.mode==="medico"?"Exámenes y pases":"Imagenología recibida";
      if(!navAllowed(spaceRole,section))return {shown:false,message:`No tienes acceso a «${section}».`};
      setVoiceInboxFocus({imageId:target.imageId,mode:target.mode,nonce:Date.now()});
      openSection(section);
      return {shown:true,message:`Abriendo el archivo seleccionado en «${section}».`};
    }
    if(target.kind==="section"){
      if(!navAllowed(spaceRole,target.section))return {shown:false,message:`No tienes acceso a «${target.section}».`};
      if(target.section==="Pacientes" && target.search!==undefined)setSearch(target.search);
      openSection(target.section);return {shown:true,message:`Mostrando ${target.section}.`};
    }
    if(target.kind==="agenda"||target.kind==="agenda_shift"){
      if(!navAllowed(spaceRole,"Agenda"))return {shown:false,message:"No tienes acceso a la agenda."};
      const next=target.kind==="agenda"?target.day:addDays(agendaView==="semana"?weekStart:voiceAgendaDay,(target.direction==="next"?1:-1)*(target.unit==="week"?7:1));
      setVoiceAgendaDay(next);setWeekStart(mondayOfAgendaWeek(next));
      chooseAgendaView(target.kind==="agenda"?(target.view==="week"?"semana":"box"):(agendaView==="semana"?"semana":"box"));
      openSection("Agenda");
      return {shown:true,message:`Mostrando la agenda ${target.kind==="agenda"&&target.view==="week"||target.kind==="agenda_shift"&&agendaView==="semana"?"semanal":"diaria"} del ${next}.`};
    }
    const found=patients.find(item=>item.id===target.patientId);
    if(!found)return {shown:false,recordReason:"record_absent" as const,message:"Esa ficha no está entre los pacientes cargados en pantalla."};
    if(!tabAllowed(spaceRole,target.tab))return {shown:false,recordReason:"record_access" as const,message:"No tienes acceso a esa pestaña de la ficha."};
    if(target.tab==="imagenes"&&target.imageId!==undefined){
      setVoiceToothFocus(null);
      const ownImages=clinicalImages.filter(image=>image.patientId===found.id&&!image.kind.endsWith("ortodoncia")&&image.kind!=="RX endodoncia");
      const image=imageForVoice(ownImages,target.imageId);
      if(!image)return {shown:false,recordReason:"record_no_image" as const,message:"Esa imagen no está en la ficha cargada. Vuelve a consultar list_patient_images."};
      setVoiceImageFocus({patientId:found.id,imageId:image.id,nonce:Date.now()});
      openPatient(found.id,"imagenes");
      return {shown:true,imageId:image.id,message:`Abriendo ${image.kind} «${image.name}» de ${found.name} en el visor.`};
    }
    setVoiceImageFocus(null);
    if(target.tooth!==undefined){
      setVoiceToothFocus({patientId:found.id,tab:target.tab,tooth:target.tooth,nonce:Date.now()});
      openPatient(found.id,target.tab);
      return {shown:true,message:`Mostrando el odontograma de ${found.name}, con la pieza ${nizaToothLabel(target.tooth)} seleccionada.`};
    }
    setVoiceToothFocus(null);
    openPatient(found.id,target.tab);
    if(target.expandAll||target.evolutionIds?.length){
      const own=new Set(notes.filter(note=>note.patientId===found.id).map(note=>note.id));
      const ids=(target.evolutionIds??[]).filter(id=>own.has(id));
      if(!target.expandAll&&!ids.length)return {shown:false,recordReason:"record_no_notes" as const,message:`Abrí la ficha de ${found.name}, pero esas evoluciones no están en ella.`};
      setEvolutionFocus({ids,all:target.expandAll,nonce:Date.now()});
      return {shown:true,message:target.expandAll?`Mostrando todas las evoluciones de ${found.name}, desplegadas.`:`Mostrando ${ids.length===1?"la evolución pedida":`${ids.length} evoluciones`} de ${found.name}.`};
    }
    setEvolutionFocus(null);
    return {shown:true,message:`Mostrando ${PATIENT_TABS.find(tab=>tab.value===target.tab)?.label??"la ficha"} de ${found.name}.`};
  };
  // «Llévame ahí» de la Ayuda: las pestañas de la ficha necesitan un paciente abierto; si no lo hay, se elige primero.
  const goFromHelp=(go:HelpGo)=>{
    if("section" in go){openSection(go.section);return;}
    if(section==="Ficha clínica"&&patient){openPatient(patient.id,go.tab);return;}
    openSection("Pacientes");setLinkNotice(`Elige un paciente y abre la pestaña «${go.label}».`);
  };
  // Dictado desde Inicio: la ficha ya fue elegida (o creada) y confirmada; se abre y la IA corrige el texto allí.
  const openDictatedPatient=async(id:number,text:string,options?:{ignoreCommand?:boolean;incorporate?:boolean;identity?:DictatedIdentity})=>{
    const identity=options?.identity;
    const selected=patients.find(item=>item.id===id);
    const notices:string[]=[];
    if(identity&&selected){
      const nameMatches=!identity.name||nameSimilarity(identity.name,selected.name)>=0.5;
      if(!nameMatches)notices.push("El nombre dictado no coincide con la ficha. No se completaron datos personales.");
      else{
        const updates:Record<string,string>={};
        const cleanRutValue=(value:string)=>value.toUpperCase().replace(/[^0-9K]/g,"");
        const dictatedRut=identity.rut;
        if(dictatedRut&&identity.rutValid&&validRut(dictatedRut)){
          if(selected.rut&&cleanRutValue(selected.rut)!==cleanRutValue(dictatedRut))notices.push("El RUT dictado difiere del RUT registrado; no se sobrescribió.");
          else if(!selected.rut&&!patients.some(item=>item.id!==id&&cleanRutValue(item.rut||"")===cleanRutValue(dictatedRut)))updates.rut=dictatedRut;
          else if(!selected.rut)notices.push("Ese RUT ya está asociado a otra ficha; no se guardó.");
        }
        if(identity.birthDate&&ageFromBirthDate(identity.birthDate)!==null){
          if(selected.birthDate&&selected.birthDate!==identity.birthDate)notices.push("La fecha de nacimiento dictada difiere de la registrada; no se sobrescribió.");
          else if(!selected.birthDate)updates.birthDate=identity.birthDate;
        }
        if(identity.phone&&validPhone(identity.phone)){
          const same=selected.phone.replace(/\D/g,"")===identity.phone.replace(/\D/g,"");
          if(selected.phone&&!same)notices.push("El teléfono dictado difiere del registrado; no se sobrescribió.");
          else if(!selected.phone)updates.phone=identity.phone;
        }
        if(identity.email&&validEmail(identity.email)){
          const same=selected.email.trim().toLowerCase()===identity.email.trim().toLowerCase();
          if(selected.email&&!same)notices.push("El correo dictado difiere del registrado; no se sobrescribió.");
          else if(!selected.email)updates.email=identity.email;
        }
        if(Object.keys(updates).length){
          try{
            const saved=await persist({action:"updatePatient",patientId:id,...updates});
            if(saved.patient)setPatients(previous=>previous.map(item=>item.id===id?{...item,...saved.patient,intakeCompleted:item.intakeCompleted}:item));
          }catch{
            notices.push("No se pudieron completar automáticamente todos los datos personales. La atención seguirá y nada del dictado se pierde.");
          }
        }
      }
    }
    if(notices.length)setChartMessage(notices.join(" "));
    setNavigationHistory(previous=>[...previous.slice(-19),{section,patientId:selectedId,tab:activeTab}]);
    setSelectedId(id);setActiveTab("evoluciones");setSection("Ficha clínica");setMobileNav(false);
    if(text.trim().length>=3)setDictationRequest({nonce:Date.now(),text:text.trim(),patientId:id,...(options?.ignoreCommand?{ignoreCommand:true}:{}),...(options?.incorporate?{incorporate:true}:{})});
  };
  // «Crear paciente» dictado: abre el formulario vacío; los datos sensibles se escriben a mano. Si el dictado traía la atención, se lleva a la ficha nueva al guardar.
  const pendingDictationRef=useRef("");
  const openNewPatientForm=(text:string)=>{newPatientSkippedRef.current=[];newPatientMissRef.current={};newPatientQuickRef.current=false;resetModal();pendingDictationRef.current=text;patientDraftRef.current={name:"",birthDate:"",rut:"",phone:"",email:"",reason:""};modalRef.current="patient";setPatientAttemptedSave(false);setPatientError("");setModal("patient");setMobileNav(false);window.setTimeout(()=>nameRef.current?.focus(),50)};
  const choosePendingPatientIntake=(intakeId:number,intakeOverride?:PendingPatientIntake)=>{
    const intake=intakeOverride??pendingPatientIntakes.find(item=>item.id===intakeId);
    if(!intake)return;
    setSelectedPatientIntakeId(intake.id);
    const rut=displayDocument(intake.rut,"rut");
    setName(intake.name);setBirthDate(intake.birthDate);setRut(rut);setDocType("rut");setPhone(intake.phone);setEmail(intake.email);
    patientDraftRef.current={name:intake.name,birthDate:intake.birthDate,rut,docType:"rut",phone:intake.phone,email:intake.email,reason};
    if(intake.extra){const{commune,region,city,occupation,nationality}=intake.extra;changeAddress({commune});changeProfile({region,city,occupation,nationality})}
    setPatientAttemptedSave(false);setPatientError("");
  };
  const sharePublicIntakeOnWhatsApp=async()=>{
    const shareWindow=window.open("about:blank","_blank");
    try{
      const response=await fetch("/api/ingreso-paciente/publico",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      const data=await response.json() as {url?:string;invite?:string;error?:string};
      if(!response.ok||!data.url)throw new Error(data.error||"No se pudo preparar el enlace de preingreso.");
      const message=intakeInviteMessage(data.url,data.invite);
      const shareUrl=`https://wa.me/?text=${encodeURIComponent(message)}`;
      if(shareWindow){shareWindow.opener=null;shareWindow.location.replace(shareUrl);}
      else window.location.assign(shareUrl);
    }catch{
      shareWindow?.close();
      setPatientIntakePublicOpen(true);
    }
  };
  const refreshPendingPatientIntakes=async():Promise<PendingPatientIntake[]|null>=>{
    setRefreshingPatientIntakes(true);
    try{
      const response=await fetch("/api/clinical",{cache:"no-store"});
      const data=await response.json().catch(()=>({})) as ClinicalLoadResponse;
      if(!response.ok)throw new Error(data.error||"No se pudieron actualizar los preingresos.");
      const received=data.pendingPatientIntakes??[];
      setPendingPatientIntakes(received);
      if(selectedPatientIntakeId&&!received.some(intake=>intake.id===selectedPatientIntakeId))setSelectedPatientIntakeId(null);
      return received;
    }catch(error){setPatientError(error instanceof Error?error.message:"No se pudieron actualizar los preingresos.");return null;}
    finally{setRefreshingPatientIntakes(false);}
  };
  // El contador de «Preingreso» y su aviso se revisan solos: cada minuto con la pestaña a la vista (y al volver a ella);
  // con la pestaña oculta, cada 3 minutos, para que el título de la pestaña avise sin cargar el servidor. Sin recargar toda la ficha.
  useEffect(()=>{
    if(!viewerEmail||needsRegistration||spaceRole==="asistente")return;
    let live=true,hiddenTicks=0;
    const check=async()=>{
      if(document.visibilityState!=="visible"){hiddenTicks+=1;if(hiddenTicks%3!==0)return}else hiddenTicks=0;
      try{
        const response=await fetch("/api/ingreso-paciente/pendientes",{cache:"no-store"});
        if(!response.ok)return;
        const data=await response.json() as {pendingPatientIntakes?:PendingPatientIntake[]};
        const received=data.pendingPatientIntakes;
        if(!live||!received)return;
        setPendingPatientIntakes(current=>current.length===received.length&&current.every((item,index)=>item.id===received[index].id)?current:received);
        setSelectedPatientIntakeId(current=>current&&!received.some(intake=>intake.id===current)?null:current);
      }catch{/* sin conexión: se vuelve a intentar en el próximo ciclo */}
    };
    const timer=window.setInterval(()=>void check(),60_000);
    document.addEventListener("visibilitychange",check);
    return()=>{live=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",check)};
  },[viewerEmail,needsRegistration,spaceRole]);
  // Aviso de preingreso recibido: banner en cualquier sección (solo nombre y hora), sonido opcional por equipo.
  const [intakeAlertDismissed,setIntakeAlertDismissed]=useState<number[]>([]),[intakeAlertSound,setIntakeAlertSound]=useState(false);
  const intakeAlertSeenRef=useRef<number[]|null>(null);
  // Reloj de cada minuto: el banner deja de anunciar lo que pasó la ventana de 12 h aunque la lista no cambie.
  const [intakeAlertNow,setIntakeAlertNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setIntakeAlertNow(Date.now()),60_000);return()=>window.clearInterval(timer)},[]);
  useEffect(()=>{try{setIntakeAlertDismissed(readDismissed(window.localStorage.getItem(INTAKE_ALERT_DISMISSED_KEY)));setIntakeAlertSound(window.localStorage.getItem(INTAKE_ALERT_SOUND_KEY)==="1")}catch{/* Safari privado */}},[]);
  const intakeAlerts=useMemo(()=>!viewerEmail||needsRegistration||spaceRole==="asistente"?[]:intakesToAnnounce(pendingPatientIntakes,intakeAlertDismissed,intakeAlertNow),[pendingPatientIntakes,intakeAlertDismissed,intakeAlertNow,viewerEmail,needsRegistration,spaceRole]);
  useEffect(()=>{
    if(loading)return;
    const arrived=newArrivals(intakeAlertSeenRef.current,intakeAlerts);
    intakeAlertSeenRef.current=pendingPatientIntakes.map(item=>item.id);
    if(arrived.length&&intakeAlertSound)playIntakeChime();
  },[loading,pendingPatientIntakes,intakeAlerts,intakeAlertSound]);
  const dismissIntakeAlerts=()=>{const next=addDismissed(intakeAlertDismissed,intakeAlerts.map(item=>item.id));setIntakeAlertDismissed(next);try{window.localStorage.setItem(INTAKE_ALERT_DISMISSED_KEY,JSON.stringify(next))}catch{/* Safari privado */}};
  const toggleIntakeAlertSound=()=>{const next=!intakeAlertSound;setIntakeAlertSound(next);try{window.localStorage.setItem(INTAKE_ALERT_SOUND_KEY,next?"1":"0")}catch{/* Safari privado */}if(next)playIntakeChime()};
  // Abre por la misma vía que «Preingresos recibidos»: recarga el preingreso completo (con la declaración de salud) antes de elegirlo.
  const openIntakeFromAlert=(item:IntakeAlertItem)=>void openReceivedPatientIntake(intakeAlerts.length>1?undefined:item.id);
  // Recordatorios personales (panel de Inicio, ventana amarilla con voz y Niza).
  const reminders=useReminders(!!viewerEmail&&!needsRegistration);
  // Elimina un preingreso pendiente (p. ej. de prueba): borra los datos que envió el paciente. Pide confirmar; no toca fichas.
  const [discardingIntakeId,setDiscardingIntakeId]=useState<number|null>(null),[intakeDiscardError,setIntakeDiscardError]=useState("");
  const discardPatientIntake=async(intake:PendingPatientIntake)=>{
    if(!window.confirm(`¿Eliminar el preingreso de ${intake.name}?\nSe borran los datos que envió el paciente. No se puede deshacer y no afecta a ninguna ficha.`))return;
    setDiscardingIntakeId(intake.id);setIntakeDiscardError("");
    try{
      const response=await fetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"discardPatientIntake",intakeId:intake.id})});
      const data=await response.json() as {error?:string};
      if(!response.ok){void refreshPendingPatientIntakes();throw new Error(data.error||"No se pudo eliminar el preingreso.")}
      setPendingPatientIntakes(previous=>previous.filter(item=>item.id!==intake.id));
      if(selectedPatientIntakeId===intake.id){setSelectedPatientIntakeId(null);setName("");setBirthDate("");setRut("");setPhone("");setEmail("");patientDraftRef.current={name:"",birthDate:"",rut:"",phone:"",email:"",reason}}
    }catch(error){setIntakeDiscardError(error instanceof Error?error.message:"No se pudo eliminar el preingreso.")}
    finally{setDiscardingIntakeId(null)}
  };
  const openReceivedPatientIntake=async(intakeId?:number)=>{
    openNewPatientForm("");
    const received=await refreshPendingPatientIntakes();
    if(!received)return;
    window.setTimeout(()=>{
      const chosen=intakeId?received.find(item=>item.id===intakeId):undefined;
      if(chosen)choosePendingPatientIntake(chosen.id,chosen);
      else if(received.length===1)choosePendingPatientIntake(received[0].id,received[0]);
      else if(received.length>1)document.getElementById("patient-intake-select")?.focus();
    },80);
  };
  const createDictatedPatient=async(fields:NewPatientFields)=>{
    if(!hasMinimumPatientName(fields.name))throw new Error("Escribe al menos el nombre y un apellido.");
    const data=await persist({action:"createPatient",name:fields.name.trim(),birthDate:fields.birthDate,rut:displayDocument(fields.rut,asDocumentType(fields.documentType)),documentType:asDocumentType(fields.documentType),phone:fields.phone.trim(),email:fields.email.trim()});
    if(!data.patient)throw new Error("No se pudo crear el paciente.");
    const created=data.patient as Patient;
    setPatients(previous=>[created,...previous.filter(item=>item.id!==created.id)]);
    return created.id;
  };
  // URL ⇄ navegación: cada ficha/pestaña/sección queda en el historial del navegador (Atrás de Safari iOS).
  const [linkNotice,setLinkNotice]=useState("");
  const urlReadyRef=useRef(false);
  const applyUrl=useCallback((parsed:ParsedAppUrl)=>{
    const view=resolveAppUrl(parsed,new Set(patients.map(item=>item.id)),selectedId);
    setSelectedId(view.patientId);setActiveTab(view.tab);setSection(view.section);setMobileNav(false);
    setLinkNotice(view.notFound?"No encontramos esa ficha en tu cuenta. Elige un paciente de la lista.":"");
    return view;
  },[patients,selectedId]);
  const applyUrlRef=useRef(applyUrl);
  useEffect(()=>{applyUrlRef.current=applyUrl},[applyUrl]);
  useEffect(()=>{
    if(loading||loadError||urlReadyRef.current)return;
    const driveOutcome=new URLSearchParams(window.location.search).get("drive");
    if(driveOutcome?.startsWith("calendar-notifications-")){try{window.sessionStorage.setItem("speakdent-calendar-notifications-result",driveOutcome)}catch{/* almacenamiento no disponible */}}
    const parsed=parseAppUrl(window.location.search);
    const view=applyUrlRef.current(parsed);
    // Normaliza la URL de entrada (p. ej. un id que no es de esta cuenta) sin crear una entrada de historial.
    window.history.replaceState({gd:true},"",buildAppUrl(view));
    urlReadyRef.current=true;
    setRecordsReady(true); // Junto con la ficha del enlace: Niza parte con la pantalla definitiva.
  },[loading,loadError]);
  useEffect(()=>{
    if(!urlReadyRef.current)return;
    const url=buildAppUrl({section,patientId:selectedId,tab:activeTab});
    const current=window.location.pathname+window.location.search;
    if(current!==url)window.history.pushState({gd:true},"",url);
  },[section,selectedId,activeTab]);
  useEffect(()=>{
    const onPop=()=>{if(!urlReadyRef.current)return;applyUrlRef.current(parseAppUrl(window.location.search));setNavigationHistory(history=>history.slice(0,-1))};
    window.addEventListener("popstate",onPop);
    return()=>window.removeEventListener("popstate",onPop);
  },[]);
  const tabPatientName=patient?.name;
  useEffect(()=>{document.title=speakDentTabTitle(section,tabPatientName,intakeAlerts.length);return ()=>{document.title=SPEAKDENT_TITLE}},[section,tabPatientName,intakeAlerts.length]);
  const headerRef=useRef<HTMLElement|null>(null),[headerHeight,setHeaderHeight]=useState(76);
  useEffect(()=>{
    const element=headerRef.current;if(!element)return;
    const update=()=>setHeaderHeight(element.offsetHeight);update();
    const observer=new ResizeObserver(update);observer.observe(element);
    return()=>observer.disconnect();
  },[]);
  const goBack=()=>{
    const previous=navigationHistory.at(-1);
    if(!previous){goHome();return}
    setNavigationHistory(history=>history.slice(0,-1));
    setSelectedId(previous.patientId);setActiveTab(previous.tab);setSection(previous.section);setMobileNav(false);
  };
  const addImages=async(files:File[],kind:ClinicalImage["kind"],note:string,tooth:number|null=null)=>{
    const {prepareImageUpload}=await import("@/lib/image-compress");
    for(const original of files){
      const {file,thumb}=await prepareImageUpload(original);
      const data=new FormData();data.set("file",file);data.set("name",file.name);data.set("patientId",String(selectedId));data.set("kind",kind);data.set("note",note);if(tooth!==null)data.set("tooth",String(tooth));if(thumb)data.set("thumb",thumb,"miniatura.jpg");
      const response=await fetch("/api/images",{method:"POST",body:data});
      const result=await response.json() as {error?:string;image:ClinicalImage};
      if(!response.ok)throw new Error(result.error||"No se pudo guardar la imagen.");
      setClinicalImages(previous=>[result.image,...previous]);
    }
    requestDriveBackup(selectedId);
  };
  const saveEndo=async(next:EndoData,patientId=selectedId,expectedBudgetScope?:string)=>{
    const response=await fetch("/api/endodontics",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId,data:next,expectedBudgetScope})});
    const result=await response.json() as {data?:EndoData;error?:string};
    if(!response.ok||!result.data)throw new Error(result.error||"No se pudo guardar el endograma.");
    setEndoByPatient(previous=>({...previous,[patientId]:result.data!}));
    return result.data;
  };
  const setPriorEndo=async(tooth:number,on:boolean,year="")=>{
    const base=endoByPatient[selectedId];
    if(!base)throw new Error("El endograma aún no carga; espera un momento.");
    const rest=base.cases.filter(c=>!(c.tooth===tooth&&c.prior));
    const day=new Date().toISOString().slice(0,10);
    await saveEndo({...base,cases:on?[...rest,priorCase(crypto.randomUUID(),tooth,day,year)]:rest});
  };
  const setPriorEndos=async(items:{tooth:number;year:string}[])=>{
    const base=endoByPatient[selectedId];
    if(!base)throw new Error("El endograma aún no carga; espera un momento.");
    const teeth=new Set(items.map(item=>item.tooth));
    const rest=base.cases.filter(c=>!(c.prior&&teeth.has(c.tooth)));
    const day=new Date().toISOString().slice(0,10);
    if(selectedIdRef.current!==selectedId||!budgetCreationScope||budgetScopeRef.current!==budgetCreationScope)throw new Error("Cambió la ficha o el espacio antes del guardado.");
    await saveEndo({...base,cases:[...rest,...items.map(item=>priorCase(crypto.randomUUID(),item.tooth,day,item.year))]},selectedId,budgetCreationScope);
  };
  const uploadOrthoImage=async(original:File,kind:"Foto ortodoncia"|"RX ortodoncia"|"RX endodoncia"|"Producto biomédico"|"Radiografía"|"Captura CBCT"|"Foto clínica",note:string)=>{
    const patientId=selectedId;
    const {prepareImageUpload}=await import("@/lib/image-compress");
    // La letra de una etiqueta es pequeña: su foto conserva más resolución para poder leerla.
    const {file,thumb}=await prepareImageUpload(original,kind==="Producto biomédico"?2400:undefined);
    const data=new FormData();data.set("file",file);data.set("name",file.name);data.set("patientId",String(patientId));data.set("kind",kind);data.set("note",note);if(thumb)data.set("thumb",thumb,"miniatura.jpg");
    const response=await fetch("/api/images",{method:"POST",body:data});
    const result=await response.json() as {error?:string;image:ClinicalImage};
    if(!response.ok)throw new Error(result.error||"No se pudo guardar la imagen.");
    setClinicalImages(previous=>[result.image,...previous]);
    requestDriveBackup(patientId);
    return result.image;
  };
  const orthoRequests=useRef(new Map<string,string>());
  const addOrthoNote=async(title:string,body:string,clinicalDate:string,link?:{kind:string;ref:string})=>{
    const patientId=selectedId;
    const key=JSON.stringify([budgetCreationScope,patientId,title,body,clinicalDate,link]);
    const requestId=orthoRequests.current.get(key)??crypto.randomUUID();
    orthoRequests.current.set(key,requestId);
    const noteData=await persist({action:"addNote",patientId,title,body,clinicalDate,requestId,expectedBudgetScope:budgetCreationScope,...(link?{link}:{})});
    orthoRequests.current.delete(key);
    setNotes(previous=>[noteData.note,...previous.filter(n=>n.id!==noteData.note.id)]);
  };
  const removeImage=async(id:number)=>{
    const response=await fetch("/api/images/"+id,{method:"DELETE"});
    const result=await response.json() as {error?:string};
    if(!response.ok)throw new Error(result.error||"No se pudo quitar la imagen.");
    setClinicalImages(previous=>previous.filter(item=>item.id!==id));
    requestDriveBackup(selectedId);
  };
  const productImageGone=(id:number)=>{setClinicalImages(previous=>previous.filter(item=>item.id!==id));requestDriveBackup(selectedId)};
  const updateTooth=async(tooth:number,status:string)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Estado del odontograma",details:[`Pieza FDI ${formatFdi(tooth)}: ${toothStatuses[selectedId]?.teeth[tooth]||"Sin hallazgos"} → ${status}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"setToothStatus",patientId:selectedId,tooth,status});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const removeToothLesion=async(tooth:number,status:string)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Estado del odontograma",details:[`Pieza FDI ${formatFdi(tooth)}: se quita «${status}».`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"removeToothLesion",patientId:selectedId,tooth,status});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const deleteToothEvent=async(tooth:number,eventId:string,title:string)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Eliminar hito de la pieza",details:[`Pieza FDI ${formatFdi(tooth)}: se quitará «${title}» de su historial. El estado actual de la pieza no cambia.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"deleteToothHistoryEvent",patientId:selectedId,eventId});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  /** La pieza quedó sin nada: con la confirmación del profesional se quita también su evolución. */
  const removeToothEvolution=async(tooth:number)=>{
    const patientId=selectedId,chart=toothStatuses[patientId]??emptyOdontogram(),{own,kept}=toothNotes(patientNotes,tooth,chart.history??[]);
    const events=removableEvents(chart,tooth,own.map(note=>note.id),patientNotesAll),day=(value?:string)=>value?` (${value.slice(0,10).split("-").reverse().join("-")})`:"";
    if(!own.length||!await reviewChange({patientId,heading:"Borrar la evolución de la pieza",details:[
      `Pieza FDI ${formatFdi(tooth)}: está sin registros.`,
      ...own.map(note=>`Sale de la ficha: «${note.title}»${day(note.clinicalDate)} — ${note.body.replace(/\s+/g," ")}`),
      ...events.map(event=>`Sale del historial de la pieza: «${event.title??"Cambio"}»${day(eventDate(event))}${event.detail?` — ${event.detail}`:""}`),
      "Se guarda una copia archivada.",
      ...(kept.length?[`Se conservan ${kept.length} evolución(es) que nombran la pieza y no son solo de ella.`]:[]),
      "Presupuestos, pagos y endograma no cambian.",
    ]}))return false;
    try{await persist({action:"removeToothEvolution",patientId,tooth,evolutionIds:own.map(note=>note.id),eventIds:events.map(event=>event.id),confirm:"eliminar"})}
    finally{
      const response=await fetch("/api/clinical",{cache:"no-store"}).catch(()=>null);
      if(response?.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse);
    }
    requestDriveBackup(patientId);
    return true;
  };
  const editToothEvent=async(tooth:number,eventId:string,fields:{title:string;detail:string;clinicalDate:string})=>{
    if(!await reviewChange({patientId:selectedId,heading:"Corregir hito de la pieza",details:[`Pieza FDI ${formatFdi(tooth)}: «${fields.title}»${fields.detail?` — ${fields.detail}`:""}${fields.clinicalDate?`, fecha ${fields.clinicalDate.split("-").reverse().join("-")}`:""}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"updateToothHistoryEvent",patientId:selectedId,eventId,...fields});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const editPerioReading=async(tooth:number,examId:number,reading:PerioTooth,clinicalDate:string)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Corregir medición periodontal",details:[`Pieza FDI ${formatFdi(tooth)}: se reemplaza la medición del examen${clinicalDate?` y su fecha pasa a ${clinicalDate.split("-").reverse().join("-")} (afecta a todo el examen)`:""}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"updatePerioToothReading",patientId:selectedId,examId,tooth,reading,...(clinicalDate?{clinicalDate}:{})});
    setPeriodontalExams(previous=>({...previous,[selectedId]:(previous[selectedId]??[]).map(exam=>exam.id===examId?displayExam(data.exam):exam)}));
  };
  const deletePerioReading=async(tooth:number,examId:number,day:string)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Eliminar medición periodontal",details:[`Pieza FDI ${formatFdi(tooth)}: se eliminará la medición del examen del ${day}. Las demás piezas del examen no cambian.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"deletePerioToothReading",patientId:selectedId,examId,tooth});
    setPeriodontalExams(previous=>({...previous,[selectedId]:(previous[selectedId]??[]).flatMap(exam=>exam.id!==examId?[exam]:data.deleted?[]:[displayExam(data.exam)])}));
  };
  const updateCrownDetails=async(tooth:number,material:string,shade:string,foundation?:"tooth"|"implant")=>{
    // Sin soporte elegido (solo cambia material o color) se mantiene el de la pieza: el servidor lo deduce igual del estado.
    const status=toothStatuses[selectedId]?.teeth[tooth],onImplant=status==="Implante"||status==="Implante con pilar";
    const support=(foundation??(onImplant?"implant":"tooth"))==="implant"?"sobre implante":"sobre diente natural";
    if(!await reviewChange({patientId:selectedId,heading:foundation?"Corregir soporte de corona":"Material de la corona",details:[`Pieza FDI ${formatFdi(tooth)}: corona de ${material||"material sin consignar"} ${support}${shade?`, color ${shade}`:""}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"setCrownDetails",patientId:selectedId,tooth,material,shade,foundation});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const updateMissingReason=async(tooth:number,reason:"caries"|"other"|"unknown")=>{
    if(!await reviewChange({patientId:selectedId,heading:"Causa de ausencia",details:[`Pieza FDI ${formatFdi(tooth)}: ${reason==="caries"?"caries":reason==="other"?"otra causa":"causa sin registrar"}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"setToothMissingReason",patientId:selectedId,tooth,reason});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const updateSurface=async(tooth:number,surface:OdontogramSurface,finding:SurfaceFinding)=>{
    if(!await reviewChange({patientId:selectedId,heading:"Hallazgo por superficie",details:[`Pieza FDI ${formatFdi(tooth)}, cara ${surface}: ${({not_examined:"sin examinar",sound:"sin lesión visible",caries:"caries",restored:"obturación",sealant:"sellante",other_restoration:"otra restauración"} as Record<string,string>)[finding.condition]??finding.condition}${finding.condition==="restored"&&finding.restorationMaterial?` · ${finding.restorationMaterial}`:""}${finding.condition==="caries"?` · ${cariesDetail(finding)}`:""}.`]}))throw new Error("Cambio cancelado; no se guardó.");
    const data=await persist({action:"setToothSurface",patientId:selectedId,tooth,surface,finding});
    setToothStatuses(previous=>({...previous,[selectedId]:data.odontogram}));
  };
  const replacedByEvolve=(patientId:number,tooth:number,input:EvolveInput)=>{
    const current=toothStatuses[patientId]?.teeth[tooth],onImplant=current==="Implante"||current==="Implante con pilar";
    // Solo reemplazan la pieza la extracción y un implante nuevo.
    if(input.kind!=="extraccion"&&!(input.kind==="implante"&&!onImplant))return [];
    const losses=chartLosses(toothStatuses[patientId],tooth);
    return losses.length?[`Deja de figurar en el estado actual (queda en el historial): ${losses.join("; ")}.`]:[];
  };
  // Un reintento del mismo gesto reutiliza su solicitud: no duplica la evolución ni los hitos ya guardados.
  const evolveRequests=useRef(new QuickEvolutionRequests());
  const evolveTooth=async(tooth:number,input:EvolveInput,date:string,note:string,target:EvolveTarget)=>{
    const patientId=selectedId;
    if(target.kind==="tooth"&&target.tooth!==tooth)throw new Error("La pieza seleccionada cambió. Revisa la evolución antes de guardar.");
    if(target.kind==="zone"&&!canEvolveZone(input))throw new Error("Esta prestación requiere una pieza específica.");
    const location=target.kind==="zone"?zoneSummary(target.zone):`Pieza FDI ${formatFdi(tooth)}`;
    if(!location)throw new Error("Elige un alcance válido.");
    const status=toothStatuses[patientId]?.teeth[tooth],blocked=target.kind==="tooth"?evolveBlocker(status,input):null;
    if(blocked)throw new Error(blocked);
    const form={scope:budgetCreationScope,patientId,tooth,target,input,date,note,status};
    const resuming=evolveRequests.current.hasNote(form);
    const drawing=target.kind==="tooth"&&evolveDestination(tooth,input,date,status)==="odontograma";
    const operation=crypto.randomUUID();
    const details=[`${location}: ${evolveSummary(tooth,input,date)}.`,...(drawing?replacedByEvolve(patientId,tooth,input):[]),
      resuming?"La evolución ya está guardada. Se comprobarán los pasos y se completará solo lo pendiente del odontograma.":
      drawing?"Queda en la evolución y actualiza el odontograma de la pieza.":"Queda en la evolución, sin dibujar una marca dental."];
    if(!await reviewChange({patientId,operation,heading:"Evolución rápida",details}))throw new Error(resuming?"Reintento cancelado. Se conserva la evolución.":"Cambio cancelado; no se guardó.");
    await evolveRequests.current.save(form,operation,{
      persist,
      current:()=>selectedIdRef.current===patientId&&budgetScopeRef.current===budgetCreationScope,
      onNote:saved=>setNotes(previous=>[saved,...previous.filter(item=>item.id!==saved.id)]),
      onChart:chart=>setToothStatuses(previous=>({...previous,[patientId]:chart})),
    });
  };
  // Implante registrado en Implantología o Productos que el odontograma aún no muestra.
  const saveImplantInChart=async(patientId:number,tooth:number,date:string)=>{
    const data=await persist({action:"setToothStatus",patientId,tooth,status:"Implante",...implantMarkDate(toothStatuses[patientId],tooth,date,chileTodayIso()),historyTitle:"Implante colocado"});
    setToothStatuses(previous=>({...previous,[patientId]:data.odontogram}));
  };
  const implantChangeText=(tooth:number)=>{
    const losses=chartLosses(toothStatuses[selectedId],tooth);
    return `Pieza FDI ${formatFdi(tooth)} pasará a «Implante».${losses.length?` Deja de figurar en el estado actual (queda en el historial): ${losses.join("; ")}. Si la corona está sobre el implante, vuelve a registrarla con «Evolucionar pieza» → Corona.`:""}`;
  };
  // Desde la ficha del implante: se confirma enumerando lo que se reemplaza. Devuelve false si se cancela.
  const markImplantInChart=async(tooth:number,date:string)=>{
    if(!window.confirm(implantChangeText(tooth)))return false;
    await saveImplantInChart(selectedId,tooth,date);
    return true;
  };
  const proposeImplantFromProduct=async(tooth:number,date:string)=>{
    const current=toothStatuses[selectedId]?.teeth[tooth];
    if(!tooth||current==="Implante"||current==="Implante con pilar")return;
    if(!await reviewChange({patientId:selectedId,heading:"Estado del odontograma",details:["Registraste un implante.",implantChangeText(tooth)]}))return;
    try{await saveImplantInChart(selectedId,tooth,date)}catch(reason){window.alert(reason instanceof Error?reason.message:"No se pudo actualizar el odontograma.")}
  };
  const applyToothDictation=async(tooth:number,operations:ToothDictationOperation[],budgetTitle:string,budgetItems:BudgetPlan["items"],evolution:{title:string;body:string},performed=false)=>{
    const patientId=selectedId;
    const payload={action:"applyToothDictation",patientId,tooth,changes:operations,...(performed?{budgetTitle,budgetItems}:{}),performed,evolution};
    const pending=await beginToothDictation(budgetCreationScope,patientId,tooth,payload);
    const result=await persist({...payload,evolution:{...evolution,requestId:pending.id}});
    if((result as {replayed?:boolean}).replayed){
      const response=await fetch("/api/clinical",{cache:"no-store"});
      if(!response.ok)throw new Error("La atención ya fue guardada. Actualiza la ficha para verificarla; no se creó otra.");
      applyClinicalLoad(await response.json() as ClinicalLoadResponse);
      clearToothDictation(pending);
      setChartMessage("La atención anterior está guardada. No se creó otra evolución ni otro presupuesto."+ (performed&&endoFromDictation([...budgetItems.map(item=>item.label),evolution.body].join(". "))?" Revisa el endograma por separado; no se repitió automáticamente.":""));
      return;
    }
    if(!result.note?.id||result.note.patientId!==patientId||!result.odontogram)throw new Error("No se pudo verificar la atención; reintenta la misma propuesta.");
    clearToothDictation(pending);
    setToothStatuses(previous=>({...previous,[patientId]:result.odontogram}));
    const closed=(result as {updatedBudgets?:Budget[]}).updatedBudgets??[];
    if(closed.length)setBudgets(previous=>previous.map(budget=>closed.find(item=>item.id===budget.id)??budget));
    if(result.budget)setBudgets(previous=>[result.budget!,...previous.filter(budget=>budget.id!==result.budget.id)]);
    if(result.note)setNotes(previous=>[result.note,...previous.filter(note=>note.id!==result.note.id)]);
    requestDriveBackup(patientId);
    // Endodoncia dictada como realizada: queda marcada en el endograma (en curso u obturada) y cambia la imagen de la pieza.
    const endo=performed?endoFromDictation([...budgetItems.map(item=>item.label),evolution.body].join(". ")):null;
    if(endo){
      try{
        const response=await fetch(`/api/endodontics?patientId=${patientId}`,{cache:"no-store"});
        const loaded=await response.json() as {data?:EndoData};
        if(!response.ok||!loaded.data)throw new Error("No se pudo leer el endograma.");
        await saveEndo(applyEndoDictation(loaded.data,tooth,endo,new Date().toISOString().slice(0,10),()=>crypto.randomUUID()),patientId);
      }catch{setChartMessage("La atención quedó guardada. Revisa el endograma: su actualización no se pudo confirmar.");}
    }
  };
  const savePerio=async(exam:PerioExam)=>{
    const rows=Object.entries(exam.teeth).sort(([a],[b])=>Number(a)-Number(b)).map(([tooth,record])=>{
      const sites=Object.entries(record.sites).filter(([,reading])=>reading&&(reading.depth!==null||reading.margin!==null||reading.bleeding||reading.suppuration)).map(([site,reading])=>`${site}: ${[reading?.depth!=null?`sondaje ${reading.depth} mm`:"",reading?.margin!=null?`margen ${reading.margin} mm`:"",reading?.bleeding?"sangrado":"",reading?.suppuration?"supuración":""].filter(Boolean).join(", ")}`);
      const gingival=Object.entries(record.gingivalIndex??{}).map(([site,value])=>`${site} ${value}`);
      return `FDI ${formatFdi(Number(tooth))}: ${[...sites,gingival.length?`índice gingival ${gingival.join(", ")}`:"",record.mobility?`movilidad ${record.mobility}`:"",record.furcation?`furcación ${record.furcation}`:""].filter(Boolean).join("; ")||"sin mediciones"}.`;
    });
    const epb=Object.entries(exam.epb??{}).map(([sextant,code])=>`${sextant}: ${code}`);
    const classification=exam.classification;
    if(!await reviewChange({patientId:selectedId,heading:"Examen periodontal",details:[...(epb.length?[`EPB por sextante: ${epb.join(", ")}.`]:[]),...(classification?.stage?[`Clasificación consignada: estadio ${classification.stage}${classification.grade?`, grado ${classification.grade}`:""}${classification.extent?`, ${classification.extent}`:""}.`]:[]),...rows]}))throw new Error("Examen cancelado; no se guardó.");
    const data=await persist({action:"savePerio",patientId:selectedId,teeth:exam.teeth,epb:exam.epb,classification:exam.classification});
    setPeriodontalExams(previous=>({...previous,[selectedId]:[displayExam(data.exam),...(previous[selectedId]??[])]}));
  };
  const resetModal=useCallback(()=>{const wasBudget=modalRef.current==="budget"||modalRef.current==="editBudget";if(wasBudget&&savingRef.current)return;if(wasBudget){
    // Cancelar desvincula el editor local, sin borrar el borrador persistente.
    const released=detachEditor(budgetOriginRef.current,shownDraft);
    if(released)setReleasedDraft(released);
    clearDraftOrigin();
  }pendingDictationRef.current="";setFormError("");setBudgetProblemIndex(null);setModal(null);modalRef.current=null;setName("");setBirthDate("");setRut("");setDocType("rut");setPhone("");setEmail("");setReason("");setAllergies("");setHistory("");addressRef.current=emptyAddress();setAddress(emptyAddress());profileRef.current=emptyProfile();setProfile(emptyProfile());patientDraftRef.current={name:"",birthDate:"",rut:"",phone:"",email:"",reason:""};setSelectedPatientIntakeId(null);setPatientError("");setPatientAttemptedSave(false);setNoteTitle("");setNoteBody("");requestIdRef.current="";if(!budgetOriginRef.current){setBudgetTitle("");setBudgetItems([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);setEditingBudgetId(null);setAlternativeParentBudgetId(null);}setEditingAppointmentId(null);setApptDate("");setApptTime("");setApptReason("")},[setAllergies,setDocType,setAlternativeParentBudgetId,setApptDate,setApptReason,setApptTime,setBudgetItems,setBudgetTitle,setEmail,setHistory,setName,setNoteBody,setNoteTitle,setPhone,setRut]);
  const editPatient=()=>{if(!patient)return;setName(patient.name);setBirthDate(patient.birthDate||"");{const type=documentTypeOf(patient.rut,patient.profile?.documentType);setRut(displayDocument(patient.rut||"",type));setDocType(type)}setPhone(patient.phone||"");setEmail(patient.email||"");setAllergies(patient.allergies==="Sin registrar"?"":patient.allergies);setHistory(patient.history==="Sin registrar"?"":patient.history);{const a={...emptyAddress(),...(patient.address??{})};addressRef.current=a;setAddress(a)}{const pr={...emptyProfile(),...(patient.profile??{})};profileRef.current=pr;setProfile(pr)}setModal("editPatient")};
  const [patientToDelete,setPatientToDelete]=useState<PacientePorEliminar|null>(null),[deletingPatient,setDeletingPatient]=useState(false);
  const askDeletePatient=(id:number)=>{const target=patients.find(item=>item.id===id);if(target)setPatientToDelete({id:target.id,name:target.name,rut:target.rut?patientDocumentText(target.rut,target.profile?.documentType,target.profile?.documentCountry):undefined})};
  const deletePatientNow=async()=>{
    const target=patientToDelete;
    if(!target||deletingPatient)return;
    setDeletingPatient(true);
    try{
      const response=await fetch("/api/pacientes/eliminar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId:target.id,confirmName:target.name})});
      const payload=await response.json() as {error?:string};
      if(!response.ok){setPatientToDelete(null);setSection("Pacientes");setLinkNotice(payload.error||"No se pudo eliminar el paciente.");return}
      setPatientToDelete(null);
      const reloaded=await fetch("/api/clinical",{cache:"no-store"});
      if(reloaded.ok)applyClinicalLoad(await reloaded.json() as ClinicalLoadResponse);
      if(selectedId===target.id)setSelectedId(0);
      setSection("Pacientes");setLinkNotice(`Se eliminó a ${target.name}.`);
    }catch{setPatientToDelete(null);setLinkNotice("No se pudo eliminar el paciente.")}
    finally{setDeletingPatient(false)}
  };
  const resetTestPatient=async(target:Patient)=>{
    if(!isDeveloper||resettingPatient)return;
    if(!window.confirm(`¿Limpiar todos los registros clínicos de ${target.name} (evoluciones, odontograma, periodontograma, presupuestos, pagos, citas, documentos, imágenes e implantes)? Se conservarán sus datos personales.`))return;
    setResettingPatient(true);
    try{
      const response=await fetch("/api/desarrollador/limpiar-ficha",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId:target.id,confirmName:target.name})});
      const payload=await response.json() as {error?:string};
      if(!response.ok){setChartMessage(payload.error||"No se pudo limpiar la ficha.");return}
      const reloaded=await fetch("/api/clinical",{cache:"no-store"});
      if(reloaded.ok)applyClinicalLoad(await reloaded.json() as ClinicalLoadResponse);
      window.location.reload();
    }catch{setChartMessage("No se pudo limpiar la ficha.");}
    finally{setResettingPatient(false);}
  };
  const editBudget=(budget:Budget,recover=false)=>{if(!patient||budget.patientId!==selectedId||!bindBudgetDraft("editBudget",budget.id,null,budgetVersionData(budget),recover))return;budgetVoiceOriginal.current={budgetId:budget.id,version:budgetVersionData(budget)};setEditingBudgetId(budget.id);setAlternativeParentBudgetId(null);setBudgetTitle(budget.title);setBudgetItems(budget.items.map(item=>({...item,phase:item.phase||"Fase 1",discountPercent:item.discountPercent??0})));setModal("editBudget")};
  // Desde la pestaña Aranceles de la ficha: las prestaciones elegidas pasan a un presupuesto nuevo o a uno existente del paciente.
  const sendArancelToBudget=(items:CartItem[],targetId:number|null)=>{
    if(!patient)return;
    const mapped=items.map(item=>({label:item.label,amount:item.amount,phase:"Fase 1",discountPercent:0,...(item.code?{code:item.code}:{}),...(item.billingUnit?{billingUnit:item.billingUnit}:{}),...(item.customTariffId?{customTariffId:item.customTariffId}:{})}));
    if(targetId===null){if(!bindBudgetDraft("budget"))return;setBudgetTitle("");setBudgetItems(mapped);setEditingBudgetId(null);setAlternativeParentBudgetId(null);setModal("budget")}
    else{
      const budget=patientBudgets.find(entry=>entry.id===targetId);
      if(!budget||!bindBudgetDraft("editBudget",budget.id,null,budgetVersionData(budget)))return;
      budgetVoiceOriginal.current={budgetId:budget.id,version:budgetVersionData(budget)};setEditingBudgetId(budget.id);setAlternativeParentBudgetId(null);setBudgetTitle(budget.title);
      setBudgetItems([...budget.items.map(item=>({...item,phase:item.phase||"Fase 1",discountPercent:item.discountPercent??0})),...mapped]);
      setModal("editBudget");
    }
    setArancelCart({patientId:selectedId,items:[]});
  };
  const createQuickBudget=async(title:string,items:BudgetPlan["items"])=>{
    const origin=quickBudgetOrigin.current;
    const check=()=>{if(!origin||quickBudgetOrigin.current!==origin||origin.scope!==budgetScopeRef.current||origin.patientId!==selectedIdRef.current)throw new Error(DRAFT_IDENTITY_ERROR);};
    check();
    const normalized=normalizeBudgetItems(items,true);
    if(!origin||!normalized)throw new Error("Revisa las prestaciones dictadas.");
    const data=await persist({action:"addBudget",patientId:origin.patientId,expectedBudgetScope:origin.scope,title,items:normalized,allowUndefinedValues:true},check);
    if(budgetScopeRef.current!==origin.scope)throw new Error("El espacio cambió; verifica el folio en su clínica original.");
    setBudgets(previous=>[data.budget,...previous.filter(b=>b.id!==data.budget.id)]);
    if(selectedIdRef.current===origin.patientId)setPrintingBudgetId(data.budget.id);
  };
  // Eliminar = enviar a la papelera por 30 días. Con abonos no se puede: quedarían pagos sin plan.
  const deleteBudget=async(budget:Budget)=>{
    if(!patient||budget.patientId!==selectedId)return;
    const alternatives=patientBudgets.filter(other=>other.isAlternative&&other.parentBudgetId===budget.id);
    if(patientPayments.some(payment=>payment.budgetId===budget.id)){window.alert("Este presupuesto tiene abonos registrados: no se puede eliminar, para no dejar pagos sin plan.");return}
    if(!window.confirm(deleteBudgetWarning(budget,alternatives.length)))return;
    try{
      const data=await persist({action:"deleteBudget",patientId:selectedId,budgetId:budget.id}) as unknown as {removedBudgetIds:number[]};
      setBudgets(previous=>previous.filter(other=>!data.removedBudgetIds.includes(other.id)));
      setTrashVersion(version=>version+1);
    }catch(error){window.alert(error instanceof Error?error.message:"No se pudo eliminar el presupuesto.")}
  };
  const loadBudgetTrash=async(patientId:number)=>{
    // Solo lectura: sin `persist`, para no pedir una copia en Drive cada vez que se abre la pestaña.
    const response=await fetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"listBudgetTrash",patientId})});
    if(!response.ok)throw new Error("papelera");
    return ((await response.json()) as {trash:TrashedBudget[]}).trash;
  };
  const restoreBudget=async(budgetId:number)=>{
    const data=await persist({action:"restoreBudget",patientId:selectedId,budgetId}) as unknown as {budgets:Budget[]};
    setBudgets(previous=>[...data.budgets,...previous].sort((a,b)=>b.id-a.id));
    setTrashVersion(version=>version+1);
  };
  // Riel de la evolución: plan nuevo con la prestación de la pieza ya escrita (se revisa el valor antes de guardar).
  const startNewBudgetWith=(item:BudgetPlan["items"][number],title:string)=>{if(!bindBudgetDraft("budget"))return;setBudgetTitle(title);setBudgetItems([item]);setEditingBudgetId(null);setAlternativeParentBudgetId(null);setModal("budget")};
  const [railNotice,setRailNotice]=useState<{text:string;tone:"ok"|"warn";at:number}|null>(null);
  const showRailNotice=(text:string,tone:"ok"|"warn"="ok")=>setRailNotice({text,tone,at:Date.now()});
  useEffect(()=>{if(!railNotice)return;const timer=window.setTimeout(()=>setRailNotice(null),7000);return()=>window.clearTimeout(timer)},[railNotice]);
  const [docStart,setDocStart]=useState<DocumentStart|null>(null);
  const [productStart,setProductStart]=useState<{patientId:number;tooth:string;nonce:number}|null>(null);
  const [productOpen,setProductOpen]=useState<{patientId:number;productId:number}|null>(null);
  const makeDevice=async(image:ClinicalImage)=>{
    const [{imageToDevice},{readCodes}]=await Promise.all([import("@/lib/device-register"),import("@/lib/code-reader")]);
    const done=await imageToDevice(image,{fetcher:(url,init)=>fetch(url,init),upload:(file,note)=>uploadOrthoImage(file,"Producto biomédico",note),remove:removeImage,readCodes});
    if(done.duplicated)showRailNotice("El dispositivo quedó en «Productos», pero no se pudo quitar la foto original de Imagenología.","warn");
    setProductOpen({patientId:image.patientId,productId:done.product.id});openPatient(image.patientId,"productos");
  };
  /** Lo recién asignado desde una bandeja se abre directo en el visor de la ficha. */
  const openAssignedImage=(patientId:number,imageId:number)=>{setVoiceImageFocus({patientId,imageId,nonce:Date.now()});openPatient(patientId,"imagenes")};
  const [controlStart,setControlStart]=useState<ControlStart|null>(null);
  // «Realizado»: marca terminadas las prestaciones pendientes de las piezas de la evolución (con confirmación) y lo avisa abajo en pantalla.
  const markEvolutionDone=async(pending:RailItem[],where:string,hasItems:boolean)=>{
    const showTree=()=>{setTreeOpen(true);window.setTimeout(()=>document.getElementById("evolucion-presupuestos")?.scrollIntoView({behavior:"smooth",block:"start"}),50)};
    if(!pending.length){showTree();showRailNotice(hasItems?`Las prestaciones de la ${where} ya están realizadas.`:where?`No hay prestaciones presupuestadas para la ${where}. Elige abajo en «Presupuestos» la que corresponda.`:"Esta evolución no indica pieza. Elige abajo en «Presupuestos» la prestación realizada.","warn");return}
    const list=pending.map(i=>`• ${i.label}${i.teeth.length?` (${i.teeth.map(formatFdi).join(", ")})`:""}`).join("\n");
    if(!window.confirm(`¿Marcar como realizado?\n${list}`))return;
    try{for(const item of pending)await setBudgetItemStatus(item.budgetId,item.index,"terminada");showTree();showRailNotice(`✓ Realizado: ${pending.map(i=>i.label).join(", ")}.`)}
    catch(error){showRailNotice(error instanceof Error?error.message:"No se pudo marcar como realizado.","warn")}
  };
  /**
   * La barra de accesos directos de una evolución (Dictar, Presupuestar, Realizado, Cobrar, Control, Cita,
   * WhatsApp, Documento, Producto). Se arma aquí, con el paciente ya resuelto, para poder mostrarla también
   * junto a las evoluciones compiladas dentro de implantología (misma barra, no una aparte).
   */
  const buildRail=(patient:Patient,note:Note,latest?:boolean)=>{const open=patientBudgets.filter(b=>!b.isAlternative&&b.status!=="Alta"&&!/anul|rechaz/i.test(b.status)).sort((a,b)=>b.id-a.id);const wa=whatsappNumber(patient.phone);
    // Cada botón abre su sección real (con URL propia: Atrás de Safari vuelve a la ficha) con el paciente y la pieza ya elegidos.
    const teeth=evolutionTeeth(note),where=teethLabel(teeth),items=evolutionItems(open,teeth),pending=pendingItems(items);
    const evolutions=patientNotes.map(n=>({id:n.id,title:n.title,date:n.date}));
    return <Suspense fallback={null}><EvolutionRail latest={latest} actions={{
    onDictate:()=>{window.dispatchEvent(new CustomEvent("gd-open-dictation",{detail:{evolutionId:note.id,teeth}}));window.scrollTo({top:0,behavior:"smooth"});showRailNotice(`Sumando a esta sesión de ${patient.name}${where?` · ${where}`:""}: lo que dictes se agrega a la misma atención.`)},
    onBudget:()=>{navigateTo("Ficha clínica",patient.id,"presupuestos");startNewBudgetWith(draftItemFor(note,teeth),where?`Plan ${where}`:"");},
    onMarkDone:()=>{void markEvolutionDone(pending,where,items.length>0)},
    onCharge:()=>{navigateTo("Ficha clínica",patient.id,"presupuestos");const target=open.find(b=>items.some(i=>i.budgetId===b.id))??open[0];if(target)openManualPayment(target,items.filter(i=>i.budgetId===target.id).map(i=>i.index));else showRailNotice("Este paciente no tiene un presupuesto abierto para cobrar. Crea uno en «Añadir plan».","warn")},
    onControl:()=>openControlAppt(patient,note.id),
    onAppointment:()=>{navigateTo("Agenda",patient.id);openNewApptFor(patient,note.title)},
    whatsappHref:wa?`https://wa.me/${wa}`:null,
    onProduct:()=>{setProductStart({patientId:patient.id,tooth:teeth[0]?String(teeth[0]):"",nonce:Date.now()});navigateTo("Ficha clínica",patient.id,"productos")},
    onDocument:(kind)=>{const text=evolutionDiagnosis(note);const content=!text?{}:kind==="orden"?{diagnostico:text}:{};setDocStart({patientId:patient.id,kind,content,nonce:Date.now()});navigateTo("Documentación",patient.id)},
  }}/></Suspense>};
  /** Sincroniza el odontograma con lo que dejó esta evolución (también usado por las evoluciones de implantología). */
  const syncEvolutionOdontogram=async(note:Note)=>{
    try {
      const result = await persist({ action: "syncEvolutionOdontogram", patientId: selectedId, evolutionId: note.id });
      const chart = result.chart;
      if (chart?.odontogram) setToothStatuses(previous => ({ ...previous, [selectedId]: chart.odontogram! }));
      setChartMessage(chart?.updatedTeeth?.length ? "Odontograma actualizado: FDI " + chart.updatedTeeth.map(formatFdi).join(", ") + "." : "No hubo cambios; revisa el odontograma.");
    } catch (error) {
      setChartMessage(error instanceof Error ? error.message : "No se pudo actualizar el odontograma.");
    }
  };
  const startNewBudget=()=>{if(!bindBudgetDraft("budget"))return;setBudgetTitle("");setBudgetItems([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);setEditingBudgetId(null);setAlternativeParentBudgetId(null);setModal("budget")};
  // Dedicated Niza budget tools work on the same visible editor, never on a parallel plan.
  const clinicalTarget=(id:number,readOnly=false)=>{
    const scope=budgetScopeRef.current;
    // Cualquier sección sin ficha abierta (antes solo Inicio): la ficha abierta nunca se sustituye de forma implícita.
    if((section==="Ficha clínica" && !readOnly) || loading || loadError || !["titular","admin","dentista"].includes(spaceRole) ||
        !/^[a-f0-9]{64}$/.test(scope) || !Number.isSafeInteger(id) || id<=0)return;
    const target=patients.find(p=>p.id===id);
    if(target?.name.trim())return {name:target.name,scope};
  };
  const liveSpecialty=async(args:Record<string,unknown>,active:()=>boolean)=>{
    const scope=budgetScopeRef.current;
    const current=()=>active()&&scope===budgetScopeRef.current&&selectedIdRef.current===selectedId;
    const target=typeof args.patientId==="number" && clinicalTarget(args.patientId,true)
      ? patients.find(p=>p.id===args.patientId) : section==="Ficha clínica" ? patient : undefined;
    if(!current()||loading||loadError||!target||target.id!==args.patientId)return {found:false,error:"Verifica la ficha activa."};
    const {readSpecialty}=await import("@/lib/live-specialty-read");
    const result=await readSpecialty(args,{
      role:spaceRole,patientId:target.id,current,today:chileTodayIso(),
      plans:budgets.filter(b=>b.patientId===target.id),chart:toothStatuses[target.id],exam:periodontalExams[target.id]?.[0],
      read:async path=>{
        const response=await fetch(path,{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(12000)});
        return response.ok?response.json():null;
      }
    });
    return current()?result:{found:false,error:"La ficha cambió durante la consulta."};
  };
  const budgetMail=useRef(new NizaBudgetMail());
  const budgetPrintSession=useRef({});
  const visitTreatmentReview=useRef<{key:string;version:string;scope:string;expires:number}|null>(null);
  const visitTreatmentBusy=useRef(false);
  const visitTreatmentUncertain=useRef(new Set<string>());
  // Borrador mostrado en el editor: el original vive en el servidor (motor de borradores); el editor solo lo representa.
  const shownDraft=useRef<{editorKey:string;draftId:string;revision:string;snapshot:string;patientId:number;budgetId:number|null}|null>(null);
  // Borrador de Niza que se cerró al cambiar de paciente o de pantalla: sigue en el servidor y aquí se ofrece volver.
  const [releasedDraft,setReleasedDraft]=useState<{draftId:string;patientId:number;scope:string}|null>(null);
  const [releasedBusy,setReleasedBusy]=useState(false);
  const resumeReleasedDraft=async()=>{
    const released=releasedDraft;
    if(!released||releasedBusy||released.scope!==budgetScopeRef.current)return;
    setReleasedBusy(true);
    try{
      const draft=await draftRequest("get",{draftId:released.draftId});
      if(draft.ok!==true||typeof draft.draftId!=="string"||typeof draft.patientId!=="number"){if(draft.reason==="draft_not_found"||draft.reason==="budget_gone"||draft.status==="saved"||draft.status==="discarded")setReleasedDraft(null);return;}
      await openServerDraft(draft as DraftResponse&{draftId:string;patientId:number});
    }finally{setReleasedBusy(false);}
  };
  const discardReleasedDraft=async()=>{
    const released=releasedDraft;
    if(!released||releasedBusy||!window.confirm("¿Descartar el borrador no guardado? Los folios existentes no se borrarán."))return;
    setReleasedBusy(true);
    try{const result=await draftRequest("discard",{draftId:released.draftId});if(result.discarded===true||result.alreadyClosed===true)setReleasedDraft(null);}
    finally{setReleasedBusy(false);}
  };
  const budgetFormRef=useRef({title:budgetTitle,items:budgetItems});
  budgetFormRef.current={title:budgetTitle,items:budgetItems};
  const draftSnapshot=(title:string,items:BudgetPlan["items"])=>JSON.stringify([title,filledBudgetRows(items)]);
  /** Filas con algo escrito; la fila vacía del editor no viaja al servidor. */
  const filledBudgetRows=(items:BudgetPlan["items"])=>items.filter(item=>(typeof item.label==="string"&&item.label.trim())||Number(item.amount)>0);
  /** Lleva al servidor lo que el profesional cambió a mano en el editor. Lee el formulario antes de cualquier espera. */
  const syncShownDraft=async():Promise<Record<string,unknown>|null>=>{
    const shown=shownDraft.current;
    if(!shown)return null;
    const {title,items}=budgetFormRef.current,snapshot=draftSnapshot(title,items);
    if(snapshot===shown.snapshot)return null;
    if(!filledBudgetRows(items).length)return {changed:false,message:"La última fila se eliminó en pantalla. Revisa el borrador antes de continuar."};
    const result=await draftRequest("edit",{draftId:shown.draftId,revision:shown.revision,operation:"replace",title:title.trim()||"Presupuesto de tratamiento",items:filledBudgetRows(items)});
    if(result.changed===true&&typeof result.revision==="string"&&shownDraft.current===shown){shown.revision=result.revision;shown.snapshot=snapshot;}
    return result;
  };
  /** Cierra el editor sin perder nada: el borrador sigue recuperable desde cualquier pantalla o canal. */
  const releaseShownDraft=()=>{
    const shown=shownDraft.current;
    if(!shown)return;
    const {title,items}=budgetFormRef.current;
    const dirty=draftSnapshot(title,items)!==shown.snapshot;
    if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);
    const release=()=>{if(shownDraft.current!==shown)return;shownDraft.current=null;if(budgetOriginRef.current)clearDraftOrigin();setReleasedDraft({draftId:shown.draftId,patientId:shown.patientId,scope:budgetScopeRef.current});};
    if(!dirty){release();return;}
    // Hay cambios a mano sin llevar al servidor: el editor queda conservado en esta pantalla hasta confirmar que llegaron.
    invalidateBudgetReview();
    void syncShownDraft().then(result=>{
      if(result?.changed===true&&modalRef.current!=="budget"&&modalRef.current!=="editBudget")release();
      else if(result&&result.changed!==true)setChartMessage("No pude llevar al servidor los cambios hechos a mano en el borrador ("+String(result.message??"sin conexión")+"). Siguen en «Volver al borrador original».");
    });
  };
  /**
   * «Guardar» del editor sobre un borrador del servidor: pasa por el mismo guardado idempotente y verificado que Niza
   * (misma clave de operación), así un corte o un «guárdalo» posterior nunca crea un segundo folio.
   */
  const saveShownDraftManually=async(allowUndefinedValues:boolean)=>{
    const shown=shownDraft.current;
    if(!shown)throw new Error("No se encontró el borrador.");
    const synced=await syncShownDraft();
    if(synced&&synced.changed!==true)throw new Error("No pude conservar los cambios del editor: "+String(synced.message??"inténtalo de nuevo."));
    const result=await draftRequest("save",{draftId:shown.draftId,revision:shown.revision,allowUndefinedValues,channel:"manual"});
    if(result.saved!==true||typeof result.budgetId!=="number")throw new Error(String(result.message??"No se pudo guardar el presupuesto."));
    if(shownDraft.current===shown)shownDraft.current=null;
    setReleasedDraft(current=>current?.draftId===shown.draftId?null:current);
    try{const r=await fetch("/api/clinical",{cache:"no-store",credentials:"same-origin"});if(r.ok)applyClinicalLoad(await r.json() as ClinicalLoadResponse);}catch{/* la ficha se actualiza en la próxima lectura */}
    requestDriveBackup(shown.patientId);
    return result.budgetId;
  };
  /** Refleja en el editor abierto la revisión que acaba de devolver el servidor. */
  const reflectShownDraft=(result:DraftResponse)=>{
    const shown=shownDraft.current;
    if(!shown||result.draftId!==shown.draftId||typeof result.revision!=="string"||!Array.isArray(result.items))return;
    if(Number(result.revision)<Number(shown.revision)||draftSnapshot(budgetFormRef.current.title,budgetFormRef.current.items)!==shown.snapshot){
      setChartMessage("El editor tiene cambios locales. Conservé lo escrito. Revisa la versión del servidor antes de guardar.");
      return;
    }
    const items=draftItems(result.items),title=String(result.title??"");
    shown.revision=result.revision;shown.snapshot=draftSnapshot(title,items);
    setBudgetTitle(title);setBudgetItems(items.length?items:[{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);
  };
  /** Lleva al servidor el editor abierto a mano (sin borrador de servidor). Devuelve el fallo, o null si no hacía falta o salió bien. */
  const adoptManualDraft=async(target:{draftId?:string;patientId?:number}):Promise<DraftResponse|null>=>{
    const origin=budgetOriginRef.current;
    if(shownDraft.current||!origin||origin.parentId!==null||origin.scope!==budgetScopeRef.current||target.draftId)return null;
    if(target.patientId!==undefined&&target.patientId!==origin.patientId)return null;
    const {title,items}=budgetFormRef.current,name=title.trim()||"Presupuesto de tratamiento";
    const created=await draftRequest("create",{patientId:origin.patientId,...(origin.budgetId?{budgetId:origin.budgetId}:{newDraft:true}),title:name,channel:"manual"});
    if(created.ok!==true||typeof created.draftId!=="string"||typeof created.revision!=="string")return created;
    // Ya había un borrador de Niza para ese folio: nunca se pisa con lo del editor. Un borrador vacío reutilizado sí recibe lo del editor.
    if(created.resumed===true&&created.reusedEmpty!==true)return {ok:false,reason:"draft_exists",draftId:created.draftId,message:"Este presupuesto ya tiene un borrador de Niza con cambios sin guardar. Para no perder nada, cierra el editor y pide «muéstrame el borrador», o descarta uno de los dos."};
    const rows=filledBudgetRows(items);
    const replaced:DraftResponse=rows.length?await draftRequest("edit",{draftId:created.draftId,revision:created.revision,operation:"replace",title:name,items:rows}):created;
    if(replaced.ok!==true||typeof replaced.revision!=="string")return replaced;
    if(budgetOriginRef.current!==origin)return null;
    shownDraft.current={editorKey:origin.editorKey,draftId:created.draftId,revision:replaced.revision,snapshot:draftSnapshot(title,items),patientId:origin.patientId,budgetId:origin.budgetId??null};
    if(modalRef.current!=="budget"&&modalRef.current!=="editBudget")releaseShownDraft();
    return null;
  };
  /** Abre en el editor un borrador del servidor (pedido por Niza o con «Volver al borrador»). */
  const openServerDraft=async(draft:DraftResponse&{draftId:string;patientId:number},viewCurrent?:()=>boolean):Promise<Record<string,unknown>>=>{
      const blocked=draftDisplayBlock(draft.status);
      if(blocked){
        if(blocked.reason==="locked_saved"||blocked.reason==="locked_discarded")setReleasedDraft(old=>old?.draftId===draft.draftId?null:old);
        setChartMessage(blocked.message);
        return blocked;
      }
      const budgetId=typeof draft.budgetId==="number"?draft.budgetId:null;
      const existing=budgetId?budgets.find(b=>b.id===budgetId&&b.patientId===draft.patientId):undefined;
      if(budgetId&&!existing)return {ok:false,shown:false,reason:"budget_not_loaded",message:"El presupuesto original no está cargado en esta pantalla. Actualiza la ficha y vuelve a pedirlo."};
      const items=draftItems(draft.items);
      navigateTo("Ficha clínica",draft.patientId,"presupuestos");
      selectedIdRef.current=draft.patientId;
      if(!bindBudgetDraft(existing?"editBudget":"budget",existing?.id??null,null,existing?budgetVersionData(existing):null,false,draft.patientId))return {ok:false,shown:false,reason:"identity",message:DRAFT_IDENTITY_ERROR};
      budgetVoiceOriginal.current=existing?{budgetId:existing.id,version:budgetVersionData(existing)}:null;
      shownDraft.current={editorKey:budgetOriginRef.current!.editorKey,draftId:draft.draftId,revision:String(draft.revision),snapshot:draftSnapshot(String(draft.title??""),items),patientId:draft.patientId,budgetId:existing?.id??null};
      setEditingBudgetId(existing?.id??null);setAlternativeParentBudgetId(null);
      setBudgetTitle(String(draft.title??""));setBudgetItems(items.length?items:[{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);
      setModal(existing?"editBudget":"budget");
      setReleasedDraft(null);
      return confirmDraftWindow(budgetOriginRef.current,{ok:true,saved:false,draftId:draft.draftId,patientId:draft.patientId},viewCurrent);
  };
  /** «Abrir» en la lista de borradores sin guardar de la pestaña Presupuestos. Devuelve el problema, o null si se abrió. */
  const openListedDraft=async(draftId:string):Promise<string|null>=>{
    const patientId=selectedIdRef.current,scope=budgetScopeRef.current;
    const occupied=()=>modalRef.current||quickBudgetOrigin.current||budgetOriginRef.current||
      savingRef.current||document.querySelector("[data-budget-print-dialog]");
    if(printingBudgetId!==null||occupied())return "Cierra primero el formulario o la vista abierta; el borrador sigue conservado.";
    if(!scope||!patientId||patientId!==selectedId)return "Verifica el paciente antes de abrir el borrador.";
    const draft=await draftRequest("get",{draftId,patientId});
    if(draft.ok!==true||typeof draft.draftId!=="string"||typeof draft.patientId!=="number")return String(draft.message??"No se pudo abrir el borrador.");
    if(draft.patientId!==patientId||draft.draftId!==draftId||selectedIdRef.current!==patientId||
       budgetScopeRef.current!==scope||occupied())return "Cambió la ficha o la vista. Se conservó el borrador.";
    const opened=await openServerDraft(draft as DraftResponse&{draftId:string;patientId:number});
    return opened.ok===true?null:String(opened.message??"No se pudo abrir el borrador.");
  };
  // La clave del editor cambia al abrir otro borrador, incluso para el mismo paciente.
  const visibleBudgetOrigin=(key:unknown)=>{
    const origin=budgetOriginRef.current;
    return typeof key==="string"&&origin?.editorKey===key&&origin.scope===budgetScopeRef.current&&
      origin.patientId===selectedIdRef.current&&origin.mode===modalRef.current&&!budgetHiddenRef.current?origin:null;
  };
  const visibleBudgetChanged=()=>({ok:false,saved:false,reason:"editor_changed",message:"Cambió el editor de presupuesto. No se guardó nada; vuelve a indicar qué borrador quieres guardar."});
  const confirmDraftWindow=async(origin:BudgetDraftOrigin|null,opened:Record<string,unknown>,viewCurrent?:()=>boolean)=>{
    if(!origin)return visibleBudgetChanged();
    const bound=shownDraft.current,revision=bound?.revision;
    const active=()=>visibleBudgetOrigin(origin.editorKey)===origin&&(!viewCurrent||
      viewCurrent()&&!savingRef.current&&!quickBudgetOrigin.current&&shownDraft.current===bound&&bound?.revision===revision&&
      (!bound||bound.editorKey===origin.editorKey&&bound.patientId===origin.patientId&&bound.draftId===opened.draftId));
    const proof=viewCurrent?await verifyDraftEditor(origin.editorKey,bound?.draftId??null,active):
      {visualVerified:await verifyEditor(origin.editorKey,active)};
    if(!proof.visualVerified||!active())return {...proof,ok:false,shown:false,visualVerified:false,editorRescued:false,
      reason:active()?"editor_not_visible":"editor_changed",message:"No pude comprobar el editor en primer plano. El borrador se conserva. No lo vuelvas a crear."};
    return {...opened,...proof,pending:false,shown:true,message:"Borrador visible en el editor. No se guardó ni se envió."};
  };
  const liveBudgetDraftAction=async(name:string,args:Record<string,unknown>,tariff?:VoiceTariff,approved=false,protocolRows?:unknown,request:typeof fetch=commandFetch,viewCurrent:()=>boolean=()=>true):Promise<Record<string,unknown>>=>{
    if(name==="get_visible_budget_draft"){
      if(!tabAllowed(spaceRole,"presupuestos"))return {ok:false,reason:"permission",message:"Tu rol no permite acceder a Presupuestos en esta clínica."};
      const origin=visibleBudgetOrigin(args.editorKey);
      if(!origin)return visibleBudgetChanged();
      if(!shownDraft.current){
        const failure=await adoptManualDraft({patientId:origin.patientId});
        if(failure)return failure;
      }
      const shown=shownDraft.current;
      if(visibleBudgetOrigin(args.editorKey)!==origin||!shown||shown.editorKey!==origin.editorKey||shown.patientId!==origin.patientId)return visibleBudgetChanged();
      // El editor ya leyó esta revisión. El servidor vuelve a exigirla y relee el resultado al guardar.
      if(args.forSave===true&&shown.patientId===origin.patientId&&/^[1-9]\d*$/.test(shown.revision)&&
         draftSnapshot(budgetFormRef.current.title,budgetFormRef.current.items)===shown.snapshot)
        return {ok:true,draftId:shown.draftId,patientId:shown.patientId,revision:shown.revision};
      return liveBudgetDraftAction("get_budget_draft",{draftId:shown.draftId,patientId:shown.patientId});
    }
    const editorOrigin=name==="save_budget_draft"&&args.editorKey!==undefined?visibleBudgetOrigin(args.editorKey):null;
    if(name==="save_budget_draft"&&args.editorKey!==undefined&&
      (!editorOrigin||!shownDraft.current||shownDraft.current.editorKey!==editorOrigin.editorKey||shownDraft.current.patientId!==editorOrigin.patientId||shownDraft.current.draftId!==args.draftId))return visibleBudgetChanged();
    if(!tabAllowed(spaceRole,"presupuestos"))return {ok:false,reason:"permission",message:"Tu rol no permite acceder a Presupuestos en esta clínica."};
    const op=DRAFT_TOOL_OPS[name];
    if(!op&&name!=="show_budget_draft")return {ok:false,message:"Operación de presupuesto no disponible."};
    if(args.patientId!==undefined&&!patients.some(p=>p.id===args.patientId))return {ok:false,reason:"patient_unavailable",message:"Identifica al paciente autorizado antes de preparar el presupuesto."};
    const target:{draftId?:string;patientId?:number}={...(typeof args.draftId==="string"?{draftId:args.draftId}:{}),...(typeof args.patientId==="number"?{patientId:args.patientId}:{})};
    if(op==="edit"&&args.operation==="batch"){
      const origin=budgetOriginRef.current,shown=shownDraft.current;
      if(!target.patientId||!target.draftId||savingRef.current||quickBudgetOrigin.current||
         selectedIdRef.current>0&&selectedIdRef.current!==target.patientId||
         shown&&(shown.patientId!==target.patientId||shown.draftId!==target.draftId)||
         origin&&(!shown||origin.editorKey!==shown.editorKey||origin.scope!==budgetScopeRef.current||origin.patientId!==target.patientId))
        return visibleBudgetChanged();
      if(shown&&draftSnapshot(budgetFormRef.current.title,budgetFormRef.current.items)!==shown.snapshot)
        return {ok:false,changed:false,saved:false,reason:"local_changes",message:"Hay cambios manuales. Sincroniza con get_budget_draft y usa la revisión actual."};
    }
    // Mostrar no adopta, sincroniza ni reemplaza datos del editor. Incluso una eliminación local sigue intacta.
    if(name==="show_budget_draft"){
      if(!viewCurrent())return visibleBudgetChanged();
      const scope=budgetScopeRef.current, patient=selectedIdRef.current;
      const occupied=()=>({ok:false,shown:false,reason:"other_window_open",message:"Hay otro formulario abierto. Se conserva el borrador. No cierres ni reemplaces el otro formulario."});
      if(printingBudgetId!==null)return {ok:false,shown:false,reason:"preview_open",message:"Hay una vista previa de PDF abierta. Ciérrala (close_budget_preview) antes de mostrar el borrador."};
      const origin=budgetOriginRef.current, local=shownDraft.current;
      if(savingRef.current||quickBudgetOrigin.current||otherDraftWindow(origin?.editorKey))return occupied();
      if(origin){
        if(modalRef.current&&modalRef.current!==origin.mode)return occupied();
        if(!matchesDraftWindow(origin,local,target,scope,patient,args.budgetId))return visibleBudgetChanged();
        if(budgetHiddenRef.current||!modalRef.current){setBudgetHidden(false);setModal(origin.mode);}
        return confirmDraftWindow(origin,{ok:true,patientId:origin.patientId,draftId:local?.draftId},viewCurrent);
      }
      if(modalRef.current||local)return occupied();
      if(!target.patientId&&!target.draftId&&patient)target.patientId=patient;

      const draft=await draftRequest("get",target,request);
      if(draft.ok!==true||typeof draft.draftId!=="string"||typeof draft.patientId!=="number")
        return {...draft,ok:false,shown:false,reason:draft.reason??"draft_read_failed"};
      if(!viewCurrent()||scope!==budgetScopeRef.current||patient!==selectedIdRef.current||
         target.draftId!==undefined&&target.draftId!==draft.draftId||target.patientId!==undefined&&target.patientId!==draft.patientId||
         args.budgetId!=null&&args.budgetId!==draft.budgetId)return visibleBudgetChanged();
      if(modalRef.current||quickBudgetOrigin.current||budgetOriginRef.current||savingRef.current||otherDraftWindow())return occupied();
      return openServerDraft(draft as DraftResponse&{draftId:string;patientId:number},viewCurrent);
    }
    if(op==="get"&&args.statusOnly===true){
      if(!target.draftId||!target.patientId)return visibleBudgetChanged();
      const result=await draftRequest("get",target,request);
      return {...result,statusOnly:true,changed:false,message:"Solo consulta de estado. Informa lo comprobado sin repetir la edición."};
    }
    // Un presupuesto empezado a mano pasa al servidor la primera vez que Niza trabaja con él (y desde ahí no se pierde).
    if(op!=="list"&&op!=="status"){const adopted=await adoptManualDraft(target);if(adopted)return {...adopted,message:"No pude conservar en el servidor el presupuesto abierto en pantalla: "+String(adopted.message??"")};}
    // El borrador visible es la referencia inequívoca cuando no se nombra otro.
    const shown=shownDraft.current;
    const otherFolio=(op==="create"||op==="compose")&&typeof args.budgetId==="number"&&args.budgetId!==shown?.budgetId;
    if(shown&&!target.draftId&&(target.patientId===undefined||target.patientId===shown.patientId)&&!(op==="create"&&args.newDraft===true)&&!(op==="compose"&&args.target==="nuevo")&&!otherFolio){target.draftId=shown.draftId;if(op==="create")return {...await draftRequest("get",{draftId:shown.draftId}),resumed:true,numbering:voiceNumbering};}
    // Antes de cambiar algo, lo que el profesional editó a mano en el editor abierto pasa al servidor.
    if(shownDraft.current&&op!=="list"&&op!=="status"&&op!=="create"&&!(op==="compose"&&(args.target==="nuevo"||otherFolio))&&(!target.draftId||target.draftId===shownDraft.current.draftId)&&(target.patientId===undefined||target.patientId===shownDraft.current.patientId)){const synced=await syncShownDraft();if(synced&&synced.changed!==true)return {...synced,message:"No pude conservar los cambios hechos en el editor: "+String(synced.message??"")};}
    if(editorOrigin&&(visibleBudgetOrigin(args.editorKey)!==editorOrigin||shownDraft.current?.editorKey!==editorOrigin.editorKey||shownDraft.current?.draftId!==args.draftId))return visibleBudgetChanged();
    if(name==="save_budget_draft"&&!approved)return {ok:true,saved:false,question:"¿Guardo el presupuesto?"};
    const body:Record<string,unknown>={...target,channel:"niza"};
    for(const key of ["budgetId","title","newDraft","revision","priceReview","operation","index","row","changes","notes","allowUndefinedValues","includeClosed","draftIds","contentNeedsConfirmation","confirmed","expectedDiscardVersions","target","items","discountPercent","save"])if(args[key]!==undefined)body[key]=args[key];
    if(op==="edit"&&tariff)body.tariff=tariff;
    if(op==="edit"||op==="compose")body.numbering=voiceNumbering;
    const saves=op==="save"||op==="compose"&&args.save===true;
    if(op==="protocol")body.protocolRows=protocolRows;
    if(saves){savingRef.current=true;setSaving(true);}
    let result:DraftResponse;
    try{result=await draftRequest(op,body,request);}finally{if(saves){savingRef.current=false;setSaving(false);}}
    reflectShownDraft(result);
    if(op!=="list"&&op!=="status"&&op!=="get"&&op!=="validate")window.dispatchEvent(new Event("gd-budget-drafts-changed"));
    if((op==="save"||op==="compose")&&result.saved===true&&result.verified===true&&typeof result.patientId==="number"){
      requestDriveBackup(result.patientId);
      if(shownDraft.current?.draftId===result.draftId){shownDraft.current=null;if(budgetOriginRef.current)clearDraftOrigin();if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);}
      setReleasedDraft(current=>current?.draftId===result.draftId?null:current);
      window.dispatchEvent(new Event("gd-clinical-updated"));
    }
    // Descartar varios: puede haber descartado algunos (los vacíos) aunque falte el «sí» de otros.
    const gone=op!=="discard"?[]:Array.isArray(result.discardedDraftIds)?result.discardedDraftIds as string[]:result.discarded===true&&typeof result.draftId==="string"?[result.draftId]:[];
    if(gone.length)setReleasedDraft(current=>current&&gone.includes(current.draftId)?null:current);
    if(gone.length&&shownDraft.current&&gone.includes(shownDraft.current.draftId)){shownDraft.current=null;if(budgetOriginRef.current)clearDraftOrigin();if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);}
    // Niza recibe las filas cortas (rows) y el resumen; las completas son solo para el editor abierto.
    if(op==="compose"){const {items:_items,...short}=result;return {...short,[localBudgetRows]:_items};}
    if(op==="create"||op==="get"||op==="edit")return {...result,numbering:voiceNumbering};
    return result;
  };
  /** Folio por id: primero en memoria y, si recién se guardó o falta, relee la clínica (el servidor es la fuente). */
  const freshBudget=async(budgetId:unknown,patientId?:unknown):Promise<Budget|undefined>=>{
    const pick=(list:Budget[])=>list.find(b=>b.id===budgetId&&(patientId===undefined||b.patientId===patientId));
    const known=pick(budgets);
    if(known||typeof budgetId!=="number")return known;
    try{const r=await fetch("/api/clinical",{cache:"no-store",credentials:"same-origin"});if(r.ok){const loaded=await r.json() as ClinicalLoadResponse;applyClinicalLoad(loaded);return pick(loaded.budgets as Budget[]);}}catch{/* sin conexión */}
    return undefined;
  };
  const liveBudgetAction=async(name:string,args:Record<string,unknown>,tariff?:VoiceTariff,approved=false,protocolRows?:unknown,previewCurrent?:()=>boolean,request:typeof fetch=commandFetch):Promise<Record<string,unknown>>=>{
    if(name==="inspect_budget_editor"){
      // Lectura local del formulario completo. Mirar no crea ni sincroniza borradores.
      const origin=visibleBudgetOrigin(args.editorKey),shown=shownDraft.current;
      if(!origin||!tabAllowed(spaceRole,"presupuestos")||origin.patientId!==args.patientId||
        !editorInFront(origin.editorKey)||otherDraftWindow(origin.editorKey)||savingRef.current||
        shown&&(shown.patientId!==origin.patientId||shown.editorKey!==origin.editorKey))return {};
      const {title,items}=budgetFormRef.current;
      const synced=shown&&draftSnapshot(title,items)===shown.snapshot;
      const rows=filledBudgetRows(items).map(({label,phase,teeth,zone,surfaces,quantity,billingUnit,amount,discountPercent,discountAmount},index)=>
        ({index,label,phase,teeth,zone,surfaces,quantity,billingUnit,hasAssignedPrice:amount>0,hasDiscount:!!(discountPercent||discountAmount)}));
      return {budgetEditor:{patientId:origin.patientId,title,rows,...(synced?
        {draftId:shown.draftId,revision:shown.revision,action:"edit_budget_draft"}:
        {localChanges:true,action:"get_budget_draft"})}};
    }
    if(name==="get_visible_budget_draft"||budgetDraftTools.has(name))return liveBudgetDraftAction(name,args,tariff,approved,protocolRows,request,previewCurrent);
    if(name==="remember_budget_preview"){void draftRequest("remember",{patientId:args.patientId,budgetId:args.budgetId,operation:"preview_budget_pdf",pdf:String(args.pdf??"")});return {ok:true};}
    if(name==="print_budget"){
      // Impresión separada de la vista previa: se genera el PDF exacto del folio y va a SpeakDent Print.
      const budget=await freshBudget(args.budgetId,args.patientId);
      if(!budget||!patients.some(p=>p.id===budget.patientId)||!tabAllowed(spaceRole,"presupuestos"))return {ok:false,printRequested:false,reason:"budget_not_found",message:"No encontré ese presupuesto guardado en esta clínica."};
      const mode=typeof args.mode==="string"?args.mode:budget.items.length>0&&budget.items.every(item=>item.amount===0)?"no-prices":"detailed";
      const scope=budgetScopeRef.current;
      try{
        const response=await fetch("/api/presupuesto/pdf",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({budgetId:budget.id,mode})});
        if(!response.ok)return {ok:false,printRequested:false,reason:"pdf_failed",message:"No se pudo generar el PDF del presupuesto "+budget.id+"."};
        const proof=readDocumentProof({issuedAt:response.headers.get("X-Budget-Issued-At"),digest:response.headers.get("X-Budget-Digest")});
        const bytes=new Uint8Array(await response.arrayBuffer());
        if(!proof||!(await verifyBudgetDocument(proof,bytes)))return {ok:false,printRequested:false,reason:"pdf_unverified",message:"No pude verificar que el PDF corresponda al presupuesto. No se imprimió."};
        const result=await printBudgetLocally(new Blob([bytes],{type:"application/pdf"}),budget.id+":"+mode+":"+budgetVersionData(budget),{conversation:budgetPrintSession.current,active:()=>budgetScopeRef.current===scope});
        void draftRequest("remember",{patientId:budget.patientId,budgetId:budget.id,operation:"print_budget",result:result.ok===true?"queued":String(result.unavailable?"unavailable":"failed")});
        if(result.unavailable)return {...result,ok:false,printRequested:false,budgetId:budget.id,message:(typeof result.message==="string"?result.message+" ":"")+"Este equipo no tiene SpeakDent Print emparejado. Alternativa: pide ver el PDF («muéstramelo») e imprímelo o compártelo desde el dispositivo."};
        return {...result,budgetId:budget.id,mode};
      }catch{return {ok:false,printRequested:false,reason:"offline",message:"Sin conexión: no se generó ni imprimió el PDF."};}
    }
    if(name==="locate_budget"){
      // Folio sin ficha («muéstrame el presupuesto 3270»): se ubica en los presupuestos de la clínica, recargando si no estaba en memoria.
      const find=(list:Budget[])=>typeof args.budgetId==="number"?list.find(b=>b.id===args.budgetId):typeof args.patientId==="number"?[...list].filter(b=>b.patientId===args.patientId).sort((a,b)=>b.id-a.id)[0]:undefined;
      let found=find(budgets);
      if(!found){try{const r=await fetch("/api/clinical",{cache:"no-store",credentials:"same-origin"});if(r.ok){const loaded=await r.json() as ClinicalLoadResponse;applyClinicalLoad(loaded);found=find(loaded.budgets as Budget[]);}}catch{/* sin conexión */}}
      if(!found||!patients.some(p=>p.id===found.patientId))return {ok:false,located:false,reason:"budget_not_found",message:typeof args.budgetId==="number"?"No encontré el presupuesto número "+args.budgetId+" en esta clínica.":"Esta ficha no tiene presupuestos guardados."};
      if(!tabAllowed(spaceRole,"presupuestos"))return {ok:false,located:true,reason:"permission",message:"Tu rol no permite ver presupuestos."};
      return {ok:true,located:true,budgetId:found.id,patientId:found.patientId,patientName:patients.find(p=>p.id===found.patientId)?.name,title:found.title};
    }
    if(name==="list_patient_budgets"||name==="preview_budget_pdf"||name==="prepare_budget_email"||name==="send_budget_email"){
      const queryPatient=patients.find(p=>p.id===args.patientId),scope=budgetScopeRef.current;
      if(!queryPatient||!tabAllowed(spaceRole,"presupuestos")||!/^[a-f0-9]{64}$/.test(scope))return {ok:false,reason:"permission",message:"Identifica al paciente autorizado."};
    if(name==="list_patient_budgets"){
      const list=budgets.filter(b=>b.patientId===queryPatient.id&&(args.budgetId===undefined||b.id===args.budgetId));
      const refs=args.budgetId!==undefined&&list.length?await treatmentRefs(list[0].items,budgetVersionData(list[0])):[];
      if(args.budgetId!==undefined&&!list.length)return {ok:false,message:"No encontré ese presupuesto en esta ficha."};
      if(args.budgetId!==undefined)void draftRequest("remember",{patientId:queryPatient.id,budgetId:args.budgetId,operation:"list_patient_budgets",result:"ok"});
      return {ok:true,patientId:queryPatient.id,patientName:queryPatient.name,budgets:list.slice(0,30).map(b=>({id:b.id,title:b.title,status:b.status,editable:b.editable!==false,alternative:b.isAlternative,totals:budgetTotals(b.items),paid:payments.filter(p=>p.patientId===queryPatient.id&&p.budgetId===b.id).reduce((sum,p)=>sum+p.amount,0),balance:Math.max(0,budgetTotals(b.items).total-payments.filter(p=>p.patientId===queryPatient.id&&p.budgetId===b.id).reduce((sum,p)=>sum+p.amount,0)),...(args.budgetId!==undefined?{items:b.items.map((item,index)=>({...item,treatmentRef:refs[index]}))}: {})})),count:list.length,more:list.length>30};
    }
      const budget=await freshBudget(args.budgetId,queryPatient.id);
      if(!budget)return {ok:false,located:false,reason:"budget_not_found",message:"No encontré ese folio en los presupuestos del paciente."};
      if(name==="preview_budget_pdf"){
        if(scope!==budgetScopeRef.current||previewCurrent&&!previewCurrent())
          return {ok:false,opened:false,reason:"context_changed",message:"Cambió la ficha o la orden. No se abrió el PDF."};
        // Un borrador mostrado en el editor no se pierde: se conserva en el servidor y el editor se cierra para dar paso al PDF.
        if(shownDraft.current)releaseShownDraft();
        if(modalRef.current||quickBudgetOrigin.current)return {ok:false,located:true,opened:false,reason:"other_window_open",message:"Hay otro formulario abierto en pantalla con cambios. Termínalo o ciérralo antes de abrir el PDF."};
        if(printingBudgetId!==null&&printingBudgetId!==budget.id)return {ok:false,located:true,opened:false,reason:"other_preview_open",message:"Hay abierta la vista previa del presupuesto "+printingBudgetId+". Ciérrala con close_budget_preview antes de abrir otro."};
        if(printingBudgetId===null){navigateTo("Ficha clínica",queryPatient.id,"presupuestos");setPrintingBudgetId(budget.id);}
        void draftRequest("remember",{patientId:queryPatient.id,budgetId:budget.id,operation:"preview_budget_pdf",pdf:"opening"});
        return {ok:true,located:true,navigationStarted:true,opened:true,budgetId:budget.id,mode:budget.items.length>0&&budget.items.every(item=>item.amount===0)?"no-prices":"detailed"};
      }
      const mode=budget.items.length>0&&budget.items.every(item=>item.amount===0)?"no-prices":"detailed";
      const delivered=await budgetMail.current.run(name,args,approved,{request,central:true,active:()=>budgetScopeRef.current===scope,scope,patientId:queryPatient.id,budgetId:budget.id,mode});
      if(name==="send_budget_email"&&(delivered.sent===true||delivered.uncertain===true))void draftRequest("remember",{patientId:queryPatient.id,budgetId:budget.id,operation:"send_budget_email",delivery:delivered.sent===true?"accepted":"uncertain"});
      return delivered;
    }
    if(!patient||section!=="Ficha clínica"||args.patientId!==selectedId||!tabAllowed(spaceRole,"presupuestos"))return {ok:false,message:"Abre la ficha exacta y comprueba el paciente."};
    if(name==="complete_budget_treatment"){
      const patientId=selectedId,scope=budgetScopeRef.current;
      const {budgetId,treatmentRef,doneOn}=args;
      const fail=(message:string,uncertain=false)=>({saved:false,verified:false,message,uncertain});
      if(!tabAllowed(spaceRole,"presupuestos")||!/^[a-f0-9]{64}$/.test(scope)||typeof budgetId!=="number"||!Number.isSafeInteger(budgetId)||budgetId<1||typeof treatmentRef!=="string"||!treatmentRef||typeof doneOn!=="string"||!validIsoDate(doneOn)||doneOn>chileTodayIso())return fail("Indica el folio, la fila y una fecha válida no futura.");
      const key=JSON.stringify([scope,patientId,budgetId,treatmentRef,doneOn]);
      const current=()=>selectedIdRef.current===patientId&&budgetScopeRef.current===scope;
      if(visitTreatmentBusy.current||visitTreatmentUncertain.current.has(key))return fail("Hay un guardado en curso o sin verificar. Revisa el presupuesto antes de repetir.",true);
      const fresh=async()=>{
        const r=await fetch("/api/clinical",{cache:"no-store",credentials:"same-origin"});
        if(!r.ok)throw new Error("No pude releer el presupuesto.");
        const d=await r.json() as ClinicalLoadResponse;
        if(!current()||d.viewer?.budgetCreationScope!==scope)throw new Error("Cambió la ficha o la clínica.");
        return d.budgets.find(b=>b.id===budgetId&&b.patientId===patientId);
      };
      visitTreatmentBusy.current=true;
      let sent=false;
      try{
        const budget=await fresh();
        if(!budget)return fail("Folio no disponible.");
        const version=budgetVersionData(budget);
        const index=treatmentIndex(await treatmentRefs(budget.items,version),treatmentRef);
        const item=budget.items[index];
        if(!selectTreatment(budget?[budget]:[],patientId,budgetId,index))return fail("La prestación ya está realizada o no es válida.");
        if(!budget||budget.isAlternative||/anul|rechaz/i.test(budget.status)||!item)return fail("La prestación no pertenece a un plan principal vigente.");
        if(item.doneOn)return fail("La prestación ya está realizada. No se repitió el cambio.");
        if(!approved){
          visitTreatmentReview.current={key,version,scope,expires:Date.now()+120000};
          return {saved:false,question:"¿Marco como realizada "+item.label+" ("+(item.teeth?.length?"pieza "+item.teeth.map(tooth=>nizaToothLabel(tooth)).join(", "):item.zone||"sin pieza registrada")+", fila "+(index+1)+") del presupuesto «"+budget.title.slice(0,90)+"» con fecha "+doneOn+"?"};
        }
        const review=visitTreatmentReview.current;visitTreatmentReview.current=null;
        if(!review||review.key!==key||review.scope!==scope||review.expires<Date.now()||review.version!==version)return fail("Cambió la prestación o venció la revisión. Solicita una nueva confirmación.");
        const data=await persist({action:"setBudgetItemDone",patientId,budgetId,index,done:true,doneOn,expectedBudgetVersion:version,expectedBudgetScope:scope},()=>{if(!current())throw new Error("Cambió la ficha.");sent=true;});
        if(current()&&data.budget)setBudgets(previous=>previous.map(b=>b.id===budgetId?data.budget:b));
        const check=await fresh();
        const checkedIndex=check&&item.itemId?treatmentIndex(await treatmentRefs(check.items,budgetVersionData(check)),treatmentRef):index;
        if(!check||!data.budget||(!item.itemId&&budgetVersionData(check)!==budgetVersionData(data.budget))||check.items[checkedIndex]?.doneOn!==doneOn||check.items[checkedIndex].label!==item.label)throw new Error("No se pudo verificar el resultado.");
        return {saved:true,verified:true,patientId,budgetId,index,doneOn};
      }catch{
        if(sent)visitTreatmentUncertain.current.add(key);
        return fail(sent?"El resultado quedó sin verificar. Revisa el folio antes de repetir.":"No se pudo comprobar la prestación.",sent);
      }finally{visitTreatmentBusy.current=false;}
    }
    if(name==="open_payment_receipt_scanner"){
      if(!tabAllowed(spaceRole,"pagos")||savingRef.current||voicePaymentReview.current?.stage==="saving"||voicePaymentReview.current?.stage==="uncertain")return {ok:false,opened:false,message:"No se puede abrir el escáner mientras hay otro guardado pendiente o sin permisos de pago."};
      const target=patientBudgets.find(b=>b.id===args.budgetId&&b.patientId===selectedId&&!b.isAlternative&&!/anul|rechaz/i.test(b.status));
      if(!target)return {ok:false,opened:false,message:"Indica un folio cobrable de la ficha abierta."};
      if(paymentBudgetId!==null)return {ok:false,opened:false,message:"Ya hay un formulario de abono abierto. Termínalo antes de abrir otro."};
      navigateTo("Ficha clínica",selectedId,"pagos");
      openManualPayment(target);
      return {ok:true,opened:true,saved:false,patientId:selectedId,budgetId:target.id,message:"Formulario de comprobante abierto. Usa Fotografiar o Subir archivo; aún no se registró ningún pago."};
    }
    if(name==="prepare_budget_payment"||name==="register_budget_payment"){
      const fail=(message:string,uncertain=false)=>({ok:false,saved:false,verified:false,uncertain,message});
      const scope=budgetScopeRef.current,patientId=selectedId;
      const sameOrigin=()=>selectedIdRef.current===patientId&&budgetScopeRef.current===scope;
      if(!/^[a-f0-9]{64}$/.test(scope)||!sameOrigin()||!tabAllowed(spaceRole,"pagos"))return fail("Abre la ficha correcta en tu clínica con permisos de pagos.");
      if(voicePaymentReview.current?.stage==="uncertain")return fail("Hay un abono anterior sin verificar. Revisa la cartola antes de volver a registrar por voz.",true);
      if(savingRef.current||voicePaymentReview.current?.stage==="saving"||paymentBudgetId!==null)return fail("Hay un guardado o formulario de pago abierto; termínalo antes de registrar otro.");
      const readFresh=async()=>{
        const response=await fetch("/api/clinical",{cache:"no-store",credentials:"same-origin"});
        if(!response.ok)throw new Error("No se pudo consultar la cartola vigente.");
        const data=await response.json() as ClinicalLoadResponse;
        if(!sameOrigin()||data.viewer?.budgetCreationScope!==scope||!Array.isArray(data.payments))throw new Error("No se pudo verificar la clínica o la cartola actual.");
        return data;
      };
      if(name==="prepare_budget_payment"){
        voicePaymentReview.current=null;
        const budgetId=args.budgetId,amount=args.amount,method=args.method;
        const today=chileTodayIso(),paidOn=args.paidOn===undefined?today:args.paidOn;
        const concept=args.concept===undefined?"":args.concept;
        if(typeof budgetId!=="number"||!Number.isSafeInteger(budgetId)||budgetId<1||typeof amount!=="number"||!Number.isSafeInteger(amount)||amount<1||amount>1000000000||typeof method!=="string"||!["efectivo","debito","credito","transferencia","mercadopago","transbank","otro"].includes(method)||typeof concept!=="string"||concept.length>240||typeof paidOn!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)||paidOn>today)return fail("Indica el folio, monto en pesos, medio de pago y fecha válida no futura.");
        const parsed=new Date(paidOn+"T00:00:00Z");if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==paidOn)return fail("Fecha de pago inválida.");
        try{
          const data=await readFresh();
          const budget=data.budgets.find(b=>b.id===budgetId&&b.patientId===patientId),person=data.patients.find(p=>p.id===patientId);
          if(!budget||!person||budget.isAlternative||/anul|rechaz/i.test(budget.status))return fail("El folio no corresponde a un presupuesto cobrable de esta ficha.");
          const linked=data.payments!.filter(p=>p.patientId===patientId&&p.budgetId===budgetId),paid=linked.reduce((sum,p)=>sum+p.amount,0),total=budgetTotals(budget.items).total;
          if(amount>Math.max(0,total-paid))return fail("El monto supera el saldo pendiente de este folio.");
          // Abono a prestaciones concretas del folio (Luis, 14-dic-2026), como «Por ítem» del formulario: se reparte hasta el saldo de cada una.
          const picked=args.items===undefined?[]:args.items;
          if(!Array.isArray(picked)||picked.length>40||picked.some(i=>typeof i!=="number"||!Number.isInteger(i)||i<0||i>=budget.items.length))return fail("Indica las prestaciones con su índice de list_patient_budgets (budgetId).");
          const allocations=picked.length?splitAcross(amount,[...new Set(picked as number[])],budget.items,cartola(budget.items,linked)):[];
          if(picked.length&&!allocations.length)return fail("Esas prestaciones ya están pagadas: no queda saldo donde aplicar el abono.");
          const review={id:crypto.randomUUID(),scope,patientId,budgetId,title:budget.title,patientName:person.name,version:budgetVersionData(budget),amount,method,concept:concept.trim(),paidOn,paid,count:linked.length,total,allocations,expires:Date.now()+120000,stage:"ready" as const};
          if(!sameOrigin()||savingRef.current)return fail("Cambió la ficha o hay otro guardado en curso.");
          voicePaymentReview.current=review;
          return {ok:true,saved:false,reviewId:review.id,patientId,patientName:review.patientName,budgetId,amount,method,paidOn,concept:review.concept,paid,balance:total-paid,newBalance:total-paid-amount,...(allocations.length?{appliedTo:allocations.map(a=>({index:a.index,label:a.label,amount:a.amount})),unassigned:amount-allocations.reduce((sum,a)=>sum+a.amount,0)}:{}),message:"Abono preparado, aún no registrado. Usa register_budget_payment."};
        }catch(e){return fail(e instanceof Error?e.message:"No se pudo preparar el abono.");}
      }
      const review=voicePaymentReview.current;
      if(!review||review.stage!=="ready"||review.id!==args.reviewId||review.scope!==scope||review.patientId!==patientId||review.expires<=Date.now())return fail("La revisión venció o no corresponde a esta ficha. Prepara de nuevo el abono.");
      const money=(v:number)=>v.toLocaleString("es-CL")+" pesos";
      if(!approved)return {ok:true,saved:false,question:"¿Confirmas registrar "+money(review.amount)+" por "+review.method+" el "+review.paidOn+" para "+review.patientName.slice(0,90)+", presupuesto «"+review.title.slice(0,45)+"»"+(review.allocations.length?", aplicado a "+review.allocations.map(a=>a.label.slice(0,40)+" ("+money(a.amount)+")").join(", "):"")+"? Saldo después: "+money(review.total-review.paid-review.amount)+"."};
      review.stage="saving";savingRef.current=true;
      let attempted=false;
      try{
        const before=await readFresh();
        const budget=before.budgets.find(b=>b.id===review.budgetId&&b.patientId===patientId);
        const linked=before.payments!.filter(p=>p.patientId===patientId&&p.budgetId===review.budgetId);
        if(!budget||budget.isAlternative||/anul|rechaz/i.test(budget.status)||budgetVersionData(budget)!==review.version||linked.length!==review.count||linked.reduce((sum,p)=>sum+p.amount,0)!==review.paid)throw new Error("El presupuesto o sus abonos cambiaron. Prepara una nueva revisión.");
        if(!sameOrigin()||voicePaymentReview.current!==review)throw new Error("Cambió la ficha. No se registró el abono.");
        attempted=true;
        const response=await fetch("/api/clinical",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"addPayment",patientId,budgetId:review.budgetId,expectedBudgetScope:scope,expectedBudgetVersion:review.version,expectedPaid:review.paid,expectedPaymentCount:review.count,amount:review.amount,method:review.method,concept:review.concept,paidOn:review.paidOn,requestId:review.id,...(review.allocations.length?{allocations:review.allocations}:{})})});
        const result=await response.json() as ClinicalMutationResponse;
        if(!response.ok){if(response.status<500)attempted=false;throw new Error(result.error||"No se pudo registrar el abono.");}
        const matches=(p:Payment|undefined)=>!!p&&p.patientId===patientId&&p.budgetId===review.budgetId&&p.amount===review.amount&&p.method===review.method&&p.concept===review.concept&&p.paidOn===review.paidOn;
        if(!result.payment?.id||!matches(result.payment))throw new Error("No se recibió el comprobante esperado.");
        requestDriveBackup(patientId);
        const after=await readFresh().catch(error=>{
          if(!sameOrigin()||voicePaymentReview.current!==review)throw error;
          return readFresh();
        });
        if(!sameOrigin()||voicePaymentReview.current!==review)throw new Error("Cambió la ficha durante la verificación del abono.");
        const saved=after.payments!.find(p=>p.id===result.payment!.id);
        const freshBudget=after.budgets.find(b=>b.id===review.budgetId&&b.patientId===patientId);
        // Con prestaciones indicadas, la relectura debe traer las mismas asignaciones (Codex, PR 913); si no, queda incierto.
        const sameAllocations=(p:Payment)=>{const got=[...(p.allocations??[])].sort((a,b)=>a.index-b.index),want=[...review.allocations].sort((a,b)=>a.index-b.index);return got.length===want.length&&got.every((a,i)=>a.index===want[i].index&&a.label===want[i].label&&a.amount===want[i].amount)};
        if(!saved||!matches(saved)||!sameAllocations(saved)||!freshBudget)throw new Error(saved&&matches(saved)&&!sameAllocations(saved)?"El abono quedó registrado, pero no pude verificar a qué prestaciones se aplicó. Revisa la cartola.":"No se pudo verificar el pago en la cartola.");
        const freshLinked=after.payments!.filter(p=>p.patientId===patientId&&p.budgetId===review.budgetId);
        const balance=Math.max(0,budgetTotals(freshBudget.items).total-freshLinked.reduce((sum,p)=>sum+p.amount,0));
        setPayments(previous=>[...freshLinked,...previous.filter(p=>p.patientId!==patientId||p.budgetId!==review.budgetId)]);
        setBudgets(previous=>previous.map(b=>b.id===freshBudget.id&&b.patientId===patientId?freshBudget:b));
        voicePaymentReview.current=null;
        setChartMessage("Abono registrado y verificado en folio "+review.budgetId+". Saldo: "+money(balance)+".");
        navigateTo("Ficha clínica",patientId,"pagos");
        return {ok:true,saved:true,verified:true,paymentId:saved.id,patientId,budgetId:review.budgetId,amount:saved.amount,balance,message:"Pago registrado y verificado. Saldo pendiente: "+money(balance)+"."};
      }catch(e){
        if(attempted)review.stage="uncertain";else voicePaymentReview.current=null;
        return fail((e instanceof Error?e.message:"No se pudo registrar.")+(attempted?" No repitas el pago; revisa la cartola.":""),attempted);
      }finally{savingRef.current=false;}
    }
    return {ok:false,message:"Operación de presupuesto no disponible."};
  };
  const recoverPendingBudget=async()=>{
    if(!patient||savingRef.current)return;
    let origin:BudgetDraftOrigin;
    try{origin=checkDraftOrigin();}catch(e){setFormError(DRAFT_IDENTITY_ERROR);return;}
    const patientId=origin.patientId, pending=readPendingBudgetCreation(origin.scope,patientId);if(!pending)return;
    savingRef.current=true;setSaving(true);
    try{
      const resolve=async(cancelMissing=false)=>{checkDraftOrigin(origin);const response=await fetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"resolveBudgetCreation",patientId,expectedBudgetScope:origin.scope,creationRequestId:pending.id,cancelMissing})});const data=await response.json() as {creationStatus?:string;budget?:Budget;budgetId?:number;error?:string};if(!response.ok)throw new Error(data.error||"No se pudo verificar el guardado.");return data;};
      let result=await resolve();
      if(result.creationStatus==="missing"){if(!window.confirm("No se encontró un guardado confirmado. ¿Cancelar la solicitud anterior para impedir que llegue tarde y crear otro presupuesto accidentalmente?"))return;result=await resolve(true);}
      checkDraftOrigin(origin);
      if(result.creationStatus==="committed"&&result.budget?.patientId===patientId){const saved=result.budget;setBudgets(previous=>[saved,...previous.filter(b=>b.id!==saved.id)]);clearBudgetCreation(origin.scope,patientId,pending.id);budgetVoiceRequest.current=null;
        if(saved.title===budgetTitle.trim()&&sameBudgetContents(saved.items,withoutBlankBudgetRows(budgetItems))){editBudget(saved,true);setFormError("Se recuperó el presupuesto número "+saved.id+". No se creó otro.");}
        else setFormError("Se recuperó el presupuesto número "+saved.id+". El borrador actual no se guardó; revisa el folio antes de crear otro.");
      }else if(result.creationStatus==="cancelled"||result.creationStatus==="archived"){clearBudgetCreation(origin.scope,patientId,pending.id);budgetVoiceRequest.current=null;setFormError(result.creationStatus==="cancelled"?"Solicitud anterior cancelada de forma segura. Puedes guardar el borrador actual.":"El folio anterior "+result.budgetId+" fue archivado o eliminado. No se creó otro; revisa la papelera.");}
      else throw new Error("No se pudo comprobar el estado del guardado.");
    }catch(e){setFormError(e instanceof Error?e.message:"No se pudo verificar el guardado.");}finally{savingRef.current=false;setSaving(false);}
  };
  const startBudgetAlternative=(budget:Budget)=>{if(budget.patientId!==selectedId||!bindBudgetDraft("budget",null,budget.id))return;setBudgetTitle(budget.title+" · Alternativa");setBudgetItems(budget.items.map(({doneOn:_done,...item})=>({...item,phase:item.phase||"Fase 1",discountPercent:item.discountPercent??0})));setEditingBudgetId(null);setAlternativeParentBudgetId(budget.id);setModal("budget")};
  // Estado del ítem desde el árbol de la evolución (Iniciar / Terminar / volver a pendiente).
  const setBudgetItemStatus=async(budgetId:number,index:number,status:string)=>{
    const source=patientBudgets.find(b=>b.id===budgetId);if(!source)throw new Error("El presupuesto ya no está disponible.");
    const data=await persist({action:"setBudgetItemStatus",patientId:selectedId,budgetId,index,expectedBudgetVersion:budgetVersionData(source),status,date:chileTodayIso()});
    setBudgets(previous=>previous.map(b=>b.id===budgetId?data.budget:b));
  };
  const setBudgetItemDone=async(budgetId:number,index:number,doneOn:string|null)=>{
    const source=patientBudgets.find(b=>b.id===budgetId);if(!source)throw new Error("El presupuesto ya no está disponible.");
    const data=await persist({action:"setBudgetItemDone",patientId:selectedId,budgetId,index,expectedBudgetVersion:budgetVersionData(source),done:doneOn!==null,...(doneOn?{doneOn}:{})});
    setBudgets(previous=>previous.map(b=>b.id===budgetId?data.budget:b));
  };
  const removeBudgetItem=async(budgetId:number,index:number)=>{
    const source=patientBudgets.find(b=>b.id===budgetId);if(!source)throw new Error("El presupuesto ya no está disponible.");
    const data=await persist({action:"removeBudgetItem",patientId:selectedId,budgetId,index,expectedBudgetVersion:budgetVersionData(source)}) as {budget?:Budget;removedBudgetId?:number};
    // Si era la única prestación, el servidor elimina el plan completo.
    setBudgets(previous=>data.removedBudgetId?previous.filter(b=>b.id!==data.removedBudgetId):previous.map(b=>b.id===budgetId&&data.budget?data.budget:b));
  };
  const setBudgetAlta=async(budget:Budget,alta:boolean)=>{
    const data=await persist({action:"setBudgetStatus",patientId:budget.patientId,budgetId:budget.id,alta,expectedBudgetVersion:budgetVersionData(budget)});
    setBudgets(previous=>previous.map(b=>b.id===budget.id?data.budget:b));
  };
  const saveBudgetValidity=async(days:number)=>{
    const response=await fetch("/api/preferencias",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({budgetValidityDays:days})});
    const data=await response.json().catch(()=>({})) as {budgetValidityDays?:number;error?:string};
    if(!response.ok||!data.budgetValidityDays)throw new Error(data.error||"No se pudo guardar la vigencia.");
    setBudgetValidityDays(data.budgetValidityDays);
  };
  const selectBudgetAlternative=async(budget:Budget)=>{
    if(!patient||budget.patientId!==selectedId||!budget.isAlternative)return;
    if(!window.confirm("¿Establecer «"+budget.title+"» como plan principal? El plan actual pasará a ser una alternativa. No se trasladarán pagos."))return;
    try{
      const data=await persist({action:"selectBudgetAlternative",patientId:selectedId,budgetId:budget.id});
      if(!data.budgets)throw new Error("No se pudo actualizar el grupo de alternativas.");
      setBudgets(previous=>[...previous.filter(item=>item.patientId!==selectedId),...data.budgets!]);
      setChartMessage("La alternativa quedó establecida como plan principal. Los pagos no se trasladaron.");
    }catch(error){setChartMessage(error instanceof Error?error.message:"No se pudo cambiar el plan principal.")}
  };
  const openManualPayment=(budget:Budget,preselect:number[]=[])=>{
    if(!patient||budget.patientId!==selectedId||budget.isAlternative)return;
    setPaymentPreselect(preselect);
    setPaymentBudgetId(budget.id);
  };
  const saveManualPayment=async(input:ManualPaymentInput)=>{
    const budget=patientBudgets.find(item=>item.id===input.budgetId);
    if(!patient||!budget||budget.patientId!==selectedId||budget.isAlternative)throw new Error("El tratamiento ya no está disponible para registrar pagos.");
    const paid=patientPayments.filter(payment=>payment.budgetId===budget.id).reduce((sum,payment)=>sum+payment.amount,0);
    const balance=Math.max(0,budgetTotals(budget.items).total-paid);
    if(input.amount>balance)throw new Error("El saldo cambió. Revisa el plan y vuelve a ingresar el monto.");
    const data=await persist({action:"addPayment",patientId:selectedId,budgetId:budget.id,expectedBudgetVersion:budgetVersionData(budget),amount:input.amount,method:input.method,concept:input.concept,paidOn:input.paidOn,requestId:input.requestId,...(input.receiptDraftId?{receiptDraftId:input.receiptDraftId,receiptDuplicateAcknowledged:input.receiptDuplicateAcknowledged===true,receiptReviewAcknowledged:input.receiptReviewAcknowledged===true}:{}),...(input.allocations?.length?{allocations:input.allocations}:{})});
    const savedPayment=data.payment;
    if(!savedPayment)throw new Error("El servidor no confirmó el registro del pago.");
    setPayments(previous=>[savedPayment,...previous.filter(payment=>payment.id!==savedPayment.id)]);
    setChartMessage("Pago o abono de $"+input.amount.toLocaleString("es-CL")+" registrado en «"+budget.title+"». Falta pagar: $"+Math.max(0,balance-input.amount).toLocaleString("es-CL")+".");
  };
  const deleteFichaAppointment=(appointment:Appointment)=>setPendingDelete({...citaFichaPorBorrar(appointment,patients.find(p=>p.id===appointment.patientId)?.name),run:async()=>{try{const data=await persist({action:"deleteAppointment",patientId:appointment.patientId,appointmentId:appointment.id});setAppointments(previous=>previous.filter(a=>a.id!==appointment.id));setApptNote(JSON.stringify({iso:"",text:data.calendar==="error"?"Cita borrada de la ficha, pero no se pudo borrar en Google Calendar; bórrala allá.":data.calendar==="solo-lectura"?"Cita borrada de la ficha. Tu Google Calendar está solo para lectura: bórrala allá.":"✓ Cita borrada de la ficha y de la agenda."}));await reloadAgenda();window.dispatchEvent(new Event(AGENDA_CHANGED))}catch(e){window.alert(e instanceof Error?e.message:"No se pudo borrar la cita.")}}});
  const editAppointment=(appointment:Appointment)=>{setSelectedId(appointment.patientId);setEditingAppointmentId(appointment.id);setApptReason(appointment.reason);setApptDate(appointment.day.split("-").reverse().join("-"));setApptTime(appointment.time);const linked=agendaEvents.find(item=>item.appointmentId===appointment.id||item.id===-appointment.id);const lasts=appointment.minutes||(linked?Math.round((Date.parse(linked.endAt)-Date.parse(linked.startAt))/60000):0);const end=endOf(appointment.time,lasts>0?lasts:30);setApptEnd({end,was:tramoMinutes(appointment.time,end)});setEditPriority(null);setModal("editAppointment")};
  const savePatientDraft=useCallback(async(draft:PatientDraft,intakeId?:number)=>{
    const clean={name:draft.name.trim(),birthDate:draft.birthDate.trim(),rut:draft.rut.trim(),docType:draft.docType??"rut" as DocumentType,phone:draft.phone.trim(),email:draft.email.trim(),reason:draft.reason.trim()};
    const validation=validatePatientDraft(clean);
    setPatientAttemptedSave(true);
    if(!validation.valid){
      const message=patientValidationMessage(validation);
      setPatientError(message);
      if(validation.missingFields.length)window.setTimeout(()=>nameRef.current?.focus(),0);
      else if(validation.invalidFields.includes("Fecha de nacimiento"))window.setTimeout(()=>birthDateRef.current?.focus(),0);
      else if(validation.invalidFields.includes("RUN / RUT"))window.setTimeout(()=>rutRef.current?.focus(),0);
      throw new Error(message);
    }
    const data=await persist({action:"createPatient",name:clean.name,birthDate:clean.birthDate,rut:displayDocument(clean.rut,clean.docType),documentType:clean.docType,phone:clean.phone,email:clean.email,reason:clean.reason,address:addressRef.current,profile:profileRef.current,...(intakeId?{intakeId}:{})});
    setPatients(previous=>[data.patient,...previous]);setSelectedId(data.patient.id);setNavigationHistory([]);setSection("Ficha clínica");
    return data.patient as Patient;
  },[persist]);
  // Asistente de voz: nuevo ingreso. Escribe en el formulario lo dictado y, si se pide, crea la ficha con lo básico.
  // Asistente de voz: receta o certificado de la ficha abierta. Abre «Documentación» dentro de la ficha (o usa la sección con su paciente).
  const liveOpenDocuments=():{opened:boolean;patientId?:number;message:string}=>{
    if(modalRef.current||printingBudgetId!==null)return {opened:false,message:"Hay otro formulario o vista previa en curso. Ciérralo antes de abrir documentación."};
    if(isStaffRole(spaceRole))return {opened:false,message:"Tu rol no permite preparar documentos clínicos."};
    if(section==="Ficha clínica"&&patient){setDocsOpenFor(patient.id);return {opened:true,patientId:patient.id,message:"Documentación abierta."}}
    if(section==="Documentación")return {opened:true,message:"Documentación abierta."};
    return {opened:false,message:"Primero abre la ficha del paciente: find_patient y open_patient_record. Luego vuelve a llamar fill_clinical_document."};
  };
  // Asistente de voz: receta o documento sin abrir la ficha. Solo identifica al paciente; nada cambia en pantalla.
  const liveDocumentPatient=(patientId:number):{ok:true;patient:{id:number;name:string;email:string};alerts:string[]}|{ok:false;message:string}=>{
    if(isStaffRole(spaceRole))return {ok:false,message:"Tu rol no permite preparar documentos clínicos."};
    const found=patients.find(item=>item.id===patientId);
    if(!found)return {ok:false,message:"No encontré esa ficha. Búscala con find_patient y repite con su patientId."};
    const alerts=[...new Set(deriveMedicalAlerts({allergies:found.allergies,history:found.history}).map(item=>item.text))].slice(0,8);
    return {ok:true,patient:{id:found.id,name:found.name,email:found.email||""},alerts};
  };
  const liveNewPatient=async(spoken:LivePatientIntake,saveNow:boolean,observe?:Observe):Promise<Record<string,unknown>>=>{
    // Solo el ingreso por voz emite etapas, sin valores de campos ni mensajes de error.
    const observeWrite=async <T,>(stage:"intake_update"|"intake_create",run:()=>Promise<T>)=>{
      const start=performance.now();
      try{
        const result=await run();
        observe?.(stage,"ok",performance.now()-start);
        return result;
      }catch(error){observe?.(stage,"failed",performance.now()-start);throw error;}
    };
    if(spaceRole==="asistente")observe?.("intake_role","blocked");
    if(spaceRole==="asistente")return {filled:false,created:false,message:"Tu rol no permite crear fichas."};
    if(spoken.rename){
      const {patientId,expectedName}=spoken.rename;
      const target=patients.find(item=>item.id===patientId);
      if(!Number.isSafeInteger(patientId)||patientId<=0||section!=="Ficha clínica"||selectedIdRef.current!==patientId||!target||target.name!==expectedName||modalRef.current)
        return {saved:false,message:"Abre e identifica la ficha exacta y lee su nombre registrado antes de corregir. No se escribió nada."};
      if(spoken.problems.length||!spoken.fields.name)return {saved:false,problems:spoken.problems,message:spoken.problems[0]?.message??"Indica el nombre corregido."};
      const name=spoken.fields.name;
      try{
        const data=await persist({action:"updatePatient",patientId,name,expectedName},()=>{
          if(selectedIdRef.current!==patientId||modalRef.current)throw new Error("Cambió la ficha activa; no se guardó.");
        });
        if(data.patient?.id!==patientId||data.patient?.name!==name)return {saved:false,verificationFailed:true,message:"No pude verificar el nombre. Revisa la ficha; no repitas la escritura."};
        setPatients(previous=>previous.map(item=>item.id===patientId?{...item,name}:item));
        if(liveIntakeRef.current?.id===patientId){liveIntakeRef.current=null;newPatientSkippedRef.current=[];newPatientMissRef.current={};newPatientQuickRef.current=false;}
        return {saved:true,verified:true,patientId,name,message:"Nombre corregido y verificado. No preguntes otros datos."};
      }catch(e){return {saved:false,message:e instanceof Error?e.message:"No pude confirmar la corrección. Revisa la ficha antes de repetir."};}
    }
    // Un adjunto identifica un ingreso independiente. Nunca parcha un homónimo en curso
    // ni hereda el borrador, la dirección o los antecedentes de otra persona.
    if(spoken.attachmentIdentity){
      const {name,rut,docType}=spoken.fields;
      if(spoken.problems.length||!name||docType!=="rut"||!rut||!validRut(rut)||!saveNow)
        return {filled:false,created:false,message:"Revisa el nombre y RUT del adjunto antes de continuar."};
      if(modalRef.current || savingRef.current || selectedPatientIntakeId)
        return {filled:false,created:false,message:"Hay otro formulario o ingreso pendiente. Consérvalo y resuélvelo antes de continuar."};
      const matches=registeredMatches(spoken.fields,patients);
      if(matches.byRut.length){
        observe?.("duplicate_id","blocked");
        const known=matches.byRut[0];
        if(matches.byRut.length!==1 || !sameRut(rut,known.rut) || normalizePatientName(known.name)!==normalizePatientName(name))
          return {filled:false,created:false,blocked:true,message:"El RUT no identifica una sola ficha con ese nombre. Aclara la identidad antes de preparar la orden."};
        return {filled:false,created:false,alreadyRegistered:true,patientId:known.id,name:known.name,message:"Ya existe la ficha. No crees otra."};
      }
      if(matches.byName.length){
        observe?.("duplicate_name","blocked");
        return {filled:false,created:false,blocked:true,message:"Hay una ficha con ese nombre sin coincidencia de RUT. ¿Es la misma persona?"};
      }
      // Un ingreso guiado anterior ya guardado no es el destino de esta ficha nueva.
      liveIntakeRef.current=null;
    }
    // Género, estado civil o educación que no calzan dos veces: se dejan en blanco y se sigue (no quedar pegada en «Datos adicionales»).
    const {intake,autoSkipped}=settleProfileMisses(spoken,newPatientMissRef.current),skippedNote=autoSkippedNote(autoSkipped);
    // «Ficha rápida» (21-dic-2026): con nombre y apellido (y RUT si lo dijo) se crea y no se pregunta nada más.
    if(intake.quick)newPatientQuickRef.current=true;
    let genderNote="";
    if(modalRef.current&&modalRef.current!=="patient")observe?.("intake_context","blocked");
    if(modalRef.current&&modalRef.current!=="patient")return {filled:false,created:false,message:"Hay otra ventana abierta. Pide cerrarla antes del nuevo ingreso."};
    // Ingreso en curso: la ficha ya se creó con el nombre y el apellido; cada dato nuevo se guarda de inmediato en ella.
    const current=liveIntakeRef.current,currentPatient=current&&Date.now()-current.at<20*60_000?patients.find(item=>item.id===current.id):undefined;
    if(intake.rutTargetId!==undefined){
      const problem=modalRef.current||section!=="Ficha clínica"||savingRef.current
        ? "Vuelve a la ficha del ingreso y espera a que termine el guardado."
        : intakeRutProblem(intake.rutTargetId,selectedIdRef.current,currentPatient,intake.fields.rut??"");
      if(problem)observe?.("intake_context","blocked");
      if(problem)return {filled:false,saved:false,message:problem};
    }
    if(intake.resume&&(Object.keys(intake.fields).length||intake.differentPerson||saveNow||intake.skip?.length))return {filled:false,inProgress:true,message:"Para retomar, llama solo con resume=true y sin otros datos."};
    if(intake.resume&&!currentPatient&&modalRef.current!=="patient")return {resumeUnavailable:true,filled:false,message:"No hay un ingreso activo en esta pantalla. Identifica la ficha existente; no crees otra."};
    if(currentPatient&&selectedId!==currentPatient.id&&!intake.differentPerson)observe?.("intake_context","blocked");
    if(currentPatient&&selectedId!==currentPatient.id&&!intake.differentPerson)return {filled:false,inProgress:true,message:"El ingreso sigue vinculado a otra ficha. Identifícala y vuelve a abrirla antes de continuar; no se escribió nada."};
    const sameName=!intake.differentPerson&&((intake.fields.name===undefined)||(currentPatient!==undefined&&namesMatch(currentPatient.name,intake.fields.name)));
    if(current&&currentPatient&&sameName){
      const f=intake.fields;
      if(intake.skip?.length)newPatientSkippedRef.current=[...new Set([...newPatientSkippedRef.current,...intake.skip])];
      if(intake.problems.length)return {filled:false,created:true,saved:false,inProgress:true,patientId:currentPatient.id,problems:intake.problems,message:"Antes de guardar, pregunta: "+intake.problems[0].message};
      const written:string[]=[],payload:Record<string,unknown>={action:"updatePatient",patientId:currentPatient.id,name:currentPatient.name};
      if(f.name!==undefined&&f.name.trim()&&f.name.trim()!==currentPatient.name){payload.name=f.name.trim();written.push("nombre")}
      if(f.rut!==undefined){const type=f.docType??"rut";payload.rut=displayDocument(f.rut,type);payload.documentType=type;written.push(type==="rut"?"RUT":type==="pasaporte"?"pasaporte":"documento")}
      if(f.birthDate!==undefined){payload.birthDate=f.birthDate;written.push("fecha de nacimiento")}
      if(f.phone!==undefined){payload.phone=f.phone;written.push("teléfono")}
      if(f.email!==undefined){payload.email=f.email;written.push("correo")}
      if(f.reason!==undefined){payload.reason=f.reason;written.push("motivo")}
      const extras=liveProfilePatch(f);
      if(f.gender===undefined&&intake.inferredGender&&!String(currentPatient.profile?.gender??"").trim()){extras.gender=intake.inferredGender;genderNote=inferredGenderNote(intake.inferredGender)}
      if(Object.keys(extras).length||f.documentCountry!==undefined){payload.profile={...emptyProfile(),...(currentPatient.profile??{}),...extras,...(f.documentCountry!==undefined?{documentCountry:f.documentCountry}:{})};written.push(...Object.keys(extras));if(f.documentCountry!==undefined)written.push("país del documento")}
      let latest=currentPatient;
      if(written.length){
        try{
          const data=await observeWrite("intake_update",()=>persist({...payload,expectedBudgetScope:budgetCreationScope},()=>{
            if(selectedIdRef.current!==currentPatient.id||liveIntakeRef.current!==current||budgetScopeRef.current!==budgetCreationScope)
              throw new Error("Cambió la ficha del ingreso. Revisa la ficha antes de continuar.");
          }));
          if(data.patient?.id!==currentPatient.id)return {filled:false,uncertain:true,verified:false,message:"No pude comprobar la ficha del ingreso. Revisa el dato antes de repetir."};
          if(f.rut && payload.documentType==="rut" && !sameRut(f.rut,data.patient?.rut))observe?.("intake_id","failed");
          if(f.rut && payload.documentType==="rut" && (data.patient?.id!==currentPatient.id || !sameRut(f.rut,data.patient?.rut)))
            return {filled:false,saved:false,verified:false,message:"No pude verificar el RUT devuelto por la ficha. Revisa el ingreso antes de repetir."};
          latest={...currentPatient,...data.patient} as Patient;
          if(f.reason!==undefined)current.reasonSet=true;
          setPatients(previous=>previous.map(item=>item.id===latest.id?{...item,...data.patient}:item));
        }catch(e){return {filled:false,created:true,saved:false,inProgress:true,error:e instanceof Error?e.message:"No se pudo guardar ese dato.",patientId:currentPatient.id,message:e instanceof Error?e.message:"No se pudo guardar ese dato."}}
      }
      current.at=Date.now();
      const guide=newPatientGuide({name:latest.name,rut:latest.rut||"",phone:latest.phone||"",birthDate:latest.birthDate||"",...liveProfilePatch(latest.profile??{}),email:latest.email||"",reason:current.reasonSet?latest.reason:""},newPatientSkippedRef.current,newPatientQuickRef.current);
      if(saveNow||!guide.nextQuestion){liveIntakeRef.current=null;newPatientSkippedRef.current=[];newPatientMissRef.current={};newPatientQuickRef.current=false;return {filled:true,created:true,saved:true,...(f.rut&&payload.documentType==="rut"?{verified:true}:{}),inProgress:false,patientId:latest.id,name:latest.name,written,message:skippedNote+genderNote+"Todo quedó guardado en la ficha. No preguntes nada más."}}
      return {filled:true,created:true,saved:true,...(f.rut&&payload.documentType==="rut"?{verified:true}:{}),inProgress:true,patientId:latest.id,written,nextQuestion:guide.nextQuestion,remaining:guide.remaining,message:skippedNote+genderNote+"Guardé "+(written.join(", ")||"nada nuevo")+" en la ficha. "+guide.message};
    }
    liveIntakeRef.current=null;
    // ¿Ya está ingresado? Mismo RUT: nunca se duplica. Mismo nombre: se pregunta si es otra persona.
    const found=registeredMatches(intake.fields,patients);
    const describe=(item:Patient)=>({patientId:item.id,name:item.name,rut:item.rut||"",birthDate:item.birthDate||""});
    if(found.byRut.length)observe?.("duplicate_id","blocked");
    if(found.byRut.length>1)return {filled:false,created:false,alreadyRegistered:true,matches:found.byRut.map(describe),message:"El documento corresponde a varias fichas. Pide identificar la ficha correcta antes de abrirla. No crees otra."};
    if(found.byRut.length)return {filled:false,created:false,alreadyRegistered:true,matches:found.byRut.map(describe),message:`Ya está ingresado con ese documento: ${found.byRut[0].name}. Abre su ficha con open_patient_record (patientId ${found.byRut[0].id}); no se crea otra.`};
    if(found.byName.length&&!intake.differentPerson)observe?.("duplicate_name","blocked");
    if(found.byName.length&&!intake.differentPerson)return {filled:false,created:false,alreadyRegistered:true,matches:found.byName.map(describe),message:registeredNameMessage(found.byName,section==="Ficha clínica"?selectedIdRef.current:null)};
    if(modalRef.current!=="patient")openNewPatientForm("");
    if(intake.quick)newPatientQuickRef.current=true;
    if(intake.skip?.length)newPatientSkippedRef.current=[...new Set([...newPatientSkippedRef.current,...intake.skip])];
    const f=intake.fields,draft:PatientDraft={...patientDraftRef.current},written:string[]=[];
    if(f.name!==undefined){setName(f.name);draft.name=f.name;written.push("nombre")}
    if(f.rut!==undefined){const type=f.docType??"rut";setRut(f.rut);setDocType(type);draft.rut=f.rut;draft.docType=type;written.push(type==="rut"?"RUT":type==="pasaporte"?"pasaporte":"documento")}
    if(f.documentCountry!==undefined){changeProfile({documentCountry:f.documentCountry});written.push("país del documento")}
    if(f.birthDate!==undefined){setBirthDate(f.birthDate);draft.birthDate=f.birthDate;written.push("fecha de nacimiento")}
    if(f.phone!==undefined){setPhone(f.phone);draft.phone=f.phone;written.push("teléfono")}
    if(f.email!==undefined){setEmail(f.email);draft.email=f.email;written.push("correo")}
    const extras=liveProfilePatch(f);if(Object.keys(extras).length){changeProfile(extras);written.push(...Object.keys(extras))}
    if(f.gender===undefined&&intake.inferredGender&&!profileRef.current.gender){changeProfile({gender:intake.inferredGender});written.push("gender");genderNote=inferredGenderNote(intake.inferredGender)}
    if(f.reason!==undefined){setReason(f.reason);draft.reason=f.reason;written.push("motivo")}
    patientDraftRef.current=draft;setPatientError("");
    const shown={name:draft.name,rut:draft.rut,birthDate:draft.birthDate,phone:draft.phone,email:draft.email};
    const pending=livePatientPending(draft);
    if(intake.problems.length)return {filled:written.length>0,written,created:false,form:shown,problems:intake.problems,message:"Antes de guardar, pregunta: "+intake.problems[0].message};
    if(!saveNow&&validatePatientDraft(draft).valid&&!savingRef.current){
      // Se va guardando a medida que avanza: con nombre y apellido válidos la ficha se crea ya, y lo que sigue se agrega a ella.
      savingRef.current=true;setSaving(true);
      try{
        const intakeId=selectedPatientIntakeId??undefined;
        const created=await observeWrite("intake_create",()=>savePatientDraft(draft,intakeId));
        if(intakeId)setPendingPatientIntakes(previous=>previous.filter(item=>item.id!==intakeId));
        const extrasNow=liveProfilePatch(profileRef.current);
        liveIntakeRef.current={id:created.id,at:Date.now(),reasonSet:Boolean(draft.reason.trim())};
        resetModal();
        const guide=newPatientGuide({...draft,...extrasNow,name:created.name},newPatientSkippedRef.current,newPatientQuickRef.current);
        if(!guide.nextQuestion){liveIntakeRef.current=null;newPatientSkippedRef.current=[];newPatientMissRef.current={};newPatientQuickRef.current=false}
        return {filled:true,created:true,saved:true,inProgress:Boolean(guide.nextQuestion),patientId:created.id,name:created.name,written,nextQuestion:guide.nextQuestion,remaining:guide.remaining,message:skippedNote+genderNote+"Ficha creada y guardada; lo que sigas dictando se guarda de inmediato. "+(guide.nextQuestion?guide.message:"Ya están todos los datos.")};
      }catch(e){return {filled:true,created:false,form:shown,message:e instanceof Error?e.message:"No se pudo crear la ficha."}}
      finally{savingRef.current=false;setSaving(false)}
    }
    if(!saveNow){
      // Ingreso guiado: se pregunta una caja a la vez hasta que el profesional diga «está bien» (save=true).
      const guide=newPatientGuide({...draft,...liveProfilePatch(profileRef.current)},newPatientSkippedRef.current,newPatientQuickRef.current);
      return {filled:true,written,created:false,inProgress:true,form:shown,pending,nextQuestion:guide.nextQuestion,remaining:guide.remaining,canSave:guide.canSave,message:skippedNote+genderNote+"Escribí "+(written.join(", ")||"nada nuevo")+" en «Nuevo paciente». Aún no se guarda. "+guide.message};
    }
    if(!draft.name||draft.name.trim().split(/\s+/).filter(Boolean).length<2)return {filled:written.length>0,written,created:false,inProgress:true,form:shown,nextQuestion:newPatientGuide({...draft,...liveProfilePatch(profileRef.current)},newPatientSkippedRef.current,newPatientQuickRef.current).nextQuestion,message:"Para guardar falta el nombre y al menos un apellido. Pregúntalo: ¿Nombre y apellido del paciente?"};
    if(savingRef.current)observe?.("intake_busy","waiting");
    if(savingRef.current)return {filled:true,created:false,message:"Ya se está guardando la ficha. Espera el resultado."};
    savingRef.current=true;setSaving(true);
    try{
      const intakeId=selectedPatientIntakeId??undefined;
      const created=await observeWrite("intake_create",()=>savePatientDraft(draft,intakeId));
      if(intakeId)setPendingPatientIntakes(previous=>previous.filter(item=>item.id!==intakeId));
      resetModal();newPatientSkippedRef.current=[];newPatientMissRef.current={};newPatientQuickRef.current=false;
      return {filled:true,created:true,patientId:created.id,name:created.name,rut:created.rut||"",pending,message:genderNote+"Ficha creada"+(pending.length?". Queda pendiente: "+pending.join(", ")+"; se completa después en «Editar datos».":".")};
    }catch(e){return {filled:true,created:false,form:shown,message:e instanceof Error?e.message:"No se pudo crear la ficha."}}
    finally{savingRef.current=false;setSaving(false)}
  };
  /** Valida el plan antes de enviarlo: dice qué falta (nombre del plan o qué prestación) y marca esa prestación. */
  const checkBudgetForm=(allowZero:boolean)=>{
    setBudgetProblemIndex(null);
    if(!budgetTitle.trim()){budgetTitleRef.current?.focus();throw new Error("Falta el nombre del plan (arriba, en «Nombre del plan»).")}
    // La fila vacía que queda al final (sin nombre ni valor) no impide guardar: se descarta.
    const rows=withoutBlankBudgetRows(budgetItems);
    const problem=budgetItemsProblem(rows,allowZero);
    const items=problem?null:normalizeBudgetItems(rows,allowZero);
    if(problem||!items){
      const index=problem?.index??null;
      const original=index===null?null:budgetItems.indexOf(rows[index]);
      setBudgetProblemIndex(original!==null&&original>=0?original:null);
      throw new Error(problem?.message?.replace(/^Prestación \d+/,original!==null&&original>=0?`Prestación ${original+1}`:"Prestación")??"Revisa las prestaciones del plan.");
    }
    if(rows.length!==budgetItems.length)setBudgetItems(rows);
    return items;
  };
  const save=async(andBook=false)=>{
    if(savingRef.current)return;
    savingRef.current=true;setSaving(true);setFormError("");setPatientError("");
    try{
      if(modal==="patient"){
        const birth=birthDateRef.current?.value||birthDate;
        const patientDraft={name,birthDate:birth,rut,docType,phone,email,reason};
        patientDraftRef.current=patientDraft;
        const created=await savePatientDraft(patientDraft,selectedPatientIntakeId??undefined);
        if(selectedPatientIntakeId)setPendingPatientIntakes(previous=>previous.filter(intake=>intake.id!==selectedPatientIntakeId));
        const dictated=pendingDictationRef.current;pendingDictationRef.current="";
        if(created&&andBook)openNewApptFor(created,patientDraft.reason);
        if(created&&dictated.split(/\s+/).filter(Boolean).length>=15)setDictationRequest({nonce:Date.now(),text:dictated,patientId:created.id});
      }
      if(modal==="editPatient"){
        if(!validPhone(phone.trim())||!validEmail(email.trim())||!profilePhonesValid(profileRef.current)||(rut.trim()&&!isValidDocument(rut.trim(),docType)))throw new Error("Revisa el documento de identidad, teléfono y correo electrónico.");
        if(!validExistingPatientName(name,patient?.name||""))throw new Error("Para cambiar el nombre de una ficha existente, ingresa al menos un nombre y un apellido.");
        const data=await persist({action:"updatePatient",patientId:selectedId,name:name.trim(),...(birthDate&&birthDate!==patient?.birthDate?{birthDate}:{}),rut:displayDocument(rut,docType),documentType:docType,phone:phone.trim(),email:email.trim(),...(writesClinical(spaceRole)?{allergies:allergies.trim(),history:history.trim()}:{}),address,profile:profileRef.current});
        setPatients(previous=>previous.map(p=>p.id===selectedId?{...p,...data.patient,intakeCompleted:p.intakeCompleted}:p));
      }
      if(modal==="note"){
        if(!noteBody.trim())throw new Error("Escribe o dicta el registro clínico antes de guardar.");
        // Mismo criterio que «Corregir con IA» en esta ventana: un número sin punto sigue la nomenclatura de Configuración.
        if(!voiceNumbering&&numberingMatters(noteBody))throw new Error("No se pudo leer tu nomenclatura de Configuración. Escribe la pieza con punto (1.4) o nombra el sistema («pieza chilena 14»), y guarda.");
        const body=dictationWithNumbering(noteBody.trim(),voiceNumbering),crown=cementedCrownFromEvolution(body),implants=installedImplantTeeth(body);
        const details=[...(implants.length?[`Posible actualización automática del odontograma: implante en FDI ${implants.map(formatFdi).join(", ")}.`]:[]),...(crown?[`Posible actualización automática: corona${crown.onImplant?" sobre implante":""} en FDI ${formatFdi(crown.tooth)}${crown.material?`, material ${crown.material}`:""}${crown.shade?`, color ${crown.shade}`:""}.`]:[])];
        // Ventana «Esto va a cambiar en el odontograma»: lo que la evolución escrita registraría, para aceptarlo con un toque.
        let accepted:import("@/lib/dictation/proposal").OdontogramChange[]=[],sheetShown=false;
        const shownChart=toothStatuses[selectedId];
        try{
          const chart=toothStatuses[selectedId];
          if(chart){
            const {proposeChangesFromEvolution}=await import("@/lib/evolution-changes");
            const proposal=proposeChangesFromEvolution(body,chileTodayIso(),chart as never,[...implants,...(crown?[crown.tooth]:[])]);
            details.push(...proposal.notices);
            if(proposal.cards.length){
              sheetShown=true;
              const decision=await askChanges(proposal.cards,details);
              if(decision.action==="cancel")return;
              if(decision.action==="apply"){const {withCrownMaterials}=await import("@/lib/evolution-changes");accepted=withCrownMaterials(proposal.items.filter(item=>decision.ids.includes(item.id)),decision.materials)}
            }
          }
        }catch{if(sheetShown)return}
        if(!sheetShown&&!await reviewChange({patientId:selectedId,heading:noteTitle.trim()||"Evolución clínica",details,body}))return;
        requestIdRef.current ||= crypto.randomUUID();
        const data=await persist({action:"addNote",patientId:selectedId,title:noteTitle.trim(),body,requestId:requestIdRef.current});
        setNotes(previous=>[data.note,...previous.filter(n=>n.id!==data.note.id)]);
        let savedOdontogram=data.chart?.odontogram;
        let appliedMessage="";
        if(accepted.length&&shownChart){
          try{
            // Se parte de la ficha recién leída: lo que otra sesión cambió mientras se revisaba no se pisa.
            const reading=await fetch("/api/clinical",{cache:"no-store"});
            if(!reading.ok)throw new Error("no se pudo releer el odontograma");
            const fresh=(await reading.json() as ClinicalLoadResponse).toothStatuses?.[selectedId];
            if(!fresh)throw new Error("no se pudo releer el odontograma");
            savedOdontogram=fresh;
            const {applyAcceptedChanges}=await import("@/lib/evolution-changes");
            const applied=await applyAcceptedChanges({patientId:selectedId,noteId:data.note.id,shown:shownChart as never,chart:fresh as never,accepted,projectedTeeth:[...implants,...(crown?[crown.tooth]:[])],save:action=>persist(action) as never});
            savedOdontogram=applied.chart;
            appliedMessage=applied.pending.length?`Evolución guardada, pero no todo quedó en el odontograma. ${applied.pending.join(" ")} Revísalo en la ficha.`:`Odontograma actualizado: FDI ${applied.applied.map(formatFdi).join(", ")}.`;
          }catch(e){appliedMessage=`Evolución guardada, pero no se pudo aplicar todo al odontograma: ${e instanceof Error?e.message:"error"}. Revísalo en la ficha.`}
        }
        if(savedOdontogram)setToothStatuses(previous=>({...previous,[selectedId]:savedOdontogram}));
        // El aviso del servidor (implante o corona sin verificar) no se pierde por el mensaje de lo aplicado.
        setChartMessage([appliedMessage,data.chart?.warning].filter(Boolean).join(" ")|| (data.chart?.updatedTeeth?.length?`Odontograma actualizado: FDI ${data.chart.updatedTeeth.map(formatFdi).join(", ")}.`:""));
      }
      if(modal==="budget"){
        const origin=checkDraftOrigin();
        if(origin.mode!=="budget"||origin.budgetId!==null||origin.parentId!==alternativeParentBudgetId)throw new Error(DRAFT_IDENTITY_ERROR);
        const parentHasUndefined=alternativeParentBudgetId!==null&&(patientBudgets.find(b=>b.id===alternativeParentBudgetId)?.items.some(item=>item.amount===0)??false);
        const items=checkBudgetForm(parentHasUndefined);
        if(shownDraft.current){await saveShownDraftManually(items.some(item=>item.amount===0));if(budgetOriginRef.current===origin)clearDraftOrigin();}else{
        const data=await persist({action:"addBudget",patientId:origin.patientId,expectedBudgetScope:origin.scope,title:budgetTitle.trim(),items,...(origin.parentId?{parentBudgetId:origin.parentId}:{}),...(parentHasUndefined?{allowUndefinedValues:true}:{})},()=>{checkDraftOrigin(origin)});
        if(budgetScopeRef.current!==origin.scope)throw new Error("El espacio cambió; verifica el folio en su clínica original.");
        if(budgetOriginRef.current===origin)clearDraftOrigin();
        setBudgets(previous=>[data.budget,...previous.filter(b=>b.id!==data.budget.id)]);
      }}
      if(modal==="editBudget"){
        const origin=checkDraftOrigin();
        if(origin.mode!=="editBudget"||origin.budgetId!==editingBudgetId)throw new Error(DRAFT_IDENTITY_ERROR);
        const keepsUndefined=patientBudgets.find(b=>b.id===editingBudgetId)?.items.some(item=>item.amount===0)??false;
        if(!editingBudgetId||budgetVoiceOriginal.current?.budgetId!==editingBudgetId)throw new Error("No se encontró la versión del plan que estás editando. Ciérralo y ábrelo de nuevo.");
        const items=checkBudgetForm(keepsUndefined);
        if(shownDraft.current){await saveShownDraftManually(items.some(item=>item.amount===0));if(budgetOriginRef.current===origin)clearDraftOrigin();}else{
        const data=await persist({action:"updateBudget",patientId:origin.patientId,expectedBudgetScope:origin.scope,budgetId:origin.budgetId,expectedBudgetVersion:origin.version,title:budgetTitle.trim(),items,...(keepsUndefined?{allowUndefinedValues:true}:{})},()=>{checkDraftOrigin(origin)});
        if(budgetScopeRef.current!==origin.scope)throw new Error("El espacio cambió; verifica el folio en su clínica original.");
        if(budgetOriginRef.current===origin)clearDraftOrigin();
        setBudgets(previous=>previous.map(b=>b.id===editingBudgetId?data.budget:b));
      }}
      if(modal==="appointment"){
        const day=apptDateRef.current?.value||apptDate,time=apptTimeRef.current?.value||apptTime;
        if(!day||!time||!apptReason.trim())throw new Error("Completa la fecha, la hora y el motivo de la cita.");
        const data=await persist({action:"addAppointment",patientId:selectedId,day,time,reason:apptReason.trim()});
        setAppointments(previous=>[data.appointment,...previous]);
        if(apptPriority.on){try{await sendPriority("PUT",{eventId:-data.appointment.id,note:apptReason.trim(),remindDays:apptPriority.remindDays,repeatEvery:apptPriority.repeatEvery})}catch{window.alert("La cita quedó agendada, pero no se pudo marcar como prioritaria. Márcala con la estrella en la agenda.")}setApptPriority(NO_PRIORITY)}
        await reloadAgenda();
        window.dispatchEvent(new Event(AGENDA_CHANGED));
        {const [d,m,y]=String(data.appointment.day).split("-");const iso=`${y}-${m}-${d}`;const label=new Intl.DateTimeFormat("es-CL",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(`${iso}T12:00:00Z`)).replace(",","");
        setApptNote(JSON.stringify({iso,day:data.appointment.day,time:data.appointment.time,text:`✓ Cita agendada para ${patient?.name||"el paciente"}: ${label} a las ${data.appointment.time}. Ya aparece en la agenda de la semana`+(data.calendar==="ok"?" y en tu Google Calendar.":data.calendar==="solo-lectura"?". Tu Google Calendar está solo para lectura: reconéctalo en Agenda para que también se escriba allá.":data.calendar==="error"?", pero no se pudo escribir en Google Calendar.":".")}));}
      }
      if(modal==="editAppointment"){
        if(!editingAppointmentId||!apptReason.trim()||!apptDate||!apptTime)throw new Error("Completa la fecha, la hora y el motivo de la cita.");
        if(!tramoMinutes(apptTime,apptEnd.end))throw new Error("«Hasta» debe ser después de «Desde».");
        const data=await persist({action:"updateAppointment",patientId:selectedId,appointmentId:editingAppointmentId,day:apptDate,time:apptTime,reason:apptReason.trim(),...changedMinutes(apptEnd.was,apptTime,apptEnd.end)});
        setAppointments(previous=>previous.map(a=>a.id===editingAppointmentId?{...a,...data.appointment}:a));
        await saveEditedPriority(-editingAppointmentId);
        {const [d,m,y]=String(data.appointment.day).split("-");const iso=`${y}-${m}-${d}`;const label=new Intl.DateTimeFormat("es-CL",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(`${iso}T12:00:00Z`)).replace(",","");
        setApptNote(JSON.stringify({iso,day:data.appointment.day,time:data.appointment.time,text:`✓ Cita cambiada: ${label} a las ${data.appointment.time}`+(data.calendar==="ok"?". También quedó cambiada en tu Google Calendar.":data.calendar==="solo-lectura"?". Tu Google Calendar está solo para lectura: cámbiala allá o reconéctalo en Agenda.":data.calendar==="error"?", pero no se pudo cambiar en Google Calendar; revísala allá.":".")}));}
        await reloadAgenda();window.dispatchEvent(new Event(AGENDA_CHANGED));
      }
      if(modal==="budget"||modal==="editBudget"){if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);}else resetModal();
    }catch(e){const message=e instanceof Error?e.message:"No se pudo guardar.";if(modal==="patient")setPatientError(message);else setFormError(message);}
    finally{savingRef.current=false;setSaving(false)}
  };
  useEffect(()=>{
    const registry=typeof document==="undefined"?undefined:(document as Document&{readonly modelContext?:WebMcpRegistry}).modelContext;
    if(typeof registry?.registerTool!=="function")return;
    const lifecycle=new AbortController();
    const parseDraftInput=(input:unknown):Partial<PatientDraft>=>{
      if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Envía los datos como un objeto.");
      const source=input as Record<string,unknown>,allowed=["name","birthDate","rut","documentType","phone","email","reason"];
      if(Object.keys(source).some(key=>!allowed.includes(key)))throw new Error("El borrador contiene un campo no admitido.");
      const patch:Partial<PatientDraft>={};
      for(const key of Object.keys(source)){
        const value=source[key],limit=key==="name"?180:key==="birthDate"?40:key==="rut"?30:key==="documentType"?12:key==="phone"?24:key==="email"?254:240;
        if(typeof value!=="string"||value.length>limit)throw new Error("Revisa el dato de "+key+".");
        if(key==="documentType"){patch.docType=asDocumentType(value.trim());continue}
        (patch as Record<string,string>)[key]=value.trim();
      }
      return patch;
    };
    const prepareTool={
      name:"prepare_patient_intake",
      title:"Preparar ficha de paciente",
      description:"Abre o actualiza el borrador de un paciente con datos dictados por el clínico. Normaliza la fecha a AAAA-MM-DD. Nunca guarda. Devuelve los campos obligatorios pendientes para que puedas preguntarlos en voz alta.",
      inputSchema:{type:"object",properties:{name:{type:"string",description:"Nombre completo del paciente"},birthDate:{type:"string",description:"Fecha de nacimiento en formato AAAA-MM-DD"},rut:{type:"string",description:"RUN o RUT chileno, o el número del documento de identidad extranjero (DNI, cédula, DPI, pasaporte), si se proporcionó"},documentType:{type:"string",enum:["rut","pasaporte","extranjero"],description:"rut para RUN/RUT chileno (valor por defecto); pasaporte para un pasaporte; extranjero para otro documento de otro país"},phone:{type:"string",description:"Teléfono de contacto, si se proporcionó"},email:{type:"string",description:"Correo electrónico, si se proporcionó"},reason:{type:"string",description:"Motivo de consulta, si se proporcionó"}},additionalProperties:false},
      execute:(input:unknown)=>{
        try{
          const patch=parseDraftInput(input);
          const startingNew=modalRef.current!=="patient";
          const base=startingNew?{name:"",birthDate:"",rut:"",phone:"",email:"",reason:""}:patientDraftRef.current;
          const draft={...base,...patch};
          patientDraftRef.current=draft;modalRef.current="patient";
          setName(draft.name);setBirthDate(draft.birthDate);setRut(draft.rut);setDocType(draft.docType??"rut");setPhone(draft.phone);setEmail(draft.email);setReason(draft.reason);
          setModal("patient");setPatientAttemptedSave(true);
          const validation=validatePatientDraft(draft),message=patientValidationMessage(validation);
          setPatientError(message);
          return {prepared:true,readyToSave:validation.valid,missingFields:validation.missingFields,invalidFields:validation.invalidFields,nextQuestion:validation.missingFields[0]?"Pregunta por "+validation.missingFields[0].toLowerCase()+".":validation.invalidFields[0]?"Pide que confirme "+validation.invalidFields[0].toLowerCase()+".":null};
        }catch(error){return {prepared:false,error:error instanceof Error?error.message:"No pude leer los datos del borrador."}}
      }
    };
    const saveTool={
      name:"save_patient_intake",
      title:"Guardar ficha de paciente",
      description:"Guarda el borrador solo si el clínico confirmó verbalmente. La aplicación gestiona el respaldo en el Google Drive que autorice este usuario. No bloquees el guardado clínico si Drive no está conectado o falla; informa que la ficha se guardó en Gestión Dental y que el respaldo quedó pendiente.",
      inputSchema:{type:"object",properties:{confirmed:{type:"boolean",description:"Debe ser true solo después de oír al clínico confirmar que guarde la ficha."}},required:["confirmed"],additionalProperties:false},
      async execute(input:unknown){
        if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(key=>key!=="confirmed")||!("confirmed" in input)||typeof (input as {confirmed?:unknown}).confirmed!=="boolean")return {saved:false,error:"La confirmación de guardado no tiene un formato válido."};
        if((input as {confirmed?:unknown}).confirmed!==true)return {saved:false,needsVerbalConfirmation:true,message:"Pregunta al clínico si desea guardar la ficha."};
        if(modalRef.current!=="patient")return {saved:false,error:"Primero prepara la ficha del paciente."};
        if(savingRef.current)return {saved:false,error:"La ficha ya se está guardando."};
        savingRef.current=true;setSaving(true);setPatientError("");
        try{
          const saved=await savePatientDraft(patientDraftRef.current);
          resetModal();
          return {saved:true,patient:{id:saved.id,name:saved.name,birthDate:saved.birthDate,rut:saved.rut,reason:saved.reason,status:saved.status,history:saved.history,allergies:saved.allergies},driveBackupManagedByApplication:true,backupStatus:"La aplicación sincroniza el respaldo si este usuario conectó Google Drive."};
        }catch(error){
          const message=error instanceof Error?error.message:"No se pudo guardar.";
          setPatientError(message);
          const validation=validatePatientDraft(patientDraftRef.current);
          return {saved:false,error:message,missingFields:validation.missingFields,invalidFields:validation.invalidFields};
        }finally{savingRef.current=false;setSaving(false)}
      }
    };
    const register=async()=>{
      try{
        await Promise.all([
          registry.registerTool(prepareTool,{signal:lifecycle.signal}),
          registry.registerTool(saveTool,{signal:lifecycle.signal})
        ]);
        if(!lifecycle.signal.aborted)setVoiceToolsReady(true);
      }catch(error){console.error("No se pudieron habilitar las acciones de voz de la ficha.",error)}
    };
    void register();
    return ()=>{lifecycle.abort()};
  },[resetModal,savePatientDraft]);
  const imagingInboxBadge=(mobile=false)=>imagingInboxCount>0?<span role="status" aria-live="polite" aria-label={`${imagingInboxCount} sets de imagenología recibidos`} title={`${imagingInboxCount} sets pendientes de imagenología`} className={`${mobile?"ml-1":"ml-auto"} inline-flex min-w-5 items-center justify-center rounded-full bg-[#f04458] px-1.5 py-1 text-[11px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(240,68,88,.55)] ring-1 ring-white/50`}>{imagingInboxCount>99?"99+":imagingInboxCount}</span>:null;
  const medicalInboxBadge=()=>medicalInboxCount>0?<span role="status" aria-live="polite" aria-label={`${medicalInboxCount} exámenes, pases o dispositivos médicos recibidos`} title={`${medicalInboxCount} exámenes, pases o dispositivos médicos pendientes`} className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-[#f04458] px-1.5 py-1 text-[11px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(240,68,88,.55)] ring-1 ring-white/50">{medicalInboxCount>99?"99+":medicalInboxCount}</span>:null;
  const appStamp=buildStamp(BUILD_TIME);
  const sidebarContent=<><div className="flex h-[76px] items-center gap-3 border-b border-white/10 px-4 lg:px-6"><button type="button" onClick={goHome} className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#ef895f] text-base font-bold tracking-tight" aria-label="Ir a Inicio">{clinicLogo?<img src={clinicLogo} alt="" className="size-full object-cover"/>:viewerInitials(viewerName)}</button><span className="min-w-0 flex-1 leading-tight">{viewerEmail?<button type="button" onClick={()=>{setMobileNav(false);setClinicOpen(true)}} title="Perfil de la clínica" data-testid="clinic-name" className="block max-w-full truncate text-left text-sm font-bold hover:underline">{clinicName||"Gestión Dental"}</button>:<strong className="block text-sm">{clinicName||"Gestión Dental"}</strong>}{viewerEmail&&viewerName?<button type="button" onClick={()=>{setMobileNav(false);setProfileOpen(true)}} title="Mi perfil" className="block max-w-full truncate text-left text-xs text-[#d1c6bd] hover:underline">{viewerName}</button>:<small className="block text-[#d1c6bd]">{viewerName||"\u00a0"}</small>}{viewerEmail&&viewerEmail!==viewerName&&<small className="block max-w-full truncate text-[11px] text-[#d1c6bd]" title={viewerEmail}>{viewerEmail}</small>}</span><button className="ml-auto shrink-0 rounded-md p-1 lg:hidden" aria-label="Cerrar menú" onClick={()=>setMobileNav(false)}><X className="size-5"/></button></div><nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Principal">{nav.map(({name,icon:Icon})=><button key={name} type="button" aria-current={(section==="Ficha clínica"?"Pacientes":section)===name?"page":undefined} onClick={()=>openSection(name)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium transition lg:[@media(max-height:860px)]:py-2 lg:[@media(max-height:700px)]:py-1! ${(section==="Ficha clínica"?"Pacientes":section)===name?"fx-nav-active text-white":"text-[#dad1ca] hover:bg-white/10 hover:text-white"}`}><Icon className="size-[19px] shrink-0"/><span className="min-w-0 flex-1"><span className="block">{sectionLabel(name)}</span>{(name==="Imagenología recibida"||name==="Exámenes y pases")&&<span className="inbox-reception-email" data-testid="inbox-reception-email">informes@speakdent.cl</span>}</span>{name==="Imagenología recibida"&&imagingInboxBadge()}{name==="Exámenes y pases"&&medicalInboxBadge()}</button>)}</nav><div className="border-t border-white/10 px-3 py-3" data-testid="contactanos"><button type="button" onClick={()=>{setMobileNav(false);setContactOpen(true)}} className="flex w-full items-center gap-3 rounded-xl px-4 py-2 text-left text-sm font-medium text-[#dad1ca] hover:bg-white/10 hover:text-white" data-testid="abrir-contacto"><Mail className="size-[19px]"/>Contáctanos</button><small className="block px-4 text-[11px] text-[#d1c6bd]">SpeakDent · {COMPANY_NAME}</small>{/* Versión cargada, visible para todos los roles y en cualquier ancho de pantalla (en el encabezado solo cabe desde 1800 px). */}{appStamp&&<small className="block px-4 text-[11px] text-[#d1c6bd]" data-testid="sidebar-app-updated" title="Última actualización de la aplicación (hora de Chile)">Actualizada el {appStamp.day} a las {appStamp.time}</small>}</div></>;
  return <div className="min-h-screen bg-[#f8f2ed] text-[#37353e]">
    <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-gradient-to-b from-[#38304a] via-[#594775] to-[#755589] text-white lg:flex">{sidebarContent}</div>
    {mobileNav&&<div data-back="cerrar" className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={()=>setMobileNav(false)}><div className="flex h-full w-[260px] flex-col bg-[#594775] text-white" onClick={e=>e.stopPropagation()}>{sidebarContent}</div></div>}
    <div className="lg:pl-[248px]">
      {clinicOpen&&!needsRegistration&&<Suspense fallback={null}><ClinicDialog onClose={()=>setClinicOpen(false)} onSaved={clinic=>{setClinicName(clinic.clinicName);setClinicLogo(clinic.logo);window.dispatchEvent(new Event(CLIMA_RECARGAR_EVENT))}}/></Suspense>}
      {contactOpen&&<ContactDialog onClose={()=>setContactOpen(false)}/>}
      {profileOpen&&!needsRegistration&&<Suspense fallback={null}><ProfileDialog email={viewerEmail} onClose={()=>setProfileOpen(false)} onSaved={profile=>{setViewerName(clinicianDisplayName(profile));setClinicName(profile.clinicName||"")}}/></Suspense>}
      {needsRegistration&&<Suspense fallback={null}><ProfessionalRegistration email={viewerEmail} onSaved={profile=>{setViewerName(clinicianDisplayName(profile));setNeedsRegistration(false);}}/></Suspense>}
      <header ref={headerRef} className="fx-glass sticky top-0 z-20 border-b border-[#e9e0d8]/70">
        <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-2 sm:px-5 md:flex-nowrap md:px-9">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3 xl:min-w-max">
            <button type="button" className="lg:hidden" aria-label="Abrir menú" onClick={()=>setMobileNav(true)}><Menu className="size-6"/></button>
            {section!=="Inicio"&&<button type="button" onClick={goBack} className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-[#594775] hover:bg-[#efe9e3]" aria-label="Volver a la sección anterior"><ArrowLeft className="size-4"/><span className="hidden sm:inline xl:hidden 2xl:inline">Volver</span></button>}
            <button type="button" onClick={goHome} aria-label="Inicio" title="Inicio" className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-[#594775] hover:bg-[#efe9e3]"><HomeIcon className="size-4"/><span className="hidden sm:inline xl:hidden 2xl:inline">Inicio</span></button>
            {section==="Ficha clínica"&&patient?<ClinicalModuleMenu tabs={[...ranked(PATIENT_TABS.filter(tab=>tabAllowed(spaceRole,tab.value)),personalMenu.scope===budgetCreationScope?personalMenu.history:[]),...(navAllowed(spaceRole,"Exámenes y pases")?[{value:"examenes-pases",label:medicalInboxCount>0?`${sectionLabel("Exámenes y pases")} (${medicalInboxCount>99?"99+":medicalInboxCount})`:sectionLabel("Exámenes y pases"),style:EXAMS_TILE_STYLE}]:[])]} activeTab={shownTab} onSelect={tab=>{chooseModule(tab);if(tab==="examenes-pases"){openSection("Exámenes y pases");return;}setActiveTab(tab);requestAnimationFrame(()=>{const tabs=document.querySelector('[data-testid="patient-tabs"]');const content=tabs?.closest('[data-slot="tabs"]')?.querySelector('[data-slot="tabs-content"][data-state="active"]');const bar=document.querySelector('[data-testid="ficha-dictar-bar"]');scrollBelowHeader(content??tabs,(bar?.getBoundingClientRect().height??0)+12);});}}/>:section!=="Inicio"&&<span className="hidden min-w-0 truncate text-sm font-semibold text-[#37353e] sm:inline">{sectionLabel(section)}</span>}
          </div>
          {!needsRegistration&&<PatientSearch patients={patients} activeId={section==="Ficha clínica"?selectedId:0} onOpen={id=>openPatient(id)} onCreate={spaceRole==="asistente"?undefined:typed=>{openNewPatientForm("");setName(typed);patientDraftRef.current={...patientDraftRef.current,name:typed}}}/>}
          {!needsRegistration&&viewerEmail&&<IndicadoresTicker/>}
          <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:ml-0 sm:gap-3">
            {/* Clima: ícono y temperatura; el detalle (y la versión de la app en pantallas medianas) al tocarlo. */}
            {!needsRegistration&&viewerEmail&&(()=>{const stamp=buildStamp(BUILD_TIME);return <ClimaEncabezado onEditCity={()=>setClinicOpen(true)} footnote={stamp?`App actualizada el ${stamp.day} a las ${stamp.time}.`:undefined}/>})()}
            {/* Hora de la versión, «Ficha privada» y textos largos solo en pantallas muy anchas: en notebook el buscador tiene prioridad (la versión queda en el detalle del clima). */}
            {(()=>{const stamp=buildStamp(BUILD_TIME);return stamp&&<span className="hidden text-right text-[11px] leading-tight text-[#6e6b7b] min-[1800px]:block" data-testid="app-updated" title="Última actualización de la aplicación (hora de Chile)"><span className="block font-semibold uppercase tracking-wide">Actualizada</span>{stamp.day} · {stamp.time}</span>})()}
            <span className="hidden rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 min-[1800px]:inline">Ficha privada</span>
            {viewerEmail&&isStaffRole(spaceRole)&&<span className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-[#e9e0d8] bg-[#fbf8f5] px-3 text-sm font-semibold text-[#594775]" data-testid="connected-user"><UserRound className="size-4 shrink-0"/><span className="max-w-[9rem] truncate sm:max-w-[16rem]">{viewerName||viewerEmail}</span><span className="rounded bg-[#594775] px-1.5 py-0.5 text-[11px] font-bold text-white">{ACCESS_ROLE_LABEL[spaceRole as AccessRole]??spaceRole}</span></span>}
            {viewerEmail&&!isStaffRole(spaceRole)&&<button type="button" onClick={()=>setProfileOpen(true)} className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-[#e9e0d8] bg-[#fbf8f5] px-3 text-sm font-semibold text-[#594775] hover:border-[#a29cbb] hover:bg-[#efe9e3]" title={viewerName?`${viewerName} · ${viewerEmail} — editar mi perfil`:`${viewerEmail} — editar mi perfil`} aria-label="Mi perfil: editar mis datos" data-testid="open-profile"><UserRound className="size-4 shrink-0"/><span className="hidden max-w-[16rem] truncate sm:inline sm:max-w-[9rem] min-[1800px]:max-w-[16rem]">{viewerName||viewerEmail}</span><span className="hidden min-[360px]:inline sm:hidden">Mi perfil</span></button>}
            {isDeveloper&&<a href="/desarrollador" data-testid="open-developer-panel" className="flex min-h-10 items-center gap-2 rounded-lg border border-[#dbd2ca] bg-[#f8f2ec] px-3 text-sm font-semibold text-[#594775] hover:border-[#a29cbb] hover:bg-[#efe9e3]" aria-label={contactPending?`Panel del desarrollador: ${contactPending} mensajes sin responder`:"Panel del desarrollador: administración técnica"}><LayoutDashboard className="size-4"/><span className="hidden min-[1800px]:inline">Desarrollador</span>{contactPending>0&&<span className="rounded-full bg-[#c95f35] px-1.5 py-0.5 text-[11px] font-bold leading-none text-white" data-testid="contacto-pendientes">{contactPending}</span>}</a>}
            {/* Cloudflare Access cierra la sesión en esta ruta y vuelve a la pantalla de ingreso, para entrar con otra cuenta. */}
            <a href="/auth/salir" className="flex min-h-10 items-center gap-2 rounded-lg border border-[#e9e0d8] px-3 text-sm font-medium text-[#5b5769] hover:border-[#a29cbb] hover:bg-[#fbf8f5] hover:text-[#594775]" aria-label="Cerrar sesión para entrar con otra cuenta"><LogOut className="size-4"/><span className="hidden min-[1800px]:inline">Cerrar sesión</span></a>
          </div>
        </div>
     </header>
      {phoneDevice===false&&<div ref={setNizaDesktopDock} data-testid="niza-desktop-dock" className="fixed bottom-[calc(max(16px,env(safe-area-inset-bottom))+44px)] right-4 z-30 empty:hidden print:hidden"/>}
      {!needsRegistration&&viewerEmail&&<Suspense fallback={null}><HelpPanel role={spaceRole} place={section==="Ficha clínica"?PATIENT_TABS.find(item=>item.value===activeTab)?.label??section:section} onGo={goFromHelp}/></Suspense>}
      <Suspense fallback={null}><PatientIntakeDialog open={patientIntakeOpen} onOpenChange={setPatientIntakeOpen}/></Suspense>
      <Suspense fallback={null}><PatientIntakePublicDialog open={patientIntakePublicOpen} onOpenChange={setPatientIntakePublicOpen}/></Suspense>
      {patientIntakeSendsOpen&&<Suspense fallback={null}><PatientIntakeSendsDialog open={patientIntakeSendsOpen} onOpenChange={setPatientIntakeSendsOpen}/></Suspense>}
      <Dialog open={!!mailDialog} onOpenChange={open=>{if(!open)setMailDialog(null)}}><DialogContent data-testid="appointment-mail-dialog"><DialogHeader><DialogTitle>Enviar correo de confirmación</DialogTitle><DialogDescription>Revisa a quién le llegará antes de enviarlo.</DialogDescription></DialogHeader>{mailDialog&&<div className="space-y-3 text-sm">{mailDialog.loading&&!mailDialog.preview&&<p role="status">Buscando la ficha del paciente…</p>}{mailDialog.preview&&<div className="rounded-lg border border-[#efe9e3] bg-[#fbf7f3] p-3"><p className="text-[#6e6b7b]">Vas a enviar el correo de confirmación a:</p><p data-testid="appointment-mail-recipient" className="mt-1 text-base font-semibold">{mailDialog.preview.patientName}</p><p data-testid="appointment-mail-email" className="font-medium text-[#594775]">{mailDialog.preview.email}</p><p data-testid="appointment-mail-date" className="mt-2">Cita: <strong>{mailDialog.preview.day}</strong> a las <strong>{mailDialog.preview.time}</strong></p><p className="mt-1 text-xs text-[#6e6b7b]">Sale desde {mailDialog.preview.from}. {mailDialog.preview.past?"La cita ya terminó. Se enviará el correo habitual con los enlaces vencidos. La asistencia no cambiará.":"El paciente podrá confirmar o avisar que no asistirá."}</p>{mailDialog.preview.previousSentAt&&!mailDialog.sent&&<p data-testid="appointment-mail-previous" className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">Ya se le envió un correo para esta cita el {new Intl.DateTimeFormat("es-CL",{dateStyle:"short",timeStyle:"short",timeZone:"America/Santiago"}).format(new Date(mailDialog.preview.previousSentAt))}{mailDialog.preview.previousResponse==="confirmed"?" y confirmó":mailDialog.preview.previousResponse==="declined"?" y avisó que no asistirá":""}. {!mailDialog.preview.past&&"Si lo envías de nuevo, el enlace anterior deja de valer."}</p>}</div>}{mailDialog.sent&&<p role="status" data-testid="appointment-mail-sent" className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">✓ {mailDialog.sent}. {mailDialog.preview?.past?"Envío registrado. Los enlaces están vencidos.":"Envío registrado; aún falta la respuesta del paciente."}</p>}{mailDialog.needsSender&&<div role="alert" data-testid="appointment-mail-needs-sender" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">{mailDialog.canConnect?<><p className="font-semibold">Falta elegir el correo de envío.</p><p>Las confirmaciones salen desde una cuenta de Google de la clínica (puede ser la de tu asistente). Se conecta una sola vez y después el botón envía directo.</p><a href="/api/drive/connect?mail=1" data-testid="appointment-mail-connect" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62]"><Mail className="size-4"/>Conectar correo de envío</a></>:<><p className="font-semibold">La clínica aún no conecta su correo de envío.</p><p>Pídele al titular o a un administrador que lo conecte en Inicio → «Calendarios, correos y envío de la agenda». Mientras tanto puedes confirmar por WhatsApp.</p></>}</div>}{mailDialog.error&&<p role="alert" data-testid="appointment-mail-error" className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-900">{mailDialog.error}</p>}</div>}<DialogFooter><Button variant="outline" onClick={()=>setMailDialog(null)}>{mailDialog?.sent?"Cerrar":"Cancelar"}</Button>{mailDialog?.preview&&!mailDialog.sent&&<Button className="bg-[#594775] hover:bg-[#4b3b62]" disabled={mailDialog.loading} onClick={()=>void sendMailDialog()}><Mail className="mr-2 size-4"/>{mailDialog.loading?"Enviando…":`${mailDialog.preview.previousSentAt?"Reenviar":"Enviar"} a ${mailDialog.preview.patientName.split(" ")[0]}`}</Button>}</DialogFooter></DialogContent></Dialog>
      <Dialog open={!!newAppt&&!blockSeed} onOpenChange={open=>{if(!open){setNewAppt(null);setApptWeekWide(false)}}}><DialogContent data-testid="appt-dialog" className={"max-h-[94dvh] overflow-y-auto sm:max-w-[min(80rem,96vw)]"+(apptWeekWide?" sm:max-w-[min(96rem,98vw)]":"")} showCloseButton={false}><DialogHeader className="pr-12"><DialogClose asChild><button type="button" aria-label="Cerrar ventana" className="absolute right-0 top-0 inline-flex size-10 items-center justify-center rounded-full border border-[#594775] bg-white text-[#594775]"><X className="size-5"/></button></DialogClose><DialogTitle>{newAppt?.control?"Programar próxima cita":"Agendar cita"}</DialogTitle><DialogDescription>Busca un paciente de tu base de datos o agenda uno nuevo sin ficha. Si dejas el nombre en blanco queda como «Paciente nuevo»; con el celular, la cita se reconoce sola cuando después crees su ficha.</DialogDescription></DialogHeader>{newAppt&&spaceRole!=="asistente"&&<Button type="button" variant="outline" className="justify-self-start border-red-200 text-red-800 hover:bg-red-50" data-testid="appt-block-day" onClick={()=>setBlockSeed({day:newAppt.day,time:newAppt.time,minutes:newAppt.minutes,box:newAppt.box})}>Bloquear / desbloquear agenda</Button>}{newAppt&&<div className="grid gap-5 lg:grid-cols-2" data-testid="appt-columns"><div className="min-w-0 space-y-3"><div className="space-y-1.5" data-testid="appt-patient-picker"><Field label="Paciente de la base de datos"><Input value={newAppt.search} placeholder="Buscar por nombre o RUT" autoComplete="off" onChange={e=>setNewAppt({...newAppt,search:e.target.value,patientId:null})}/></Field>{newAppt.patientId!==null?<p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">Cita para <strong>{patients.find(p=>p.id===newAppt.patientId)?.name}</strong>. <button type="button" className="underline" onClick={()=>setNewAppt({...newAppt,patientId:null,search:""})}>Cambiar</button></p>:newAppt.search.trim().length>=2&&<ul className="max-h-40 space-y-1 overflow-y-auto" aria-label="Pacientes encontrados">{patients.filter(p=>{const q=newAppt.search.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");const hay=`${p.name} ${p.rut||""}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");return q.split(/\s+/).every(w=>hay.includes(w))}).slice(0,6).map(p=><li key={p.id}><button type="button" className="min-h-11 w-full rounded-lg border border-[#e9e0d8] bg-white px-3 py-2 text-left text-sm hover:border-[#bcb7d0]" onClick={()=>setNewAppt({...newAppt,patientId:p.id,search:p.name})}>{p.name}{p.rut?<span className="ml-2 text-xs text-[#6e6b7b]">{displayDocument(p.rut)}</span>:null}</button></li>)}</ul>}</div>{newAppt.patientId===null&&<><Field label="Nombre (opcional)"><Input value={newAppt.name} maxLength={120} placeholder="Paciente nuevo" onChange={e=>setNewAppt({...newAppt,name:e.target.value})}/></Field><Field label="Celular (opcional)"><Input type="tel" inputMode="tel" value={newAppt.phone} maxLength={20} placeholder="9 1234 5678" onChange={e=>setNewAppt({...newAppt,phone:e.target.value})}/><CelularWarning value={newAppt.phone}/></Field></>}<div className="space-y-1.5"><Field label="Lugar de atención (box)"><select className="h-10 w-full rounded-xl border border-[#e8ded5] bg-white px-2" value={newAppt.box} onChange={e=>setNewAppt({...newAppt,box:e.target.value})}><option value="">Sin indicar</option>{boxes.map(name=><option key={name} value={name}>{name}</option>)}</select></Field>{newBoxName===null?<button type="button" className="text-sm font-medium text-[#594775] underline" onClick={()=>{setAgendaError("");setNewBoxName("")}}>+ Crear un box nuevo</button>:<div className="flex gap-2"><Input autoFocus value={newBoxName} maxLength={60} placeholder="Nombre del box (ej. Box 3)" aria-label="Nombre del box nuevo" onChange={e=>setNewBoxName(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void createBoxHere()}}}/><Button type="button" size="sm" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={!newBoxName.trim()} onClick={()=>void createBoxHere()}>Crear</Button><Button type="button" size="sm" variant="outline" onClick={()=>setNewBoxName(null)}>Cancelar</Button></div>}</div>{newAppt.patientId!==null&&!newAppt.control&&<Field label="Profesional"><select aria-label="Profesional de la cita" className="h-10 w-full rounded-xl border border-[#e8ded5] bg-white px-2" value={newAppt.professionalId??""} onChange={e=>setNewAppt({...newAppt,professionalId:e.target.value?Number(e.target.value):undefined})}><option value="">Sin indicar</option>{appointmentBlockData.professionals.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}<Field label="Motivo (opcional)"><Input value={newAppt.reason} maxLength={150} placeholder="Evaluación" onChange={e=>setNewAppt({...newAppt,reason:e.target.value})}/></Field><PriorityField value={newAppt.priority} day={newAppt.day} onChange={priority=>setNewAppt({...newAppt,priority})}/>{newAppt.control&&<div className="flex flex-wrap gap-1.5" data-testid="appt-control-shortcuts">{([["2 semanas",addControlDays(chileTodayIso(),14)],["1 mes",addMonths(chileTodayIso(),1)],["3 meses",addMonths(chileTodayIso(),3)],["6 meses",addMonths(chileTodayIso(),6)],["1 año",addMonths(chileTodayIso(),12)]] as const).map(([label,day])=><button key={label} type="button" onClick={()=>setNewAppt({...newAppt,day})} className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${newAppt.day===day?"border-[#594775] bg-[#594775] text-white":"border-[#e9e0d8] bg-white text-[#4b3b62]"}`}>En {label}</button>)}</div>}<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 [&>*]:min-w-0"><Field label="Fecha"><Input type="date" min={chileTodayIso()} value={newAppt.day} onChange={e=>setNewAppt({...newAppt,day:e.target.value})}/></Field><Field label="Hora"><Input type="time" min={newAppt.day===chileTodayIso()?chileTimeToday():"00:00"} value={newAppt.time} onChange={e=>setNewAppt({...newAppt,time:e.target.value})}/></Field><Field label="Duración"><select className="h-10 w-full rounded-xl border border-[#e8ded5] bg-white px-2" value={newAppt.minutes} onChange={e=>setNewAppt({...newAppt,minutes:Number(e.target.value)})}>{[10,15,20,30,40,45,50,60,90,120,150,180,240].map(m=><option key={m} value={m}>{m>=60&&m%60===0?`${m/60} h`:m>60?`${Math.floor(m/60)} h ${m%60} min`:`${m} min`}</option>)}</select></Field></div><AppointmentBlockNotice day={newAppt.day} time={newAppt.time} minutes={newAppt.minutes} box={newAppt.box} professionalId={newAppt.patientId!==null&&!newAppt.control?newAppt.professionalId:undefined}/></div><div className="min-w-0 space-y-3"><AppointmentWeekMini events={agendaEvents} day={newAppt.day} time={newAppt.time} minutes={newAppt.minutes} onPick={(day,time)=>setNewAppt({...newAppt,day,time})} expanded={apptWeekWide} onExpandedChange={setApptWeekWide} selectedBox={newAppt.box} selectedProfessionalId={newAppt.patientId!==null&&!newAppt.control?newAppt.professionalId:undefined} onBlockDay={spaceRole==="asistente"?undefined:day=>setBlockSeed({day,box:newAppt.box})}/>{agendaError&&<p role="alert" className="text-sm font-medium text-[#a43542]">{agendaError}</p>}{/solo lectura|solo para lectura/.test(agendaError)&&<ReconnectCalendarButton role={spaceRole}/>}</div></div>}<DialogFooter><Button variant="outline" onClick={()=>setNewAppt(null)}>Cancelar</Button><Button className="bg-[#594775] hover:bg-[#4b3b62]" disabled={agendaBusy||!newAppt?.day||!newAppt?.time} onClick={()=>void saveNewAppt()}>{agendaBusy?"Guardando…":"Agendar"}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={!!agendaEdit} onOpenChange={open=>{if(!open)setAgendaEdit(null)}}><DialogContent className="max-h-[94dvh] overflow-y-auto [&_[data-slot=input]]:h-11"><DialogHeader><DialogTitle>Editar cita · cambiar día y hora</DialogTitle><DialogDescription>Si la paciente canceló, elige la nueva fecha y hora. El cambio también se hace en tu Google Calendar.</DialogDescription></DialogHeader>{agendaEdit&&<div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2"><div className="space-y-3"><Field label="Título"><Input value={agendaEdit.title} maxLength={300} onChange={e=>setAgendaEdit({...agendaEdit,title:e.target.value})}/></Field><Field label="Fecha"><Input type="date" min={chileTodayIso()} value={agendaEdit.day} onChange={e=>setAgendaEdit({...agendaEdit,day:e.target.value})}/></Field><TramoFields from={agendaEdit.time} to={agendaEdit.end} min={agendaEdit.day===chileTodayIso()?chileTimeToday():"00:00"} onChange={(time,end)=>setAgendaEdit({...agendaEdit,time,end})}/></div>{priorityEditor(agendaEdit.event.id,agendaEdit.day)}{agendaError&&<p role="alert" className="md:col-span-2 text-sm font-medium text-[#a43542]">{agendaError}</p>}{/solo lectura|solo para lectura/.test(agendaError)&&<div className="md:col-span-2"><ReconnectCalendarButton role={spaceRole}/></div>}</div>}<DialogFooter><Button variant="outline" onClick={()=>setAgendaEdit(null)}>Cancelar</Button><Button className="bg-[#594775] hover:bg-[#4b3b62]" disabled={agendaBusy||!agendaEdit?.title.trim()||!agendaEdit?.day||!tramoMinutes(agendaEdit.time,agendaEdit.end)} onClick={()=>void saveAgendaEdit()}>{agendaBusy?"Guardando…":"Guardar"}</Button></DialogFooter></DialogContent></Dialog>
      {priorityTarget&&<PriorityDialog key={priorityTarget.eventId} target={priorityTarget} onClose={()=>setPriorityTarget(null)}/>}
      {blockSeed&&spaceRole!=="asistente"&&<AgendaBlockDialog seed={blockSeed} onClose={()=>setBlockSeed(null)}/>}
      {isDeveloper&&<DemoControl key={budgetCreationScope} scope={budgetCreationScope} section={section} tab={activeTab} items={budgetItems} budget={modal==="budget"||modal==="editBudget"}/>}
      <SpaceRoleContext.Provider value={spaceRole}><main className={"mx-auto max-w-[1480px] overflow-x-clip px-5 pt-8 md:px-9 " + (phoneDevice===false?"pb-28":"pb-16")}>{viewerEmail&&!needsRegistration&&<ClinicSpaceBar prepareSpaceChange={prepareBudgetSpaceChange}/>}{budgetOrigin&&!budgetHidden&&(modal!==budgetOrigin.mode||budgetOrigin.scope!==budgetCreationScope||budgetOrigin.patientId!==selectedId)&&<div role="status" data-testid="parked-budget-draft" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Hay un borrador conservado en su ficha de origen. No se trasladará al paciente actual.</p><div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" disabled={saving||!!modal||budgetOrigin.scope!==budgetCreationScope||!patients.some(p=>p.id===budgetOrigin.patientId)} onClick={()=>{if(budgetOriginRef.current!==budgetOrigin||budgetScopeRef.current!==budgetOrigin.scope)return;navigateTo("Ficha clínica",budgetOrigin.patientId,"presupuestos");setModal(budgetOrigin.mode)}}>Volver al borrador original</Button><Button variant="outline" disabled={saving} onClick={()=>{const shown=shownDraft.current;if(window.confirm(shown?"¿Descartar los cambios hechos a mano? El borrador de Niza sigue guardado sin ellos.":"¿Descartar el borrador no guardado? Los folios existentes no se borrarán.")){if(shown){shownDraft.current=null;setReleasedDraft({draftId:shown.draftId,patientId:shown.patientId,scope:budgetScopeRef.current});}clearDraftOrigin();if(modalRef.current==="budget"||modalRef.current==="editBudget")setModal(null);setBudgetTitle("");setBudgetItems([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);setEditingBudgetId(null);setAlternativeParentBudgetId(null);}}}>Descartar borrador</Button></div></div>}{releasedDraft&&!budgetOrigin&&<div role="status" data-testid="parked-budget-draft" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Hay un borrador conservado de {patients.find(p=>p.id===releasedDraft.patientId)?.name??"otro paciente"}. Sigue guardado como borrador y no se trasladará al paciente actual.</p><div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" disabled={releasedBusy||saving||!!modal||releasedDraft.scope!==budgetCreationScope||!patients.some(p=>p.id===releasedDraft.patientId)} onClick={()=>void resumeReleasedDraft()}>Volver al borrador original</Button><Button variant="outline" disabled={releasedBusy||saving||releasedDraft.scope!==budgetCreationScope} onClick={()=>void discardReleasedDraft()}>Descartar borrador</Button></div></div>}<ReminderAlert items={reminders.items} now={reminders.now} quietKeys={reminders.quietKeys} onAct={reminders.act} onOpenPatient={id=>openPatient(id)}/>{modal!=="patient"&&<IntakeAlertBanner items={intakeAlerts} sound={intakeAlertSound} onOpen={openIntakeFromAlert} onDismiss={dismissIntakeAlerts} onToggleSound={toggleIntakeAlertSound}/>}{!isStaffRole(spaceRole)&&<Suspense fallback={null}><GoogleDriveBackup/></Suspense>}{loading&&<p role="status" className="mb-4">Cargando fichas…</p>}{attendanceError&&<p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{attendanceError}</p>}{loadError&&<p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{loadError} <button type="button" className="underline" onClick={()=>location.reload()}>Reintentar</button></p>}{exportError&&<p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{exportError}</p>}<div className={"relative mb-7 flex flex-wrap items-end justify-between gap-4"}>{section==="Inicio"&&<ReminderPostIt items={reminders.items} now={reminders.now}/>}<div className="max-md:order-1 max-md:self-start"><h1 className="text-3xl font-semibold tracking-tight md:text-[2.1rem]">{sectionLabel(section)}</h1><p className="mt-1 text-sm text-[#6e6b7b]">{section==="Ficha clínica"?"Historia y planificación del paciente":section==="Inicio"?"Tu día de un vistazo":section==="Resumen"?"Vista general de la consulta":section==="Pacientes"?"Busca y abre una ficha":section==="Agenda"?"Próximas atenciones":section==="Presupuestos"?"Elige un paciente para consultar sus planes individualmente":section==="Documentación"?"Crea, revisa e imprime documentos clínicos":section==="Caja"?"Abre, anota gastos y cierra contando el efectivo":section==="Pagos"?"Configura tu cuenta y envía el enlace a la ficha activa":section==="Imagenología recibida"?"Informes y radiografías, por correo o desde tu equipo":section==="Exámenes y pases"?"Por correo o desde tu equipo":"Planes de tratamiento y valores"}</p></div><div className="flex flex-wrap items-center gap-2 max-md:order-3">{section==="Inicio"&&spaceRole!=="asistente"&&<Button variant="outline" className="min-h-11 border-[#594775] bg-white text-[#594775] hover:bg-[#f7f1eb]" onClick={openNewAppt} data-testid="home-schedule"><CalendarDays className="mr-2 size-4"/>Agendar cita</Button>}{["Inicio","Resumen","Pacientes","Agenda","Ficha clínica"].includes(section)&&spaceRole!=="asistente"&&!(spaceRole==="recepcion"&&!["Agenda","Pacientes","Inicio"].includes(section))&&<Button className="fx-shine fx-shine-hover bg-gradient-to-br from-[#ef895f] to-[#c95f35] shadow-[0_6px_16px_-6px_rgba(201,95,53,.6)] hover:from-[#e07a50] hover:to-[#b2522c] min-h-11" onClick={()=>section==="Agenda"?openNewAppt():section!=="Ficha clínica"||!patient?openNewPatientForm(""):setModal("note")}><Plus className="mr-2 size-4"/>{section==="Agenda"?"Nueva cita":section==="Ficha clínica"?"Nueva evolución":"Nuevo paciente"}</Button>}{(section==="Pacientes"||section==="Inicio")&&spaceRole!=="asistente"&&<PreingresoMenu pending={pendingPatientIntakes.length} onReceived={()=>void openReceivedPatientIntake()} onSend={()=>setPatientIntakeOpen(true)} onQr={()=>setPatientIntakePublicOpen(true)} onWhatsApp={()=>void sharePublicIntakeOnWhatsApp()} onSends={()=>setPatientIntakeSendsOpen(true)} sound={intakeAlertSound} onToggleSound={toggleIntakeAlertSound}/>}{section==="Pacientes"&&<FichasMenu exporting={exporting} onDownload={format=>void downloadClinicalRecords(format)}/>}</div></div>
        {section==="Inicio"&&<div className="space-y-8">
          {writesClinical(spaceRole)&&<Suspense fallback={null}><GlobalDictation patients={patients} notes={liveNotes} onUsePatient={openDictatedPatient} onCreatePatient={createDictatedPatient} onAnnul={annulEvolution} onOpenNewPatientForm={openNewPatientForm}/></Suspense>}
          {!needsRegistration&&<PatientSearch home patients={patients} activeId={0} onOpen={id=>openPatient(id)} onCreate={spaceRole==="asistente"?undefined:typed=>{openNewPatientForm("");setName(typed);patientDraftRef.current={...patientDraftRef.current,name:typed}}}/>}
          <LegacyAutoRemindersCleanup items={reminders.items} loaded={reminders.loaded} act={reminders.act}/>
          <RemindersPanel items={reminders.items} error={reminders.error} now={reminders.now} onAct={reminders.act} onOpenPatient={id=>openPatient(id)}/>
          <PriorityList mode="avisos" items={priorities.items} error={priorities.error} onEdit={spaceRole==="asistente"?undefined:editPriority} onOpenPatient={id=>openPatient(id)}/><TodayPanel marks={storedMarks} refreshTick={refreshTick} spaceRole={spaceRole} attendance={attendance} onConfirm={event=>{const current=agendaEvents.find(item=>item.id===event.id&&item.startAt===event.startAt);return current?setAgendaStatus(current,"confirmada"):Promise.resolve("La cita cambió. Actualiza la agenda.")}} patients={patients} events={agendaEvents} budgets={budgets} payments={payments} clinicName={clinicName} notes={notes} plans={budgets} onOpenPatient={id=>openPatient(id)} onOpenAgenda={()=>openSection("Agenda")}/>
          <ControlsHomeCard onOpen={()=>openSection("Controles")}/>
          <section className="surface" aria-label="Agenda de la semana"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Esta semana</h2><div className="flex flex-wrap items-center gap-3"><AgendaWeekControls weekStart={weekStart} onPrevious={()=>moveAgendaWeek(-1)} onNext={()=>moveAgendaWeek(1)} onCurrent={showCurrentAgendaWeek}/>{spaceRole!=="asistente"&&<button type="button" onClick={openNewAppt} className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#594775] px-3 text-sm font-semibold text-white hover:bg-[#4b3b62]" data-testid="agenda-nuevo-paciente"><Plus className="size-4"/>Agendar cita</button>}<button type="button" onClick={()=>openSection("Agenda")} className="text-sm font-medium text-[#594775] hover:underline">Ver agenda completa</button></div></div><WeeklyAgendaMosaic days={weekDays} events={weekCalendarEvents} onEdit={spaceRole==="asistente"?undefined:startEditAgendaEvent} onDelete={spaceRole==="asistente"?undefined:deleteAgendaEvent} marks={agendaMarks} onMail={spaceRole==="asistente"?undefined:mailAgendaEvent} statuses={attendance} sync={agendaSync} patients={patients} onOpenPatient={id=>openAgendaPatient(id)} spaceRole={spaceRole} clinicName={clinicName} onWhatsApp={spaceRole==="asistente"?undefined:askedByWhatsApp} priorities={priorities.items} onStar={spaceRole==="asistente"?undefined:starEvent} onPickDay={spaceRole==="asistente"?undefined:openNewApptOn} onBlockDay={spaceRole==="asistente"?undefined:openBlockDay}/><CalendarFreshness coverage={calendarCoverage} syncedAt={calendarSyncedAt} staff={isStaffRole(spaceRole)}/>{!isStaffRole(spaceRole)&&<details className="mt-4 rounded-xl border border-[#efe9e3] p-3" data-testid="agenda-ajustes"><summary className="cursor-pointer text-sm font-semibold text-[#594775]">Calendarios, correos y envío de la agenda</summary><div className="mt-3 space-y-4"><Suspense fallback={null}><CalendarSources onChanged={()=>{void fetch("/api/clinical",{cache:"no-store"}).then(async response=>{if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)})}}/></Suspense><Suspense fallback={null}><AppointmentMailSettings/></Suspense><Suspense fallback={null}><AgendaDigestSettings/></Suspense></div></details>}{calendarSnapshotAt&&<p className="mt-2 text-xs text-[#6e6b7b]">Última consulta del calendario: {new Intl.DateTimeFormat("es-CL",{dateStyle:"short",timeStyle:"short",timeZone:"America/Santiago"}).format(new Date(calendarSnapshotAt))}.</p>}</section>
        </div>}
        {section==="Ficha clínica"&&patient&&<div key={patient.id} className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_310px]"><div className="min-w-0 space-y-6"><div className="sticky z-10 -mx-5 flex items-center justify-between gap-3 border-b border-[#e9e0d8] bg-white/95 px-5 py-2 shadow-sm backdrop-blur md:mx-0 md:rounded-xl md:border" style={{top:headerHeight}} data-testid="ficha-dictar-bar"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6b7b]">Ficha abierta · {PATIENT_TABS.find(tab=>tab.value===shownTab)?.label??""}</p><div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"><span title={patient.name} className="truncate text-base font-semibold text-[#173f43] md:text-lg" data-testid="sticky-patient-name">{patient.name}</span>{(ageFromBirthDate(patient.birthDate)!==null||patient.rut)&&<span className="hidden text-xs text-[#6e6b7b] sm:inline">{[ageFromBirthDate(patient.birthDate)!==null?`${ageFromBirthDate(patient.birthDate)} años`:"",patientDocumentText(patient.rut,patient.profile?.documentType,patient.profile?.documentCountry)].filter(Boolean).join(" · ")}</span>}{spaceRole!=="recepcion"&&<Suspense fallback={null}><PatientAlertsBar patientId={patient.id} allergies={patient.allergies} history={patient.history} budgets={patientBudgets} payments={patientPayments}/></Suspense>}</div></div>{writesClinical(spaceRole)&&<Suspense fallback={null}><ClinicalDictation prominent key={budgetCreationScope} professionalScope={budgetCreationScope} onPriorEndo={endoData?setPriorEndos:undefined} patientId={patient.id} patientName={patient.name} odontogram={toothStatuses[selectedId]??emptyOdontogram()} latestNote={patientNotes[0]??null} patient={patient} request={dictationRequest?.patientId===patient.id?dictationRequest:null} persist={persist} onApplied={applySaved} budgetOptions={patientBudgets.filter(b=>!b.isAlternative).map(b=>({id:b.id,title:b.title}))} openBudgets={patientBudgets.filter(b=>!b.isAlternative&&b.status!=="Alta"&&!/anul|rechaz/i.test(b.status)).sort((a,b)=>b.id-a.id).map(b=>({id:b.id,title:b.title,items:b.items,editable:b.editable!==false,version:budgetVersionData(b)}))} notes={patientNotes} plannedItems={Object.entries(plannedTeeth).flatMap(([tooth,items])=>items.map(item=>({...item,tooth:Number(tooth)})))} onAnnul={(evolutionId,mode,reason,replacement)=>annulEvolution(patient.id,evolutionId,mode,reason,replacement)}/></Suspense>}</div><div className="surface"><div className="flex flex-wrap items-start justify-between gap-4"><div className="flex items-center gap-4"><span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-[#efe8e2] text-lg font-semibold text-[#594775]">{initials(patient.name)}</span><div><h2 className="text-2xl font-semibold">{patient.name}</h2>{patient.intakeCompleted&&<p className="mt-1 text-xs font-medium text-amber-900">Preingreso administrativo aplicado · confirma los datos y completa la anamnesis.</p>}<p className="text-sm text-[#6e6b7b]">{ageFromBirthDate(patient.birthDate)!==null?`${ageFromBirthDate(patient.birthDate)} años · `:""}{patient.reason}</p></div></div><span className="rounded-full bg-[#f7f1eb] px-3 py-1 text-xs font-semibold text-[#4b3b62]">{patient.status}</span></div>{spaceRole!=="recepcion"&&<Suspense fallback={null}><PatientAnamnesisSummary patientId={patient.id} legacyHistory={patient.history} legacyAllergies={patient.allergies}/></Suspense>}<div className="mt-4 border-t border-[#f5ede6] pt-4"><Info label="Presupuestos" value={`${patientBudgets.length} registrados`}/></div><PatientNextControl patientId={patient.id} evolutions={patientNotes.map(note=>({id:note.id,title:note.title,date:note.date}))} onShowAgenda={day=>{setVoiceAgendaDay(day);setWeekStart(mondayOfAgendaWeek(day));openSection("Agenda")}} onSchedule={evolutionId=>openControlAppt(patient,evolutionId)}/><div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#f5ede6] pt-5"><div className="grid grid-cols-1 gap-4 sm:grid-cols-3 [&>*]:min-w-0"><Info label={patient.rut?DOCUMENT_SHORT_LABEL[documentTypeOf(patient.rut,patient.profile?.documentType)]:"RUT"} value={patient.rut?patientDocumentText(patient.rut,patient.profile?.documentType,patient.profile?.documentCountry).replace(/^\S+ /,""):"Sin registrar"}/><Info label="Teléfono" value={patient.phone?displayPhone(patient.phone):"Sin registrar"}/><Info label="Correo electrónico" value={patient.email?patient.email.trim().toLowerCase():"Sin registrar"}/><div className="sm:col-span-3"><Info label="Dirección" value={formatAddress(patient.address)||"Sin registrar"}/></div></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={editPatient}>Editar datos</Button>{isDeveloper&&<Button variant="outline" size="sm" className="border-rose-300 text-rose-800 hover:bg-rose-50" disabled={resettingPatient} data-testid="dev-reset-patient" onClick={()=>void resetTestPatient(patient)}>{resettingPatient?"Limpiando…":"Limpiar ficha (pruebas)"}</Button>}</div></div>{selectedPerio.attention>0&&<button type="button" onClick={()=>setActiveTab("periodontograma")} className="mt-4 w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-sm text-amber-950"><strong>Revisar periodontograma</strong><span className="mt-1 block">{selectedPerio.attention} {selectedPerio.attention===1?"sitio":"sitios"} con atención en el último examen · piezas FDI {selectedPerio.affected.map(formatFdi).join(", ")}.</span></button>}</div>
          <Tabs value={shownTab} onValueChange={tab=>{chooseModule(tab);setActiveTab(tab)}} className="gap-4"><div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">{!isStaffRole(spaceRole)&&<button type="button" onClick={()=>setDocsOpenFor(current=>current===patient.id?null:patient.id)} aria-expanded={docsOpenFor===patient.id} data-testid="documentation-button" className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-[#bbb6c9] sm:w-auto bg-white px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef]"><ScrollText className="size-5"/>Documentación<ChevronDown className={`size-4 transition-transform ${docsOpenFor===patient.id?"rotate-180":""}`}/></button>}{writesClinical(spaceRole)&&<div className="[&>*]:w-full sm:[&>*]:w-auto"><Suspense fallback={null}><AnamnesisButton patientId={patient.id} patientName={patient.name} legacyHistory={patient.history} legacyAllergies={patient.allergies}/></Suspense></div>}</div>{docsOpenFor===patient.id&&!isStaffRole(spaceRole)&&<Suspense fallback={<div className="min-h-[120px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando documentación…</div>}><DocumentationPanel embeddedPatientId={patient.id} patients={patients} budgetCounts={Object.fromEntries(patients.map(p=>[p.id,budgets.filter(b=>b.patientId===p.id).length]))} onOpenBudgets={id=>openPatient(id,"presupuestos")}/></Suspense>}<TabsList variant="line" className="h-auto! w-full grid-cols-3 gap-2 border-b border-[#e9e0d8] pb-3 max-sm:grid sm:flex-wrap sm:justify-start" data-testid="patient-tabs">{PATIENT_TABS.filter(tab=>tabAllowed(spaceRole,tab.value)).map(tab=><TabsTrigger key={tab.value} value={tab.value} className={`fx-clinical-tab min-h-14 h-auto flex-none justify-center rounded-xl border px-3 py-3 text-sm font-bold max-sm:w-full sm:min-h-[58px] sm:px-5 sm:text-[15px] after:hidden ${tab.style}`}>{tab.label}</TabsTrigger>)}</TabsList>
            <TabsContent value="evoluciones"><div className="surface"><div className="flex items-center justify-between"><h3 className="font-semibold">Historia clínica</h3><div className="flex flex-wrap justify-end gap-2">{annulledCount>0&&<Button variant="ghost" size="sm" aria-pressed={showAnnulled} onClick={()=>setShowAnnulled(v=>!v)} data-testid="toggle-annulled">{showAnnulled?"Ocultar anuladas":`Ver anuladas (${annulledCount})`}</Button>}<Button variant="outline" size="sm" onClick={()=>setModal("note")}><FilePlus2 className="mr-2 size-4"/>Añadir registro</Button></div></div>{chartMessage&&<p role="status" className="mt-3 text-sm text-[#4b3f5e]">{chartMessage}</p>}<div id="evolucion-presupuestos"><Suspense fallback={null}><BudgetTree budgets={patientBudgets.filter(b=>!b.isAlternative&&b.status!=="Alta"&&!/anul|rechaz/i.test(b.status)).sort((a,b)=>b.id-a.id)} paymentsByBudget={Object.fromEntries(patientBudgets.map(b=>[b.id,patientPayments.filter(payment=>payment.budgetId===b.id)]))} onSetStatus={setBudgetItemStatus} onCharge={(id,index)=>{const b=patientBudgets.find(x=>x.id===id);if(b)openManualPayment(b,index===undefined?[]:[index])}} expanded={treeOpen} onExpandedChange={setTreeOpen}/></Suspense></div><Suspense fallback={null}><EvolutionHistory focus={evolutionFocus}
  rail={(note,latest)=>buildRail(patient,note,latest)}
  below={note=>controlFor===note.id?<div className="mt-3"><ScheduleControlForm patientId={patient.id} evolutions={patientNotes.map(n=>({id:n.id,title:n.title,date:n.date}))} defaultEvolutionId={note.id} onDone={()=>setControlFor(null)} onCancel={()=>setControlFor(null)}/></div>:null}
  notes={showAnnulled ? patientNotesAll : patientNotes}
  allNotes={patientNotesAll}
  odontogram={toothStatuses[selectedId] ?? emptyOdontogram()}
  onSyncOdontogram={syncEvolutionOdontogram}
  onEdit={editEvolution}
  onAnnul={note => setAnnulTarget(note)}
/></Suspense></div></TabsContent>
            <TabsContent value="historial">{shownTab==="historial"&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando historial…</div>}><PatientTimeline
  patientId={patient.id}
  patientName={patient.name}
  clinical={spaceRole!=="recepcion"}
  events={agendaEvents.filter(event=>!event.allDay&&patientForEvent(event,patients)?.id===patient.id)}
  appointments={appointments.filter(item=>item.patientId===patient.id)}
  attendance={attendance}
  marks={agendaMarks}
  notes={patientNotesAll}
  budgets={patientBudgets}
  payments={patientPayments}
  examDates={periodontalExams[selectedId]??[]}
  images={clinicalImages.filter(item=>item.patientId===selectedId)}
  canOpen={target=>target==="agenda"?navAllowed(spaceRole,"Agenda"):target==="controles"?navAllowed(spaceRole,"Controles"):target==="documentos"?!isStaffRole(spaceRole):tabAllowed(spaceRole,target)}
  onOpen={(target,entry)=>{
    if(target==="agenda"){if(entry.day){setVoiceAgendaDay(entry.day);setWeekStart(mondayOfAgendaWeek(entry.day))}setAgendaView("semana");openSection("Agenda")}
    else if(target==="controles")openSection("Controles");
    else if(target==="documentos"){setDocsOpenFor(patient.id);window.setTimeout(()=>document.querySelector('[data-testid="documentation-button"]')?.scrollIntoView({block:"start",behavior:"auto"}),0)}
    else setActiveTab(target);
  }}
/></Suspense>}</TabsContent>
            <TabsContent value="odontograma"><OdontogramDateBar dates={chartDates(toothStatuses[selectedId]??emptyOdontogram())} value={chartDate} onChange={setChartDate}/><Suspense fallback={<div className="min-h-[320px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando odontograma…</div>}><Odontogram key={`${selectedId}-${chartDate??"hoy"}`} patientId={selectedId} focusTooth={voiceToothFocus?.patientId===selectedId&&voiceToothFocus.tab==="odontograma"?voiceToothFocus.tooth:undefined} focusNonce={voiceToothFocus?.nonce} age={patient?ageFromBirthDate(patient.birthDate):null} images={clinicalImages.filter(item=>item.patientId===selectedId)} endo={endoMarks} onOpenEndo={tooth=>{setEndoFocus(tooth);setActiveTab("endodoncia")}} onSetPriorEndo={endoData&&!chartDate?setPriorEndo:undefined} priorEndo={Object.fromEntries((endoData?.cases??[]).filter(c=>c.prior).map(c=>[c.tooth,c.priorYear??""]))} treatments={toothTreatmentMap} planned={plannedTeeth} onSetPlannedDone={chartDate?undefined:setBudgetItemDone} onDeletePlanned={chartDate?undefined:removeBudgetItem} onOpenPlan={()=>setActiveTab("presupuestos")} onDeleteEvent={deleteToothEvent} onEditEvent={editToothEvent} ownNoteTeeth={ownNoteTeeth} onRemoveToothEvolution={writesClinical(spaceRole)?removeToothEvolution:undefined} pastDate={chartDate??undefined} data={chartDate?chartAt(toothStatuses[selectedId]??emptyOdontogram(),chartDate):toothStatuses[selectedId]??emptyOdontogram()} evolutionEvents={toothEvolutionHistory} onSetStatus={chartDate?readOnlyChart:updateTooth} onRemoveLesion={chartDate?readOnlyChart:removeToothLesion} onSetMissingReason={chartDate?readOnlyChart:updateMissingReason} onSetSurface={chartDate?readOnlyChart:updateSurface} onSetCrownDetails={chartDate?readOnlyChart:updateCrownDetails} onApplyToothDictation={chartDate?undefined:applyToothDictation} onEvolveTooth={chartDate?undefined:evolveTooth}/></Suspense></TabsContent>
            <TabsContent value="presupuestos"><div className="surface"><div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-semibold">Planes de tratamiento y presupuestos</h3><p className="mt-1 text-sm text-[#646072]">Organiza prestaciones por fases y revisa total, abonos y saldo en cada plan.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>setQuickBudgetOpen(true)}><Mic className="mr-1 size-4"/>Presupuesto rápido</Button><Button variant="outline" size="sm" onClick={startNewBudget}>Añadir plan</Button></div></div><div className="mt-5 space-y-4">{tabAllowed(spaceRole,"presupuestos")&&!isStaffRole(spaceRole)&&<Suspense fallback={null}><BudgetOpenDrafts key={patient.id} patientId={patient.id} version={patientBudgets.length*2+(modal?1:0)} onOpen={openListedDraft}/></Suspense>}{patientBudgets.length?<>
              <PatientFinanceSummary budgets={patientBudgets} payments={patientPayments}/>
              <Suspense fallback={null}><BudgetCardsBoard budgets={patientBudgets} today={chileTodayIso()} validityDays={budgetValidityDays} onSetAlta={setBudgetAlta} onChangeValidity={saveBudgetValidity} renderDetail={(primary,info)=>{
                if(primary.isAlternative)return <Suspense fallback={null}><BudgetCard budget={primary} board={info} onEdit={()=>editBudget(primary)} onPrint={()=>setPrintingBudgetId(primary.id)} onDelete={isStaffRole(spaceRole)?undefined:()=>void deleteBudget(primary)}/></Suspense>;
                const paid=patientPayments.filter(payment=>payment.budgetId===primary.id).reduce((sum,payment)=>sum+payment.amount,0);
                const alternatives=patientBudgets.filter(budget=>budget.isAlternative&&budget.parentBudgetId===primary.id);
                return <section key={primary.id} className="space-y-3">
                  <Suspense fallback={null}><BudgetCard budget={primary} board={info} paid={paid} payments={patientPayments.filter(payment=>payment.budgetId===primary.id)} onRegisterPayment={()=>openManualPayment(primary)} onSetItemDone={(index,doneOn)=>setBudgetItemDone(primary.id,index,doneOn)} onSetItemStatus={(index,status)=>setBudgetItemStatus(primary.id,index,status)} onEdit={()=>editBudget(primary)} onDelete={isStaffRole(spaceRole)?undefined:()=>void deleteBudget(primary)} onPrint={()=>setPrintingBudgetId(primary.id)} onCreateAlternative={paid===0&&alternatives.length<12?()=>startBudgetAlternative(primary):undefined}/></Suspense>
                  {paid>0&&alternatives.length>0&&<p className="ml-4 text-xs text-[#8a5b1c]">Este plan tiene abonos; no se puede cambiar la alternativa principal para conservar el historial financiero.</p>}
                  {alternatives.length>0&&<div className="ml-4 space-y-3 border-l-2 border-amber-200 pl-4">
                    <h4 className="text-sm font-semibold text-[#534f61]">Opciones alternativas</h4>
                    {alternatives.map(alternative=><Suspense key={alternative.id} fallback={null}><BudgetCard budget={alternative} parentTitle={primary.title} onEdit={()=>editBudget(alternative)} onDelete={isStaffRole(spaceRole)?undefined:()=>void deleteBudget(alternative)} onPrint={()=>setPrintingBudgetId(alternative.id)} onSelectPrimary={paid===0?()=>selectBudgetAlternative(alternative):undefined}/></Suspense>)}
                  </div>}
                </section>;
              }}/></Suspense>
            </>:<Empty text="Aún no hay planes de tratamiento para este paciente."/>}</div>{shownTab==="presupuestos"&&patient&&!isStaffRole(spaceRole)&&<Suspense fallback={null}><BudgetTrash key={selectedId} patientId={selectedId} version={trashVersion} onLoad={loadBudgetTrash} onRestore={restoreBudget}/></Suspense>}</div></TabsContent>
            <TabsContent value="pagos">{shownTab==="pagos"&&patient&&<PatientPaymentsTab patient={{id:patient.id,name:patient.name}} budgets={patientBudgets} payments={patientPayments} onSendCharge={budgetId=>{setPaymentLinkPatientId(patient.id);setPaymentLinkBudgetId(budgetId);navigateTo("Pagos")}} onRegisterPayment={budgetId=>{const budget=patientBudgets.find(item=>item.id===budgetId);if(budget)openManualPayment(budget)}} onPrintBudget={budgetId=>setPrintingBudgetId(budgetId)} onSaveSchedule={async(budgetId,draft)=>{const data=await persist({action:"savePaymentSchedule",patientId:patient.id,budgetId,...draft});const savedSchedule=data.paymentSchedule;if(!savedSchedule)throw new Error("El servidor no confirmó el plan de cuotas.");setBudgets(previous=>previous.map(budget=>budget.id===budgetId?{...budget,paymentSchedules:[...(budget.paymentSchedules??[]).map(schedule=>({...schedule,status:"replaced" as const})),savedSchedule]}:budget));setChartMessage("Plan de cuotas guardado para el presupuesto N° "+budgetId+".");return savedSchedule}}/>}</TabsContent>
            <TabsContent value="aranceles"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando aranceles…</div>}>{activeTab==="aranceles"&&patient&&<ArancelesPanel patient={{name:patient.name,budgets:patientBudgets.map(budget=>({id:budget.id,title:budget.title})),cart:arancelCart.patientId===selectedId?arancelCart.items:[],onCartChange:items=>setArancelCart({patientId:selectedId,items}),onSend:sendArancelToBudget}}/>}</Suspense></TabsContent>
            <TabsContent value="periodontograma"><Suspense fallback={<div className="min-h-[320px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando periodontograma…</div>}><OdontogramDateBar what="Periodontograma" dates={[...new Set((periodontalExams[selectedId]??[]).map(perioDay))].sort().reverse()} value={perioDate} onChange={setPerioDate}/><Periodontogram key={`${selectedId}-${perioDate??"hoy"}`} focusTooth={voiceToothFocus?.patientId===selectedId&&voiceToothFocus.tab==="periodontograma"?voiceToothFocus.tooth:undefined} focusNonce={voiceToothFocus?.nonce} onDeleteReading={perioDate?readOnlyChart:deletePerioReading} onEditReading={perioDate?readOnlyChart:editPerioReading} exams={(periodontalExams[selectedId]??[]).filter(exam=>!perioDate||perioDay(exam)<=perioDate)} toothStatuses={toothStatuses[selectedId]?.teeth??{}} toothHistory={[...(toothStatuses[selectedId]?.history??[]),...toothEvolutionHistory]} onSave={perioDate?readOnlyChart:savePerio} clinicianName={viewerName} onMarkAbsent={perioDate?undefined:tooth=>updateTooth(tooth,"Ausente")}/></Suspense></TabsContent>
            <TabsContent value="endodoncia"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando endograma…</div>}>{activeTab==="endodoncia"&&<OdontogramDateBar what="Endograma" dates={endoDays} value={endoDate} onChange={setEndoDate}/>}{activeTab==="endodoncia"&&(endoData&&(!endoDate||endoPast)?<EndodonticsPanel key={`${selectedId}-${endoDate??"hoy"}`} data={endoDate&&endoPast?endoPast:endoData} onSave={endoDate?readOnlyChart:saveEndo} focusTooth={endoFocus} patientName={patient?.name||""} images={endoImages} onUploadImage={uploadOrthoImage} onRemoveImage={removeImage} onAddNote={addOrthoNote}/>:<div className="surface" role="status">{endoError?<p role="alert" className="text-[#a43542]">{endoError}</p>:"Cargando endograma…"}</div>)}</Suspense></TabsContent>
            <TabsContent value="implantologia"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando implantología…</div>}>{activeTab==="implantologia"&&patient&&<ImplantologyPanel key={selectedId} onMarkInChart={markImplantInChart} patient={{id:patient.id,name:patient.name}} teeth={toothStatuses[selectedId]?.teeth??{}} crowns={toothStatuses[selectedId]?.crowns} images={clinicalImages.filter(item=>item.patientId===selectedId)} showCapturer={true} onUploadImage={uploadOrthoImage} onRemoveImage={removeImage} onImageGone={productImageGone} onChanged={()=>requestDriveBackup(selectedId)}
  evolutionRail={(note,latest)=>buildRail(patient,note,latest)}
  odontogram={toothStatuses[selectedId] ?? emptyOdontogram()}
  onSyncOdontogram={syncEvolutionOdontogram}
  onEditEvolution={editEvolution}
  onAnnulEvolution={note=>setAnnulTarget(note)}
/>}</Suspense></TabsContent>
            <TabsContent value="ortodoncia"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando ortodoncia…</div>}>{activeTab==="ortodoncia"&&<OrthodonticsPanel key={`${selectedId}-${specialtyRevision.ortodoncia??0}`} patientId={selectedId} patientName={patient?.name||""} images={orthoImages} onUploadImage={uploadOrthoImage} onRemoveImage={removeImage} onAddNote={addOrthoNote}/>}</Suspense></TabsContent>
            <TabsContent value="productos"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando productos…</div>}>{activeTab==="productos"&&patient&&<BiomedicalProducts key={`${selectedId}-${specialtyRevision.productos??0}`} patient={{id:patient.id,name:patient.name}} startTooth={productStart?.patientId===selectedId?productStart.tooth:""} startNonce={productStart?.patientId===selectedId?productStart.nonce:0} openRequest={productOpen?.patientId===selectedId?productOpen.productId:null} onOpened={()=>setProductOpen(null)} onUploadImage={uploadOrthoImage as (f:File,k:"Producto biomédico",n:string)=>Promise<ClinicalImage>} onRemoveImage={removeImage} onImageGone={productImageGone} onChanged={()=>requestDriveBackup(selectedId)} onSaved={(product,created,implantKnown)=>{if(created&&implantKnown&&product.category==="implante")void proposeImplantFromProduct(Number(product.tooth.replace(/\D/g,"")),product.placedOn)}}/>}</Suspense></TabsContent>
            <TabsContent value="cadcam"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando CAD/CAM…</div>}><CadcamPanel key={`${selectedId}-${specialtyRevision.cadcam??0}`} active={activeTab==="cadcam"} patientId={selectedId}/></Suspense></TabsContent>
            <TabsContent value="imagenes"><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando imágenes…</div>}><PatientImages key={selectedId} active={activeTab==="imagenes"} patientId={selectedId} patientName={patient?.name??""} images={patientImages} voiceFocus={voiceImageFocus?.patientId===selectedId?voiceImageFocus:null} onAdd={addImages} onRemove={removeImage} onMakeDevice={tabAllowed(spaceRole,"productos")?makeDevice:undefined}/></Suspense></TabsContent>
          </Tabs></div><aside className="space-y-5">{selectedId>0&&<Suspense fallback={null}><AuditNotice patientId={selectedId}/></Suspense>}<div className="surface"><h3 className="font-semibold">Próximas citas</h3><div className="mt-5 space-y-4">{calendarUpcomingFor(selectedId).map(e=><div key={`cal-${e.id}`} className="rounded-xl bg-[#f7f1eb] p-4" data-testid="ficha-cita-calendar"><p className="font-semibold text-[#594775]">{new Intl.DateTimeFormat("es-CL",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"America/Santiago"}).format(new Date(e.startAt))} · {new Intl.DateTimeFormat("es-CL",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Santiago"}).format(new Date(e.startAt))}</p><p className="mt-1 text-sm">{e.title}</p><p className="mt-2 text-xs text-[#6e6b7b]">Desde Google Calendar</p>{whatsappStatusLine(e,true)}{patient&&<div className="mt-3"><AppointmentWhatsApp phone={patient.phone} patientName={patient.name} day={chileDate(new Date(e.startAt))} start={new Intl.DateTimeFormat("es-CL",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Santiago"}).format(new Date(e.startAt))} clinicName={clinicName} appointment={canAskByLink?refOfEventId(e.id):undefined} onOpen={()=>askedByWhatsApp(e)}/></div>}</div>)}{(upcomingAppointmentsFor(selectedId).length||calendarUpcomingFor(selectedId).length)?upcomingAppointmentsFor(selectedId).map(a=><div key={a.id} className="rounded-xl bg-[#f7f1eb] p-4" data-testid="ficha-cita"><p className="font-semibold text-[#594775]">{fichaCitaFecha(a.day)}</p><p className="mt-0.5 text-sm font-semibold text-[#342e44]" data-testid="ficha-cita-horario">{fichaCitaHorario(a,agendaEventFor(a))}</p><p className="mt-1 text-sm">{a.reason}</p>{(()=>{const ev=agendaEventFor(a);if(!ev||ev.id<0)return null;const sent=agendaMarks.sent[ev.id],ok=agendaMarks.confirmed[ev.id],no=agendaMarks.declined.includes(ev.id);return <div className="mt-2 space-y-1 text-xs" data-testid="ficha-cita-correo">{no?<p className="font-semibold text-[#a43542]">✗ Avisó que no asistirá</p>:ok?<p className="font-semibold text-emerald-800">{confirmedLine(agendaMarks.via?.[ev.id],ok)}</p>:sent?<p className="font-medium text-[#594775]">✉ Correo de confirmación enviado {sentLabel(sent)} · sin respuesta aún</p>:<p className="text-[#6e6b7b]">Correo de confirmación: no enviado</p>}{new Date(ev.endAt).getTime()>Date.now()&&<button type="button" onClick={()=>void mailAgendaEvent(ev)} className="inline-flex items-center gap-1 rounded border border-[#e6dcd3] bg-white px-1.5 py-0.5 text-[11px] font-medium hover:bg-[#fbf7f3]"><Mail className="size-3"/>{sent?"Reenviar correo":"Enviar confirmación"}</button>}</div>})()}{whatsappStatusLine(agendaEventFor(a))}<div className="mt-3 flex flex-wrap gap-2">{whatsappForAppointment(a.day,a.time,agendaEventFor(a))}<Button size="sm" variant="outline" data-testid="ficha-cambiar-hora" onClick={()=>editAppointment(a)}><CalendarClock className="mr-1 size-3.5"/>Cambiar hora</Button><Button size="sm" variant="outline" onClick={()=>editAppointment(a)}><Pencil className="mr-1 size-3.5"/>Editar cita</Button><Button size="sm" variant="outline" className="text-[#a43542]" onClick={()=>void deleteFichaAppointment(a)} aria-label={`Borrar la cita del ${a.day} ${a.time}`}><Trash2 className="mr-1 size-3.5"/>Borrar</Button></div></div>):<Empty text="Sin citas agendadas."/>}</div><Button variant="outline" className="mt-5 w-full" onClick={()=>setModal("appointment")}>Agendar control</Button>{apptNote&&(()=>{let note:{iso:string;text:string;day?:string;time?:string};try{note=JSON.parse(apptNote)}catch{note={iso:"",text:apptNote}}return <div role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="appointment-saved"><p>{note.text}</p>{note.day&&note.time&&<div className="mt-2">{whatsappForAppointment(note.day,note.time,(()=>{const saved=appointments.find(a=>a.patientId===selectedId&&a.day===note.day&&a.time===note.time);return saved?agendaEventFor(saved):undefined})())}</div>}{note.iso&&<button type="button" className="mt-2 font-semibold underline" onClick={()=>{setWeekStart(mondayOfAgendaWeek(note.iso));setApptNote("");openSection("Agenda")}}>Ver en la agenda</button>}</div>})()}</div><div className="rounded-xl bg-[#594775] p-6 text-white"><Activity className="mb-4 size-6 text-[#ef895f]"/><h3 className="font-semibold">Secuencia clínica</h3><p className="mt-2 text-sm leading-6 text-[#eae1d9]">Documenta evaluación, cirugía, componentes, rehabilitación y controles en orden cronológico.</p></div></aside></div>}
        {section==="Pacientes"&&<div className="surface">{linkNotice&&<p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" data-testid="link-notice">{linkNotice}</p>}<div className="relative mb-5 max-w-sm" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setRecentPatientSearchOpen(false)}}><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8f8da1]"/><Input aria-label="Buscar paciente por nombre o RUT" placeholder="Buscar por nombre o RUT" value={search} onFocus={()=>setRecentPatientSearchOpen(true)} onChange={e=>setSearch(e.target.value)} className="pl-10"/><RecentPatientsDropdown patients={patients} query={search} open={recentPatientSearchOpen} onOpen={id=>{setRecentPatientSearchOpen(false);openPatient(id)}}/></div><div className="space-y-2">{filteredPatients.map(p=><div key={p.id} className="flex items-stretch gap-2"><button onClick={()=>openPatient(p.id)} className="flex min-w-0 flex-1 items-center gap-4 rounded-xl border border-[#f5ede6] p-4 text-left transition hover:border-[#bcb7d0] hover:bg-[#fbf8f5]"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#efe9e3] text-sm font-bold text-[#4b3b62]">{initials(p.name)}</span><span className="min-w-0 flex-1"><strong className="block truncate">{p.name}</strong>{p.intakeCompleted&&<span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Preingreso aplicado · confirmar datos</span>}<small className="text-sm text-[#6e6b7b]">{p.reason}{p.birthDate?` · Nacimiento: ${p.birthDate}`:" · Nacimiento sin registrar"}{p.rut?` · RUT: ${p.rut}`:""}</small></span><ChevronRight className="size-5 text-[#8f8da1]"/></button>{(spaceRole==="titular"||spaceRole==="admin")&&<button type="button" onClick={()=>askDeletePatient(p.id)} aria-label={`Eliminar a ${p.name}`} title="Eliminar paciente" data-testid={`patient-list-delete-${p.id}`} className="flex w-12 shrink-0 items-center justify-center rounded-xl border border-[#f5ede6] text-[#a43542] hover:border-rose-200 hover:bg-rose-50"><Trash2 className="size-4"/></button>}</div>)}{!filteredPatients.length&&<Empty text="No se encontraron pacientes."/>}</div></div>}
        {section==="Aranceles"&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando aranceles…</div>}><ArancelesPanel/></Suspense>}
        {phoneDevice !== false && loading && !accessReady ? nizaStart :
          !(phoneDevice && ((!recordsReady && loadError) || needsRegistration)) && (spaceRole==="titular"||spaceRole==="admin"||spaceRole==="dentista")&&<div className={section==="Configuración"?"mb-6":undefined}><Suspense fallback={section==="Configuración"?<div className="min-h-[180px] rounded-xl bg-white p-5 text-sm text-[#6b6a7c]" role="status">Cargando consumo GPT-Live…</div>:nizaStart}><GptLivePanel browserDeveloper={isDeveloper} key={budgetCreationScope} taskScope={budgetCreationScope} recordsReady={recordsReady} floating={section!=="Configuración"} place={section==="Ficha clínica"?PATIENT_TABS.find(item=>item.value===activeTab)?.label??section:section} screen={liveScreen} onNavigate={liveNavigate} onNewPatient={liveNewPatient} onOpenDocuments={liveOpenDocuments} onDocumentPatient={liveDocumentPatient} onBudgetAction={liveBudgetAction} onClinicalTarget={clinicalTarget} onSpecialty={liveSpecialty} desktopDock={nizaDesktopDock}/></Suspense></div>}
        {section==="Configuración"&&<div className="space-y-6"><Suspense fallback={null}><DentalNumberingSettings/></Suspense><IndicadoresSetting/><ClimaSetting/>{!isStaffRole(spaceRole)&&<StorageQuotaBar/>}{!isStaffRole(spaceRole)&&<Suspense fallback={null}><SystemStatus/></Suspense>}<EquipoPanel/>{!isStaffRole(spaceRole)&&<><Suspense fallback={null}><ProfessionalsPanel/></Suspense><Suspense fallback={null}><BoxPanel/></Suspense><Suspense fallback={null}><BudgetFormatPanel/></Suspense><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando configuración…</div>}><ConfiguracionPanel/></Suspense></>}</div>}
        {section==="Documentación"&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando documentación…</div>}><DocumentationPanel key={docStart?.nonce??0} start={docStart} patients={patients} budgetCounts={Object.fromEntries(patients.map(p=>[p.id,budgets.filter(b=>b.patientId===p.id).length]))} onOpenBudgets={id=>openPatient(id,"presupuestos")}/></Suspense>}
        {section==="Dashboard"&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando dashboard…</div>}><DashboardPanel/></Suspense>}
        {section==="Controles"&&<ControlsSection key={controlStart?.nonce??0} start={controlStart} onOpenPatient={id=>openPatient(id)} clinicName={clinicName}/>}
        {section==="Imagenología recibida"&&navAllowed(spaceRole,"Imagenología recibida")&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando la imagenología recibida…</div>}><ReceivedImagingSection key="imagen" initialImageId={voiceInboxFocus?.mode==="imagen"?voiceInboxFocus.imageId:null} focusNonce={voiceInboxFocus?.mode==="imagen"?voiceInboxFocus.nonce:undefined} patients={patients} onSaved={image=>{setClinicalImages(previous=>[image,...previous]);requestDriveBackup(image.patientId);}} onOpenPatient={id=>openPatient(id,"imagenes")} onOpenImage={openAssignedImage} onInboxChanged={()=>void refreshImagingInboxCount()}/></Suspense>}
        {section==="Exámenes y pases"&&navAllowed(spaceRole,"Exámenes y pases")&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando exámenes, pases y dispositivos médicos…</div>}><ReceivedImagingSection key="medico" mode="medico" onOpenProduct={(patientId,productId)=>{setProductOpen({patientId,productId});openPatient(patientId,"productos")}} initialImageId={voiceInboxFocus?.mode==="medico"?voiceInboxFocus.imageId:null} focusNonce={voiceInboxFocus?.mode==="medico"?voiceInboxFocus.nonce:undefined} patients={patients} onSaved={image=>{setClinicalImages(previous=>[image,...previous]);requestDriveBackup(image.patientId);}} onOpenPatient={id=>openPatient(id,"imagenes")} onOpenImage={openAssignedImage} onInboxChanged={()=>void refreshImagingInboxCount()}/></Suspense>}
        {section==="Caja"&&navAllowed(spaceRole,"Caja")&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando la caja…</div>}><CashRegisterSection onOpenPatient={id=>openPatient(id,"presupuestos")}/></Suspense>}
        {section==="Finanzas y Auditoría"&&navAllowed(spaceRole,"Finanzas y Auditoría")&&<Suspense fallback={<p role="status">Cargando finanzas…</p>}><FinancePanel onOpenPatient={id=>openPatient(id,"pagos")}/></Suspense>}
        {section==="Pagos"&&navAllowed(spaceRole,"Pagos")&&<div><Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando pagos…</div>}><PaymentLinkPanel key={String(paymentLinkPatient?.id??"account")+"-"+String(paymentLinkBudgetId??"none")} patient={paymentLinkPatient?{id:paymentLinkPatient.id,name:paymentLinkPatient.name,phone:paymentLinkPatient.phone,email:paymentLinkPatient.email}:null} budgets={paymentLinkBudgets} initialBudgetId={paymentLinkBudgetId} clinicName={clinicName}/></Suspense></div>}
         {section==="Inventario"&&<Suspense fallback={<div className="min-h-[220px] rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Cargando inventario…</div>}><InventoryPanel/></Suspense>}
        
        {section==="Resumen"&&<div className="grid grid-cols-1 gap-5 md:grid-cols-3 [&>*]:min-w-0">{[["Pacientes en esta sesión",patients.length,Users],["Citas programadas",appointments.length,CalendarDays],["Pacientes con presupuesto",new Set(budgets.map(b=>b.patientId)).size,ClipboardList]].map(([label,value,Icon])=><div key={String(label)} className="surface"><div className="mb-5 flex size-10 items-center justify-center rounded-xl bg-[#efe9e3] text-[#594775]">{typeof Icon!=="number"&&typeof Icon!=="string"&&<Icon className="size-5"/>}</div><p className="text-3xl font-semibold">{String(value)}</p><p className="mt-1 text-sm text-[#6e6b7b]">{String(label)}</p></div>)}<div className="surface md:col-span-3"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Agenda semanal</h3>{spaceRole!=="asistente"&&<button type="button" onClick={openNewAppt} className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#594775] px-3 text-sm font-semibold text-white hover:bg-[#4b3b62]"><Plus className="size-4"/>Agendar cita</button>}<AgendaWeekControls weekStart={weekStart} onPrevious={()=>moveAgendaWeek(-1)} onNext={()=>moveAgendaWeek(1)} onCurrent={showCurrentAgendaWeek}/></div><div className="mt-4"><WeeklyAgendaMosaic days={weekDays} events={weekCalendarEvents} onEdit={spaceRole==="asistente"?undefined:startEditAgendaEvent} onDelete={spaceRole==="asistente"?undefined:deleteAgendaEvent} marks={agendaMarks} onMail={spaceRole==="asistente"?undefined:mailAgendaEvent} statuses={attendance} sync={agendaSync} patients={patients} onOpenPatient={id=>openAgendaPatient(id)} spaceRole={spaceRole} clinicName={clinicName} onWhatsApp={spaceRole==="asistente"?undefined:askedByWhatsApp} priorities={priorities.items} onStar={spaceRole==="asistente"?undefined:starEvent} onPickDay={spaceRole==="asistente"?undefined:openNewApptOn} onBlockDay={spaceRole==="asistente"?undefined:openBlockDay}/><CalendarFreshness coverage={calendarCoverage} syncedAt={calendarSyncedAt} staff={isStaffRole(spaceRole)}/>{calendarSnapshotAt&&<p className="mt-2 text-xs text-[#6e6b7b]">Citas consultadas en Google Calendar el {new Intl.DateTimeFormat("es-CL",{dateStyle:"short",timeStyle:"short",timeZone:"America/Santiago"}).format(new Date(calendarSnapshotAt))}.</p>}</div></div><div className={`surface md:col-span-3 ${perioAlerts.length?"border-amber-200 bg-amber-50":""}`}><h3 className="font-semibold">Atención periodontal</h3>{perioAlerts.length?<div className="mt-3 space-y-2">{perioAlerts.map(({patient:p,summary,date})=><button key={p.id} type="button" onClick={()=>openPatient(p.id,"periodontograma")} className="flex w-full flex-wrap justify-between gap-2 rounded-lg border border-amber-200 bg-white p-3 text-left text-sm hover:border-amber-400"><span><strong>{p.name}</strong><span className="ml-2 text-[#714e13]">{summary.attention} {summary.attention===1?"sitio":"sitios"} · piezas FDI {summary.affected.map(formatFdi).join(", ")}</span></span><span className="text-[#646072]">{date} · Ver examen</span></button>)}</div>:<p className="mt-2 text-sm text-[#646072]">No hay sitios destacados en los periodontogramas registrados en esta sesión.</p>}<p className="mt-2 text-xs text-[#646072]">Alertas de revisión clínica; no equivalen a un diagnóstico.</p></div><Suspense fallback={null}><AuditPanel onOpenPatient={(id)=>openPatient(id)}/></Suspense><Suspense fallback={null}><ImprovementPanel/></Suspense><div className="surface md:col-span-3"><h3 className="font-semibold">Actividad reciente</h3><div className="mt-5 space-y-3">{liveNotes.slice(0,4).map(n=><button key={n.id} onClick={()=>openPatient(n.patientId)} className="flex w-full justify-between gap-4 rounded-lg border-b border-[#f5ede6] py-3 text-left hover:text-[#594775]"><span><strong className="block font-medium">{n.title}</strong><span className="text-sm text-[#6e6b7b]">{patients.find(p=>p.id===n.patientId)?.name}</span></span><span className="text-sm text-[#6e6b7b]">{n.date}</span></button>)}</div></div></div>}
        {section==="Agenda"&&<div className="surface"><div className="mb-3 inline-flex rounded-lg bg-[#f7f1eb] p-1" role="tablist" aria-label="Vista de la agenda">{([["box","Día por box"],["semana","Semana"],["vip","★ Prioritarias"]] as const).map(([key,label])=><button key={key} type="button" role="tab" aria-selected={agendaView===key} onClick={()=>chooseAgendaView(key)} className={"min-h-11 rounded-md px-4 text-sm font-semibold sm:min-h-9 "+(agendaView===key?"bg-white shadow":"text-[#646072]")}>{label}</button>)}</div>{agendaView!=="vip"&&<PriorityList mode="avisos" items={priorities.items} error={priorities.error} onEdit={spaceRole==="asistente"?undefined:editPriority} onOpenPatient={id=>openPatient(id)}/>}{agendaView==="vip"?<PriorityList mode="todas" items={priorities.items} error={priorities.error} onEdit={spaceRole==="asistente"?undefined:editPriority} onOpenPatient={id=>openPatient(id)}/>:agendaView==="box"?<Suspense fallback={null}><AgendaBoxDay spaceRole={spaceRole} clinicName={clinicName} priorities={priorities.items} onStar={starTarget} requestedDay={voiceAgendaDay} onDayChange={day=>{setVoiceAgendaDay(day);setWeekStart(mondayOfAgendaWeek(day))}} onOpenPatient={id=>openPatient(id)} onChanged={()=>{void fetch("/api/clinical",{cache:"no-store"}).then(async response=>{if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)})}}/></Suspense>:<><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Agenda semanal</h3><AgendaWeekControls weekStart={weekStart} onPrevious={()=>moveAgendaWeek(-1)} onNext={()=>moveAgendaWeek(1)} onCurrent={showCurrentAgendaWeek}/></div><div className="mt-4"><WeeklyAgendaMosaic days={weekDays} events={weekCalendarEvents} onEdit={spaceRole==="asistente"?undefined:startEditAgendaEvent} onDelete={spaceRole==="asistente"?undefined:deleteAgendaEvent} marks={agendaMarks} onMail={spaceRole==="asistente"?undefined:mailAgendaEvent} statuses={attendance} sync={agendaSync} patients={patients} onOpenPatient={id=>openAgendaPatient(id)} spaceRole={spaceRole} clinicName={clinicName} onWhatsApp={spaceRole==="asistente"?undefined:askedByWhatsApp} priorities={priorities.items} onStar={spaceRole==="asistente"?undefined:starEvent} onPickDay={spaceRole==="asistente"?undefined:openNewApptOn} onBlockDay={spaceRole==="asistente"?undefined:openBlockDay}/><CalendarFreshness coverage={calendarCoverage} syncedAt={calendarSyncedAt} staff={isStaffRole(spaceRole)}/>{!isStaffRole(spaceRole)&&<Suspense fallback={null}><CalendarSources onChanged={()=>{void fetch("/api/clinical",{cache:"no-store"}).then(async response=>{if(response.ok)applyClinicalLoad(await response.json() as ClinicalLoadResponse)})}}/></Suspense>}{calendarSnapshotAt&&<p className="mt-2 text-xs text-[#6e6b7b]">Citas consultadas en Google Calendar el {new Intl.DateTimeFormat("es-CL",{dateStyle:"short",timeStyle:"short",timeZone:"America/Santiago"}).format(new Date(calendarSnapshotAt))}.</p>}</div></>}</div>}{section==="Presupuestos"&&<section className="surface" aria-label="Presupuestos por paciente"><div className="mb-4"><h2 className="font-semibold">Elige un paciente</h2><p className="mt-1 text-sm text-[#646072]">Cada ficha tiene sus propios presupuestos, pagos y opciones para añadir o editar planes.</p></div><div className="relative mb-4 max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8f8da1]"/><Input aria-label="Buscar paciente por nombre o RUT" placeholder="Buscar por nombre o RUT" value={budgetSearch} onChange={e=>setBudgetSearch(e.target.value)} className="pl-10" data-testid="budget-search"/></div><div className="space-y-2">{patients.length?budgetPatients.length?budgetPatients.map(p=>{const count=budgets.filter(b=>b.patientId===p.id).length;return <button key={p.id} type="button" onClick={()=>openPatient(p.id,"presupuestos")} className="flex w-full items-center justify-between gap-4 rounded-xl border border-[#e9e0d8] bg-white p-4 text-left transition hover:border-[#a29cbb] hover:bg-[#fbf8f5] focus-visible:outline-2 focus-visible:outline-[#594775]"><span className="flex min-w-0 items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#efe9e3] text-sm font-semibold text-[#594775]">{initials(p.name)}</span><span className="min-w-0"><span className="block truncate font-medium text-[#37353e]">{p.name}</span><span className="mt-0.5 block text-sm text-[#646072]">{count===1?"1 presupuesto":`${count} presupuestos`}</span></span></span><span className="shrink-0 text-sm font-medium text-[#594775]">Abrir ficha <ChevronRight className="ml-1 inline size-4"/></span></button>}):<Empty text="Ningún paciente coincide con la búsqueda."/>:<Empty text="No hay pacientes registrados."/>}</div></section>}
        {!isStaffRole(spaceRole)&&<p className="mt-10 text-center text-xs text-[#8b849d]">La ficha se guarda en Gestión Dental. Si autorizas tu Google Drive, la aplicación sincroniza automáticamente el respaldo; las imágenes clínicas siguen almacenadas en la aplicación.</p>}
      </main></SpaceRoleContext.Provider></div>
    {railNotice&&<div role="status" aria-live="polite" className={`fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-lg items-start gap-3 rounded-xl border p-3 text-base shadow-lg print:hidden ${railNotice.tone==="ok"?"border-emerald-300 bg-emerald-50 text-emerald-950":"border-amber-300 bg-amber-50 text-amber-950"}`} data-testid="rail-notice"><p className="flex-1">{railNotice.text}</p><button type="button" className="min-h-11 min-w-11 rounded-lg font-semibold" aria-label="Cerrar aviso" onClick={()=>setRailNotice(null)}>✕</button></div>}
    <Suspense fallback={null}><AnnulEvolutionDialog note={annulTarget} onClose={()=>setAnnulTarget(null)} onConfirm={(evolutionId,mode,reason,replacement)=>annulEvolution(annulTarget?.patientId??selectedId,evolutionId,mode,reason,replacement)}/></Suspense>
    {changesAsk&&<EvolutionChangesSheet cards={changesAsk.cards} extra={changesAsk.extra} patientName={patients.find(item=>item.id===selectedId)?.name||"Paciente"} onDecide={changesAsk.resolve}/>}
    <Dialog open={clinicalReview!==null} onOpenChange={open=>{if(!open)finishReview(false)}}><DialogContent className="max-h-[90vh] supports-[height:1dvh]:max-h-[90dvh] overflow-y-auto bg-white sm:max-w-6xl" data-testid="clinical-review" data-review-operation={clinicalReview?.operation} data-review-patient={clinicalReview?.patientId} data-review-heading={clinicalReview?.heading}><DialogHeader><DialogTitle>Revisar antes de guardar</DialogTitle><DialogDescription>Confirma el paciente y los datos clínicos. Puedes volver a corregirlos sin guardar.</DialogDescription></DialogHeader><div className="space-y-3 text-sm"><p>Paciente: <strong>{patients.find(item=>item.id===clinicalReview?.patientId)?.name||"Paciente no identificado"}</strong></p><p className="font-semibold">{clinicalReview?.heading}</p>{clinicalReview?.body&&<div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border p-3">{clinicalReview.body}</div>}{clinicalReview?.details.length?<ul className="list-inside list-disc space-y-1 rounded-lg bg-[#fbf7f4] p-3">{clinicalReview.details.map((item,index)=><li key={index}>{item}</li>)}</ul>:<p className="rounded-lg bg-amber-50 p-3 text-amber-950">No se detectaron cambios automáticos en los diagramas. Comprueba si corresponde registrarlos manualmente.</p>}</div><DialogFooter><Button variant="outline" onClick={()=>finishReview(false)}>Volver y corregir</Button><Button className="bg-[#594775] hover:bg-[#4b3b62]" onClick={()=>finishReview(true)}>Confirmar y guardar</Button></DialogFooter></DialogContent></Dialog>
    <NoteDialog open={modal==="note"} patientName={patient?.name??""} title={noteTitle} onTitle={setNoteTitle} body={noteBody} onBody={setNoteBody} onDictate={()=>{if(!patient)return;const text=noteBody.trim();resetModal();setDictationRequest({nonce:Date.now(),text,patientId:patient.id})}} onSave={save} onClose={resetModal} saving={saving} error={formError}/>
    <DeletePatientDialog target={patientToDelete} busy={deletingPatient} onCancel={()=>setPatientToDelete(null)} onConfirm={()=>void deletePatientNow()}/>
    <DeleteAppointmentDialog target={pendingDelete} onCancel={()=>setPendingDelete(null)} onConfirm={()=>{const run=pendingDelete?.run;setPendingDelete(null);void run?.()}}/>
    <Dialog open={modal!==null&&modal!=="note"&&((modal!=="budget"&&modal!=="editBudget")||!!budgetOrigin&&budgetOrigin.scope===budgetCreationScope&&budgetOrigin.patientId===selectedId&&budgetOrigin.mode===modal)} onOpenChange={v=>{if(!v&&!savingRef.current){if(shownDraft.current&&(modalRef.current==="budget"||modalRef.current==="editBudget")){releaseShownDraft();resetModal();}else if(budgetFromNizaRef.current&&(modalRef.current==="budget"||modalRef.current==="editBudget")&&budgetOriginRef.current?.scope===budgetScopeRef.current){setBudgetHidden(true);setModal(null);}else resetModal();}}}><DialogContent data-live-busy={saving?"true":undefined} data-live-dirty={(modal==="budget"||modal==="editBudget")&&shownDraft.current?
      String(draftSnapshot(budgetTitle,budgetItems)!==shownDraft.current.snapshot):undefined} data-niza-budget-bound-id={budgetOrigin&&shownDraft.current?.editorKey===budgetOrigin.editorKey?shownDraft.current.draftId:undefined} data-niza-budget-editor={(modal==="budget"||modal==="editBudget")&&budgetOrigin?.parentId===null?budgetOrigin.editorKey:undefined} className={`max-h-[90vh] supports-[height:1dvh]:max-h-[90dvh] overflow-y-auto border-[#e9e0d8] bg-white ${modal === "budget" || modal === "editBudget" ? "sm:max-w-7xl" : modal === "patient" ? "sm:max-w-6xl" : modal === "editPatient" ? "sm:max-w-7xl" : "sm:max-w-4xl"}`}><DialogHeader><DialogTitle>{modal==="patient"?"Nuevo paciente":modal==="editPatient"?"Editar datos del paciente":modal==="budget"?(alternativeParentBudgetId?"Nueva alternativa de tratamiento":"Nuevo plan de tratamiento"):modal==="editBudget"?"Editar plan de tratamiento":modal==="editAppointment"?"Editar cita":"Nueva cita"}</DialogTitle><DialogDescription>{modal === "patient" ? "Revisa los datos básicos y completa el ingreso. Si el paciente envió un preingreso, selecciónalo aquí: se copiará a este formulario y seguirá pendiente de revisión hasta que guardes la ficha." : modal === "budget" || modal === "editBudget" ? (alternativeParentBudgetId ? "Esta cotización no recibe pagos hasta establecerla como plan principal." : "Agrupa las prestaciones por fases y revisa los valores antes de guardar.") : modal === "editAppointment" ? "El cambio también se hace en tu Google Calendar." : "Los cambios se guardan en la ficha clínica. La fecha de cada evolución se asigna automáticamente."}</DialogDescription></DialogHeader><div className={`space-y-4 py-2 ${modal==="patient"?"[&_input]:h-10 [&_input]:text-sm [&_select]:!h-10 [&_select]:!text-sm [&_label]:text-[13px]":modal==="editPatient"?"[&_input]:h-12 [&_input]:text-base [&_label]:text-base":""}`}>
        
        {modal==="patient"&&<div className="grid gap-4 lg:grid-cols-3" data-testid="patient-intake-form">
<section className="space-y-3 rounded-xl border border-[#e9e0d8] bg-[#fbf8f5] p-4 lg:col-span-3" aria-label="Preingresos de pacientes">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#594775]">Preingresos recibidos</h3><button type="button" onClick={()=>void refreshPendingPatientIntakes()} disabled={refreshingPatientIntakes} className="min-h-9 rounded-md px-2 text-sm font-medium text-[#594775] underline disabled:opacity-60">{refreshingPatientIntakes?"Actualizando…":"Actualizar lista"}</button></div>
  {pendingPatientIntakes.length?<div className="space-y-1.5 text-sm font-medium"><span id="patient-intake-label">Elige el formulario enviado por el paciente</span><div id="patient-intake-select" role="radiogroup" aria-labelledby="patient-intake-label" tabIndex={-1} className="space-y-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#594775]">
    <button type="button" role="radio" aria-checked={!selectedPatientIntakeId} onClick={()=>{setSelectedPatientIntakeId(null);setName("");setBirthDate("");setRut("");setPhone("");setEmail("");patientDraftRef.current={name:"",birthDate:"",rut:"",phone:"",email:"",reason}}} className={`flex min-h-11 w-full items-center rounded-lg border px-3 text-left text-sm ${!selectedPatientIntakeId?"border-[#594775] bg-white font-semibold text-[#594775]":"border-[#ded6cf] bg-white text-[#37353e]"}`}>Crear ficha sin usar preingreso</button>
    {pendingPatientIntakes.map(intake=><div key={intake.id} className="flex items-stretch gap-1.5" data-testid="patient-intake-row"><button type="button" role="radio" aria-checked={selectedPatientIntakeId===intake.id} onClick={()=>choosePendingPatientIntake(intake.id)} className={`min-h-11 min-w-0 flex-1 truncate rounded-lg border px-3 text-left text-sm ${selectedPatientIntakeId===intake.id?"border-[#594775] bg-white font-semibold text-[#594775]":"border-[#ded6cf] bg-white text-[#37353e]"}`}>{intake.name} · recibido {sentLabel(intake.receivedAt)}</button><button type="button" onClick={()=>void discardPatientIntake(intake)} disabled={discardingIntakeId===intake.id} className="flex min-h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#ded6cf] bg-white text-[#a43542] hover:border-[#d88d96] hover:bg-[#fff5f5] disabled:opacity-50" aria-label={`Eliminar el preingreso de ${intake.name}`} title="Eliminar este preingreso (por ejemplo, uno de prueba)" data-testid="patient-intake-discard"><Trash2 className="size-4" aria-hidden="true"/></button></div>)}
  {intakeDiscardError&&<p role="alert" className="text-xs font-medium text-[#a43542]" data-testid="patient-intake-discard-error">{intakeDiscardError}</p>}</div></div>:<p className="text-sm leading-5 text-[#646072]">Todavía no hay formularios respondidos. Cuando el paciente envíe sus datos, aparecerán aquí; el envío queda pendiente y no crea una ficha automáticamente.</p>}
  {selectedPatientIntakeId&&pendingPatientIntakes.find(intake=>intake.id===selectedPatientIntakeId)&&(()=>{const intake=pendingPatientIntakes.find(item=>item.id===selectedPatientIntakeId)!;return <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p><strong>Preingreso pendiente de revisión.</strong> El paciente ya entregó estos datos; se copiaron en el formulario y puedes corregirlos:</p><div className="flex flex-wrap gap-2">{[["Nombre",intake.name],["Fecha de nacimiento",intake.birthDate],["Correo",intake.email],["Teléfono",intake.phone],["RUT",intake.rut]].map(([label,value])=><span key={label} className="rounded-full border border-amber-200 bg-white px-2.5 py-1 text-xs">{value?`✓ ${label}`:`○ ${label}: no informado`}</span>)}</div>{intake.health?<div className="rounded-lg border border-amber-200 bg-white p-3" data-testid="patient-intake-health"><p className="font-semibold">Declaración de salud firmada por {intake.health.signer} el {sentLabel(intake.health.declaredAt)}</p>{intake.health.highlights.length?<ul className="mt-2 space-y-1">{intake.health.highlights.map(item=><li key={item} className={item.startsWith("⚠")?"rounded-md bg-rose-50 px-2 py-1 font-semibold text-rose-900 ring-1 ring-rose-200":"px-2"}>{item}</li>)}</ul>:<p className="mt-1">Respondió «No» a todas las preguntas.</p>}<p className="mt-2 text-xs">Al crear la ficha, estas respuestas se copian a la anamnesis como declaración del paciente, para confirmarlas en la consulta.</p></div>:<p className="text-xs">Este preingreso no trae declaración de salud.</p>}<p>Al guardar se creará la ficha y este preingreso quedará asociado. Aún debes confirmar la información y completar la anamnesis y los antecedentes clínicos en la consulta.</p></div>})()}
</section>
<div className="space-y-4">
<section className="rounded-xl border border-[#e9e0d8] bg-white/80 p-4 shadow-[0_1px_0_rgba(89,71,117,.04)]"><h3 className="mb-3 border-b border-[#f5ede6] pb-2 text-xs font-semibold uppercase tracking-wide text-[#594775]">Identificación</h3><div className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><PatientDocumentField inputRef={rutRef} value={rut} docType={docType} country={profile.documentCountry} onCountryChange={documentCountry=>changeProfile({documentCountry})} onChange={(value,type)=>{setRut(value);setDocType(type);patientDraftRef.current={...patientDraftRef.current,rut:value,docType:type};setPatientError("")}}/></div><div className="sm:col-span-2"><Field label="Nombre y apellidos *"><Input ref={nameRef} value={name} onChange={e=>{const value=e.target.value;setName(value);patientDraftRef.current={...patientDraftRef.current,name:value};setPatientError("")}} placeholder="Ej. Ana Pérez Rojas" maxLength={180} aria-invalid={patientAttemptedSave&&!hasMinimumPatientName(name)} aria-describedby={patientAttemptedSave&&!hasMinimumPatientName(name)?"name-missing":undefined}/>{patientAttemptedSave&&!hasMinimumPatientName(name)&&<span id="name-missing" className="block text-xs font-medium text-[#a43542]">Escribe al menos el nombre y un apellido.</span>}{pendingPatientData(name,"-").length>0&&<span className="block text-xs font-medium text-amber-800">Falta el segundo apellido. Puedes guardar y completarlo después.</span>}</Field>{modal==="patient"&&navAllowed(spaceRole,"Agenda")&&<Button type="button" className="mt-2 min-h-11 w-full bg-[#176961] text-white hover:bg-[#13534d]" disabled={saving||!hasMinimumPatientName(name)} onClick={()=>save(true)}>Guardar y agendar</Button>}</div><Field label="Fecha de nacimiento"><Input ref={birthDateRef} type="date" value={birthDate} max={`${chileToday().year}-${String(chileToday().month).padStart(2,"0")}-${String(chileToday().day).padStart(2,"0")}`} onChange={e=>{const value=e.target.value;setBirthDate(value);patientDraftRef.current={...patientDraftRef.current,birthDate:value};setPatientError("")}} aria-invalid={Boolean(birthDate)&&ageFromBirthDate(birthDate)===null} aria-describedby={!birthDate||ageFromBirthDate(birthDate)===null?"birthdate-notice":undefined}/>{!birthDate?<span id="birthdate-notice" className="block text-xs font-medium text-amber-800">Pendiente. Puedes guardar y completarla después.</span>:ageFromBirthDate(birthDate)===null&&<span id="birthdate-notice" className="block text-xs font-medium text-[#a43542]">Revisa la fecha de nacimiento.</span>}</Field><div className="flex items-end pb-2 text-sm text-[#646072]">{birthDate?(ageFromBirthDate(birthDate)===null?"Fecha no válida":`Edad calculada: ${ageFromBirthDate(birthDate)} años`):"La edad se calcula sola"}</div></div><div className="mt-3 space-y-3"><Suspense fallback={null}><IdentityExtras profile={profile} onChange={changeProfile}/></Suspense></div></section>
</div><div className="space-y-4">
<section className="rounded-xl border border-[#e9e0d8] bg-white/80 p-4 shadow-[0_1px_0_rgba(89,71,117,.04)]"><h3 className="mb-3 border-b border-[#f5ede6] pb-2 text-xs font-semibold uppercase tracking-wide text-[#594775]">Contacto</h3><div className="grid gap-3 sm:grid-cols-2"><Field label="Teléfono celular"><CountryPhoneInput value={phone} onChange={value=>{setPhone(value);patientDraftRef.current={...patientDraftRef.current,phone:value}}} invalid={Boolean(phone)&&!validPhone(phone)} testId="patient-phone"/></Field><Field label="Correo electrónico"><Input type="email" inputMode="email" autoComplete="email" value={email} onChange={e=>{setEmail(e.target.value);patientDraftRef.current={...patientDraftRef.current,email:e.target.value}}} placeholder="paciente@ejemplo.cl" aria-invalid={Boolean(email)&&!validEmail(email)}/></Field></div><div className="mt-3"></div></section>
<section className="rounded-xl border border-[#e9e0d8] bg-white/80 p-4 shadow-[0_1px_0_rgba(89,71,117,.04)]"><h3 className="mb-3 border-b border-[#f5ede6] pb-2 text-xs font-semibold uppercase tracking-wide text-[#594775]">Dirección</h3><div className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Calle y número"><Input value={address.street} onChange={e=>changeAddress({street:e.target.value})} placeholder="Av. Providencia 1234" maxLength={160} autoComplete="street-address" data-testid="patient-street"/></Field></div><div className="sm:col-span-2"><Field label="Block, departamento u oficina"><Input value={address.unit} onChange={e=>changeAddress({unit:e.target.value})} placeholder="Depto. 56, block B" maxLength={80} autoComplete="address-line2" data-testid="patient-unit"/></Field></div><Field label="Comuna"><PredictiveInput kind="comuna" value={address.commune} onChange={e=>{const v=e.target.value;changeAddress({commune:v});void import("@/lib/listas/comunas").then(m=>{const r=m.regionDeComuna(v);if(r&&r!==profileRef.current.region)changeProfile({region:r})})}} placeholder="Providencia" maxLength={80} autoComplete="address-level3" data-testid="patient-commune"/></Field><Field label="País"><PredictiveInput kind="pais" value={address.country} onChange={e=>changeAddress({country:e.target.value})} placeholder="Chile" maxLength={60} autoComplete="country-name" data-testid="patient-country"/></Field></div><div className="mt-3"><Suspense fallback={null}><AddressExtras profile={profile} onChange={changeProfile}/></Suspense></div></section>
</div>
<aside className="space-y-4"><section className="rounded-xl border border-[#e9e0d8] bg-white/80 p-4 shadow-[0_1px_0_rgba(89,71,117,.04)]"><h3 className="mb-3 border-b border-[#f5ede6] pb-2 text-xs font-semibold uppercase tracking-wide text-[#594775]">Atención</h3><Suspense fallback={null}><CarePanel profile={profile} onChange={changeProfile}/></Suspense><div className="mt-3"><Field label="Motivo de consulta"><Input value={reason} onChange={e=>{const value=e.target.value;setReason(value);patientDraftRef.current={...patientDraftRef.current,reason:value}}} placeholder="Evaluación implantológica"/></Field></div><p className="mt-3 text-xs leading-5 text-[#646072]">Solo el nombre y un apellido son obligatorios. Alergias y antecedentes se completan después, en la ficha o con la anamnesis.</p></section>{patientAttemptedSave&&!patientValidation.valid&&<div role="alert" className="rounded-lg border border-[#e4a0a7] bg-[#fff5f5] p-3 text-sm text-[#922f3a]"><p className="font-semibold">Revisa la ficha antes de guardar:</p><div className="mt-2 flex flex-wrap gap-2">{patientValidation.missingFields.map(field=><button type="button" key={field} className="rounded-full border border-[#d88d96] bg-white px-3 py-1.5 text-left font-semibold underline decoration-dotted underline-offset-2" onClick={()=>nameRef.current?.focus()}>Falta {field.toLowerCase()} · completar</button>)}{patientValidation.invalidFields.map(field=><button type="button" key={field} className="rounded-full border border-[#d88d96] bg-white px-3 py-1.5 text-left font-semibold underline decoration-dotted underline-offset-2" onClick={()=>field==="RUN / RUT"?rutRef.current?.focus():birthDateRef.current?.focus()}>Revisar {field.toLowerCase()}</button>)}</div></div>}{patientValidation.valid&&pendingPatientData(name,birthDate).length>0&&<p role="status" data-testid="patient-pending-data" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Queda pendiente: {pendingPatientData(name,birthDate).join(", ")}. Puedes guardar igual y completarlo en «Editar datos».</p>}{patientError&&patientValidation.valid&&<p role="alert" className="text-sm font-medium text-[#a43542]">{patientError}</p>}</aside></div>}{modal==="editPatient"&&<><Field label="Nombre del paciente *"><Input value={name} onChange={e=>setName(e.target.value)} placeholder="Nombre y apellido" maxLength={180} aria-invalid={!validExistingPatientName(name,patient?.name||"")}/><span className="block text-xs text-[#6e6b7b]">En fichas existentes, conserva el nombre registrado o cámbialo con datos confirmados.</span></Field><Field label="Fecha de nacimiento"><Input type="date" value={birthDate} max={`${chileToday().year}-${String(chileToday().month).padStart(2,"0")}-${String(chileToday().day).padStart(2,"0")}`} onChange={e=>setBirthDate(e.target.value)} data-testid="patient-birth-edit"/>{!birthDate&&<span className="block text-xs font-medium text-amber-800">Pendiente de completar.</span>}</Field><PatientDocumentField value={rut} docType={docType} country={profile.documentCountry} onCountryChange={documentCountry=>changeProfile({documentCountry})} testId="patient-document-edit" onChange={(value,type)=>{setRut(value);setDocType(type)}}/><Field label="Teléfono celular"><CountryPhoneInput value={phone} onChange={setPhone} invalid={Boolean(phone)&&!validPhone(phone)} testId="patient-phone-edit"/></Field><Field label="Correo electrónico"><Input type="email" inputMode="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="paciente@ejemplo.cl" aria-invalid={Boolean(email)&&!validEmail(email)}/></Field><Field label="Calle y número"><Input value={address.street} onChange={e=>changeAddress({street:e.target.value})} placeholder="Av. Providencia 1234" maxLength={160} autoComplete="street-address" data-testid="patient-street"/></Field><Field label="Block, departamento u oficina"><Input value={address.unit} onChange={e=>changeAddress({unit:e.target.value})} placeholder="Depto. 56, block B" maxLength={80} autoComplete="address-line2" data-testid="patient-unit"/></Field><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Comuna"><PredictiveInput kind="comuna" value={address.commune} onChange={e=>{const v=e.target.value;changeAddress({commune:v});void import("@/lib/listas/comunas").then(m=>{const r=m.regionDeComuna(v);if(r&&r!==profileRef.current.region)changeProfile({region:r})})}} placeholder="Providencia" maxLength={80} autoComplete="address-level3" data-testid="patient-commune"/></Field><Field label="País"><PredictiveInput kind="pais" value={address.country} onChange={e=>changeAddress({country:e.target.value})} placeholder="Chile" maxLength={60} autoComplete="country-name" data-testid="patient-country"/></Field></div>{writesClinical(spaceRole)&&<><Field label="Alergias"><Input value={allergies} onChange={e=>setAllergies(e.target.value)} placeholder="Sin registrar"/></Field><Field label="Antecedentes"><Textarea value={history} onChange={e=>setHistory(e.target.value)} placeholder="Sin registrar" rows={3}/></Field></>}<div className="space-y-3 rounded-xl border border-[#e9e0d8] p-4" data-testid="patient-edit-profile"><h3 className="border-b border-[#f5ede6] pb-2 text-xs font-semibold uppercase tracking-wide text-[#594775]">Datos adicionales</h3><Suspense fallback={null}><IdentityExtras profile={profile} onChange={changeProfile}/></Suspense><Suspense fallback={null}><AddressExtras profile={profile} onChange={changeProfile}/></Suspense><Suspense fallback={null}><CarePanel profile={profile} onChange={changeProfile}/></Suspense></div></>}{(modal==="budget"||modal==="editBudget")&&<><p className="text-sm text-[#6e6b7b]">Paciente: <strong className="text-[#37353e]">{patient?.name}</strong></p>{alternativeParentBudgetId&&<p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Esta opción se guarda como alternativa. No aceptará pagos hasta que la establezcas como plan principal.</p>}<Field label="Nombre del plan"><Input ref={budgetTitleRef} maxLength={180} aria-invalid={Boolean(formError)&&!budgetTitle.trim()} value={budgetTitle} onChange={e=>setBudgetTitle(e.target.value)} placeholder="Plan de tratamiento"/></Field>{modal==="budget"&&readPendingBudgetCreation(budgetCreationScope,selectedId)&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Hay una solicitud de guardado anterior por verificar. Comprueba el folio antes de crear otro.</p><Button type="button" variant="outline" disabled={saving} onClick={()=>void recoverPendingBudget()}>Revisar guardado pendiente</Button></div>}<Suspense fallback={null}><BudgetItemsEditor items={budgetItems} onChange={setBudgetItems} invalidIndex={budgetProblemIndex}/></Suspense></>}{modal==="editAppointment"&&<><p className="text-sm text-[#6e6b7b]">Paciente: <strong className="text-[#37353e]">{patient?.name}</strong></p><Field label="Fecha"><Input type="date" min={chileTodayIso()} value={apptDate} onChange={e=>setApptDate(e.target.value)}/></Field><TramoFields from={apptTime} to={apptEnd.end} min={apptDate===chileTodayIso()?chileTimeToday():"00:00"} onChange={(time,end)=>{setApptTime(time);setApptEnd({...apptEnd,end})}}/><Field label="Motivo"><Input value={apptReason} onChange={e=>setApptReason(e.target.value)} maxLength={500}/></Field>{editingAppointmentId!==null&&priorityEditor(-editingAppointmentId,apptDate)}</>}{modal==="appointment"&&<><p className="text-sm text-[#6e6b7b]">Paciente: <strong className="text-[#37353e]">{patient?.name}</strong></p><Field label="Fecha"><Input ref={apptDateRef} type="date" min={chileTodayIso()} value={apptDate} onChange={e=>setApptDate(e.target.value)}/></Field><Field label="Hora"><Input ref={apptTimeRef} type="time" min={apptDate===chileTodayIso()?chileTimeToday():"00:00"} value={apptTime} onChange={e=>setApptTime(e.target.value)}/></Field><Field label="Motivo"><Input value={apptReason} onChange={e=>setApptReason(e.target.value)} placeholder="Control implantológico"/></Field><PriorityField value={apptPriority} day={apptDate} onChange={setApptPriority}/></>}</div>{formError&&<p role="alert" className="px-1 text-sm font-medium text-[#a43542]">{formError}</p>}<DialogFooter>{(modal==="budget"||modal==="editBudget")&&budgetOrigin?.parentId===null&&<Button type="button" variant="outline" data-live-minimize="budget" disabled={saving} onClick={()=>{
      if(savingRef.current||budgetOriginRef.current!==budgetOrigin||budgetOrigin.scope!==budgetScopeRef.current||budgetOrigin.patientId!==selectedIdRef.current)return;
      invalidateBudgetReview();setBudgetHidden(false);setModal(null);
    }}>Minimizar</Button>}<Button variant="outline" onClick={resetModal}>Cancelar</Button><Button className="bg-[#594775] hover:bg-[#4b3b62]" onClick={()=>save()} disabled={saving}>{saving?"Guardando…":modal==="patient"&&selectedPatientIntakeId?"Crear ficha con preingreso":"Guardar"}</Button></DialogFooter></DialogContent></Dialog>
    <Suspense fallback={null}><BudgetPaymentDialog open={paymentBudgetId!==null} budget={paymentTargetBudget} paid={paymentTargetPaid} payments={patientPayments.filter(payment=>payment.budgetId===paymentBudgetId)} preselect={paymentPreselect} onOpenChange={open=>{if(!open)setPaymentBudgetId(null)}} onSave={saveManualPayment}/></Suspense>
    <Suspense fallback={null}><QuickBudgetDialog open={quickBudgetOpen} onOpenChange={setQuickBudgetOpen} onCreate={createQuickBudget} originMismatch={!!quickBudgetOrigin.current&&(quickBudgetOrigin.current.scope!==budgetCreationScope||quickBudgetOrigin.current.patientId!==selectedId)}/></Suspense>
    <Suspense fallback={null}><BudgetPrintDialog open={printingBudgetId!==null} onOpenChange={open=>{if(!open)setPrintingBudgetId(null)}} budget={printingBudget} patientName={patient?.name??""} professionalName={viewerName} clinicName={clinicName}/></Suspense>
  </div>;
}

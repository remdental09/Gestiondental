import { isFdiTooth } from "@/lib/tooth-numbering";
import { sameClinicalValue } from "@/lib/clinical-value";
import { cleanStoredNoteBody } from "@/lib/rich-text";
import { readIntakeExtra } from "@/lib/intake-extra";
import { validMinutes } from "@/lib/tramo";
import { agendaBlockWriteGuard, AGENDA_BLOCK_RACE_ERROR, isAppointmentMinutes } from "@/lib/agenda-box";
import { emailFromInput } from "@/lib/spoken-email";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { and, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { ALL_TOOTH_STATUSES, applyStatusToChart, EXFOLIATED_PERMANENT_ERROR, isLesionStatus, isNotInMouth, NO_SURFACES_ERROR, pruneChartExtras, removeLesionFromChart, statusAllowedForTooth, lesionBlocker, lesionBlockedError } from "@/lib/tooth-status";
import { isCariesDepth } from "@/lib/caries";
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf, type ChatGPTUser } from "@/app/chatgpt-auth";
import { authorOf, authorsOf, budgetAuthorOf, budgetAuthors, budgetAuthorsOf, evolutionAuthors, type TeamDb } from "@/app/clinic-team-db";
import { authorStatement, currentAuthor } from "@/app/evolution-author";
import { annulView, displayDate } from "@/app/evolution-view";
import { canChangeBudget, canChangeEvolution, canManageTeam, evolutionAuthor, isSupportRole } from "@/lib/clinic-team";
import { clinicalActionDenied, filterClinicalLoad } from "@/lib/role-policy";
import { CLINICAL_AUDIT, recordEvent } from "@/app/account-events";
import { loadProfile } from "@/app/clinician-profile-db";
import { touchAppUser } from "@/app/app-users-db";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { loadAddresses, saveAddress } from "@/app/patient-address-db";
import { emptyAddress } from "@/lib/patient-address";
import { declarationHighlights, declarationToAnamnesis, readHealthDeclaration } from "@/lib/health-declaration";
import { saveAnamnesis } from "@/app/anamnesis-db";
import { loadProfiles, saveDocumentKind, saveProfile } from "@/app/patient-profile-db";
import { chileDay } from "@/lib/chile-day";
import { emptyProfile, normalizeProfile, profilePhonesValid } from "@/lib/patient-profile";
import { displayName } from "@/lib/clinician-profile";
import { ClinicalImportError, runDriveRecordImport } from "@/app/clinical-import";
import { repairImportedNotes } from "@/app/imported-notes-repair";
import { syncInstalledImplants } from "@/app/sync-odontogram";
import { cementedCrownFromEvolution } from "@/app/crown-evidence";
import { hasMinimumPatientName, minimumNameRequiredMessage } from "@/app/patient-identity";
import { getDb } from "@/db";
import { appointments, budgets, budgetCreationRequests, calendarEvents, clinicalImages, evolutionDiagnoses, evolutions, patientIntakeLinks, patients, payments, paymentScheduleAllocations, paymentScheduleInstallments, paymentSchedules, periodontalExams, toothStatuses } from "@/db/schema";
import { budgetPdfDigest } from "@/lib/budget-document-proof";
import { settlePerformed, type Settled } from "@/lib/tooth-performed";
import { isToothBlank, removableEvents, toothNotes } from "@/lib/tooth-clear";
import { hasBudgetClinicalHistory, preservesBudgetClinicalHistory, budgetVersionData, sameBudgetContents, budgetTotals, decodeBudgetData, encodeBudgetData, ITEM_STATUSES, normalizeBudgetItems, preservesPaidBudgetRows, validIsoDate, withBudgetItemIds, withItemStatus, type ItemStatus } from "@/lib/budget-plans";
import { BudgetTrashConflict, budgetGroup, hasPayments, listBudgetTrash, purgeBudgetTrash, restoreBudgets, trashBudgets, trashGroup, type TrashDb } from "@/app/budget-trash";
import { trashDaysLeft } from "@/lib/budget-trash";
import { sanitizeDiagnosisTags } from "@/lib/evolution-diagnoses";
import { icd10For } from "@/lib/icd10";
import { EVOLUTION_PIECES_DDL, sanitizeChips, type PieceChip } from "@/lib/evolution-lines";
import { BUDGET_PAYMENT_INSERT_SQL, BUDGET_PAYMENT_ALLOCATION_SQL, BUDGET_SCHEDULE_ALLOCATION_SQL, BUDGET_SCHEDULE_GUARD_SQL } from "@/lib/budget-payment-atomic";
import { PAYMENT_ALLOCATIONS_DDL, PAYMENT_ALLOCATIONS_INDEX, sanitizeAllocations, type Allocation } from "@/lib/payment-allocation";
import { buildPaymentInstallments, distributePaymentAcrossPlan, PAYMENT_SCHEDULE_FREQUENCIES, type PaymentSchedule, type PaymentScheduleAllocation, type PaymentScheduleFrequency, type PaymentScheduleInstallment } from "@/lib/payment-schedule";
import type { OdontogramData, OdontogramSurface, SurfaceFinding } from "@/app/clinical-data";
import { appendToothHistory, mergeRecentSurfaceEvent, toothHistorySnapshot } from "@/app/odontogram-history";
import { revertEvolution } from "@/lib/odontogram-timeline";
import { addLink, revertLinks, LINK_KINDS, type LinkKind, hasLinks } from "@/app/evolution-links-db";
import { crownShadeAfterDictation } from "@/lib/dictation/tooth-mode";
import { CALENDAR_SYNC_STATE_SQL, agendaCoverage, agendaSyncedAt, type CalendarSyncState } from "@/lib/calendar-freshness";

export const runtime = "edge";
export const dynamic = "force-dynamic";

import { asDocumentType, documentInvalidMessage, isForeignType, isValidDocument, storedDocument, storedDocumentKind } from "@/lib/patient-document";

const now = () => new Date().toISOString();
const cleanRut = (value: string) => value.toUpperCase().replace(/[^0-9K]/g, "");
const validRut = (value: string) => {
  const v = cleanRut(value), body = v.slice(0, -1), digit = v.slice(-1);
  if (!/^\d{1,9}$/.test(body) || !/^[0-9K]$/.test(digit)) return false;
  let sum = 0, m = 2;
  for (let i = body.length - 1; i >= 0; i--) { sum += Number(body[i]) * m; m = m === 7 ? 2 : m + 1; }
  const d = 11 - sum % 11;
  return (d === 11 ? "0" : d === 10 ? "K" : String(d)) === digit;
};
const dateInChile = (value = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
const diagnosisView = (d: typeof evolutionDiagnoses.$inferSelect) => ({ id: d.id, evolutionId: d.evolutionId, code: d.code, title: d.title, tooth: d.tooth, findings: d.findings, evidence: d.evidence, origin: d.origin, suggestedFrom: d.suggestedFrom, icd10: icd10For(d.code) });
const ANNULLED_REQUEST = "La evolución anterior de este gesto fue anulada. Pulsa Guardar otra vez para registrarlo de nuevo.";
type ChartHistoryMetadata = { source: "manual" | "evolution"; sourceEvolutionId?: number; sourceActionId?: string; clinicalDate?: string; title: string; detail?: string };
const error = (message: string, status = 400) => Response.json({ error: message }, { status });
const string = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
/** País del pasaporte o documento extranjero: el que llega aparte o el de los datos adicionales; undefined = no cambia. */
const documentCountryOf = (input: Record<string, unknown>): string | undefined => {
  if (typeof input.documentCountry === "string") return string(input.documentCountry, 60);
  const profile = input.profile as Record<string, unknown> | undefined;
  return profile && typeof profile.documentCountry === "string" ? string(profile.documentCountry, 60) : undefined;
};
const normalizePatientName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Fecha de atención opcional (registro retroactivo): válida, no futura y no anterior a 5 años.
const attentionDateOk = (value: string) => !value || (validDate(value) && value <= dateInChile() && Number(value.slice(0, 4)) >= Number(dateInChile().slice(0, 4)) - 5);
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validPhone = (value: string) => !value || (/^[+\d()\s.-]{7,24}$/.test(value) && value.replace(/\D/g, "").length >= 8);
const validEmail = (value: string) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const teamDb = () => (env as unknown as { DB?: TeamDb }).DB;
const trashDb = () => (env as unknown as { DB?: TrashDb }).DB;

// currentAuthor/authorStatement: ver app/evolution-author.ts (compartido con app/api/implantes/route.ts).

/** Igual que `authorStatement`, para el presupuesto recién creado: su autor es quien firma el PDF. */
async function budgetAuthorStatement(db: ReturnType<typeof getDb>, spaceId: string) {
  return { statement: db.insert(budgetAuthors).values({ ownerId: spaceId, budgetId: sql`last_insert_rowid()`, ...await currentAuthor() }) };
}

/** Solo quien escribió una evolución la edita, anula o elimina. Las antiguas, sin autor registrado, son del titular del espacio. */
async function mayChangeEvolution(spaceId: string, evolutionId: number): Promise<boolean> {
  const viewer = await getChatGPTUser();
  if (!viewer) return false;
  const db = teamDb();
  const author = db ? await authorOf(db, spaceId, evolutionId) : null;
  return canChangeEvolution(author, spaceId, personalIdOf(viewer));
}
const NOT_AUTHOR = "Solo quien escribió esta evolución puede corregirla, anularla o eliminarla.";

/** Quién armó el presupuesto y si quien mira puede modificarlo (autor, o dueño/administrador de la clínica). */
async function budgetAccess(spaceId: string, budgetId: number, authors?: Map<number, { author_id: string }>) {
  const viewer = await getChatGPTUser();
  if (!viewer) return { editable: false, mine: false };
  const personalId = personalIdOf(viewer);
  const role = spaceRoleOf(viewer);
  const db = teamDb();
  // El dueño o un administrador modifican siempre: no dependen de leer el autor.
  if (canManageTeam(role) && !authors && personalId === spaceId) return { editable: true, mine: true };
  const recorded = authors ? authors.get(budgetId)?.author_id ?? null : db ? await budgetAuthorOf(db, spaceId, budgetId) : null;
  return { editable: canChangeBudget(recorded, spaceId, personalId, role), mine: evolutionAuthor(recorded, spaceId) === personalId };
}
const NOT_BUDGET_OWNER = "Este presupuesto lo armó otro profesional: solo él o el dueño de la clínica pueden modificarlo.";

/** Vista de un presupuesto recién cambiado, con su autor, para que la ficha no pierda «Presupuesto de…». */
async function budgetViewWithAuthor(b: typeof budgets.$inferSelect, spaceId: string, authors?: Map<number, { author_id: string; author_name: string }>) {
  const db = teamDb();
  const rows = authors ?? (db ? await budgetAuthorsOf(db, spaceId).catch(() => null) : new Map());
  const clinicalDb=getDb();
  const scheduleData=await Promise.all([
    clinicalDb.select().from(paymentSchedules).where(and(eq(paymentSchedules.ownerId,spaceId),eq(paymentSchedules.patientId,b.patientId),eq(paymentSchedules.budgetId,b.id))).orderBy(desc(paymentSchedules.createdAt)),
    clinicalDb.select().from(paymentScheduleInstallments).where(and(eq(paymentScheduleInstallments.ownerId,spaceId),eq(paymentScheduleInstallments.patientId,b.patientId),eq(paymentScheduleInstallments.budgetId,b.id))).orderBy(paymentScheduleInstallments.number),
  ]).then(([schedules,installments])=>({paymentSchedules:schedules.map(row=>({
    id:row.id,patientId:row.patientId,budgetId:row.budgetId,totalAmount:row.totalAmount,installmentCount:row.installmentCount,frequency:row.frequency as PaymentScheduleFrequency,firstDueOn:row.firstDueOn,status:row.status==="replaced"?"replaced" as const:"active" as const,createdAt:row.createdAt,installments:installments.filter(item=>item.scheduleId===row.id).map(item=>({id:item.id,scheduleId:item.scheduleId,number:item.number,amount:item.amount,dueOn:item.dueOn}))
  }))})).catch(()=>({}));
  // Si no se pudo leer el autor, la ficha no ofrece editar (el servidor igual lo valida al guardar).
  if (!rows) return { ...budgetView(b), ...scheduleData, authorName: "", mine: false, editable: false };
  const access = await budgetAccess(spaceId, b.id, rows).catch(() => ({ editable: false, mine: false }));
  return { ...budgetView(b), ...scheduleData, authorName: rows.get(b.id)?.author_name || "", ...access };
}
// This snapshot is supplied by a private runtime secret, never committed to Git.
function calendarSnapshot(email: string, persisted: typeof calendarEvents.$inferSelect[]) {
  if (email.toLowerCase() !== "lpaulr@gmail.com") return { events: [], capturedAt: null };
  const raw = (env as unknown as Record<string, unknown>).CALENDAR_WEEK_SNAPSHOT_JSON;
  if (typeof raw !== "string") return { events: [], capturedAt: null };
  try {
    const snapshot = JSON.parse(raw) as { calendarId?: string; capturedAt?: string; events?: Array<{ eventId?: string; title?: string; startAt?: string; endAt?: string; status?: string; htmlLink?: string }> };
    if (snapshot.calendarId !== "lpaulr@gmail.com" || !Array.isArray(snapshot.events)) return { events: [], capturedAt: null };
    const stored = new Set(persisted.filter(e => e.calendarId === snapshot.calendarId).map(e => e.googleEventId));
    const events = snapshot.events.flatMap((item, index) => {
      if (!item.eventId || stored.has(item.eventId) || !item.title || item.status !== "confirmed" || !item.startAt || !item.endAt || !Number.isFinite(Date.parse(item.startAt)) || !Number.isFinite(Date.parse(item.endAt))) return [];
      return [{ id: -index - 1, title: item.title, startAt: new Date(item.startAt).toISOString(), endAt: new Date(item.endAt).toISOString(), sourceTimeZone: "America/Santiago", htmlLink: item.htmlLink || null, status: "confirmed", allDay: false, patientId: null }];
    });
    return { events, capturedAt: typeof snapshot.capturedAt === "string" ? snapshot.capturedAt : null };
  } catch { return { events: [], capturedAt: null }; }
}

const allowedTeeth = new Set(Array.from({length: 89}, (_, tooth) => tooth).filter(isFdiTooth));
const surfaceKeys = new Set(["V","P","M","D","O"]);
const validPerioTeeth = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const perioSites = new Set(["MV","V","DV","ML","L","DL"]), gingivalSites = new Set(["V","L","D","M"]);
  for (const [key,raw] of Object.entries(value)) {
    const tooth = Number(key);
    if (!Number.isSafeInteger(tooth) || tooth < 11 || tooth > 48 || !allowedTeeth.has(tooth) || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const entry = raw as Record<string,unknown>;
    if (entry.sites !== undefined) {
      if (!entry.sites || typeof entry.sites !== "object" || Array.isArray(entry.sites)) return false;
      for (const [site,reading] of Object.entries(entry.sites)) {
        if (!perioSites.has(site) || !reading || typeof reading !== "object" || Array.isArray(reading)) return false;
        const r = reading as Record<string,unknown>;
        if (!(r.depth === null || (Number.isInteger(r.depth) && Number(r.depth) >= 0 && Number(r.depth) <= 20)) || !(r.margin === null || (Number.isInteger(r.margin) && Number(r.margin) >= -10 && Number(r.margin) <= 20)) || typeof r.bleeding !== "boolean" || typeof r.suppuration !== "boolean") return false;
      }
    }
    if (entry.gingivalIndex !== undefined) {
      if (!entry.gingivalIndex || typeof entry.gingivalIndex !== "object" || Array.isArray(entry.gingivalIndex)) return false;
      for (const [site,score] of Object.entries(entry.gingivalIndex)) if (!gingivalSites.has(site) || !Number.isInteger(score) || Number(score) < 0 || Number(score) > 3) return false;
    }
    if (entry.mobility !== undefined && !["","0","I","II","III"].includes(String(entry.mobility))) return false;
    if (entry.furcation !== undefined && !["","I","II","III"].includes(String(entry.furcation))) return false;
  }
  return true;
};
const normalizeOdontogram = (raw: unknown): OdontogramData => {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const teeth = source.teeth && typeof source.teeth === "object" && !Array.isArray(source.teeth) ? { ...(source.teeth as Record<number,string>) } : {};
  const surfaces = source.surfaces && typeof source.surfaces === "object" && !Array.isArray(source.surfaces) ? { ...(source.surfaces as OdontogramData["surfaces"]) } : {};
  const missingReason = source.missingReason && typeof source.missingReason === "object" && !Array.isArray(source.missingReason) ? { ...(source.missingReason as OdontogramData["missingReason"]) } : {};
  for (const [key,value] of Object.entries(source)) if (/^\d{2}$/.test(key) && typeof value === "string") teeth[Number(key)] = value;
  const crowns = source.crowns && typeof source.crowns === "object" && !Array.isArray(source.crowns) ? { ...(source.crowns as NonNullable<OdontogramData["crowns"]>) } : {};
  const history = Array.isArray(source.history) ? source.history as NonNullable<OdontogramData["history"]> : [];
  for (const value of Object.values(crowns)) {
    if (!value || typeof value !== "object") continue;
    if (value.foundation !== "implant" && value.foundation !== "tooth") delete value.foundation;
  }
  const extras: NonNullable<OdontogramData["extras"]> = {};
  if (source.extras && typeof source.extras === "object" && !Array.isArray(source.extras)) {
    for (const [key, value] of Object.entries(source.extras)) {
      if (!/^\d{2}$/.test(key) || !Array.isArray(value)) continue;
      const list = value.filter((item): item is string => typeof item === "string" && isLesionStatus(item));
      if (list.length) extras[Number(key)] = [...new Set(list)];
    }
  }
  const chart = { teeth, surfaces, missingReason, crowns, extras, history };
  pruneChartExtras(chart);
  return chart;
};
const normalizePerio = (raw: unknown) => {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string,unknown> : {};
  return source.teeth && typeof source.teeth === "object" && !Array.isArray(source.teeth)
    ? { teeth:source.teeth, epb:source.epb, classification:source.classification }
    : { teeth:source };
};

const PAYMENT_METHODS = new Set(["efectivo", "debito", "credito", "transferencia", "mercadopago", "transbank", "otro"]);

function paymentView(p: typeof payments.$inferSelect) {
  return { id: p.id, patientId: p.patientId, budgetId: p.budgetId, amount: p.amount, method: p.method, concept: p.concept, paidOn: p.paidOn, date: displayDate(p.paidOn), hasReceipt: /^voucher-[a-f0-9]{64}$/.test(p.requestId ?? "") };
}

function paymentScheduleAllocationView(row: typeof paymentScheduleAllocations.$inferSelect): PaymentScheduleAllocation {
  return { id: row.id, scheduleId: row.scheduleId, installmentId: row.installmentId, paymentId: row.paymentId, amount: row.amount };
}

function budgetView(b: typeof budgets.$inferSelect) {
  const data = decodeBudgetData(b.items);
  return {
    id: b.id,
    patientId: b.patientId,
    // Día de Chile: un presupuesto creado de noche ya es «mañana» en UTC.
    date: displayDate(chileDay(b.createdAt)),
    createdOn: chileDay(b.createdAt),
    title: b.title,
    status: b.status,
    items: data.items,
    isAlternative: data.isAlternative,
    parentBudgetId: data.parentBudgetId,
  };
}

/** Al borrar o anular una evolución, sus cambios en el odontograma se deshacen y las piezas se recalculan con lo que queda. */
async function revertChartOf(db: ReturnType<typeof getDb>, ownerId: string, patientId: number, evolutionId: number): Promise<number[]> {
  const [row] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
  if (!row) return [];
  const current = normalizeOdontogram(JSON.parse(row.data));
  const { chart, teeth } = revertEvolution(current, evolutionId);
  if ((chart.history?.length ?? 0) === (current.history?.length ?? 0)) return [];
  await db.update(toothStatuses).set({ data: JSON.stringify(chart), updatedAt: now() }).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
  return teeth;
}

/** Lo que la evolución generó en otras especialidades (endograma, examen periodontal) se deshace con ella. */
function revertLinkedRecords(db: ReturnType<typeof getDb>, ownerId: string, patientId: number, evolutionId: number) {
  return revertLinks(ownerId, patientId, evolutionId, async examId => {
    await db.delete(periodontalExams).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.ownerId, ownerId), eq(periodontalExams.patientId, patientId)));
  });
}

/** Copia íntegra de una evolución antes de quitarla de la ficha («error del sistema»). Devuelve false si no se pudo archivar. */
export const EVOLUTION_REMOVALS_DDL = "CREATE TABLE IF NOT EXISTS evolution_removals (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, evolution_id INTEGER NOT NULL, clinical_date TEXT, recorded_at TEXT, title TEXT NOT NULL, body TEXT NOT NULL, status TEXT, request_id TEXT, diagnoses TEXT NOT NULL DEFAULT '[]', reason TEXT NOT NULL, removed_by TEXT NOT NULL, removed_at TEXT NOT NULL)";
export const EVOLUTION_REMOVALS_COPY = "INSERT INTO evolution_removals (owner_id, patient_id, evolution_id, clinical_date, recorded_at, title, body, status, request_id, diagnoses, reason, removed_by, removed_at) " +
  "SELECT e.owner_id, e.patient_id, e.id, e.clinical_date, e.recorded_at, e.title, e.body, e.status, e.request_id, " +
  "COALESCE((SELECT json_group_array(json_object('code', d.code, 'title', d.title, 'tooth', d.tooth, 'findings', d.findings, 'evidence', d.evidence, 'origin', d.origin, 'createdAt', d.created_at)) FROM evolution_diagnoses d WHERE d.evolution_id = e.id AND d.owner_id = e.owner_id), '[]'), " +
  "'error del sistema', ?, ? FROM evolutions e WHERE e.id = ? AND e.owner_id = ? AND e.patient_id = ?";
async function archiveEvolution(ownerId: string, patientId: number, evolutionId: number, removedBy: string, at: string): Promise<boolean> {
  const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<{ meta?: { changes?: number } }> }; run(): Promise<unknown> } } }).DB;
  if (!raw) return false;
  try {
    await raw.prepare(EVOLUTION_REMOVALS_DDL).run();
    const result = await raw.prepare(EVOLUTION_REMOVALS_COPY).bind(removedBy, at, evolutionId, ownerId, patientId).run();
    return (result?.meta?.changes ?? 1) > 0;
  } catch { return false; }
}

/** Quién entró y con qué permisos: lo usan la carga completa y la inicial del teléfono, para que el espacio y el rol sean los mismos. */
async function viewerView(viewer: ChatGPTUser, profile: Awaited<ReturnType<typeof loadProfile>>, profileFailed: boolean) {
  const ownerId = viewer.userId, personalId = personalIdOf(viewer), spaceRole = spaceRoleOf(viewer);
  return { budgetCreationScope:await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([ownerId,personalId]))), name: profile ? displayName(profile) : viewer.displayName || "", email: viewer.email || "", registered: Boolean(profile) || profileFailed || isSupportRole(spaceRole), personalName: viewer.fullName || viewer.displayName || "", specialty: profile?.specialty || "", clinicName: (personalId === ownerId ? profile?.clinicName : (await loadProfile(ownerId).catch(() => null))?.clinicName) || "", developer: isDeveloperEmail(viewer.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS), spaceRole, inClinic: personalId !== ownerId, manageTeam: canManageTeam(spaceRole) };
}

const appointmentView = (a: typeof appointments.$inferSelect) => ({ id: a.id, patientId: a.patientId, day: a.day.split("-").reverse().join("-"), time: a.time, reason: a.reason });
type AllocationRow = { payment_id: number; item_index: number; item_label: string; amount: number };
type PieceRow = { evolution_id: number; pieces: string };
type RecordRows = {
  ps: (typeof patients.$inferSelect)[]; ns: (typeof evolutions.$inferSelect)[]; bs: (typeof budgets.$inferSelect)[];
  pe: (typeof periodontalExams.$inferSelect)[]; ts: (typeof toothStatuses.$inferSelect)[]; pays: (typeof payments.$inferSelect)[];
  dxs: (typeof evolutionDiagnoses.$inferSelect)[]; scheduleRows: (typeof paymentSchedules.$inferSelect)[];
  scheduleInstallmentRows: (typeof paymentScheduleInstallments.$inferSelect)[]; scheduleAllocationRows: (typeof paymentScheduleAllocations.$inferSelect)[];
  authors: Awaited<ReturnType<typeof authorsOf>>; budgetAuthorMap: Awaited<ReturnType<typeof budgetAuthorsOf>>; allocations: AllocationRow[]; pieces: PieceRow[];
};
/** Lo clínico tal como lo ve la ficha. La carga completa y la de un paciente pasan por aquí: no pueden diferir. */
function recordViews({ ps, ns, bs, pe, ts, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows, authors, budgetAuthorMap, allocations, pieces }: RecordRows, ownerId: string, personalId: string, spaceRole: ReturnType<typeof spaceRoleOf>) {
  const authorView = (id: number) => {
    const row = authors.get(id);
    const authorId = evolutionAuthor(row?.author_id, ownerId);
    return { authorName: row?.author_name || "", authorEmail: row?.author_email || "", mine: authorId === personalId };
  };
  const installmentsBySchedule = new Map<string, typeof scheduleInstallmentRows>();
  for (const installment of scheduleInstallmentRows) installmentsBySchedule.set(installment.scheduleId, [...(installmentsBySchedule.get(installment.scheduleId) ?? []), installment]);
  const schedulesByBudget = new Map<number, PaymentSchedule[]>();
  for (const row of scheduleRows) {
    const schedule: PaymentSchedule = {
      id: row.id, patientId: row.patientId, budgetId: row.budgetId, totalAmount: row.totalAmount,
      installmentCount: row.installmentCount, frequency: row.frequency as PaymentScheduleFrequency,
      firstDueOn: row.firstDueOn, status: row.status === "replaced" ? "replaced" : "active",
      createdAt: row.createdAt,
      installments: (installmentsBySchedule.get(row.id) ?? []).map(item => ({ id: item.id, scheduleId: item.scheduleId, number: item.number, amount: item.amount, dueOn: item.dueOn })),
    };
    schedulesByBudget.set(row.budgetId, [...(schedulesByBudget.get(row.budgetId) ?? []), schedule]);
  }
  const scheduleAllocationsByPayment = new Map<number, PaymentScheduleAllocation[]>();
  for (const row of scheduleAllocationRows) scheduleAllocationsByPayment.set(row.paymentId, [...(scheduleAllocationsByPayment.get(row.paymentId) ?? []), paymentScheduleAllocationView(row)]);
  // Resumen por pieza de cada evolución (tabla aditiva; si no existe aún, la ficha carga igual).
  const piecesByNote = new Map<number, PieceChip[]>();
  for (const row of pieces) { try { piecesByNote.set(row.evolution_id, sanitizeChips(JSON.parse(row.pieces))); } catch { /* fila dañada: se omite */ } }
  const diagnosesByNote = new Map<number, ReturnType<typeof diagnosisView>[]>();
  for (const dx of dxs) diagnosesByNote.set(dx.evolutionId, [...(diagnosesByNote.get(dx.evolutionId) ?? []), diagnosisView(dx)]);
  const notesByPatient = new Map<number, typeof ns>();
  for (const note of ns) {
    const patientNotes = notesByPatient.get(note.patientId);
    if (patientNotes) patientNotes.push(note);
    else notesByPatient.set(note.patientId, [note]);
  }
  const examsByPatient = new Map<number, typeof pe>();
  for (const exam of pe) {
    const patientExams = examsByPatient.get(exam.patientId);
    if (patientExams) patientExams.push(exam);
    else examsByPatient.set(exam.patientId, [exam]);
  }
  const toothStatusByPatient = new Map(ts.map(status => [status.patientId, status]));
  const charts = Object.fromEntries(ps.map(p => {
    const saved = toothStatusByPatient.get(p.id);
    const chart = normalizeOdontogram(saved ? JSON.parse(saved.data) : {});
    for (const note of notesByPatient.get(p.id) ?? []) {
      if (note.status === "anulada") continue;
      const crown = cementedCrownFromEvolution(note.body);
      const status = chart.teeth[crown?.tooth ?? -1];
      if (crown?.material && !chart.crowns?.[crown.tooth] && ((crown.onImplant && status === "Implante") || (!crown.onImplant && status === "Corona"))) {
        chart.crowns![crown.tooth] = { material: crown.material, shade: crown.shade, source: "evolution", clinicalDate: note.clinicalDate, foundation: crown.onImplant ? "implant" : "tooth" };
      }
    }
    return [p.id, chart];
  }));
  return {
    notes: ns.map(n => ({ id: n.id, patientId: n.patientId, date: displayDate(n.clinicalDate), clinicalDate: n.clinicalDate, recordedAt: n.recordedAt, title: n.title, body: n.body, sourceDocumentId: n.sourceDocumentId, backupStatus: n.backupStatus, diagnoses: diagnosesByNote.get(n.id) ?? [], pieces: piecesByNote.get(n.id) ?? [], ...annulView(n), ...authorView(n.id) })),
    // Quién armó cada presupuesto (en una clínica, el colega que lo estableció); los antiguos, del titular.
    budgets: bs.map(b => {
      const row = budgetAuthorMap.get(b.id);
      const author = row?.author_id || ownerId;
      return { ...budgetView(b), paymentSchedules: schedulesByBudget.get(b.id) ?? [], authorName: row?.author_name || "", mine: author === personalId, editable: canChangeBudget(row?.author_id, ownerId, personalId, spaceRole) };
    }),
    payments: (() => {
      // Abonos aplicados a ítems (tabla aditiva); los abonos sin asignación son «libres».
      const byPayment = new Map<number, Allocation[]>();
      for (const row of allocations) byPayment.set(row.payment_id, [...(byPayment.get(row.payment_id) ?? []), { index: row.item_index, label: row.item_label, amount: row.amount }]);
      return pays.map(p => ({ ...paymentView(p), ...(byPayment.has(p.id) ? { allocations: byPayment.get(p.id) } : {}), ...(scheduleAllocationsByPayment.has(p.id) ? { scheduleAllocations: scheduleAllocationsByPayment.get(p.id) } : {}) }));
    })(),
    periodontalExams: Object.fromEntries(ps.map(p => [p.id, (examsByPatient.get(p.id) ?? []).map(x => ({ id: x.id, recordedAt: x.recordedAt, ...normalizePerio(JSON.parse(x.teeth)) }))])),
    toothStatuses: charts,
  };
}

/** Una sola ficha: sin agenda de Google, imágenes, preingresos ni tareas de mantenimiento, que siguen en la carga completa. */
async function patientLoad(viewer: ChatGPTUser, patientId: number) {
  const ownerId = viewer.userId, personalId = personalIdOf(viewer), spaceRole = spaceRoleOf(viewer), db = getDb();
  const mine = (table: { ownerId: SQLiteColumn; patientId: SQLiteColumn }) => and(eq(table.ownerId, ownerId), eq(table.patientId, patientId));
  const authorDb = teamDb();
  const rawDb = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results: T[] }> } } } }).DB;
  const linked = <T,>(sql: string) => rawDb ? rawDb.prepare(sql).bind(ownerId, ownerId, patientId).all<T>().then(r => r.results).catch(() => [] as T[]) : Promise.resolve([] as T[]);
  const [ps, ns, bs, as, pe, ts, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows, authors, budgetAuthorMap, allocations, pieces, budgetCreationScope] = await Promise.all([
    db.select().from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.id, patientId))).limit(1),
    db.select().from(evolutions).where(mine(evolutions)).orderBy(desc(evolutions.clinicalDate), desc(evolutions.recordedAt)),
    db.select().from(budgets).where(mine(budgets)).orderBy(desc(budgets.id)),
    db.select().from(appointments).where(mine(appointments)).orderBy(appointments.day),
    db.select().from(periodontalExams).where(mine(periodontalExams)).orderBy(desc(periodontalExams.id)),
    db.select().from(toothStatuses).where(mine(toothStatuses)),
    // Como en la carga completa: si falta una tabla añadida después, la ficha se lee igual.
    db.select().from(payments).where(mine(payments)).orderBy(desc(payments.paidOn), desc(payments.id)).catch(() => [] as (typeof payments.$inferSelect)[]),
    db.select().from(evolutionDiagnoses).where(mine(evolutionDiagnoses)).orderBy(evolutionDiagnoses.id).catch(() => [] as (typeof evolutionDiagnoses.$inferSelect)[]),
    db.select().from(paymentSchedules).where(mine(paymentSchedules)).orderBy(desc(paymentSchedules.createdAt)).catch(() => [] as (typeof paymentSchedules.$inferSelect)[]),
    db.select().from(paymentScheduleInstallments).where(mine(paymentScheduleInstallments)).orderBy(paymentScheduleInstallments.dueOn, paymentScheduleInstallments.number).catch(() => [] as (typeof paymentScheduleInstallments.$inferSelect)[]),
    db.select().from(paymentScheduleAllocations).where(mine(paymentScheduleAllocations)).orderBy(paymentScheduleAllocations.createdAt).catch(() => [] as (typeof paymentScheduleAllocations.$inferSelect)[]),
    authorDb ? authorsOf(authorDb, ownerId).catch(() => new Map()) : new Map(),
    authorDb ? budgetAuthorsOf(authorDb, ownerId).catch(() => new Map()) : new Map(),
    linked<AllocationRow>("SELECT payment_id, item_index, item_label, amount FROM payment_allocations WHERE owner_id = ? AND payment_id IN (SELECT id FROM payments WHERE owner_id = ? AND patient_id = ?) ORDER BY id"),
    linked<PieceRow>("SELECT evolution_id, pieces FROM evolution_pieces WHERE owner_id = ? AND evolution_id IN (SELECT id FROM evolutions WHERE owner_id = ? AND patient_id = ?)"),
    budgetPdfDigest(new TextEncoder().encode(JSON.stringify([ownerId, personalId]))),
  ]);
  if (!ps.length) return error("No se encontró la ficha en este espacio.", 404);
  const views = recordViews({ ps, ns, bs, pe, ts, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows, authors, budgetAuthorMap, allocations, pieces }, ownerId, personalId, spaceRole);
  return Response.json(filterClinicalLoad(spaceRole, {
    onlyPatient: patientId,
    viewer: { budgetCreationScope },
    patients: ps.map(p => ({ ...p, rut: p.rut || "" })),
    ...views,
    appointments: as.map(appointmentView),
    clinicalImages: [],
  }), { headers: { "Cache-Control": "no-store" } });
}

/** `?acceso=1` responde solo quién entró, sin leer fichas: el teléfono abre Manos libres sin esperar la carga completa.
 * `?paciente=ID` responde solo esa ficha, con la misma forma: comprobar un guardado no necesita releer toda la clínica. */
export async function GET(request?: Request) {
  const viewer = await getChatGPTUser();
  const ownerId = viewer?.userId;
  if (!ownerId) return error("Inicia sesión para ver las fichas.", 401);
  if (request && new URL(request.url).searchParams.get("acceso") === "1") {
    let profileFailed = false;
    const profile = await loadProfile(personalIdOf(viewer)).catch(() => { profileFailed = true; return null; });
    return Response.json({ viewer: await viewerView(viewer, profile, profileFailed) }, { headers: { "Cache-Control": "no-store" } });
  }
  const asked = request ? new URL(request.url).searchParams.get("paciente") : null;
  const only = asked === null ? null : Number(asked);
  if (only !== null && (!/^\d{1,15}$/.test(asked!) || only <= 0)) return error("Ficha inválida.");
  if (only !== null) {
    try { return await patientLoad(viewer, only); }
    catch { return error("No se pudo leer la ficha. Intenta de nuevo.", 503); }
  }
  try {
    // La papelera de presupuestos se vacía sola a los 30 días; si falla, la ficha carga igual.
    const bin = trashDb();
    const purgeP = bin ? purgeBudgetTrash(bin, ownerId).catch(() => undefined) : undefined;
    const db = getDb();
    let profileFailed = false;
    const personalId = viewer ? personalIdOf(viewer) : ownerId;
    const spaceRole = viewer ? spaceRoleOf(viewer) : "titular";
    // Todo lo que no depende de lo demás se pide a la vez: cada consulta a la base tiene su propia ida y vuelta.
    const profileP = loadProfile(personalId).catch(() => { profileFailed = true; return null; });
    // Registro de ingresos para el panel del desarrollador; si falla, la ficha carga igual.
    const touchP = touchAppUser(personalId, viewer?.email || "", viewer?.fullName || "").catch(() => undefined);
    const authorDb = teamDb();
    const authorsP = authorDb ? authorsOf(authorDb, ownerId).catch(() => new Map()) : Promise.resolve(new Map());
    const budgetAuthorsP = authorDb ? budgetAuthorsOf(authorDb, ownerId).catch(() => new Map()) : Promise.resolve(new Map());
    const addressesP = loadAddresses(ownerId);
    const profilesP = loadProfiles(ownerId);
    const rawDb = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results: T[] }> } } } }).DB;
    const allocationRowsP = rawDb
      ? rawDb.prepare("SELECT payment_id, item_index, item_label, amount FROM payment_allocations WHERE owner_id = ? ORDER BY id").bind(ownerId).all<{ payment_id: number; item_index: number; item_label: string; amount: number }>().catch(() => ({ results: [] as { payment_id: number; item_index: number; item_label: string; amount: number }[] }))
      : Promise.resolve({ results: [] as { payment_id: number; item_index: number; item_label: string; amount: number }[] });
    const pieceRowsP = rawDb
      ? rawDb.prepare("SELECT evolution_id, pieces FROM evolution_pieces WHERE owner_id = ?").bind(ownerId).all<{ evolution_id: number; pieces: string }>().catch(() => ({ results: [] as { evolution_id: number; pieces: string }[] }))
      : Promise.resolve({ results: [] as { evolution_id: number; pieces: string }[] });
    // Cuentas de Calendar conectadas: sin ellas (tabla aún inexistente) el aviso se calcula solo con las citas.
    const calendarAccountsP = rawDb
      ? rawDb.prepare(CALENDAR_SYNC_STATE_SQL).bind(ownerId).all<CalendarSyncState>().then(r => r.results).catch(() => null)
      : Promise.resolve(null);
    // Ida y vuelta con Google: duración real, citas sin paciente y marcas «pendiente de sincronizar» (si falla, la agenda carga igual).
    const agendaSyncP = import("@/app/calendar-two-way").then(m => m.agendaSyncFlags(ownerId)).catch(() => ({ minutes: {} as Record<number, number>, needsPatient: [] as number[], pendingAppointments: [] as number[], pendingEvents: [] as number[], links: {} as Record<number, number> }));
    // Evoluciones importadas con el JSON del editor de otra plataforma: se limpian en la base antes de leerlas (si falla, la ficha carga igual).
    await Promise.all([purgeP, repairImportedNotes(ownerId).catch(() => 0)]);
    const [ps, ns, bs, as, pe, ts, imgs, ces, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows, profile, , authors, addresses, profiles, budgetAuthorMap, allocationRows, pieceRows, agendaSync, intakeRows, pendingIntakes] = await Promise.all([
      db.select().from(patients).where(eq(patients.ownerId, ownerId)).orderBy(patients.name),
      db.select().from(evolutions).where(eq(evolutions.ownerId, ownerId)).orderBy(desc(evolutions.clinicalDate), desc(evolutions.recordedAt)),
      db.select().from(budgets).where(eq(budgets.ownerId, ownerId)).orderBy(desc(budgets.id)),
      db.select().from(appointments).where(eq(appointments.ownerId, ownerId)).orderBy(appointments.day),
      db.select().from(periodontalExams).where(eq(periodontalExams.ownerId, ownerId)).orderBy(desc(periodontalExams.id)),
      db.select().from(toothStatuses).where(eq(toothStatuses.ownerId, ownerId)),
      db.select().from(clinicalImages).where(eq(clinicalImages.ownerId, ownerId)).orderBy(desc(clinicalImages.id)),
      db.select().from(calendarEvents).where(eq(calendarEvents.ownerId, ownerId)).orderBy(calendarEvents.startAt),
      // Si la migración de pagos aún no se aplicó, la ficha carga igual.
      db.select().from(payments).where(eq(payments.ownerId, ownerId)).orderBy(desc(payments.paidOn), desc(payments.id)).catch(() => [] as (typeof payments.$inferSelect)[]),
      // Igual con las etiquetas de diagnóstico (migración 0005).
      db.select().from(evolutionDiagnoses).where(eq(evolutionDiagnoses.ownerId, ownerId)).orderBy(evolutionDiagnoses.id).catch(() => [] as (typeof evolutionDiagnoses.$inferSelect)[]),
      db.select().from(paymentSchedules).where(eq(paymentSchedules.ownerId, ownerId)).orderBy(desc(paymentSchedules.createdAt)).catch(() => [] as (typeof paymentSchedules.$inferSelect)[]),
      db.select().from(paymentScheduleInstallments).where(eq(paymentScheduleInstallments.ownerId, ownerId)).orderBy(paymentScheduleInstallments.dueOn, paymentScheduleInstallments.number).catch(() => [] as (typeof paymentScheduleInstallments.$inferSelect)[]),
      db.select().from(paymentScheduleAllocations).where(eq(paymentScheduleAllocations.ownerId, ownerId)).orderBy(paymentScheduleAllocations.createdAt).catch(() => [] as (typeof paymentScheduleAllocations.$inferSelect)[]),
      profileP, touchP, authorsP, addressesP, profilesP, budgetAuthorsP, allocationRowsP, pieceRowsP, agendaSyncP,
      db.select({ patientId: patientIntakeLinks.patientId }).from(patientIntakeLinks).where(and(eq(patientIntakeLinks.ownerId, ownerId), sql`${patientIntakeLinks.patientId} IS NOT NULL`)).catch(() => [] as { patientId: number | null }[]),
      db.select({ id: patientIntakeLinks.id, name: patientIntakeLinks.submittedName, birthDate: patientIntakeLinks.submittedBirthDate, rut: patientIntakeLinks.submittedRut, phone: patientIntakeLinks.submittedPhone, email: patientIntakeLinks.submittedEmail, health: patientIntakeLinks.submittedHealth, extra: patientIntakeLinks.submittedExtra, receivedAt: patientIntakeLinks.usedAt })
        .from(patientIntakeLinks)
        .where(and(eq(patientIntakeLinks.ownerId, ownerId), isNull(patientIntakeLinks.patientId), isNotNull(patientIntakeLinks.usedAt), isNotNull(patientIntakeLinks.submittedName)))
        .orderBy(desc(patientIntakeLinks.usedAt))
        .catch(() => [] as { id: number; name: string | null; birthDate: string | null; rut: string | null; phone: string | null; email: string | null; health: string | null; extra: string | null; receivedAt: string | null }[]),
    ]);
    const intakePatientIds = new Set(intakeRows.flatMap(row => row.patientId === null ? [] : [row.patientId]));
    const snapshot = calendarSnapshot(viewer?.email || "", ces);
    const views = recordViews({ ps, ns, bs, pe, ts, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows, authors, budgetAuthorMap, allocations: allocationRows.results, pieces: pieceRows.results }, ownerId, personalId, spaceRole);
    return Response.json(filterClinicalLoad(spaceRole, {
      patients: ps.map(p => ({ ...p, rut: p.rut || "", intakeCompleted: intakePatientIds.has(p.id), address: addresses.get(p.id) ?? emptyAddress(), profile: profiles.get(p.id) ?? emptyProfile() })),
      pendingPatientIntakes: pendingIntakes.map(row => ({ id: row.id, name: row.name || "", birthDate: row.birthDate || "", rut: row.rut || "", phone: row.phone || "", email: row.email || "", receivedAt: row.receivedAt || "", extra: readIntakeExtra(row.extra), health: (() => { const d = readHealthDeclaration(row.health); return d ? { declaredAt: d.declaredAt, signer: d.signer, highlights: declarationHighlights(d) } : null; })() })),
      notes: views.notes,
      budgets: views.budgets,
      appointments: as.map(a => ({ ...appointmentView(a), ...(agendaSync.minutes[a.id] ? { minutes: agendaSync.minutes[a.id] } : {}) })),
      agendaSync: { needsPatient: agendaSync.needsPatient, pendingAppointments: agendaSync.pendingAppointments, pendingEvents: agendaSync.pendingEvents },
      payments: views.payments,
      calendarEvents: [...ces.filter(e => e.status !== "cancelled").map(e => ({ id: e.id, title: e.title, startAt: e.startAt, endAt: e.endAt, sourceTimeZone: e.sourceTimeZone, htmlLink: e.htmlLink, status: e.status, allDay: e.allDay, patientId: e.patientId, ...(agendaSync.links[e.id] ? { appointmentId: agendaSync.links[e.id] } : {}) })), ...snapshot.events],
      calendarSnapshotAt: snapshot.events.length ? snapshot.capturedAt : null,
      calendarSyncedAt: agendaSyncedAt(ces, await calendarAccountsP),
      calendarCoverage: agendaCoverage(await calendarAccountsP),
      viewer: await viewerView(viewer, profile, profileFailed),
      periodontalExams: views.periodontalExams,
      toothStatuses: views.toothStatuses,
      clinicalImages: imgs.filter(i => !i.kind.startsWith("Comprobante de pago")).map(i => ({ id: i.id, patientId: i.patientId, url: "/api/images/" + i.id, name: i.name, kind: i.kind, tooth: i.tooth ?? null, note: i.note, addedAt: displayDate(i.addedAt.slice(0, 10)), addedOn: chileDay(i.addedAt), size: i.size, contentType: i.contentType })),
    }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("No se pudo cargar la base de datos. Intenta de nuevo.", 503);
  }
}

/**
 * Permisos por rol (Recepción / Asistente) antes de cualquier acción, y auditoría de quién hizo cada cambio relevante.
 * La acción misma está en `handlePost`.
 */
export async function POST(request: Request) {
  const actor = await getChatGPTUser();
  if (!actor?.userId) return error("Inicia sesión para guardar.", 401);
  const peek = await request.clone().json().catch(() => null) as Record<string, unknown> | null;
  const action = peek && typeof peek === "object" ? peek.action : undefined;
  const denied = clinicalActionDenied(spaceRoleOf(actor), action);
  if (denied) return error(denied, 403);
  const response = await handlePost(request, actor);
  const kind = typeof action === "string" ? CLINICAL_AUDIT[action] : undefined;
  if (kind && response.ok) await recordEvent(actor, kind, peek?.appointmentId ?? peek?.budgetId ?? peek?.patientId ?? "", { patientId: peek?.patientId ?? null, ...(typeof peek?.status === "string" ? { status: peek.status } : {}), ...(typeof peek?.amount === "number" ? { amount: peek.amount } : {}) });
  return response;
}

async function handlePost(request: Request, actor: ChatGPTUser) {
  const ownerId = actor.userId;
  if (!ownerId) return error("Inicia sesión para guardar.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return error("Origen no permitido.", 403);
  let input: Record<string, unknown>;
  try { input = await request.json(); if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(); }
  catch { return error("Solicitud inválida."); }
  const db = getDb();
  const action = input.action, patientId = Number(input.patientId);
  try {
    // The browser's immutable origin must agree with the authenticated space, even if another tab switched it during save.
    if(input.expectedBudgetScope!==undefined||action==="readQuickEvolution"||action==="addBudget"||action==="addBudgetItems"||action==="updateBudget"||action==="resolveBudgetCreation"){
      const actualScope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([ownerId,personalIdOf(actor)])));
      if(input.expectedBudgetScope!==actualScope)return error("El espacio de origen no coincide. Actualiza la ficha antes de guardar.",409);
    }
    if (action === "importCalendarEvents") {
      const raw = input.events;
      const calendarId = string(input.calendarId, 512);
      if (!calendarId || !Array.isArray(raw) || raw.length < 1 || raw.length > 250) return error("Lote de calendario inválido.");
      const parsed: Array<{eventId:string;title:string;startAt:string;endAt:string;htmlLink:string|null;status:string}> = [];
      const ids = new Set<string>();
      for (const item of raw) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return error("Evento inválido.");
        const e = item as Record<string,unknown>;
        const eventId=string(e.eventId,512), title=string(e.title,500), start=string(e.startAt,64), end=string(e.endAt,64), link=string(e.htmlLink,2000), status=string(e.status,20)||"confirmed";
        const validTime=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
        const startDate=new Date(start), endDate=new Date(end);
        let validLink=true;
        if (link) { try { const u=new URL(link); validLink=u.protocol==="https:"&&["www.google.com","calendar.google.com"].includes(u.hostname); } catch { validLink=false; } }
        if (!eventId || ids.has(eventId) || !title || !validTime.test(start) || !validTime.test(end) || !Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || startDate>=endDate || !["confirmed","cancelled"].includes(status) || !validLink) return error("Revisa ID, fechas, estado o enlace del evento.");
        ids.add(eventId);
        parsed.push({eventId,title,startAt:startDate.toISOString(),endAt:endDate.toISOString(),htmlLink:link||null,status});
      }
      const importedAt=now();
      for (const e of parsed) await db.insert(calendarEvents).values({ownerId,calendarId,googleEventId:e.eventId,title:e.title,startAt:e.startAt,endAt:e.endAt,sourceTimeZone:"America/Santiago",htmlLink:e.htmlLink,status:e.status,allDay:false,importedAt}).onConflictDoUpdate({target:[calendarEvents.ownerId,calendarEvents.calendarId,calendarEvents.googleEventId],set:{title:e.title,startAt:e.startAt,endAt:e.endAt,htmlLink:e.htmlLink,status:e.status,importedAt}});
      const saved=await db.select({id:calendarEvents.googleEventId,title:calendarEvents.title,startAt:calendarEvents.startAt,endAt:calendarEvents.endAt,status:calendarEvents.status}).from(calendarEvents).where(and(eq(calendarEvents.ownerId,ownerId),eq(calendarEvents.calendarId,calendarId)));
      if (parsed.some(e=>!saved.some(s=>s.id===e.eventId&&s.title===e.title&&s.startAt===e.startAt&&s.endAt===e.endAt&&s.status===e.status))) return error("No se pudo verificar la importación.",503);
      return Response.json({imported:true,count:parsed.length});
    }
    if (action === "discardPatientIntake") {
      // Elimina un preingreso recibido que aún no es ficha (p. ej. uno de prueba): se borran los datos que envió el paciente.
      // Solo toca preingresos pendientes de este espacio; uno ya convertido en ficha nunca se elimina desde aquí.
      const intakeId = Number(input.intakeId);
      if (!Number.isSafeInteger(intakeId) || intakeId <= 0) return error("Preingreso inválido.");
      const pending = and(eq(patientIntakeLinks.id, intakeId), eq(patientIntakeLinks.ownerId, ownerId), isNull(patientIntakeLinks.patientId), isNotNull(patientIntakeLinks.usedAt), isNotNull(patientIntakeLinks.submittedName));
      const removed = await db.delete(patientIntakeLinks).where(pending).returning({ id: patientIntakeLinks.id });
      if (!removed.length) return error("Este preingreso ya no está pendiente (se usó o ya se eliminó). Actualiza la lista.", 409);
      return Response.json({ discarded: intakeId });
    }
    if (action === "createPatient") {
      const name = string(input.name, 180), birthDateInput = typeof input.birthDate === "string" ? input.birthDate.trim() : "", birthDate = string(birthDateInput, 10), rutRaw = string(input.rut, 30), documentType = asDocumentType(input.documentType), phone = string(input.phone, 24), email = emailFromInput(string(input.email, 254));
      if (!validPhone(phone) || !validEmail(email) || !profilePhonesValid(normalizeProfile(input.profile))) return error("Revisa el teléfono y el correo electrónico.");
      if (!hasMinimumPatientName(name)) return error(minimumNameRequiredMessage());
      if ((birthDateInput && (birthDateInput.length > 10 || !validDate(birthDate) || birthDate > dateInChile() || Number(birthDate.slice(0, 4)) < Number(dateInChile().slice(0, 4)) - 125)) || (rutRaw && !isValidDocument(rutRaw, documentType))) return error("Revisa el nombre, fecha de nacimiento y documento de identidad.");
      const rut = rutRaw ? storedDocument(rutRaw, documentType) : null;
      if (rut && (await db.select({ id: patients.id }).from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut)))).length) return error("Ya existe un paciente con ese documento de identidad.", 409);
      const intakeId = input.intakeId === undefined || input.intakeId === null ? null : Number(input.intakeId);
      if (intakeId !== null && (!Number.isSafeInteger(intakeId) || intakeId <= 0)) return error("El preingreso seleccionado ya no está disponible.", 409);
      let intakeHealth: ReturnType<typeof readHealthDeclaration> = null;
      if (intakeId !== null) {
        const [pending] = await db.select({ id: patientIntakeLinks.id, health: patientIntakeLinks.submittedHealth }).from(patientIntakeLinks)
          .where(and(eq(patientIntakeLinks.id, intakeId), eq(patientIntakeLinks.ownerId, ownerId), sql`${patientIntakeLinks.patientId} IS NULL`, sql`${patientIntakeLinks.usedAt} IS NOT NULL`, sql`${patientIntakeLinks.submittedName} IS NOT NULL`)).limit(1);
        if (!pending) return error("Este preingreso ya fue utilizado o no pertenece a tu clínica. Actualiza la lista y vuelve a elegirlo.", 409);
        intakeHealth = readHealthDeclaration(pending.health);
      }
      const t = now();
      const [p] = await db.insert(patients).values({ ownerId, name, birthDate, rut, phone, email, reason: string(input.reason, 240) || "Evaluación", status: "Evaluación", allergies: "Sin registrar", history: "Sin registrar", createdAt: t, updatedAt: t }).returning();
      // La declaración de salud del preingreso pasa a la anamnesis al confirmar la ficha (el profesional la revisó en el aviso del preingreso).
      // Se copia ANTES de asociar el preingreso: si falla, se deshace la ficha y el preingreso sigue pendiente para reintentar,
      // así nunca queda una ficha creada sin las alergias o anticoagulantes que el paciente declaró.
      // La declaración original queda intacta en patient_intake_links como respaldo de lo que firmó el paciente.
      if (intakeHealth) {
        const copied = await saveAnamnesis(ownerId, p.id, declarationToAnamnesis(intakeHealth)).then(() => true, () => false);
        if (!copied) {
          await db.delete(patients).where(and(eq(patients.id, p.id), eq(patients.ownerId, ownerId))).catch(() => undefined);
          return error("No se pudo copiar la declaración de salud a la anamnesis. La ficha no se creó y el preingreso sigue pendiente: intenta de nuevo.", 503);
        }
      }
      if (intakeId !== null) {
        const [linked] = await db.update(patientIntakeLinks).set({ patientId: p.id })
          .where(and(eq(patientIntakeLinks.id, intakeId), eq(patientIntakeLinks.ownerId, ownerId), sql`${patientIntakeLinks.patientId} IS NULL`, sql`${patientIntakeLinks.usedAt} IS NOT NULL`))
          .returning({ id: patientIntakeLinks.id });
        if (!linked) {
          await db.delete(patients).where(and(eq(patients.id, p.id), eq(patients.ownerId, ownerId))).catch(() => undefined);
          return error("Este preingreso acaba de ser utilizado. Actualiza la lista y vuelve a intentarlo.", 409);
        }
      }
      const address = await saveAddress(ownerId, p.id, input.address).catch(() => emptyAddress());
      const profile = await saveDocumentKind(ownerId, p.id, storedDocumentKind(documentType, Boolean(rut)), documentCountryOf(input), input.profile ?? {}).catch(() => emptyProfile());
      return Response.json({ patient: { ...p, rut: isForeignType(documentType) ? (rut ?? "") : rutRaw || "", intakeCompleted: intakeId !== null, address, profile }, healthDeclarationSaved: intakeHealth !== null }, { status: 201 });
    }
    if (action === "previewDriveRecords" || action === "importDriveRecords") {
      const importer = await getChatGPTUser();
      if (!importer || !canManageTeam(spaceRoleOf(importer))) return error("Solo un administrador de la clínica puede importar fichas.", 403);
      try {
        const outcome = await runDriveRecordImport(ownerId, input.records, action === "importDriveRecords");
        if (action === "previewDriveRecords") return Response.json(outcome);
        if (!outcome.imported) return error(outcome.message || "No se pudo confirmar la importación.", 409);
        return Response.json({ result: outcome.result });
      } catch (e) {
        if (e instanceof ClinicalImportError) return error(e.message, e.status);
        throw e;
      }
    }
    if (!Number.isSafeInteger(patientId) || patientId <= 0) return error("Selecciona un paciente válido.");
    const [patient] = await db.select({ id: patients.id, name: patients.name, rut: patients.rut, birthDate: patients.birthDate, phone: patients.phone, email: patients.email, allergies: patients.allergies, history: patients.history }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
    if (!patient) return error("Paciente no encontrado.", 404);
    const chartHistoryMetadata = async (fallbackTitle: string): Promise<ChartHistoryMetadata | { error: string }> => {
      const rawId = input.sourceEvolutionId;
      if (rawId === undefined || rawId === null || rawId === "") {
        // Evolución manual de la pieza: el clínico puede fechar el cambio (hoy o una fecha pasada) y nombrarlo.
        const manualDate = string(input.clinicalDate, 10);
        if (manualDate && !attentionDateOk(manualDate)) return { error: "Revisa la fecha: no puede ser futura." };
        const manualTitle = string(input.historyTitle, 180), manualDetail = string(input.historyDetail, 300);
        return { source: "manual", title: manualTitle || fallbackTitle, clinicalDate: manualDate || dateInChile(), ...(manualDetail ? { detail: manualDetail } : {}) };
      }
      const sourceEvolutionId = Number(rawId);
      const sourceActionId = string(input.sourceActionId, 180);
      if (!Number.isSafeInteger(sourceEvolutionId) || sourceEvolutionId <= 0 || !sourceActionId) return { error: "La vinculación con la evolución clínica no es válida." };
      const [sourceNote] = await db.select({ id: evolutions.id, clinicalDate: evolutions.clinicalDate, status: evolutions.status }).from(evolutions)
        .where(and(eq(evolutions.id, sourceEvolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!sourceNote) return { error: "La evolución vinculada no pertenece a esta ficha." };
      if (sourceNote.status === "anulada") return { error: "La evolución vinculada está anulada." };
      return { source: "evolution", sourceEvolutionId, sourceActionId, clinicalDate: sourceNote.clinicalDate, title: string(input.historyTitle, 180) || fallbackTitle, ...(string(input.historyDetail, 300) ? { detail: string(input.historyDetail, 300) } : {}) };
    };
    const historyAlreadyRecorded = (data: OdontogramData, metadata: ChartHistoryMetadata) =>
      metadata.source === "evolution" && Boolean(metadata.sourceActionId && data.history?.some(event =>
        event.sourceEvolutionId === metadata.sourceEvolutionId && event.sourceActionId === metadata.sourceActionId));

    if (action === "applyToothDictation") {
      const tooth = Number(input.tooth), rawChanges = input.changes;
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !Array.isArray(rawChanges) || rawChanges.length < 1 || rawChanges.length > 23) return error("La pieza o la propuesta de dictado no son válidas.");
      const budgetTitle = string(input.budgetTitle, 180);
      const hasBudget = input.budgetItems !== undefined || input.budgetTitle !== undefined;
      const normalizedBudget = hasBudget ? normalizeBudgetItems(input.budgetItems, true) : null;
      if (hasBudget && (!budgetTitle || !normalizedBudget)) return error("Revisa el título y las prestaciones del presupuesto preliminar.");
      if (normalizedBudget?.some(item => item.zone || item.teeth?.some(itemTooth => itemTooth !== tooth))) return error("El presupuesto de este dictado debe corresponder solo a la pieza seleccionada.");
      const rawEvolution = input.evolution && typeof input.evolution === "object" && !Array.isArray(input.evolution) ? input.evolution as Record<string, unknown> : null;
      const evolutionTitle = string(rawEvolution?.title, 180), evolutionBody = string(rawEvolution?.body, 30000), evolutionRequestId = string(rawEvolution?.requestId, 80);
      if (!evolutionTitle || !evolutionBody || !evolutionRequestId) return error("El diagnóstico y el plan deben guardarse juntos en la evolución general del paciente.");
      // A retry must resolve the original clinical transaction, never execute it again.
      const recoverDictation=async():Promise<Response|null>=>{
        const [existing]=await db.select().from(evolutions).where(and(eq(evolutions.ownerId,ownerId),eq(evolutions.requestId,evolutionRequestId))).limit(1);
        if(!existing){
          const [receipt]=await db.select().from(budgetCreationRequests).where(and(eq(budgetCreationRequests.ownerId,ownerId),eq(budgetCreationRequests.requestId,evolutionRequestId))).limit(1);
          return receipt?error("Esta solicitud ya creó un presupuesto. Revisa la ficha y la papelera antes de repetir la atención.",409):null;
        }
        if(existing.patientId!==patientId||existing.title!==evolutionTitle||existing.body!==evolutionBody||existing.status==="anulada")return error("La solicitud clínica anterior no coincide o fue anulada. Revisa la ficha.",409);
        return Response.json({replayed:true,noteId:existing.id});
      };
      const replay=await recoverDictation();if(replay)return replay;
      type DictationOperation =
        | { kind: "status"; status: string; missingReason?: "caries" | "other" | "unknown" }
        | { kind: "surface"; surface: OdontogramSurface; finding: SurfaceFinding }
        | { kind: "crown"; material: string; shade: string | null; foundation?: "tooth" | "implant" }
        | { kind: "diagnosis"; title: string; detail: string };
      const operations: DictationOperation[] = [];
      const uniqueKeys = new Set<string>();
      for (const raw of rawChanges) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return error("La propuesta de dictado contiene un cambio inválido.");
        const change = raw as Record<string, unknown>, kind = string(change.kind, 16);
        if (kind === "status") {
          const status = string(change.status, 48), reason = change.missingReason == null ? "" : string(change.missingReason, 16);
          if (!ALL_TOOTH_STATUSES.includes(status) || (reason && !["caries", "other", "unknown"].includes(reason))) return error("Estado dental o causa de ausencia inválidos.");
          if (!statusAllowedForTooth(status, tooth)) return error(EXFOLIATED_PERMANENT_ERROR);
          const key = "status";
          if (uniqueKeys.has(key)) return error("La propuesta repite un estado para la misma pieza.");
          uniqueKeys.add(key);
          operations.push({ kind: "status", status, ...(reason ? { missingReason: reason as "caries" | "other" | "unknown" } : {}) });
          continue;
        }
        if (kind === "surface") {
          const surface = string(change.surface, 2), rawFinding = change.finding;
          if (!surfaceKeys.has(surface) || !rawFinding || typeof rawFinding !== "object" || Array.isArray(rawFinding)) return error("La propuesta contiene una cara dental inválida.");
          const finding = rawFinding as Record<string, unknown>, condition = string(finding.condition, 32);
          if (!["not_examined", "sound", "caries", "restored", "sealant", "other_restoration"].includes(condition)) return error("Estado de superficie inválido.");
          let normalized: SurfaceFinding;
          if (condition === "caries") {
            const depth = finding.depth, icdas = finding.icdas == null || finding.icdas === "" ? null : Number(finding.icdas), activity = finding.activity == null || finding.activity === "" ? null : string(finding.activity, 16);
            if ((depth != null && depth !== "" && !isCariesDepth(depth)) || (icdas !== null && (!Number.isInteger(icdas) || icdas < 1 || icdas > 6)) || (activity !== null && !["active", "inactive", "uncertain"].includes(activity))) return error("Profundidad, actividad o registro anterior de caries inválidos.");
            const restorationStage = activity === "inactive" ? string(finding.restorationStage, 20) : "";
            const restorationMaterial = activity === "inactive" ? string(finding.restorationMaterial, 40) : "";
            if ((restorationStage && !["provisional", "definitive"].includes(restorationStage)) || (restorationMaterial && !["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(restorationMaterial))) return error("El material de restauración de la lesión es inválido.");
            normalized = {
              condition: "caries", depth: isCariesDepth(depth) ? depth : null, icdas: icdas as SurfaceFinding["icdas"], activity: activity as SurfaceFinding["activity"],
              ...(restorationStage ? { restorationStage: restorationStage as SurfaceFinding["restorationStage"] } : {}),
              ...(restorationMaterial ? { restorationMaterial: restorationMaterial as SurfaceFinding["restorationMaterial"] } : {}),
            };
          } else {
            const restorationStage = condition === "restored" ? string(finding.restorationStage, 20) : "";
            const restorationMaterial = condition === "restored" ? string(finding.restorationMaterial, 40) : "";
            if ((restorationStage && !["provisional", "definitive"].includes(restorationStage)) || (restorationMaterial && !["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(restorationMaterial))) return error("Material de restauración inválido.");
            normalized = {
              condition: condition as SurfaceFinding["condition"], depth: null, icdas: null, activity: null,
              ...(condition === "restored" && restorationStage ? { restorationStage: restorationStage as SurfaceFinding["restorationStage"] } : {}),
              ...(condition === "restored" && restorationMaterial ? { restorationMaterial: restorationMaterial as SurfaceFinding["restorationMaterial"] } : {}),
            };
          }
          const key = `surface:${surface}`;
          if (uniqueKeys.has(key)) return error("La propuesta repite una cara de esta pieza.");
          uniqueKeys.add(key);
          operations.push({ kind: "surface", surface: surface as OdontogramSurface, finding: normalized });
          continue;
        }
        if (kind === "crown") {
          const material = string(change.material, 60), shade = change.shade == null || change.shade === "" ? null : string(change.shade, 10);
          const foundation = change.foundation === "implant" || change.foundation === "tooth" ? change.foundation : undefined;
          if (!material || !["Zirconio", "Disilicato", "Metal cerámica", "PMMA", "Resina", "Otro"].includes(material) || (shade && !/^[A-D][1-4](?:\.5)?$/i.test(shade))) return error("Revisa el material o el color de la corona.");
          if (uniqueKeys.has("crown")) return error("La propuesta repite los detalles de la corona.");
          uniqueKeys.add("crown");
          operations.push({ kind: "crown", material, shade, ...(foundation ? { foundation } : {}) });
          continue;
        }
        if (kind === "diagnosis") {
          const title = string(change.title, 100), detail = string(change.detail, 1000);
          if (!title || !detail) return error("El diagnóstico dictado necesita un nombre y un detalle.");
          if (uniqueKeys.has("diagnosis")) return error("La propuesta repite el diagnóstico de esta pieza.");
          uniqueKeys.add("diagnosis");
          operations.push({ kind: "diagnosis", title, detail });
          continue;
        }
        return error("La propuesta incluye un tipo de cambio que no pertenece al odontograma de una pieza.");
      }

      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      const statusOperation = operations.find((operation) => operation.kind === "status");
      const diagnosisOperation = operations.find((operation): operation is Extract<DictationOperation, { kind: "diagnosis" }> => operation.kind === "diagnosis");
      const statusCheck = { teeth: { ...data.teeth }, extras: Object.fromEntries(Object.entries(data.extras ?? {}).map(([key, items]) => [key, [...items]])) };
      if (statusOperation?.kind === "status") applyStatusToChart(statusCheck, tooth, statusOperation.status);
      const resultingStatus = statusCheck.teeth[tooth] ?? "Sin hallazgos";
      if (statusOperation?.kind === "status" && statusOperation.missingReason && !["Ausente", "Indicación de exodoncia", "Implante", "Implante con pilar"].includes(resultingStatus)) return error("La causa de pérdida requiere una pieza ausente, indicada para exodoncia o con implante.");
      if (operations.some((operation) => operation.kind === "surface") && (isNotInMouth(resultingStatus) || ["Implante", "Implante con pilar"].includes(resultingStatus))) return error(NO_SURFACES_ERROR);
      if (operations.some((operation) => operation.kind === "surface" && operation.finding.condition === "sealant") && resultingStatus === "Corona") return error("Una pieza con corona no tiene superficie para sellar.");
      const crownOperation = operations.find((operation) => operation.kind === "crown");
      if (crownOperation?.kind === "crown") {
        const foundation = crownOperation.foundation ?? (resultingStatus === "Implante" || resultingStatus === "Implante con pilar" ? "implant" : "tooth");
        const currentStatus = data.teeth[tooth] ?? "Sin hallazgos";
        if (foundation === "implant" && !["Implante", "Implante con pilar", "Corona"].includes(resultingStatus)) return error("Primero registra el implante en la pieza indicada.");
        if (foundation === "tooth" && resultingStatus !== "Corona" && !["Implante", "Implante con pilar"].includes(currentStatus)) return error("Primero registra una corona en la pieza indicada.");
      }

      const appendManualHistory = async (fallbackTitle: string, eventType: "status" | "surface" | "crown", surface?: OdontogramSurface) => {
        const historyMeta = { source: "manual" as const, title: fallbackTitle, clinicalDate: dateInChile() };
        const before = toothHistorySnapshot(data, tooth), updatedAt = now(), historyBefore = data.history?.length ?? 0;
        if (eventType === "status") {
          const operation = statusOperation;
          if (!operation || operation.kind !== "status") return { error: "Estado dental inválido." };
          applyStatusToChart(data, tooth, operation.status);
          const effective = isLesionStatus(operation.status) && data.teeth[tooth] ? data.teeth[tooth] : operation.status;
          if (isNotInMouth(effective) || ["Implante", "Implante con pilar"].includes(effective)) delete data.surfaces[tooth];
          if (!["Ausente", "Implante", "Implante con pilar", "Indicación de exodoncia"].includes(effective)) delete data.missingReason[tooth];
          if (effective === "Corona" && data.crowns?.[tooth]) data.crowns[tooth] = { ...data.crowns[tooth], foundation: "tooth" };
          else if (!(effective === "Implante" && data.crowns?.[tooth]?.foundation === "implant") && !(effective === "Implante con pilar" && data.crowns?.[tooth])) delete data.crowns?.[tooth];
          if (operation.missingReason) data.missingReason[tooth] = operation.missingReason;
        } else if (eventType === "crown") {
          if (!crownOperation || crownOperation.kind !== "crown") return { error: "Detalle de corona inválido." };
          const foundation = crownOperation.foundation ?? (data.teeth[tooth] === "Implante" || data.teeth[tooth] === "Implante con pilar" ? "implant" : "tooth");
          if (foundation === "tooth" && ["Implante", "Implante con pilar"].includes(data.teeth[tooth] ?? "")) data.teeth[tooth] = "Corona";
          if (foundation === "implant" && ["Corona", "Implante con pilar"].includes(data.teeth[tooth] ?? "")) data.teeth[tooth] = "Implante";
          pruneChartExtras(data);
          if (foundation === "implant" && data.teeth[tooth] !== "Implante") return { error: "Primero registra el implante en la pieza indicada." };
          if (foundation === "tooth" && data.teeth[tooth] !== "Corona") return { error: "Primero registra una corona en la pieza indicada." };
          data.crowns![tooth] = { material: crownOperation.material || data.crowns?.[tooth]?.material || "", shade: crownShadeAfterDictation(crownOperation.shade, data.crowns?.[tooth]?.shade), source: historyMeta.source, clinicalDate: historyMeta.clinicalDate, foundation };
        } else {
          const operation = operations.find((item) => item.kind === "surface" && item.surface === surface);
          if (!operation || operation.kind !== "surface" || !surface) return { error: "Cara dental inválida." };
          const prior = data.surfaces[tooth]?.[surface];
          const finding = operation.finding.condition === "restored" && prior?.condition === "restored"
            ? { ...operation.finding, ...(!operation.finding.restorationStage && prior.restorationStage ? { restorationStage: prior.restorationStage } : {}), ...(!operation.finding.restorationMaterial && prior.restorationMaterial ? { restorationMaterial: prior.restorationMaterial } : {}) }
            : operation.finding;
          data.surfaces[tooth] = { ...(data.surfaces[tooth] ?? {}), [surface]: finding };
        }
        appendToothHistory(data, tooth, eventType, before, { recordedAt: updatedAt, ...historyMeta, ...(surface ? { surface } : {}), ...(eventType === "crown" ? { title: historyMeta.title || (crownOperation?.kind === "crown" && crownOperation.foundation === "implant" ? "Corona sobre implante" : "Corona sobre diente") } : {}) });
        if (eventType === "surface" && surface && (data.history?.length ?? 0) > historyBefore) mergeRecentSurfaceEvent(data, tooth, surface);
        return null;
      };

      for (const operation of operations.filter((item) => item.kind === "status")) {
        const failure = await appendManualHistory(operation.kind === "status" ? `Estado actualizado: ${operation.status}` : "Estado actualizado", "status");
        if (failure) return error(failure.error);
      }
      if (crownOperation) {
        const foundation = crownOperation.kind === "crown" ? crownOperation.foundation ?? (resultingStatus === "Implante" || resultingStatus === "Implante con pilar" ? "implant" : "tooth") : "tooth";
        const failure = await appendManualHistory(foundation === "implant" ? "Corona sobre implante" : "Corona sobre diente natural", "crown");
        if (failure) return error(failure.error);
      }
      for (const operation of operations.filter((item): item is Extract<DictationOperation, { kind: "surface" }> => item.kind === "surface")) {
        const failure = await appendManualHistory(`Hallazgo actualizado en cara ${operation.surface}`, "surface", operation.surface);
        if (failure) return error(failure.error);
      }
      const updatedAt = now();
      if (diagnosisOperation) {
        const before = toothHistorySnapshot(data, tooth);
        appendToothHistory(data, tooth, "diagnosis", before, {
          recordedAt: updatedAt, clinicalDate: dateInChile(), source: "manual",
          title: diagnosisOperation.title, detail: diagnosisOperation.detail,
        });
      }
      const chartWrite = db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt })
        .onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      const chartGuard=db.select({checked:sql<number>`CASE WHEN ${old?sql`EXISTS (SELECT 1 FROM tooth_statuses WHERE owner_id=${ownerId} AND patient_id=${patientId} AND data=${old.data} AND updated_at=${old.updatedAt})`:sql`NOT EXISTS (SELECT 1 FROM tooth_statuses WHERE owner_id=${ownerId} AND patient_id=${patientId})`} THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`);
      let savedBudget: typeof budgets.$inferSelect | undefined;
      let savedNote: typeof evolutions.$inferSelect | undefined;
      const clinicalDate = dateInChile();
      const noteAuthor = await currentAuthor();
      const evolutionWrite = db.insert(evolutions).values({ ownerId, patientId, clinicalDate, recordedAt: updatedAt, title: evolutionTitle, body: evolutionBody, requestId: evolutionRequestId, backupStatus: "not_configured" }).returning();
      const evolutionAuthorWrite = db.insert(evolutionAuthors).values({ ownerId, evolutionId: sql`last_insert_rowid()`, ...noteAuthor });
      // «Ya realizado hoy»: la prestación pendiente de esta pieza que coincide se cierra en su presupuesto; lo que no tenía plan queda como prestación ya realizada.
      const performed = input.performed === true;
      let settled: Settled | null = null;
      const storedBudgetData = new Map<number, ReturnType<typeof decodeBudgetData>>();
      let storedBudgetRows: (typeof budgets.$inferSelect)[] = [];
      if (performed && normalizedBudget) {
        const stored = await db.select().from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId)));
        storedBudgetRows=stored;
        const views = stored.flatMap(row => { try { const decoded = decodeBudgetData(row.items); storedBudgetData.set(row.id, decoded); return [{ id: row.id, items: decoded.items, isAlternative: decoded.isAlternative }]; } catch { return []; } });
        settled = settlePerformed(views, tooth, normalizedBudget.map(item => ({ ...item, teeth: [tooth] })), clinicalDate);
      }
      const budgetToInsert = settled ? settled.remaining : normalizedBudget;
      // Guards and clinical writes must commit together; no stale JSON may replace a newer plan.
      const settlementGuards=settled ? [
        db.select({checked:sql<number>`CASE WHEN (SELECT COUNT(*) FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId})=${storedBudgetRows.length+(budgetToInsert?.length?1:0)} THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`),
        ...storedBudgetRows.map(row=>db.select({checked:sql<number>`CASE WHEN EXISTS (SELECT 1 FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND id=${row.id} AND title=${row.title} AND items=${row.items} AND status=${row.status}) THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`))
      ]:[];
      const settlementWrites=(settled?.updates??[]).map(update=>{const previous=storedBudgetData.get(update.budgetId)!;return db.update(budgets).set({items:encodeBudgetData(update.items,previous)}).where(and(eq(budgets.id,update.budgetId),eq(budgets.ownerId,ownerId),eq(budgets.patientId,patientId)));});
      try{
      if (budgetToInsert && budgetToInsert.length) {
        const itemsData = encodeBudgetData(budgetToInsert.map(item => ({ ...item, teeth: [tooth] })), { isAlternative: false, parentBudgetId: null });
        const budgetAuthor = await budgetAuthorStatement(db, ownerId);
        const [, , inserted, , , insertedNote] = await db.batch([
          chartGuard,
          chartWrite,
          db.insert(budgets).values({ ownerId, patientId, title: budgetTitle, items: itemsData, status: "Borrador", createdAt: updatedAt, creationRequestId:evolutionRequestId }).returning(),
          budgetAuthor.statement,
          db.insert(budgetCreationRequests).values({ownerId,patientId,requestId:evolutionRequestId,budgetId:sql<number>`(SELECT id FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND creation_request_id=${evolutionRequestId})`,createdAt:updatedAt}),
          evolutionWrite,
          evolutionAuthorWrite,
          ...settlementGuards,...settlementWrites,
        ]);
        savedBudget = inserted[0];
        savedNote = insertedNote[0];
      } else {
        const [, , insertedNote] = await db.batch([chartGuard,chartWrite, evolutionWrite, evolutionAuthorWrite,...settlementGuards,...settlementWrites]);
        savedNote = insertedNote[0];
      }
      }catch(e){const winner=await recoverDictation();if(winner)return winner;if(String(e).includes("integer overflow"))return error("El odontograma o un presupuesto cambió mientras se guardaba la atención. No se guardaron cambios; actualiza la ficha.",409);throw e;}
      const [verified] = await db.select({ data: toothStatuses.data }).from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
      if (!verified) return error("No se pudo verificar el odontograma actualizado.", 503);
      if (budgetToInsert && budgetToInsert.length) {
        const [verifiedBudget] = await db.select().from(budgets).where(and(eq(budgets.id, savedBudget?.id ?? -1), eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId))).limit(1);
        if (!verifiedBudget) return error("El odontograma se guardó, pero no se pudo verificar el presupuesto preliminar.", 503);
        savedBudget = verifiedBudget;
      }
      const closedBudgets: Awaited<ReturnType<typeof budgetViewWithAuthor>>[] = [];
      for (const update of settled?.updates ?? []) {
        const [row] = await db.select().from(budgets).where(and(eq(budgets.id,update.budgetId),eq(budgets.ownerId,ownerId),eq(budgets.patientId,patientId)));
        if (!row) return error("La evolución se guardó, pero no se pudo cerrar la prestación en el presupuesto.", 503);
        closedBudgets.push(await budgetViewWithAuthor(row, ownerId));
      }
      const [verifiedNote] = savedNote
        ? await db.select().from(evolutions).where(and(eq(evolutions.id, savedNote.id), eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId))).limit(1)
        : [];
      if (!verifiedNote) return error("El odontograma se guardó, pero no se pudo verificar la evolución clínica.", 503);
      return Response.json({
        odontogram: normalizeOdontogram(JSON.parse(verified.data)),
        ...(savedBudget ? { budget: await budgetViewWithAuthor(savedBudget, ownerId) } : {}),
        ...(closedBudgets.length ? { updatedBudgets: closedBudgets, closedItems: settled?.closed.map(item => item.label) ?? [] } : {}),
        note: { id: verifiedNote.id, patientId, date: displayDate(verifiedNote.clinicalDate), clinicalDate: verifiedNote.clinicalDate, recordedAt: verifiedNote.recordedAt, title: verifiedNote.title, body: verifiedNote.body, backupStatus: verifiedNote.backupStatus, status: verifiedNote.status, authorName: noteAuthor.authorName, authorEmail: noteAuthor.authorEmail, mine: true },
      });
    }

    if (action === "updatePatient") {
      const nameInput = typeof input.name === "string" ? input.name.trim() : patient.name;
      const normalizedName = normalizePatientName(nameInput), storedNormalizedName = normalizePatientName(patient.name);
      const nameParts = normalizedName.split(/\s+/).filter(Boolean);
      if (nameInput.length > 180 || !normalizedName || (normalizedName !== storedNormalizedName && nameParts.length < 2)) return error("Para cambiar el nombre de una ficha existente, ingresa al menos un nombre y un apellido.");
      if (normalizedName !== storedNormalizedName) {
        const otherPatients = await db.select({ id: patients.id, name: patients.name }).from(patients).where(eq(patients.ownerId, ownerId));
        if (otherPatients.some(other => other.id !== patientId && normalizePatientName(other.name) === normalizedName)) return error("Ya hay otra ficha con ese nombre. Verifica la identidad antes de actualizar.", 409);
      }
      // Corrección explícita por voz: escritura parcial con guardia del nombre anterior y relectura.
      if (Object.prototype.hasOwnProperty.call(input, "expectedName")) {
        if (typeof input.expectedName !== "string" || input.expectedName !== patient.name) return error("El nombre registrado cambió. Reabre la ficha antes de corregir.", 409);
        if (typeof input.name !== "string" || !hasMinimumPatientName(nameInput)) return error("Indica el nombre corregido y al menos un apellido.");
        const [renamed] = await db.update(patients).set({ name: nameInput, updatedAt: now() })
          .where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId), eq(patients.name, input.expectedName))).returning({ id: patients.id });
        if (!renamed) return error("La ficha cambió antes de guardar. Reabre la ficha.", 409);
        const [verified] = await db.select({ id: patients.id, name: patients.name }).from(patients)
          .where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
        if (!verified || verified.name !== nameInput) return error("No se pudo verificar el nombre. Revisa la ficha antes de repetir.", 503);
        return Response.json({ patient: verified });
      }
      const hasPhone = Object.prototype.hasOwnProperty.call(input, "phone");
      const hasEmail = Object.prototype.hasOwnProperty.call(input, "email");
      const phone = hasPhone && typeof input.phone === "string" ? string(input.phone, 24) : patient.phone;
      const email = hasEmail && typeof input.email === "string" ? emailFromInput(string(input.email, 254)) : patient.email;
      const hasBirthDate = Object.prototype.hasOwnProperty.call(input, "birthDate");
      const birthDateCandidate = typeof input.birthDate === "string" ? input.birthDate.trim() : "";
      const birthDate = birthDateCandidate ? string(birthDateCandidate, 10) : patient.birthDate;
      if ((hasPhone && !validPhone(phone)) || (hasEmail && !validEmail(email)) || (Object.prototype.hasOwnProperty.call(input, "profile") && !profilePhonesValid(normalizeProfile(input.profile)))) return error("Revisa el teléfono y el correo electrónico.");
      if (hasBirthDate && birthDateCandidate && (birthDateCandidate.length > 10 || !validDate(birthDate) || birthDate > dateInChile() || Number(birthDate.slice(0, 4)) < Number(dateInChile().slice(0, 4)) - 125)) return error("Revisa la fecha de nacimiento.");
      // Un RUT que no cambia (el mismo que ya tiene la ficha) no se revalida: guardar alergias o antecedentes no debe fallar por él.
      const rutSent = Object.prototype.hasOwnProperty.call(input, "rut") ? string(input.rut, 30).trim() : null;
      const hasRut = rutSent !== null && rutSent !== (patient.rut ?? "").trim();
      const rutRaw = hasRut ? rutSent ?? "" : "";
      const documentType = asDocumentType(input.documentType);
      if (hasRut && rutRaw && !isValidDocument(rutRaw, documentType)) return error(isForeignType(documentType) ? `Revisa el documento de identidad. ${documentInvalidMessage(documentType)}` : "Revisa el RUN / RUT y su dígito verificador.");
      const rut = rutRaw ? storedDocument(rutRaw, documentType) : null;
      if (rut) {
        const [duplicate] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut), ne(patients.id, patientId))).limit(1);
        if (duplicate) return error("Ya existe otro paciente con ese documento de identidad.", 409);
      }
      const hasAllergies = Object.prototype.hasOwnProperty.call(input, "allergies");
      const hasHistory = Object.prototype.hasOwnProperty.call(input, "history");
      const allergies = hasAllergies ? string(input.allergies, 2000) || "Sin registrar" : patient.allergies;
      const history = hasHistory ? string(input.history, 10000) || "Sin registrar" : patient.history;
      const reasonText = typeof input.reason === "string" ? string(input.reason, 240) : "";
      const changes = { name: nameInput, birthDate, phone, email, allergies, history, updatedAt: now(), ...(hasRut ? { rut } : {}), ...(reasonText ? { reason: reasonText } : {}) };
      const [updated] = await db.update(patients).set(changes).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).returning();
      const address = Object.prototype.hasOwnProperty.call(input, "address")
        ? await saveAddress(ownerId, patientId, input.address)
        : (await loadAddresses(ownerId)).get(patientId) ?? emptyAddress();
      const hasProfile = Object.prototype.hasOwnProperty.call(input, "profile");
      // El tipo de documento (pasaporte, extranjero o RUT) se guarda en los datos adicionales cuando llega documentType.
      const profile = Object.prototype.hasOwnProperty.call(input, "documentType")
        ? await saveDocumentKind(ownerId, patientId, storedDocumentKind(documentType, Boolean(updated.rut)), documentCountryOf(input), hasProfile ? input.profile : undefined)
        : hasProfile
          ? await saveProfile(ownerId, patientId, input.profile)
          : (await loadProfiles(ownerId)).get(patientId) ?? emptyProfile();
      return Response.json({ patient: { ...updated, rut: updated.rut || "", address, profile } });
    }
    if (action === "readQuickEvolution") {
      const requestId = string(input.requestId, 80);
      if (!requestId) return error("Falta la operación a verificar.");
      const rows = await db.select({ id: evolutions.id, patientId: evolutions.patientId, requestId: evolutions.requestId,
        clinicalDate: evolutions.clinicalDate, title: evolutions.title, body: evolutions.body, status: evolutions.status })
        .from(evolutions).where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId),
          eq(evolutions.requestId, requestId))).limit(2);
      if (input.resume === true && rows.length === 1 && rows[0].status === "anulada")
        return Response.json({ error: ANNULLED_REQUEST, code: "evolution_annulled" }, { status: 409 });
      if (rows.length !== 1 || rows[0].status !== "vigente") return error("La evolución no se pudo identificar como vigente.", 409);
      const [chart] = await db.select({ data: toothStatuses.data }).from(toothStatuses)
        .where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
      const odontogram = normalizeOdontogram(chart ? JSON.parse(chart.data) : {});
      const events = (odontogram.history ?? [])
        .filter(event => event.sourceEvolutionId === rows[0].id && event.sourceActionId?.startsWith("evolve:"));
      // Al recuperar una respuesta perdida, también hay que refrescar la pieza en pantalla.
      return Response.json({ note: rows[0], events, ...(input.resume === true ? { odontogram } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (action === "addNote") {
      const title = string(input.title, 180) || "Evolución clínica", body = string(input.body, 30000);
      if (!body) return error("Escribe o dicta el registro clínico.");
      const t = now(), today = dateInChile();
      const dateInput = string(input.clinicalDate, 10);
      if (!attentionDateOk(dateInput)) return error("Revisa la fecha de atención: no puede ser futura.");
      const clinicalDate = dateInput || today;
      const requestId = string(input.requestId, 80) || null;
      if (requestId) {
        const [existing] = await db.select().from(evolutions).where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.requestId, requestId)));
        if (existing && existing.patientId !== patientId) return error("Esta solicitud pertenece a otra ficha.", 409);
        if (existing && existing.status === "anulada") return error(ANNULLED_REQUEST, 409);
        if (existing && (existing.title !== title || existing.body !== body || existing.clinicalDate !== clinicalDate))
          return error("La operación anterior ya guardó otra versión. Revisa la evolución antes de continuar.", 409);
        if (existing) return Response.json({ note: { id: existing.id, patientId: existing.patientId, date: displayDate(existing.clinicalDate), clinicalDate: existing.clinicalDate, recordedAt: existing.recordedAt, title: existing.title, body: existing.body, backupStatus: existing.backupStatus } });
      }
      const [[n]] = await db.batch([db.insert(evolutions).values({ ownerId, patientId, clinicalDate, recordedAt: t, title, body, requestId, backupStatus: "not_configured" }).returning(), (await authorStatement(db, ownerId)).statement]);
      let chart;
      // `chartHandled`: quien guarda aplica enseguida sus propios cambios ligados a esta evolución («Evolucionar pieza»);
      // no se vuelve a deducir del texto.
      if (input.chartHandled !== true) {
        try { chart = await syncInstalledImplants(ownerId, patientId, body, t, n.id, clinicalDate); }
        catch { chart = { updatedTeeth: [], odontogram: null, warning: "Evolución guardada; revisa el odontograma, cuya actualización no pudo verificarse." }; }
      }
      // Lo que esta evolución registra en otra especialidad (sesión/control de endodoncia): si se borra o anula, se deshace.
      const link = input.link && typeof input.link === "object" ? input.link as Record<string, unknown> : null;
      if (link && LINK_KINDS.includes(link.kind as LinkKind) && link.kind !== "perio" && typeof link.ref === "string" && /^[\w-]{1,60}:[\w-]{1,60}$/.test(link.ref)) {
        await addLink(ownerId, patientId, n.id, link.kind as LinkKind, link.ref).catch(() => undefined);
      }
      return Response.json({ note: { id: n.id, patientId, date: displayDate(clinicalDate), clinicalDate, recordedAt: t, title, body, backupStatus: n.backupStatus }, chart }, { status: 201 });
    }
    if (action === "updateEvolution") {
      // El dentista corrige a mano lo que el dictado o la IA entendió mal. Queda el texto anterior en un historial de ediciones.
      const evolutionId = Number(input.evolutionId);
      if (!Number.isSafeInteger(evolutionId) || evolutionId <= 0) return error("Evolución inválida.");
      const title = string(input.title, 180) || "Evolución clínica", body = string(input.body, 30000);
      if (!body) return error("La evolución no puede quedar vacía.");
      const [note] = await db.select().from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      if (note.status === "anulada") return error("Una evolución anulada no se puede editar.", 409);
      if (input.expectedBody !== undefined && input.expectedBody !== note.body) return error("La evolución cambió desde que Niza la leyó. Vuelve a leerla antes de corregir.", 409);
      if (!await mayChangeEvolution(ownerId, evolutionId)) return error(NOT_AUTHOR, 403);
      if (note.title === title && note.body === body) return Response.json({ note: { id: note.id, patientId, title, body }, unchanged: true });
      const viewer = await getChatGPTUser();
      const t = now();
      const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown> }; run(): Promise<unknown> } } }).DB;
      if (!raw) return error("La base de datos no está disponible.", 500);
      await raw.prepare("CREATE TABLE IF NOT EXISTS evolution_edits (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, evolution_id INTEGER NOT NULL, previous_title TEXT NOT NULL, previous_body TEXT NOT NULL, edited_by TEXT NOT NULL, edited_at TEXT NOT NULL)").run();
      const updated = await db.update(evolutions).set({ title, body }).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId), eq(evolutions.status, "vigente"), input.expectedBody !== undefined ? eq(evolutions.body, note.body) : undefined)).returning({ id: evolutions.id });
      if (!updated.length) return error("La evolución cambió desde que Niza la leyó. Vuelve a leerla antes de corregir.", 409);
      await raw.prepare("INSERT INTO evolution_edits (owner_id, patient_id, evolution_id, previous_title, previous_body, edited_by, edited_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(ownerId, patientId, evolutionId, note.title, note.body, viewer?.email || ownerId, t).run();
      return Response.json({ note: { id: evolutionId, patientId, title, body }, editedAt: t });
    }
    if (action === "annulEvolution") {
      // Ley 20.584: no se borra. Se marca anulada con motivo, fecha y autor; opcionalmente se guarda la que la reemplaza.
      const evolutionId = Number(input.evolutionId);
      if (!Number.isSafeInteger(evolutionId) || evolutionId <= 0) return error("Evolución inválida.");
      const reason = string(input.reason, 500);
      if (reason.length < 3) return error("Escribe el motivo de la anulación.");
      const replacementBody = string(input.replacementBody, 30000);
      const replacementTitle = string(input.replacementTitle, 180) || "Evolución clínica";
      const [note] = await db.select().from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      if ((input.expectedBody !== undefined && (typeof input.expectedBody !== "string" || input.expectedBody !== cleanStoredNoteBody(note.body))) ||
          (input.expectedTitle !== undefined && input.expectedTitle !== note.title)) return error("La evolución cambió. Vuelve a leerla antes de continuar.", 409);
      if (note.status === "anulada") return error("Esta evolución ya estaba anulada.", 409);
      if (!await mayChangeEvolution(ownerId, evolutionId)) return error(NOT_AUTHOR, 403);
      const viewer = await getChatGPTUser();
      const t = now(), annulledBy = viewer?.email || ownerId;
      const annul = db.update(evolutions).set({ status: "anulada", annulledAt: t, annulledBy, annulReason: reason }).where(and(eq(evolutions.id, evolutionId), eq(evolutions.ownerId, ownerId), eq(evolutions.status, "vigente")));
      let replacement: typeof evolutions.$inferSelect | undefined;
      if (replacementBody) {
        const clinicalDate = dateInChile();
        const [, inserted] = await db.batch([annul, db.insert(evolutions).values({ ownerId, patientId, clinicalDate, recordedAt: t, title: replacementTitle, body: replacementBody, replacesId: evolutionId, backupStatus: "not_configured" }).returning(), (await authorStatement(db, ownerId)).statement]);
        replacement = inserted[0];
      } else await annul;
      const revertedTeeth = await revertChartOf(db, ownerId, patientId, evolutionId).catch(() => null);
      const revertedLinks = await revertLinkedRecords(db, ownerId, patientId, evolutionId).catch(() => null);
      let chart;
      if (replacement) {
        try { chart = await syncInstalledImplants(ownerId, patientId, replacementBody, t, replacement.id, replacement.clinicalDate); }
        catch { chart = { updatedTeeth: [], odontogram: null, warning: "Evolución guardada; revisa el odontograma, cuya actualización no pudo verificarse." }; }
      }
      return Response.json({
        annulled: { id: evolutionId, status: "anulada", annulledAt: t, annulledBy, annulReason: reason },
        revertedTeeth,
        revertedLinks,
        ...(replacement ? { note: { id: replacement.id, patientId, date: displayDate(replacement.clinicalDate), clinicalDate: replacement.clinicalDate, recordedAt: t, title: replacement.title, body: replacement.body, backupStatus: replacement.backupStatus, status: "vigente", replacesId: evolutionId }, chart } : {}),
      });
    }
    if (action === "deleteEvolution") {
      // «Error del sistema»: la evolución sale de la ficha, pero NO se destruye (Ley 20.584: la ficha se conserva).
      // Antes de quitarla se archiva una copia íntegra (texto, fechas, autor de la acción, diagnósticos) en evolution_removals,
      // que sirve además de registro de auditoría. Los cambios de odontograma ligados se deshacen (revertChartOf). Pagos, citas y presupuestos no se tocan.
      const evolutionId = Number(input.evolutionId);
      if (!Number.isSafeInteger(evolutionId) || evolutionId <= 0) return error("Evolución inválida.");
      if (input.confirm !== "eliminar") return error("Falta confirmar la eliminación.");
      const replacementBody = string(input.replacementBody, 30000);
      const replacementTitle = string(input.replacementTitle, 180) || "Evolución clínica";
      const [note] = await db.select({ id: evolutions.id, body: evolutions.body, title: evolutions.title }).from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      if ((input.expectedBody !== undefined && (typeof input.expectedBody !== "string" || input.expectedBody !== cleanStoredNoteBody(note.body))) ||
          (input.expectedTitle !== undefined && input.expectedTitle !== note.title)) return error("La evolución cambió. Vuelve a leerla antes de continuar.", 409);
      if (!await mayChangeEvolution(ownerId, evolutionId)) return error(NOT_AUTHOR, 403);
      const t = now();
      const archived = await archiveEvolution(ownerId, patientId, evolutionId, (await getChatGPTUser())?.email || ownerId, t);
      if (!archived) return error("No se pudo guardar la copia de respaldo de la evolución; no se quitó de la ficha.", 500);
      const removeTags = db.delete(evolutionDiagnoses).where(and(eq(evolutionDiagnoses.evolutionId, evolutionId), eq(evolutionDiagnoses.ownerId, ownerId)));
      const removeNote = db.delete(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId)));
      let replacement: typeof evolutions.$inferSelect | undefined;
      if (replacementBody) {
        const [, , inserted] = await db.batch([removeTags, removeNote, db.insert(evolutions).values({ ownerId, patientId, clinicalDate: dateInChile(), recordedAt: t, title: replacementTitle, body: replacementBody, backupStatus: "not_configured" }).returning(), (await authorStatement(db, ownerId)).statement]);
        replacement = inserted[0];
      } else await db.batch([removeTags, removeNote]);
      const revertedTeeth = await revertChartOf(db, ownerId, patientId, evolutionId).catch(() => null);
      const revertedLinks = await revertLinkedRecords(db, ownerId, patientId, evolutionId).catch(() => null);
      let chart;
      if (replacement) {
        try { chart = await syncInstalledImplants(ownerId, patientId, replacementBody, t, replacement.id, replacement.clinicalDate); }
        catch { chart = { updatedTeeth: [], odontogram: null, warning: "Evolución guardada; revisa el odontograma, cuya actualización no pudo verificarse." }; }
      }
      return Response.json({
        deleted: { id: evolutionId },
        revertedTeeth,
        revertedLinks,
        ...(replacement ? { note: { id: replacement.id, patientId, date: displayDate(replacement.clinicalDate), clinicalDate: replacement.clinicalDate, recordedAt: t, title: replacement.title, body: replacement.body, backupStatus: replacement.backupStatus, status: "vigente" }, chart } : {}),
      });
    }
    if (action === "removeToothEvolution") {
      // La pieza quedó sin nada registrado y el profesional pide quitar su evolución: salen sus hitos y las notas creadas
      // solo para esa pieza. Todo se archiva en evolution_removals y se aplica en un único lote: o sale todo o no sale nada.
      const tooth = Number(input.tooth);
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth)) return error("Pieza dental inválida.");
      if (input.confirm !== "eliminar") return error("Falta confirmar la eliminación.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      if (!isToothBlank(data, tooth)) return error("La pieza todavía tiene registros; quítalos antes de borrar su evolución.", 409);
      const rows = await db.select().from(evolutions).where(and(eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId)));
      const tags = await db.select({ evolutionId: evolutionDiagnoses.evolutionId, tooth: evolutionDiagnoses.tooth }).from(evolutionDiagnoses).where(and(eq(evolutionDiagnoses.ownerId, ownerId), eq(evolutionDiagnoses.patientId, patientId)));
      const { own } = toothNotes(rows.map(row => ({ ...row, diagnoses: tags.filter(tag => tag.evolutionId === row.id) })), tooth, data.history ?? []);
      const ids = own.map(note => note.id);
      const events = removableEvents(data, tooth, ids, rows);
      // Se quita exactamente lo que el profesional vio y confirmó.
      const same = (seen: unknown, now: Array<string | number>) => Array.isArray(seen) && JSON.stringify(seen.map(String).sort()) === JSON.stringify(now.map(String).sort());
      if (!ids.length || !same(input.evolutionIds, ids) || !same(input.eventIds, events.map(event => event.id))) return error("La evolución de la pieza cambió mientras confirmabas. Revisa la ficha y vuelve a intentarlo.", 409);
      for (const id of ids) {
        if (!await mayChangeEvolution(ownerId, id)) return error(NOT_AUTHOR, 403);
        if (await hasLinks(ownerId, patientId, id)) return error("Una de estas evoluciones registró datos en el endograma o el periodontograma: elimínala desde Evoluciones.", 409);
      }
      const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): unknown; run(): Promise<unknown> }; batch(statements: unknown[]): Promise<unknown> } }).DB;
      if (!raw) return error("No se pudo guardar la copia de respaldo; no se quitó nada.", 500);
      const t = now(), removedBy = (await getChatGPTUser())?.email || ownerId;
      const gone = new Set(events.map(event => event.id));
      const next = { ...data, history: (data.history ?? []).filter(event => !gone.has(event.id)) };
      await raw.prepare(EVOLUTION_REMOVALS_DDL).run();
      await raw.batch([
        ...ids.map(id => raw.prepare(EVOLUTION_REMOVALS_COPY).bind(removedBy, t, id, ownerId, patientId)),
        ...(events.length ? [raw.prepare("INSERT INTO evolution_removals (owner_id, patient_id, evolution_id, recorded_at, title, body, diagnoses, reason, removed_by, removed_at) VALUES (?, ?, 0, ?, ?, ?, '[]', 'historial de pieza', ?, ?)")
          .bind(ownerId, patientId, t, `Historial de la pieza FDI ${Math.floor(tooth / 10)}.${tooth % 10}`, JSON.stringify(events), removedBy, t)] : []),
        ...ids.map(id => raw.prepare("DELETE FROM evolution_diagnoses WHERE evolution_id = ? AND owner_id = ?").bind(id, ownerId)),
        ...ids.map(id => raw.prepare("DELETE FROM evolutions WHERE id = ? AND owner_id = ? AND patient_id = ?").bind(id, ownerId, patientId)),
        ...(old ? [raw.prepare("UPDATE tooth_statuses SET data = ?, updated_at = ? WHERE owner_id = ? AND patient_id = ?").bind(JSON.stringify(next), t, ownerId, patientId)] : []),
      ]);
      return Response.json({ removed: ids });
    }
    if (action === "setEvolutionDiagnoses") {
      // Reemplaza las etiquetas confirmadas de una evolución (idempotente: reenviar deja lo mismo).
      const evolutionId = Number(input.evolutionId);
      if (!Number.isSafeInteger(evolutionId) || evolutionId <= 0) return error("Evolución inválida.");
      const parsed = sanitizeDiagnosisTags(input.tags);
      if ("error" in parsed) return error(parsed.error);
      const [note] = await db.select().from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      if (note.status === "anulada") return error(ANNULLED_REQUEST, 409);
      if (!await mayChangeEvolution(ownerId, evolutionId)) return error(NOT_AUTHOR, 403);
      const t = now();
      const remove = db.delete(evolutionDiagnoses).where(and(eq(evolutionDiagnoses.evolutionId, evolutionId), eq(evolutionDiagnoses.ownerId, ownerId)));
      const inserts = parsed.tags.map(tag => db.insert(evolutionDiagnoses).values({ ownerId, patientId, evolutionId, code: tag.code, title: tag.title, tooth: tag.tooth, findings: tag.findings, evidence: tag.evidence, origin: tag.origin, suggestedFrom: tag.suggestedFrom, createdAt: t }));
      await db.batch([remove, ...inserts]);
      const toothTags = parsed.tags.filter(tag => typeof tag.tooth === "number" && Number.isSafeInteger(tag.tooth) && allowedTeeth.has(tag.tooth));
      if (toothTags.length) {
        const [oldChart] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
        const data = normalizeOdontogram(oldChart ? JSON.parse(oldChart.data) : {});
        let addedDiagnosis = false;
        for (const tag of toothTags) {
          const tooth = tag.tooth;
          if (typeof tooth !== "number") continue;
          const sourceActionId = ("diagnosis:" + tooth + ":" + tag.code + ":" + (tag.findings || tag.title)).slice(0, 180);
          if (data.history?.some(event => event.sourceEvolutionId === evolutionId && event.sourceActionId === sourceActionId)) continue;
          const before = toothHistorySnapshot(data, tooth);
          const previousCount = data.history?.length ?? 0;
          appendToothHistory(data, tooth, "diagnosis", before, {
            recordedAt: t, clinicalDate: note.clinicalDate, source: "evolution", sourceEvolutionId: evolutionId,
            sourceActionId, title: tag.title, detail: tag.findings || tag.evidence,
          });
          if ((data.history?.length ?? 0) > previousCount) addedDiagnosis = true;
        }
        if (addedDiagnosis) {
          await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt: t })
            .onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt: t } });
        }
      }
      const saved = await db.select().from(evolutionDiagnoses).where(and(eq(evolutionDiagnoses.evolutionId, evolutionId), eq(evolutionDiagnoses.ownerId, ownerId))).orderBy(evolutionDiagnoses.id);
      return Response.json({ evolutionId, diagnoses: saved.map(diagnosisView) });
    }
    if (action === "syncEvolutionOdontogram") {
      const evolutionId = Number(input.evolutionId);
      if (!Number.isSafeInteger(evolutionId) || evolutionId <= 0) return error("Evolución inválida.");
      const [note] = await db.select().from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      const chart = await syncInstalledImplants(ownerId, patientId, note.body, note.recordedAt, note.id, note.clinicalDate);
      return Response.json({ chart });
    }
    if(action==="resolveBudgetCreation"){
      const key=string(input.creationRequestId,36);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key))return error("Identificador de guardado inválido.");
      // Explicitly cancel only a missing key. If an earlier request commits first, recover its folio instead.
      if(input.cancelMissing===true)await db.insert(budgetCreationRequests).values({ownerId,patientId,requestId:key,budgetId:0,createdAt:now()}).onConflictDoNothing();
      const [record]=await db.select().from(budgetCreationRequests).where(and(eq(budgetCreationRequests.ownerId,ownerId),eq(budgetCreationRequests.requestId,key))).limit(1);
      if(!record)return Response.json({creationStatus:"missing"});
      if(record.patientId!==patientId)return error("Esta solicitud corresponde a otra ficha.",409);
      if(record.budgetId===0)return Response.json({creationStatus:"cancelled"});
      const [saved]=await db.select().from(budgets).where(and(eq(budgets.ownerId,ownerId),eq(budgets.patientId,patientId),eq(budgets.id,record.budgetId))).limit(1);
      return saved?Response.json({creationStatus:"committed",budget:await budgetViewWithAuthor(saved,ownerId)}):Response.json({creationStatus:"archived",budgetId:record.budgetId});
    }
    const createFromItems = action === "addBudgetItems" && (input.budgetId === undefined || input.budgetId === null || input.budgetId === "");
    if (action === "addBudget" || createFromItems) {
      const creationRequestId = string(input.creationRequestId, 36);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(creationRequestId)) return error("Falta una clave segura de guardado. Actualiza la aplicación antes de crear el presupuesto.",409);
      const title = string(input.title, 180) || (createFromItems ? "Presupuesto" : "");
      const rawItems = input.items === undefined ? [{ label: string(input.label, 180), amount: Number(input.amount), code: string(input.code, 7) }] : input.items;
      const items = normalizeBudgetItems(rawItems, createFromItems || input.allowUndefinedValues === true);
      if (!title || !items) return error("Revisa el nombre del plan y cada prestación, su fase, valor y descuento.");
      if (createFromItems && input.parentBudgetId != null && input.parentBudgetId !== "") return error("Un presupuesto creado desde prestaciones no puede ser una alternativa.");
      const recoverCreation=async():Promise<Response|null>=>{
        const [record]=await db.select().from(budgetCreationRequests).where(and(eq(budgetCreationRequests.ownerId,ownerId),eq(budgetCreationRequests.requestId,creationRequestId))).limit(1);
        if(!record)return null;
        if(record.patientId!==patientId)return error("Esta solicitud corresponde a otra ficha.",409);
        if(record.budgetId===0)return error("Esta solicitud fue cancelada. Inicia un nuevo guardado.",409);
        const [prior]=await db.select().from(budgets).where(and(eq(budgets.ownerId,ownerId),eq(budgets.patientId,patientId),eq(budgets.id,record.budgetId))).limit(1);
        if(!prior)return error("El presupuesto número "+record.budgetId+" ya fue creado y luego archivado o eliminado. No se creará otro automáticamente.",409);
        if(prior.title!==title||!sameBudgetContents(decodeBudgetData(prior.items).items,items)||decodeBudgetData(prior.items).parentBudgetId!==(input.parentBudgetId==null||input.parentBudgetId===""?null:Number(input.parentBudgetId)))return error("La solicitud ya creó el presupuesto número "+prior.id+". Su contenido difiere del borrador actual. Revisa el folio antes de crear otro.",409);
        return Response.json({budget:await budgetViewWithAuthor(prior,ownerId),replayed:true});
      };
      const prior=await recoverCreation();if(prior)return prior;
      const parentBudgetId = input.parentBudgetId === undefined || input.parentBudgetId === null || input.parentBudgetId === "" ? null : Number(input.parentBudgetId);
      const alternativeGuards: ReturnType<typeof makeAlternativeGuard>[] = [];
      function makeAlternativeGuard(parent: typeof budgets.$inferSelect) {
        return db.select({checked:sql<number>`CASE WHEN EXISTS (SELECT 1 FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND id=${parent.id} AND title=${parent.title} AND items=${parent.items} AND status=${parent.status}) AND NOT EXISTS (SELECT 1 FROM payments WHERE owner_id=${ownerId} AND patient_id=${patientId} AND budget_id=${parent.id}) AND (SELECT COUNT(*) FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND json_extract(items,'$.version')=1 AND json_type(items,'$.isAlternative')='true' AND CAST(json_extract(items,'$.parentBudgetId') AS INTEGER)=${parent.id})<12 THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`);
      }
      if (parentBudgetId !== null) {
        if (!Number.isSafeInteger(parentBudgetId) || parentBudgetId < 1) return error("Plan principal inválido.");
        const [parent] = await db.select().from(budgets).where(and(eq(budgets.id, parentBudgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId))).limit(1);
        if (!parent) return error("Plan principal no encontrado en esta ficha.", 404);
        const parentData = decodeBudgetData(parent.items);
        if (parentData.isAlternative) return error("Una alternativa debe vincularse a un plan principal.", 409);
        const [linkedPayment] = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, parent.id))).limit(1);
        if (linkedPayment) return error("No se pueden crear alternativas después de registrar abonos en el plan principal.", 409);
        const patientBudgets = await db.select().from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId)));
        const alternativeCount = patientBudgets.filter(row => {
          const data = decodeBudgetData(row.items);
          return data.isAlternative && data.parentBudgetId === parent.id;
        }).length;
        if (alternativeCount >= 12) return error("Este plan ya tiene el máximo de 12 alternativas.", 409);
        alternativeGuards.push(makeAlternativeGuard(parent));
      }
      const t = now();
      const itemsData = encodeBudgetData(withBudgetItemIds(items), { isAlternative: parentBudgetId !== null, parentBudgetId });
      // La fecha de la atención dictada (hoy o pasada) es la del presupuesto.
      const budgetDate = string(input.clinicalDate, 10);
      const createdAt = /^\d{4}-\d{2}-\d{2}$/.test(budgetDate) && !Number.isNaN(Date.parse(budgetDate)) && budgetDate <= t.slice(0, 10) ? `${budgetDate}T12:00:00.000Z` : t;
      const insert=db.insert(budgets).values({ownerId,patientId,title,items:itemsData,status:"Borrador",createdAt,creationRequestId}).returning();
      const author=(await budgetAuthorStatement(db,ownerId)).statement;
      try{
        const receipt=db.insert(budgetCreationRequests).values({ownerId,patientId,requestId:creationRequestId,budgetId:sql<number>`(SELECT id FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND creation_request_id=${creationRequestId})`,createdAt:t});
        const guard=alternativeGuards[0];
        const [b]=guard
          ? (await db.batch([guard,insert,author,receipt]))[1]
          : (await db.batch([insert,author,receipt]))[0];
        return Response.json({budget:await budgetViewWithAuthor(b,ownerId)},{status:201});
      }catch(e){const winner=await recoverCreation();if(winner)return winner;if(String(e).includes("integer overflow"))return error("El plan principal, sus abonos o alternativas cambiaron. Actualiza la ficha antes de crear otra alternativa.",409);throw e;}
    }
    if (action === "updateBudget") {
      const budgetId = Number(input.budgetId), title = string(input.title, 180);
      const rawItems = input.items === undefined ? [{ label: string(input.label, 180), amount: Number(input.amount) }] : input.items;
      const items = normalizeBudgetItems(rawItems, input.allowUndefinedValues === true);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1 || !title || !items) return error("Revisa el nombre del plan y cada prestación, su fase, valor y descuento.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if (!(await budgetAccess(ownerId, budgetId)).editable) return error(NOT_BUDGET_OWNER, 403);
      const relationship = decodeBudgetData(existing.items);
      if (typeof input.expectedBudgetVersion !== "string" || input.expectedBudgetVersion !== budgetVersionData({title:existing.title,status:existing.status,...relationship})) return error("El presupuesto cambió desde que lo abriste. Revisa la versión actual antes de guardar.",409);
      if(!preservesBudgetClinicalHistory(relationship.items,items))return error("No se puede cambiar ni borrar la identidad o historial de una prestación iniciada o realizada desde el editor de presupuesto. Conserva su historial; puedes modificar precio y etapa.",409);
      const updatedTotal = budgetTotals(items).total;
      const linkedPayments = await db.select({ amount: payments.amount }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, budgetId)));
      if (linkedPayments.length && !preservesPaidBudgetRows(relationship.items, items)) return error("Este plan tiene abonos. Para conservar sus asignaciones, mantén las prestaciones originales en su posición; puedes editar precios y etapas o agregar prestaciones al final.", 409);
      const paid = linkedPayments.reduce((sum, payment) => sum + payment.amount, 0);
      if (updatedTotal < budgetTotals(relationship.items).total && updatedTotal < paid) return error("El total del plan no puede quedar por debajo de los pagos ya registrados. Revisa los abonos antes de reducirlo.", 409);
      const [b] = await db.update(budgets).set({ title, items: encodeBudgetData(withBudgetItemIds(items), relationship) }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status),sql`(SELECT COUNT(*) FROM payments WHERE owner_id = ${ownerId} AND patient_id = ${patientId} AND budget_id = ${budgetId}) = ${linkedPayments.length}`,sql`(SELECT COALESCE(SUM(amount),0) FROM payments WHERE owner_id = ${ownerId} AND patient_id = ${patientId} AND budget_id = ${budgetId}) = ${paid}`)).returning();
      if(!b)return error("El presupuesto o sus abonos cambiaron durante el guardado. Revisa la versión actual.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "setBudgetStatus") {
      // «Alta» es la única marca manual del estado del plan; el resto (sin iniciar, en tratamiento, terminado, expirado) se calcula.
      const budgetId = Number(input.budgetId), alta = input.alta === true;
      if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if(input.expectedBudgetVersion!==undefined&&(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:existing.title,status:existing.status,...decodeBudgetData(existing.items)})))return error("El presupuesto cambió desde que lo abriste. Actualiza la ficha antes de continuar.",409);
      if (!(await budgetAccess(ownerId, budgetId)).editable) return error(NOT_BUDGET_OWNER, 403);
      const [b] = await db.update(budgets).set({ status: alta ? "Alta" : "Borrador" }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status))).returning();
      if(!b)return error("El presupuesto cambió durante la operación. Actualiza la ficha antes de continuar.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "deleteBudget") {
      // El presupuesto (con sus alternativas) pasa a la papelera por 30 días; no se borra de inmediato.
      const budgetId = Number(input.budgetId);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
      const trash = trashDb();
      if (!trash) return error("No se pudo usar la papelera; el presupuesto no se eliminó.", 503);
      const ids = await budgetGroup(trash, ownerId, patientId, budgetId);
      if (!ids.length) return error("Presupuesto no encontrado.", 404);
      for (const id of ids) if (!(await budgetAccess(ownerId, id)).editable) return error(NOT_BUDGET_OWNER, 403);
      if (await hasPayments(trash, ownerId, ids)) return error("Este presupuesto tiene abonos registrados: no se puede eliminar, para no dejar pagos sin plan.", 409);
      await purgeBudgetTrash(trash, ownerId);
      try{await trashBudgets(trash, ownerId, patientId, ids, (await getChatGPTUser())?.email ?? "");}catch(e){if(e instanceof BudgetTrashConflict)return error(e.message,409);throw e;}
      return Response.json({ removedBudgetIds: ids });
    }
    if (action === "listBudgetTrash") {
      const trash = trashDb();
      if (!trash) return error("No se pudo abrir la papelera.", 503);
      await purgeBudgetTrash(trash, ownerId);
      const now = new Date();
      return Response.json({ trash: (await listBudgetTrash(trash, ownerId, patientId)).map(row => {
        const data = decodeBudgetData(row.items);
        return { id: row.budget_id, groupId: row.group_id, title: row.title, total: budgetTotals(data.items).total, isAlternative: data.isAlternative, deletedAt: row.deleted_at, daysLeft: trashDaysLeft(row.deleted_at, now) };
      }) });
    }
    if (action === "restoreBudget") {
      const budgetId = Number(input.budgetId);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
      const trash = trashDb();
      if (!trash) return error("No se pudo abrir la papelera.", 503);
      await purgeBudgetTrash(trash, ownerId);
      // Se restaura el grupo completo: hace falta permiso sobre cada uno, igual que para eliminarlo.
      for (const id of await trashGroup(trash, ownerId, patientId, budgetId)) if (!(await budgetAccess(ownerId, id)).editable) return error(NOT_BUDGET_OWNER, 403);
      const result = await restoreBudgets(trash, ownerId, patientId, budgetId);
      if ("reason" in result) return error(result.reason, 409);
      const rows = (await db.select().from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId)))).filter(row => result.ids.includes(row.id));
      return Response.json({ budgets: await Promise.all(rows.map(row => budgetViewWithAuthor(row, ownerId))) });
    }
    if (action === "removeBudgetItem") {
      // Quita una prestación del plan (ej. desde el odontograma). No deja el total bajo lo ya abonado.
      const budgetId = Number(input.budgetId), index = Number(input.index);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1 || !Number.isInteger(index) || index < 0) return error("Prestación inválida.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if(input.expectedBudgetVersion!==undefined&&(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:existing.title,status:existing.status,...decodeBudgetData(existing.items)})))return error("El presupuesto cambió desde que lo abriste. Actualiza la ficha antes de continuar.",409);
      if (!(await budgetAccess(ownerId, budgetId)).editable) return error(NOT_BUDGET_OWNER, 403);
      const data = decodeBudgetData(existing.items);
      if (index >= data.items.length) return error("La prestación ya no existe en este plan.", 404);
      if(hasBudgetClinicalHistory(data.items[index]))return error("Esta prestación tiene historial clínico. No se puede quitar silenciosamente desde el presupuesto.",409);
      const items = data.items.filter((_, itemIndex) => itemIndex !== index);
      const linkedPayments = await db.select({ amount: payments.amount }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, budgetId)));
      const paid = linkedPayments.reduce((sum, payment) => sum + payment.amount, 0);
      if (!items.length) {
        // Era la única prestación: el plan queda vacío y se elimina completo (los planes que nacen de un dictado suelen tener una sola).
        if (linkedPayments.length) return error("Este plan tiene abonos registrados; no se puede eliminar. Revisa los abonos antes.", 409);
        const trash = trashDb();
        if (!trash) return error("No se pudo usar la papelera; el plan no se eliminó.", 503);
        // Con alternativas se elimina desde su tarjeta, que avisa que se van juntas.
        if ((await budgetGroup(trash, ownerId, patientId, budgetId)).length > 1) return error("Es la única prestación de un plan con alternativas: elimínalo con el botón «Eliminar» de su tarjeta.", 409);
        try{await trashBudgets(trash, ownerId, patientId, [budgetId], (await getChatGPTUser())?.email ?? "");}catch(e){if(e instanceof BudgetTrashConflict)return error(e.message,409);throw e;}
        return Response.json({ removedBudgetId: budgetId });
      }
      if (linkedPayments.length && !preservesPaidBudgetRows(data.items, items)) return error("Este plan tiene abonos. Quitar una prestación podría cambiar su asignación; revisa los abonos antes.", 409);
      if (budgetTotals(items).total < paid) return error("Al quitar esta prestación el total quedaría bajo los pagos ya registrados. Revisa los abonos antes.", 409);
      const [b] = await db.update(budgets).set({ items: encodeBudgetData(items, data) }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status),sql`(SELECT COUNT(*) FROM payments WHERE owner_id=${ownerId} AND patient_id=${patientId} AND budget_id=${budgetId})=${linkedPayments.length}`,sql`(SELECT COALESCE(SUM(amount),0) FROM payments WHERE owner_id=${ownerId} AND patient_id=${patientId} AND budget_id=${budgetId})=${paid}`)).returning();
      if(!b)return error("El presupuesto cambió durante la operación. Actualiza la ficha antes de continuar.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "setBudgetItemDone") {
      const budgetId = Number(input.budgetId), index = Number(input.index);
      const done = input.done === true;
      const doneOn = typeof input.doneOn === "string" ? input.doneOn : "";
      if (!Number.isSafeInteger(budgetId) || budgetId < 1 || !Number.isInteger(index) || index < 0) return error("Prestación inválida.");
      if (done && !validIsoDate(doneOn)) return error("Indica la fecha en que se realizó la prestación.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if(input.expectedBudgetVersion!==undefined&&(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:existing.title,status:existing.status,...decodeBudgetData(existing.items)})))return error("El presupuesto cambió desde que lo abriste. Actualiza la ficha antes de continuar.",409);
      const data = decodeBudgetData(existing.items);
      if (data.isAlternative) return error("Las alternativas son solo cotizaciones; establece esta opción como plan principal para registrar avances.", 409);
      if (index >= data.items.length) return error("La prestación ya no existe en este plan.", 404);
      const items = data.items.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        const { doneOn: _previous, ...rest } = item;
        return done ? { ...rest, doneOn } : rest;
      });
      const [b] = await db.update(budgets).set({ items: encodeBudgetData(items, data) }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status))).returning();
      if(!b)return error("El presupuesto cambió durante la operación. Actualiza la ficha antes de continuar.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "saveEvolutionPieces") {
      const evolutionId = Number(input.evolutionId);
      const pieces = sanitizeChips(input.pieces);
      if (!Number.isSafeInteger(evolutionId) || evolutionId < 1) return error("Evolución inválida.");
      const [note] = await db.select({ id: evolutions.id }).from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId)));
      if (!note) return error("Evolución no encontrada en esta ficha.", 404);
      const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown> }; run(): Promise<unknown> } } }).DB;
      if (!raw) return error("La base de datos no está disponible.", 500);
      await raw.prepare(EVOLUTION_PIECES_DDL).run();
      await raw.prepare("INSERT INTO evolution_pieces (owner_id, evolution_id, pieces, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, evolution_id) DO UPDATE SET pieces = excluded.pieces, updated_at = excluded.updated_at").bind(ownerId, evolutionId, JSON.stringify(pieces), now()).run();
      return Response.json({ evolutionId, pieces });
    }
    if (action === "setBudgetItemStatus") {
      // Estado del ítem como en Dentalsoft: Pendiente / Iniciada / Terminada (con fecha) / Desevolución.
      const budgetId = Number(input.budgetId), index = Number(input.index);
      const status = typeof input.status === "string" ? input.status : "";
      const date = typeof input.date === "string" ? input.date : "";
      if (!Number.isSafeInteger(budgetId) || budgetId < 1 || !Number.isInteger(index) || index < 0) return error("Prestación inválida.");
      if (!(ITEM_STATUSES as readonly string[]).includes(status)) return error("Estado inválido.");
      if ((status === "iniciada" || status === "terminada") && !validIsoDate(date)) return error("Indica la fecha del avance.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if(input.expectedBudgetVersion!==undefined&&(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:existing.title,status:existing.status,...decodeBudgetData(existing.items)})))return error("El presupuesto cambió desde que lo abriste. Actualiza la ficha antes de continuar.",409);
      const data = decodeBudgetData(existing.items);
      if (data.isAlternative) return error("Las alternativas son solo cotizaciones; establece esta opción como plan principal para registrar avances.", 409);
      if (index >= data.items.length) return error("La prestación ya no existe en este plan.", 404);
      const professional = string(input.professional, 80);
      const items = data.items.map((item, itemIndex) => itemIndex !== index ? item : { ...withItemStatus(item, status as ItemStatus, date || now().slice(0, 10)), ...(professional ? { professional } : {}) });
      const [b] = await db.update(budgets).set({ items: encodeBudgetData(items, data) }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status))).returning();
      if(!b)return error("El presupuesto cambió durante la operación. Actualiza la ficha antes de continuar.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "addBudgetItems") {
      // «Presupuestar» desde la evolución: agrega ítems a un presupuesto abierto (no alternativa) o crea uno nuevo.
      const items = normalizeBudgetItems(input.items, true);
      if (!items || !items.length) return error("Revisa las prestaciones a presupuestar.");
      const budgetId = input.budgetId === undefined || input.budgetId === null || input.budgetId === "" ? null : Number(input.budgetId);
      if (budgetId === null || !Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
      const [existing] = await db.select().from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!existing) return error("Presupuesto no encontrado.", 404);
      if (!(await budgetAccess(ownerId, budgetId)).editable) return error(NOT_BUDGET_OWNER, 403);
      const data = decodeBudgetData(existing.items);
      if(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:existing.title,status:existing.status,...data}))return error("El presupuesto cambió o la versión no fue confirmada. Actualiza la ficha antes de añadir prestaciones.",409);
      if (data.isAlternative) return error("Las alternativas son solo cotizaciones; agrega la prestación al plan principal.", 409);
      const merged = normalizeBudgetItems([...data.items, ...items], true);
      if (!merged) return error("El presupuesto quedaría con más prestaciones de las permitidas; crea uno nuevo.", 409);
      const [b] = await db.update(budgets).set({ items: encodeBudgetData(withBudgetItemIds(merged), data) }).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId), eq(budgets.title,existing.title),eq(budgets.items,existing.items),eq(budgets.status,existing.status))).returning();
      if(!b)return error("El presupuesto cambió durante la operación. Actualiza la ficha antes de continuar.",409);
      return Response.json({ budget: await budgetViewWithAuthor(b, ownerId) });
    }
    if (action === "selectBudgetAlternative") {
      const budgetId = Number(input.budgetId);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Alternativa inválida.");
      const patientBudgets = await db.select().from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId)));
      const selected = patientBudgets.find(row => row.id === budgetId);
      if (!selected) return error("Alternativa no encontrada en esta ficha.", 404);
      const selectedData = decodeBudgetData(selected.items);
      if (!selectedData.isAlternative || !selectedData.parentBudgetId) return error("Este presupuesto no es una alternativa seleccionable.", 409);
      const currentPrimary = patientBudgets.find(row => row.id === selectedData.parentBudgetId);
      if (!currentPrimary) return error("El plan principal asociado ya no existe.", 409);
      const primaryData = decodeBudgetData(currentPrimary.items);
      if (primaryData.isAlternative) return error("El grupo de alternativas requiere revisión antes de cambiar el plan principal.", 409);
      if (!(await budgetAccess(ownerId, currentPrimary.id)).editable || !(await budgetAccess(ownerId, selected.id)).editable) return error(NOT_BUDGET_OWNER, 403);
      const [linkedPayment] = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, currentPrimary.id))).limit(1);
      if (linkedPayment) return error("Este plan principal tiene abonos asociados. No se cambió el plan para conservar el historial de pagos.", 409);

      const siblings = patientBudgets.filter(row => row.id !== selected.id && row.id !== currentPrimary.id).filter(row => {
        const data = decodeBudgetData(row.items);
        return data.isAlternative && data.parentBudgetId === currentPrimary.id;
      });
      const updates = [
        db.update(budgets).set({ items: encodeBudgetData(primaryData.items, { isAlternative: true, parentBudgetId: selected.id }) }).where(and(eq(budgets.id, currentPrimary.id), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId))),
        db.update(budgets).set({ items: encodeBudgetData(selectedData.items, { isAlternative: false, parentBudgetId: null }) }).where(and(eq(budgets.id, selected.id), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId))),
        ...siblings.map(row => {
          const data = decodeBudgetData(row.items);
          return db.update(budgets).set({ items: encodeBudgetData(data.items, { isAlternative: true, parentBudgetId: selected.id }) }).where(and(eq(budgets.id, row.id), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
        }),
      ];
      const alternativeGuards=[
        db.select({checked:sql<number>`CASE WHEN (SELECT COUNT(*) FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId})=${patientBudgets.length} AND NOT EXISTS (SELECT 1 FROM payments WHERE owner_id=${ownerId} AND patient_id=${patientId} AND budget_id=${currentPrimary.id}) THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`),
        ...[currentPrimary,selected,...siblings].map(row=>db.select({checked:sql<number>`CASE WHEN EXISTS (SELECT 1 FROM budgets WHERE owner_id=${ownerId} AND patient_id=${patientId} AND id=${row.id} AND title=${row.title} AND items=${row.items} AND status=${row.status}) THEN 1 ELSE abs(-9223372036854775808) END`}).from(sql`(SELECT 1) AS checked`))
      ];
      try{await db.batch([alternativeGuards[0],...alternativeGuards.slice(1),...updates]);}catch(e){if(String(e).includes("integer overflow"))return error("El grupo de alternativas o sus abonos cambió. Actualiza la ficha; no se cambió el plan principal.",409);throw e;}
      const refreshed = await db.select().from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId))).orderBy(desc(budgets.id));
      const authorsDb = teamDb();
      const authorMap = authorsDb ? await budgetAuthorsOf(authorsDb, ownerId).catch(() => undefined) : new Map();
      return Response.json({ budgets: await Promise.all(refreshed.map(row => budgetViewWithAuthor(row, ownerId, authorMap))) });
    }
    if (action === "addAppointment") {
      const day = string(input.day, 10), time = string(input.time, 5), reason = string(input.reason, 500);
      if (!validDate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !reason) return error("Revisa fecha, hora y motivo.");
      // Lugar de atención: solo un box habilitado de la clínica.
      const boxName = string(input.box, 60);
      const boxRow = boxName ? (await (await import("@/app/box-db")).listBoxes(ownerId)).find(b => b.enabled && b.name === boxName) : undefined;
      const box = boxRow?.name;
      if (boxName && !box) return error("Ese box no está disponible.");
      // Duración elegida al agendar (10 min a 4 h, en pasos de 5); sin ella la cita queda en 30 min.
      const rawMinutes = Number(input.minutes);
      const minutes = isAppointmentMinutes(rawMinutes) ? rawMinutes : null;
      const selectedProfessional = input.professionalId == null || input.professionalId === "" ? null : Number(input.professionalId);
      const professional = selectedProfessional === null ? null : Number.isSafeInteger(selectedProfessional) && selectedProfessional > 0 ? await (await import("@/app/professionals-db")).getProfessional(ownerId, selectedProfessional) : null;
      if (selectedProfessional !== null && !professional?.active) return error("Elige un profesional activo de la clínica.");
      const conflict = await (await import("@/app/agenda-box-db")).validateAppointmentBooking(ownerId, { patientId, day, time, reason, minutes: minutes ?? 30, boxId: boxRow?.id ?? null, professionalId: professional?.id ?? null });
      if (conflict) return error(conflict, 409);
      const raw = (await import("@/app/box-db")).db();
      if (!raw) return error("La agenda no está disponible.", 503);
      const guard = agendaBlockWriteGuard(ownerId, { day, time, minutes: minutes ?? 30, boxId: boxRow?.id ?? null, professionalId: professional?.id ?? null });
      const a = await raw.prepare(`INSERT INTO appointments (owner_id, patient_id, day, time, reason, created_at, minutes, box_id, professional_id, professional) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql} RETURNING id`)
        .bind(ownerId, patientId, day, time, reason, now(), minutes, boxRow?.id ?? null, professional?.id ?? null, professional?.name ?? null, ...guard.params).first<{ id: number }>();
      if (!a) return error(AGENDA_BLOCK_RACE_ERROR, 409);
      const [who] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
      const { pushAppointmentToGoogle } = await import("@/app/drive-oauth");
      const calendar = await pushAppointmentToGoogle(ownerId, { id: a.id, day, time, reason, ...(minutes ? { minutes } : {}), ...(box ? { box } : {}), ...(professional ? { professional: professional.name } : {}) }, who?.name || "", patientId).catch(() => "error" as const);
      return Response.json({ appointment: { id: a.id, patientId, day: day.split("-").reverse().join("-"), time, reason, ...(minutes ? { minutes } : {}) }, calendar }, { status: 201 });
    }
    if (action === "savePaymentSchedule") {
      const budgetId = Number(input.budgetId);
      const installmentCount = Number(input.installmentCount);
      const frequency = string(input.frequency, 16) as PaymentScheduleFrequency;
      const firstDueOn = string(input.firstDueOn, 10);
      if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
      if (!Number.isInteger(installmentCount) || installmentCount < 2 || installmentCount > 36) return error("Elige entre 2 y 36 cuotas.");
      if (!PAYMENT_SCHEDULE_FREQUENCIES.includes(frequency)) return error("Selecciona una frecuencia válida.");
      if (!validDate(firstDueOn) || firstDueOn < dateInChile()) return error("La primera fecha debe ser hoy o una fecha futura.");
      const [budget] = await db.select({ id: budgets.id, items: budgets.items, title: budgets.title, status: budgets.status }).from(budgets)
        .where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
      if (!budget) return error("Presupuesto no encontrado en esta ficha.", 404);
      const budgetData = decodeBudgetData(budget.items);
      if (budgetData.isAlternative) return error("No se puede planificar cuotas para una alternativa. Establécela primero como plan principal.", 409);
      const [existingPayments, activeSchedules] = await Promise.all([
        db.select({ amount: payments.amount }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, budgetId))),
        db.select({ id: paymentSchedules.id }).from(paymentSchedules).where(and(eq(paymentSchedules.ownerId, ownerId), eq(paymentSchedules.patientId, patientId), eq(paymentSchedules.budgetId, budgetId), eq(paymentSchedules.status, "active"))),
      ]);
      if (activeSchedules.length > 1) return error("Hay más de un plan de cuotas activo. Revisa la cartola antes de reemplazarlo.",409);
      const paid = existingPayments.reduce((sum, payment) => sum + payment.amount, 0);
      const balance = Math.max(0, budgetTotals(budgetData.items).total - paid);
      if (balance <= 0) return error("Este presupuesto ya no tiene saldo pendiente.", 409);
      if (input.expectedBalance !== balance || input.expectedActiveScheduleId !== (activeSchedules[0]?.id ?? null)) return error("El saldo o el plan de cuotas cambió desde la vista previa. Actualiza la ficha y revisa las cuotas antes de confirmar.",409);
      const planned = buildPaymentInstallments(balance, installmentCount, firstDueOn, frequency);
      if (planned.length !== installmentCount) return error("El saldo no permite crear esa cantidad de cuotas iguales.");
      const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...values: unknown[]): unknown }; batch(statements: unknown[]): Promise<unknown[]> } }).DB;
      if (!raw) return error("No se pudo guardar el plan de cuotas.", 503);
      const scheduleId = crypto.randomUUID();
      const createdAt = now();
      const installmentRows = planned.map(installment => ({
        id: crypto.randomUUID(), scheduleId, patientId, budgetId, number: installment.number,
        amount: installment.amount, dueOn: installment.dueOn,
      }));
      const statements = [
        raw.prepare(BUDGET_SCHEDULE_GUARD_SQL).bind(ownerId,patientId,budgetId,budget.items,budget.title,budget.status,ownerId,patientId,budgetId,existingPayments.length,ownerId,patientId,budgetId,paid,ownerId,patientId,budgetId,activeSchedules.length,ownerId,patientId,budgetId,activeSchedules[0]?.id??""),
        raw.prepare("UPDATE payment_schedules SET status = 'replaced' WHERE owner_id = ? AND patient_id = ? AND budget_id = ? AND status = 'active'").bind(ownerId, patientId, budgetId),
        raw.prepare("INSERT INTO payment_schedules (id, owner_id, patient_id, budget_id, total_amount, installment_count, frequency, first_due_on, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)").bind(scheduleId, ownerId, patientId, budgetId, balance, installmentCount, frequency, firstDueOn, createdAt),
        ...installmentRows.map(row => raw.prepare("INSERT INTO payment_schedule_installments (id, owner_id, schedule_id, patient_id, budget_id, number, amount, due_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(row.id, ownerId, scheduleId, patientId, budgetId, row.number, row.amount, row.dueOn, createdAt)),
      ];
      try { await raw.batch(statements); }
      catch (e) {
        if (String(e).includes("integer overflow")) return error("El presupuesto, los abonos o el plan de cuotas cambiaron durante el guardado. Actualiza la ficha y revisa el saldo.",409);
        return error("No se pudo verificar el guardado del plan de cuotas. Actualiza la ficha antes de reintentar.",503);
      }
      const paymentSchedule: PaymentSchedule = {
        id: scheduleId, patientId, budgetId, totalAmount: balance, installmentCount, frequency,
        firstDueOn, status: "active", createdAt,
        installments: installmentRows.map(row => ({ id: row.id, scheduleId, number: row.number, amount: row.amount, dueOn: row.dueOn })),
      };
      return Response.json({ paymentSchedule }, { status: 201 });
    }
    if (action === "addPayment") {
      const amount = Number(input.amount), method = string(input.method, 20), concept = string(input.concept, 240);
      const paidOn = string(input.paidOn, 10) || dateInChile();
      const budgetId = input.budgetId === undefined || input.budgetId === null || input.budgetId === "" ? null : Number(input.budgetId);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000 || !PAYMENT_METHODS.has(method) || !validDate(paidOn) || paidOn > dateInChile()) return error("Revisa el monto, el medio de pago y la fecha.");
      let budgetTotal: number | null = null;
      let budgetItemsSnapshot: string | null = null;
      let paymentCountSnapshot=0, paidSnapshot=0;
      let allocations: Allocation[] = [];
      let activePaymentSchedule: typeof paymentSchedules.$inferSelect | null = null;
      let plannedPaymentAllocations: Array<{ installmentId: string; amount: number }> = [];
      if (budgetId !== null) {
        if (!Number.isSafeInteger(budgetId) || budgetId < 1) return error("Presupuesto inválido.");
        const [budget] = await db.select({ id: budgets.id, items: budgets.items, title:budgets.title,status:budgets.status }).from(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.patientId, patientId), eq(budgets.ownerId, ownerId)));
        if (!budget) return error("Presupuesto no encontrado en esta ficha.", 404);
        const budgetData = decodeBudgetData(budget.items);
        if(input.expectedBudgetVersion!==undefined&&(typeof input.expectedBudgetVersion!=="string"||input.expectedBudgetVersion!==budgetVersionData({title:budget.title,status:budget.status,...budgetData})))return error("El presupuesto cambió desde que se abrió el abono. Actualiza la ficha.",409);
        if (budgetData.isAlternative) return error("No se pueden asociar pagos a una alternativa. Establécela primero como plan principal.", 409);
        budgetTotal = budgetTotals(budgetData.items).total;
        budgetItemsSnapshot=budget.items;
        const parsed = sanitizeAllocations(input.allocations, budgetData.items, amount);
        if (!parsed) return error("Revisa los ítems a los que se aplica el abono.");
        allocations = parsed;
      } else if (input.allocations !== undefined && input.allocations !== null && !(Array.isArray(input.allocations) && !input.allocations.length)) return error("Un abono por ítem necesita su presupuesto.");
      const requestId = string(input.requestId, 80) || null;
      let receiptDraft: typeof clinicalImages.$inferSelect | null = null;
      let receiptImageHash = "";
      if (requestId?.startsWith("voucher-")) {
        if (!/^voucher-[a-f0-9]{64}$/.test(requestId) || budgetId === null || !env.BUCKET) return error("Comprobante inválido.",400);
        const draftId = Number(input.receiptDraftId);
        if (!Number.isSafeInteger(draftId) || draftId<1) return error("Escanea nuevamente el comprobante.",400);
        const [draft] = await db.select().from(clinicalImages).where(and(eq(clinicalImages.ownerId,ownerId),eq(clinicalImages.patientId,patientId),eq(clinicalImages.id,draftId),eq(clinicalImages.kind,"Comprobante de pago pendiente"))).limit(1);
        const [prior] = await db.select().from(payments).where(and(eq(payments.ownerId,ownerId),eq(payments.requestId,requestId))).limit(1);
        if (!prior) {
          if (!draft || !draft.note.startsWith(requestId+":") || !draft.objectKey.startsWith(ownerId+"/"+patientId+"/payment-receipt/"+budgetId+"/")) return error("El comprobante no pertenece a este paciente y folio.",409);
          const object = await env.BUCKET.head(draft.objectKey);
          if (!object || object.customMetadata?.requestId!==requestId || object.customMetadata?.budgetId!==String(budgetId)) return error("El comprobante no está disponible.",409);
          const metadata=object.customMetadata;
          const reviewRequired=metadata.review==="required";
          if (reviewRequired && (input.receiptReviewAcknowledged!==true || input.receiptDuplicateAcknowledged!==true)) return error("Confirma que verificaste la transferencia en tu cuenta y que no existe otro abono.",409);
          // Old and complete drafts remain strictly immutable. Only explicit empty fields of a review draft can be filled.
          if ((metadata.amount!==String(amount) && !(reviewRequired&&metadata.amount==="")) || (metadata.method!==method && !(reviewRequired&&metadata.method==="")) || (metadata.date!==paidOn && !(reviewRequired&&metadata.date===""))) return error("Los datos no coinciden con la lectura del comprobante.",409);
          receiptImageHash = object.customMetadata?.imageId ?? "";
          if (!/^voucher-[a-f0-9]{64}$/.test(receiptImageHash) || draft.note!==requestId+":"+receiptImageHash) return error("Identificador de comprobante inválido.",409);
          receiptDraft = draft;
        }
      }
      if (requestId) {
        const [existing] = await db.select().from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.requestId, requestId)));
        if (existing && (existing.patientId !== patientId || existing.budgetId !== budgetId || existing.amount !== amount || existing.method !== method || existing.paidOn !== paidOn || existing.concept !== concept)) return error("Esta solicitud corresponde a un pago distinto.", 409);
        if (existing) {
          const linkedScheduleRows = await db.select().from(paymentScheduleAllocations).where(and(eq(paymentScheduleAllocations.ownerId, ownerId), eq(paymentScheduleAllocations.paymentId, existing.id)));
          return Response.json({ payment: { ...paymentView(existing), ...(linkedScheduleRows.length ? { scheduleAllocations: linkedScheduleRows.map(paymentScheduleAllocationView) } : {}) } });
        }
      }
      if (budgetId !== null && budgetTotal !== null) {
        const existingPayments = await db.select({ amount: payments.amount }).from(payments).where(and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId), eq(payments.budgetId, budgetId)));
        const paid = existingPayments.reduce((sum, payment) => sum + payment.amount, 0);
        paymentCountSnapshot=existingPayments.length;paidSnapshot=paid;
        if(input.expectedPaid!==undefined&&(input.expectedPaid!==paid||input.expectedPaymentCount!==existingPayments.length))return error("Los abonos cambiaron después de la confirmación. Revisa el saldo antes de registrar otro pago.",409);
        const balance = Math.max(0, budgetTotal - paid);
        if (amount > balance) return error("El monto supera el saldo pendiente del tratamiento. Revisa el total y los abonos ya registrados.", 409);
      }
      if (budgetId !== null) {
        const [schedule] = await db.select().from(paymentSchedules).where(and(eq(paymentSchedules.ownerId, ownerId), eq(paymentSchedules.patientId, patientId), eq(paymentSchedules.budgetId, budgetId), eq(paymentSchedules.status, "active"))).limit(1);
        if (schedule) {
          activePaymentSchedule = schedule;
          const [plannedRows, priorAllocations] = await Promise.all([
            db.select().from(paymentScheduleInstallments).where(and(eq(paymentScheduleInstallments.ownerId, ownerId), eq(paymentScheduleInstallments.scheduleId, schedule.id))).orderBy(paymentScheduleInstallments.dueOn, paymentScheduleInstallments.number),
            db.select().from(paymentScheduleAllocations).where(and(eq(paymentScheduleAllocations.ownerId, ownerId), eq(paymentScheduleAllocations.scheduleId, schedule.id))),
          ]);
          const planned: PaymentScheduleInstallment[] = plannedRows.map(row => ({ id: row.id, scheduleId: row.scheduleId, number: row.number, amount: row.amount, dueOn: row.dueOn }));
          plannedPaymentAllocations = distributePaymentAcrossPlan(amount, planned, priorAllocations.map(paymentScheduleAllocationView));
        }
      }
      if(budgetId!==null&&budgetTotal!==null&&budgetItemsSnapshot!==null){
        // D1 batch is transactional. A failed guard makes amount NULL (NOT NULL), aborting the whole batch, including allocations.
        const raw=(env as unknown as { DB?: {prepare(sql:string):{bind(...v:unknown[]):unknown;run():Promise<unknown>};batch(stmts:unknown[]):Promise<unknown[]>} }).DB;
        if(!raw)return error("No se pudo guardar el abono de forma atómica.",503);
        const key=requestId??crypto.randomUUID(), t=now();
        const scheduleRows=activePaymentSchedule?plannedPaymentAllocations.map(a=>({...a,id:crypto.randomUUID(),scheduleId:activePaymentSchedule!.id})):[];
        if(allocations.length){await raw.prepare(PAYMENT_ALLOCATIONS_DDL).run();await raw.prepare(PAYMENT_ALLOCATIONS_INDEX).run();}
        const statements=[raw.prepare(BUDGET_PAYMENT_INSERT_SQL).bind(ownerId,patientId,budgetId,ownerId,patientId,budgetId,budgetItemsSnapshot,ownerId,patientId,budgetId,paymentCountSnapshot,ownerId,patientId,budgetId,paidSnapshot,amount,budgetTotal,paidSnapshot,ownerId,patientId,budgetId,activePaymentSchedule?.id??"",amount,method,concept,paidOn,key,t),
          ...allocations.map(a=>raw.prepare(BUDGET_PAYMENT_ALLOCATION_SQL).bind(ownerId,budgetId,a.index,a.label,a.amount,t,ownerId,patientId,budgetId,key)),
          ...scheduleRows.map(a=>raw.prepare(BUDGET_SCHEDULE_ALLOCATION_SQL).bind(a.id,ownerId,patientId,budgetId,a.scheduleId,a.installmentId,a.amount,t,ownerId,patientId,budgetId,key))];
        if(receiptDraft){
          // Guard and promotion are part of the same transaction as the payment and allocations.
          statements.unshift(raw.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM clinical_images WHERE owner_id=? AND patient_id=? AND id=? AND kind='Comprobante de pago pendiente' AND note=?) AND NOT EXISTS (SELECT 1 FROM clinical_images WHERE owner_id=? AND kind='Comprobante de pago' AND substr(note,-78)=?) AND (?=1 OR NOT EXISTS (SELECT 1 FROM payments WHERE owner_id=? AND patient_id=? AND amount=? AND paid_on=?)) THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,receiptDraft.id,key+":"+receiptImageHash,ownerId,";hash:"+receiptImageHash,input.receiptDuplicateAcknowledged===true?1:0,ownerId,patientId,amount,paidOn));
          statements.push(raw.prepare("UPDATE clinical_images SET kind='Comprobante de pago', note='payment:'||(SELECT id FROM payments WHERE owner_id=? AND request_id=?)||';hash:'||? WHERE owner_id=? AND patient_id=? AND id=?").bind(ownerId,key,receiptImageHash,ownerId,patientId,receiptDraft.id));
        }
        try{await raw.batch(statements);}catch{
          // A repeated request may already have committed on another device. Never create another payment automatically.
          const [prior]=await db.select().from(payments).where(and(eq(payments.ownerId,ownerId),eq(payments.requestId,key))).limit(1);
          if(prior&&prior.patientId===patientId&&prior.budgetId===budgetId&&prior.amount===amount&&prior.method===method&&prior.paidOn===paidOn&&prior.concept===concept){
            const rows=await db.select().from(paymentScheduleAllocations).where(and(eq(paymentScheduleAllocations.ownerId,ownerId),eq(paymentScheduleAllocations.paymentId,prior.id)));
            return Response.json({payment:{...paymentView(prior),...(rows.length?{scheduleAllocations:rows.map(paymentScheduleAllocationView)}:{})},replayed:true});
          }
          const [fresh]=await db.select({items:budgets.items}).from(budgets).where(and(eq(budgets.ownerId,ownerId),eq(budgets.patientId,patientId),eq(budgets.id,budgetId)));
          const current=await db.select({amount:payments.amount}).from(payments).where(and(eq(payments.ownerId,ownerId),eq(payments.patientId,patientId),eq(payments.budgetId,budgetId)));
          if(!fresh||fresh.items!==budgetItemsSnapshot||current.length!==paymentCountSnapshot||current.reduce((sum,x)=>sum+x.amount,0)!==paidSnapshot)return error("El presupuesto o sus abonos cambiaron. Revisa el saldo antes de registrar otro abono.",409);
          return error("No se pudo verificar el abono. Revisa la cartola antes de reintentar.",503);
        }
        const [saved]=await db.select().from(payments).where(and(eq(payments.ownerId,ownerId),eq(payments.requestId,key))).limit(1);
        if(!saved||saved.patientId!==patientId||saved.budgetId!==budgetId)return error("No se pudo verificar el abono. Revisa la cartola.",503);
        const savedScheduleAllocations=scheduleRows.map(a=>({id:a.id,scheduleId:a.scheduleId,installmentId:a.installmentId,paymentId:saved.id,amount:a.amount}));
        return Response.json({payment:{...paymentView(saved),...(allocations.length?{allocations}:{}),...(savedScheduleAllocations.length?{scheduleAllocations:savedScheduleAllocations}:{})}},{status:201});
      }
      const [p] = await db.insert(payments).values({ ownerId, patientId, budgetId, amount, method, concept, paidOn, requestId, createdAt: now() }).returning();
      const savedScheduleAllocations: PaymentScheduleAllocation[] = activePaymentSchedule && budgetId !== null
        ? plannedPaymentAllocations.map(allocation => ({ id: crypto.randomUUID(), scheduleId: activePaymentSchedule!.id, installmentId: allocation.installmentId, paymentId: p.id, amount: allocation.amount }))
        : [];
      if (savedScheduleAllocations.length) await db.insert(paymentScheduleAllocations).values(savedScheduleAllocations.map(allocation => ({
        id: allocation.id!, ownerId, patientId, budgetId: budgetId!, scheduleId: allocation.scheduleId,
        installmentId: allocation.installmentId, paymentId: p.id, amount: allocation.amount, createdAt: now(),
      })));

      if (allocations.length && budgetId !== null) {
        const raw = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown> }; run(): Promise<unknown> } } }).DB;
        if (raw) {
          await raw.prepare(PAYMENT_ALLOCATIONS_DDL).run();
          await raw.prepare(PAYMENT_ALLOCATIONS_INDEX).run();
          const t = now();
          for (const allocation of allocations) await raw.prepare("INSERT INTO payment_allocations (owner_id, payment_id, budget_id, item_index, item_label, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(ownerId, p.id, budgetId, allocation.index, allocation.label, allocation.amount, t).run();
        }
      }
      return Response.json({ payment: { ...paymentView(p), ...(allocations.length ? { allocations } : {}), ...(savedScheduleAllocations.length ? { scheduleAllocations: savedScheduleAllocations } : {}) } }, { status: 201 });
    }
    if (action === "updateAppointment") {
      const appointmentId = Number(input.appointmentId), day = string(input.day, 10), time = string(input.time, 5), reason = string(input.reason, 500);
      if (!Number.isSafeInteger(appointmentId) || appointmentId < 1 || !validDate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !reason) return error("Revisa fecha, hora y motivo.");
      const conflict = await (await import("@/app/agenda-box-db")).validateAppointmentBooking(ownerId, { patientId, day, time, reason, minutes: validMinutes(input.minutes) }, appointmentId);
      if (conflict) return error(conflict, 409);
      const minutes = validMinutes(input.minutes);
      const raw = (await import("@/app/box-db")).db();
      if (!raw) return error("La agenda no está disponible.", 503);
      const previous = await raw.prepare("SELECT day, time, minutes, box_id, professional_id FROM appointments WHERE id = ? AND patient_id = ? AND owner_id = ?").bind(appointmentId, patientId, ownerId).first<{ day: string; time: string; minutes: number | null; box_id: number | null; professional_id: number | null }>();
      if (!previous) return error("Cita no encontrada en esta ficha.", 404);
      const guard = agendaBlockWriteGuard(ownerId, { day, time, minutes: minutes ?? previous.minutes, boxId: previous.box_id, professionalId: previous.professional_id });
      const a = await raw.prepare(`UPDATE appointments SET day = ?, time = ?, reason = ?, minutes = COALESCE(?, minutes) WHERE id = ? AND patient_id = ? AND owner_id = ? AND day = ? AND time = ? AND minutes IS ? AND box_id IS ? AND professional_id IS ? AND ${guard.sql} RETURNING id, day, time, reason`)
        .bind(day, time, reason, minutes ?? null, appointmentId, patientId, ownerId, previous.day, previous.time, previous.minutes, previous.box_id, previous.professional_id, ...guard.params).first<{ id: number; day: string; time: string; reason: string }>();
      if (!a) return error(AGENDA_BLOCK_RACE_ERROR, 409);
      // Si la cita es la de un próximo control, el control sigue la nueva fecha.
      await import("@/app/followup-db").then(m => m.controlFollowsAppointment(ownerId, a.id, { day: a.day })).catch(() => undefined);
      const [who] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
      const { rescheduleAppointmentInGoogle } = await import("@/app/drive-oauth");
      const calendar = await rescheduleAppointmentInGoogle(ownerId, a.id, { day, time, minutes, title: [who?.name || "", reason].filter(Boolean).join(" · ") }).catch(() => "error" as const);
      return Response.json({ appointment: { id: a.id, patientId, day: a.day.split("-").reverse().join("-"), time: a.time, reason: a.reason, ...(minutes ? { minutes } : {}) }, calendar });
    }
    if (action === "deleteAppointment") {
      const appointmentId = Number(input.appointmentId);
      if (!Number.isSafeInteger(appointmentId) || appointmentId < 1) return error("Cita inválida.");
      const [a] = await db.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.id, appointmentId), eq(appointments.patientId, patientId), eq(appointments.ownerId, ownerId)));
      if (!a) return error("Cita no encontrada en esta ficha.", 404);
      const { deleteAppointmentEverywhere } = await import("@/app/drive-oauth");
      const calendar = await deleteAppointmentEverywhere(ownerId, a.id);
      return Response.json({ deleted: true, calendar });
    }
    if (action === "updateAppointmentReason") {
      const appointmentId = Number(input.appointmentId), reason = string(input.reason, 500);
      if (!Number.isSafeInteger(appointmentId) || appointmentId < 1 || !reason) return error("Revisa la cita y el motivo.");
      const [a] = await db.update(appointments).set({ reason }).where(and(eq(appointments.id, appointmentId), eq(appointments.patientId, patientId), eq(appointments.ownerId, ownerId))).returning();
      if (!a) return error("Cita no encontrada en esta ficha.", 404);
      const [who] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
      const { updateAppointmentInGoogle } = await import("@/app/drive-oauth");
      const calendar = await updateAppointmentInGoogle(ownerId, a.id, who?.name || "", a.reason).catch(() => "error" as const);
      return Response.json({ appointment: { id: a.id, patientId, day: a.day.split("-").reverse().join("-"), time: a.time, reason: a.reason }, calendar });
    }
    if (action === "savePerio") {
      if (!validPerioTeeth(input.teeth) || JSON.stringify(input.teeth).length > 150000) return error("Examen periodontal inválido.");
      const validEpbCodes = new Set(["0","1","2","3","4","*"]), validSextants = new Set(["1","2","3","4","5","6"]);
      if (input.epb !== undefined && (!input.epb || typeof input.epb !== "object" || Array.isArray(input.epb) || Object.entries(input.epb).some(([key,value])=>!validSextants.has(key)||!validEpbCodes.has(String(value))))) return error("Códigos EPB inválidos.");
      if (input.classification !== undefined) {
        if (!input.classification || typeof input.classification !== "object" || Array.isArray(input.classification)) return error("Clasificación periodontal inválida.");
        const c=input.classification as Record<string,unknown>;
        if (c.system!=="AAP-EFP 2017" || (c.stage!==undefined&&!['I','II','III','IV'].includes(String(c.stage))) || (c.grade!==undefined&&!['A','B','C'].includes(String(c.grade))) || (c.extent!==undefined&&!['localized','generalized','molar-incisor'].includes(String(c.extent)))) return error("Clasificación periodontal inválida.");
      }
      const savedData={teeth:input.teeth,epb:input.epb,classification:input.classification};
      const examDate = string(input.clinicalDate, 10);
      if (!attentionDateOk(examDate)) return error("Revisa la fecha de atención: no puede ser futura.");
      const [e] = await db.insert(periodontalExams).values({ ownerId, patientId, recordedAt: examDate ? `${examDate}T15:00:00.000Z` : now(), teeth: JSON.stringify(savedData) }).returning();
      // Examen dictado junto a una evolución: queda ligado, y si la evolución se borra o anula el examen se elimina.
      const linkedEvolution = Number(input.evolutionId);
      if (Number.isSafeInteger(linkedEvolution) && linkedEvolution > 0) {
        const [owned] = await db.select({ id: evolutions.id }).from(evolutions).where(and(eq(evolutions.id, linkedEvolution), eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId))).limit(1);
        if (owned) await addLink(ownerId, patientId, linkedEvolution, "perio", String(e.id)).catch(() => undefined);
      }
      return Response.json({ exam: { id: e.id, recordedAt: e.recordedAt, ...savedData } }, { status: 201 });
    }
    if (action === "deleteToothHistoryEvent") {
      // Quita un hito de la línea de tiempo de la pieza. No cambia el estado actual: ese se corrige con los controles de la pieza.
      const eventId = string(input.eventId, 200);
      if (!eventId) return error("Hito inválido.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      if (!old) return error("Hito no encontrado.", 404);
      const data = normalizeOdontogram(JSON.parse(old.data));
      const before = data.history?.length ?? 0;
      data.history = (data.history ?? []).filter(event => event.id !== eventId);
      if (data.history.length === before) return error("Hito no encontrado en esta ficha.", 404);
      const updatedAt = now();
      await db.update(toothStatuses).set({ data: JSON.stringify(data), updatedAt }).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      return Response.json({ odontogram: data });
    }
    if (action === "updateToothHistoryEvent") {
      // Corrige fecha, título o detalle de un hito de la pieza (registro mal anotado). No cambia el estado actual.
      const eventId = string(input.eventId, 200), title = string(input.title, 180), detail = string(input.detail, 400), clinicalDate = string(input.clinicalDate, 10);
      if (!eventId || !title) return error("El hito necesita un título.");
      if (clinicalDate && !attentionDateOk(clinicalDate)) return error("Revisa la fecha: no puede ser futura.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      if (!old) return error("Hito no encontrado.", 404);
      const data = normalizeOdontogram(JSON.parse(old.data));
      const event = (data.history ?? []).find(item => item.id === eventId);
      if (!event) return error("Hito no encontrado en esta ficha.", 404);
      event.title = title;
      if (detail) event.detail = detail; else delete event.detail;
      if (clinicalDate) event.clinicalDate = clinicalDate;
      await db.update(toothStatuses).set({ data: JSON.stringify(data), updatedAt: now() }).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      return Response.json({ odontogram: data });
    }
    if (action === "updatePerioToothReading") {
      // Corrige la medición de una pieza en un examen (y, si se pide, la fecha del examen).
      const examId = Number(input.examId), tooth = Number(input.tooth), clinicalDate = string(input.clinicalDate, 10);
      if (!Number.isSafeInteger(examId) || examId <= 0 || !Number.isSafeInteger(tooth)) return error("Examen o pieza inválidos.");
      if (!validPerioTeeth({ [tooth]: input.reading })) return error("Medición periodontal inválida.");
      if (clinicalDate && !attentionDateOk(clinicalDate)) return error("Revisa la fecha: no puede ser futura.");
      const [exam] = await db.select().from(periodontalExams).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId))).limit(1);
      if (!exam) return error("Examen no encontrado en esta ficha.", 404);
      const saved = JSON.parse(exam.teeth) as { teeth?: Record<string, unknown> };
      if ((Object.hasOwn(input, "expectedReading") && !sameClinicalValue(saved.teeth?.[String(tooth)], input.expectedReading)) ||
          (input.expectedRecordedAt !== undefined && input.expectedRecordedAt !== exam.recordedAt)) return error("El examen cambió. Revisa la medición antes de guardar.", 409);
      const teeth = { ...(saved.teeth ?? {}), [String(tooth)]: input.reading };
      const recordedAt = clinicalDate ? `${clinicalDate}T15:00:00.000Z` : exam.recordedAt;
      const serialized = JSON.stringify({ ...saved, teeth });
      const changed = await db.update(periodontalExams).set({ teeth: serialized, recordedAt }).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId), eq(periodontalExams.teeth, exam.teeth), eq(periodontalExams.recordedAt, exam.recordedAt))).returning({ id: periodontalExams.id });
      if (!changed.length) return error("El examen cambió en otra sesión. Revísalo antes de guardar.", 409);
      const [verified] = await db.select().from(periodontalExams).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId))).limit(1);
      if (!verified || verified.teeth !== serialized || verified.recordedAt !== recordedAt) return error("No se pudo verificar el examen. Relee la ficha.", 503);
      return Response.json({ exam: { id: exam.id, recordedAt, ...saved, teeth }, verified: true });
    }
    if (action === "deletePerioToothReading") {
      // Quita la medición de una pieza en un examen; si el examen queda sin piezas, se elimina completo.
      const examId = Number(input.examId), tooth = Number(input.tooth);
      if (!Number.isSafeInteger(examId) || examId <= 0 || !Number.isSafeInteger(tooth)) return error("Examen o pieza inválidos.");
      const [exam] = await db.select().from(periodontalExams).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId))).limit(1);
      if (!exam) return error("Examen no encontrado en esta ficha.", 404);
      const saved = JSON.parse(exam.teeth) as { teeth?: Record<string, unknown>; epb?: unknown; classification?: unknown };
      if ((Object.hasOwn(input, "expectedReading") && !sameClinicalValue(saved.teeth?.[String(tooth)], input.expectedReading)) ||
          (input.expectedRecordedAt !== undefined && input.expectedRecordedAt !== exam.recordedAt)) return error("El examen cambió. Revisa la medición antes de quitarla.", 409);
      const teeth = { ...(saved.teeth ?? {}) };
      if (!(String(tooth) in teeth)) return error("La pieza no tiene medición en ese examen.", 404);
      delete teeth[String(tooth)];
      if (Object.keys(teeth).length === 0) {
        const removed = await db.delete(periodontalExams).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId), eq(periodontalExams.teeth, exam.teeth), eq(periodontalExams.recordedAt, exam.recordedAt))).returning({ id: periodontalExams.id });
        if (!removed.length) return error("El examen cambió en otra sesión. Revísalo antes de quitarlo.", 409);
        return Response.json({ examId, deleted: true });
      }
      const serialized = JSON.stringify({ ...saved, teeth });
      const changed = await db.update(periodontalExams).set({ teeth: serialized }).where(and(eq(periodontalExams.id, examId), eq(periodontalExams.patientId, patientId), eq(periodontalExams.ownerId, ownerId), eq(periodontalExams.teeth, exam.teeth), eq(periodontalExams.recordedAt, exam.recordedAt))).returning({ id: periodontalExams.id });
      if (!changed.length) return error("El examen cambió en otra sesión. Revísalo antes de quitar la medición.", 409);
      return Response.json({ examId, deleted: false, exam: { id: exam.id, recordedAt: exam.recordedAt, ...saved, teeth } });
    }
    if (action === "addToothNote") {
      // Evolución escrita a mano de una pieza: un hito fechado sin cambiar su estado.
      const tooth = Number(input.tooth), text = string(input.text, 400), clinicalDate = string(input.clinicalDate, 10) || dateInChile();
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !text) return error("Escribe la evolución de la pieza.");
      if (!attentionDateOk(clinicalDate)) return error("Revisa la fecha: no puede ser futura.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      const updatedAt = now();
      // Ligada a una evolución de la ficha, el hito se deshace si esa evolución se anula.
      const historyMeta = await chartHistoryMetadata("Evolución de la pieza");
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      appendToothHistory(data, tooth, "diagnosis", toothHistorySnapshot(data, tooth), { recordedAt: updatedAt, ...historyMeta, title: "Evolución de la pieza", detail: text, clinicalDate: historyMeta.clinicalDate ?? clinicalDate });
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      return Response.json({ odontogram: data });
    }
    if (action === "setToothStatus") {
      const tooth = Number(input.tooth), status = string(input.status, 48);
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !ALL_TOOTH_STATUSES.includes(status)) return error("Estado dental inválido.");
      if (!statusAllowedForTooth(status, tooth)) return error(EXFOLIATED_PERMANENT_ERROR);
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      const historyMeta = await chartHistoryMetadata(status === "Sin hallazgos" ? "Estado registrado: sin hallazgos" : "Estado actualizado: " + status);
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      // Una lesión que la pieza no admite se rechaza con el motivo: antes se respondía «guardado» sin guardar nada.
      const blocker = isLesionStatus(status) ? lesionBlocker(data.teeth[tooth]) : null;
      if (blocker) return error(lesionBlockedError(status, blocker));
      const before = toothHistorySnapshot(data, tooth);
      applyStatusToChart(data, tooth, status);
      // Coherencia: una pieza ausente o con implante no tiene caras de diente natural (quedan en el historial);
      // una pieza natural no conserva la causa de pérdida (salvo la indicación de exodoncia, que la usa para el COP-D).
      // Una lesión que se suma a otro estado principal no debe borrar la corona, las caras ni la causa de pérdida de ese estado.
      const effective = isLesionStatus(status) && data.teeth[tooth] ? data.teeth[tooth] : status;
      // La corona definitiva cementada hoy también cubre las caras: el dibujo muestra el resultado y la historia conserva lo anterior.
      if (isNotInMouth(effective) || ["Implante", "Implante con pilar"].includes(effective) || (input.clearSurfaces === true && effective === "Corona"
        // Una corona anotada con fecha pasada no borra lo que se vio en la pieza después de esa fecha.
        && !(data.history ?? []).some((event) => event.tooth === tooth && event.eventType === "surface" && (event.clinicalDate ?? "") > (historyMeta.clinicalDate ?? dateInChile())))) delete data.surfaces[tooth];
      if (!["Ausente", "Implante", "Implante con pilar", "Indicación de exodoncia"].includes(effective)) delete data.missingReason[tooth];
      if (effective === "Corona" && data.crowns?.[tooth]) data.crowns[tooth] = { ...data.crowns[tooth], foundation: "tooth" };
      else if (!(effective === "Implante" && data.crowns?.[tooth]?.foundation === "implant") && !(effective === "Implante con pilar" && data.crowns?.[tooth])) delete data.crowns?.[tooth];
      const updatedAt = now();
      appendToothHistory(data, tooth, "status", before, { recordedAt: updatedAt, ...historyMeta });
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      return Response.json({ odontogram: data });
    }
    if (action === "removeToothLesion") {
      const tooth = Number(input.tooth), status = string(input.status, 48);
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !isLesionStatus(status)) return error("Estado dental inválido.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      if (data.teeth[tooth] !== status && !(data.extras?.[tooth] ?? []).includes(status)) return Response.json({ odontogram: data });
      const historyMeta = await chartHistoryMetadata("Estado retirado: " + status);
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      const before = toothHistorySnapshot(data, tooth);
      removeLesionFromChart(data, tooth, status);
      const updatedAt = now();
      appendToothHistory(data, tooth, "status", before, { recordedAt: updatedAt, ...historyMeta });
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      return Response.json({ odontogram: data });
    }
    if (action === "setCrownDetails") {
      const tooth = Number(input.tooth), material = string(input.material, 60), shade = string(input.shade, 10);
      const requested = input.foundation === "implant" || input.foundation === "tooth" ? input.foundation : null;
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || (material && !["Zirconio","Disilicato","Metal cerámica","PMMA","Resina","Otro"].includes(material)) || (shade && !/^[A-D][1-4](?:\.5)?$/i.test(shade))) return error("Revisa la pieza y el material de la corona.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      const foundation = requested ?? (data.teeth[tooth] === "Implante" || data.teeth[tooth] === "Implante con pilar" ? "implant" : "tooth");
      const fallbackTitle = foundation === "implant" ? "Corona sobre implante" : "Corona sobre diente natural";
      const historyMeta = await chartHistoryMetadata(fallbackTitle);
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      const before = toothHistorySnapshot(data, tooth);
      // El soporte elegido por el clínico corrige también el estado general que proyectó la evolución.
      if (foundation === "tooth" && ["Implante", "Implante con pilar"].includes(data.teeth[tooth] ?? "")) data.teeth[tooth] = "Corona";
      if (foundation === "implant" && data.teeth[tooth] === "Corona") data.teeth[tooth] = "Implante";
      if (foundation === "implant" && data.teeth[tooth] === "Implante con pilar") data.teeth[tooth] = "Implante";
      pruneChartExtras(data);
      if (foundation === "implant" && data.teeth[tooth] !== "Implante") return error("Primero registra el implante en la pieza indicada.");
      if (foundation === "tooth" && data.teeth[tooth] !== "Corona") return error("Primero registra una corona en la pieza indicada.");
      if (!material && foundation !== "implant") return error("Revisa la pieza y el material de la corona.");
      // «Evolucionar pieza» lo escribe y confirma el profesional: no es un dato leído de una evolución que falte confirmar.
      const crownSource = "sourceActionId" in historyMeta && historyMeta.sourceActionId?.startsWith("evolve:") ? "manual" : historyMeta.source;
      data.crowns![tooth] = { material: material || data.crowns?.[tooth]?.material || "", shade: shade || null, source: crownSource, clinicalDate: historyMeta.clinicalDate, foundation };
      const updatedAt = now();
      appendToothHistory(data, tooth, "crown", before, { recordedAt: updatedAt, ...historyMeta, title: historyMeta.title || (foundation === "implant" ? "Corona sobre implante" : "Corona sobre diente") });
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      const [verified] = await db.select({ data: toothStatuses.data }).from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
      const confirmed = verified ? normalizeOdontogram(JSON.parse(verified.data)).crowns?.[tooth] : null;
      const confirmedStatus = verified ? normalizeOdontogram(JSON.parse(verified.data)).teeth[tooth] : null;
      if (!confirmed || confirmed.foundation !== foundation || confirmedStatus !== (foundation === "implant" ? "Implante" : "Corona") || (material && confirmed.material !== material) || (shade && (confirmed.shade || "") !== shade)) return error("No se pudo verificar la corrección de la corona.", 503);
      return Response.json({ odontogram: data });
    }
    if (action === "setToothMissingReason") {
      const tooth = Number(input.tooth), reason = string(input.reason, 16);
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !["caries","other","unknown"].includes(reason)) return error("Causa de pérdida inválida.");
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      if (!data.teeth[tooth] || !["Ausente","Indicación de exodoncia","Implante","Implante con pilar"].includes(data.teeth[tooth])) return error("Primero registra la pieza como ausente, indicada para exodoncia o con implante.");
      const historyMeta = await chartHistoryMetadata("Causa de ausencia: " + (reason === "caries" ? "caries" : reason === "other" ? "otra causa" : "sin registrar"));
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      const before = toothHistorySnapshot(data, tooth);
      data.missingReason[tooth] = reason as "caries"|"other"|"unknown";
      const updatedAt = now();
      appendToothHistory(data, tooth, "missing_reason", before, { recordedAt: updatedAt, ...historyMeta });
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      return Response.json({ odontogram: data });
    }
    if (action === "setToothSurface") {
      const tooth = Number(input.tooth), surface = string(input.surface, 2), raw = input.finding;
      if (!Number.isSafeInteger(tooth) || !allowedTeeth.has(tooth) || !surfaceKeys.has(surface) || !raw || typeof raw !== "object" || Array.isArray(raw)) return error("Superficie dental inválida.");
      // Reintento de un guardado: lo que quedó bajo la corona ya cementada no se vuelve a dibujar.
      if (input.underCrown === true) {
        const [current] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
        const chart = normalizeOdontogram(current ? JSON.parse(current.data) : {});
        if (chart.teeth[tooth] === "Corona") return Response.json({ odontogram: chart });
      }
      const finding = raw as Record<string,unknown>, condition = string(finding.condition,32);
      if (!["not_examined","sound","caries","restored","sealant","other_restoration"].includes(condition)) return error("Estado de superficie inválido.");
      let normalized:SurfaceFinding;
      if (condition === "caries") {
        // Profundidad opcional (esmalte, dentina superficial/profunda, pulpar). ICDAS y actividad solo se conservan si ya venían.
        const depthRaw = finding.depth, icdas = finding.icdas == null || finding.icdas === "" ? null : Number(finding.icdas), activity = finding.activity == null || finding.activity === "" ? null : string(finding.activity,16);
        if (depthRaw != null && depthRaw !== "" && !isCariesDepth(depthRaw)) return error("Profundidad de caries inválida.");
        if (icdas !== null && (!Number.isInteger(icdas) || icdas < 1 || icdas > 6)) return error("ICDAS inválido.");
        if (activity !== null && !["active","inactive","uncertain"].includes(activity)) return error("Actividad de la lesión inválida.");
        // Una caries inactivada con un material provisorio (vidrio ionómero, eugenato…) conserva qué se colocó.
        const coverStage = activity === "inactive" ? string(finding.restorationStage, 20) : "", coverMaterial = activity === "inactive" ? string(finding.restorationMaterial, 40) : "";
        if (coverStage && !["provisional", "definitive"].includes(coverStage)) return error("Tipo de restauración inválido.");
        if (coverMaterial && !["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(coverMaterial)) return error("Material de restauración inválido.");
        normalized = {
          condition:"caries", depth: isCariesDepth(depthRaw) ? depthRaw : null, icdas:icdas as SurfaceFinding["icdas"], activity:activity as SurfaceFinding["activity"],
          ...(coverStage ? { restorationStage: coverStage as SurfaceFinding["restorationStage"] } : {}),
          ...(coverMaterial ? { restorationMaterial: coverMaterial as SurfaceFinding["restorationMaterial"] } : {}),
        };
      } else {
        const restorationStage = condition === "restored" ? string(finding.restorationStage, 20) : "";
        const restorationMaterial = condition === "restored" ? string(finding.restorationMaterial, 40) : "";
        if (restorationStage && !["provisional", "definitive"].includes(restorationStage)) return error("Tipo de restauración inválido.");
        if (restorationMaterial && !["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(restorationMaterial)) return error("Material de restauración inválido.");
        normalized = {
          condition:condition as SurfaceFinding["condition"], depth:null, icdas:null, activity:null,
          ...(condition === "restored" && restorationStage ? { restorationStage: restorationStage as SurfaceFinding["restorationStage"] } : {}),
          ...(condition === "restored" && restorationMaterial ? { restorationMaterial: restorationMaterial as SurfaceFinding["restorationMaterial"] } : {}),
        };
      }
      const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId)));
      const data = normalizeOdontogram(old ? JSON.parse(old.data) : {});
      if (isNotInMouth(data.teeth[tooth]) || ["Implante","Implante con pilar"].includes(data.teeth[tooth]??"")) return error(NO_SURFACES_ERROR);
      if (condition === "sealant" && data.teeth[tooth] === "Corona") return error("Una pieza con corona no tiene superficie para sellar.");
      const priorFinding = data.surfaces[tooth]?.[surface as OdontogramSurface];
      if (condition === "restored" && priorFinding?.condition === "restored") {
        normalized = {
          ...normalized,
          ...(!normalized.restorationStage && priorFinding.restorationStage ? { restorationStage: priorFinding.restorationStage } : {}),
          ...(!normalized.restorationMaterial && priorFinding.restorationMaterial ? { restorationMaterial: priorFinding.restorationMaterial } : {}),
        };
      }
      const historyMeta = await chartHistoryMetadata("Hallazgo actualizado en cara " + surface);
      if ("error" in historyMeta) return error(historyMeta.error);
      if (historyAlreadyRecorded(data, historyMeta)) return Response.json({ odontogram: data });
      const before = toothHistorySnapshot(data, tooth);
      data.surfaces[tooth] = { ...(data.surfaces[tooth]??{}), [surface as OdontogramSurface]: normalized };
      const updatedAt = now();
      const historyBefore = data.history?.length ?? 0;
      appendToothHistory(data, tooth, "surface", before, { recordedAt: updatedAt, ...historyMeta, surface: surface as OdontogramSurface });
      if ((data.history?.length ?? 0) > historyBefore) mergeRecentSurfaceEvent(data, tooth, surface as OdontogramSurface);
      await db.insert(toothStatuses).values({ ownerId, patientId, data: JSON.stringify(data), updatedAt }).onConflictDoUpdate({ target: toothStatuses.patientId, set: { data: JSON.stringify(data), updatedAt } });
      return Response.json({ odontogram: data });
    }
    return error("Acción no reconocida.");
  } catch {
    return error("No se pudo guardar. Comprueba la conexión y vuelve a intentarlo.", 503);
  }
}

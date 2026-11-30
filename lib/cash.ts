/**
 * Caja de la clínica: se abre con el efectivo de la gaveta, los cobros registrados en las fichas entran solos,
 * se anotan gastos e ingresos de efectivo y se cierra contando la plata (arqueo).
 * Hoy hay una sola caja por espacio; `holder_id` ('' = caja de la clínica) deja lugar para cajas por persona.
 * Toda lectura y escritura filtra por owner_id.
 */
import { chileDay } from "./chile-day.ts";

export type CashDb = { prepare(sql: string): CashStatement };
type CashStatement = {
  bind(...values: unknown[]): CashStatement;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
};

export const CASH_DDL = [
  "CREATE TABLE IF NOT EXISTS cash_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, holder_id TEXT NOT NULL DEFAULT '', opened_at TEXT NOT NULL, opened_by_id TEXT NOT NULL, opened_by_name TEXT NOT NULL, previous_fund INTEGER, opening_amount INTEGER NOT NULL, opening_note TEXT NOT NULL DEFAULT '', closed_at TEXT, closed_by_id TEXT, closed_by_name TEXT, expected_cash INTEGER, counted_cash INTEGER, left_fund INTEGER, close_note TEXT NOT NULL DEFAULT '')",
  "CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open ON cash_sessions (owner_id, holder_id) WHERE closed_at IS NULL",
  "CREATE INDEX IF NOT EXISTS cash_sessions_owner_opened_idx ON cash_sessions (owner_id, opened_at)",
  "CREATE TABLE IF NOT EXISTS cash_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, session_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, request_id TEXT, voided_at TEXT, voided_by_name TEXT)",
  "CREATE INDEX IF NOT EXISTS cash_movements_session_idx ON cash_movements (owner_id, session_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS cash_movements_request_unique ON cash_movements (owner_id, request_id)",
];

export const CASH_METHODS = ["efectivo", "debito", "credito", "transferencia", "otro"] as const;
export type CashMethod = (typeof CASH_METHODS)[number];
export const CASH_METHOD_LABEL: Record<CashMethod, string> = { efectivo: "Efectivo", debito: "Débito", credito: "Crédito", transferencia: "Transferencia", otro: "Otro" };
export type MovementKind = "gasto" | "ingreso";
export const MOVEMENT_LABEL: Record<MovementKind, string> = { gasto: "Gasto", ingreso: "Ingreso de efectivo" };
export const MAX_CASH_AMOUNT = 1_000_000_000;

export type CashSession = {
  id: number; openedAt: string; openedByName: string; previousFund: number | null; openingAmount: number; openingNote: string;
  closedAt: string | null; closedByName: string | null; expectedCash: number | null; countedCash: number | null; leftFund: number | null; closeNote: string;
};
export type CashPayment = { id: number; patientId: number; patientName: string; amount: number; method: CashMethod; concept: string; paidOn: string; createdAt: string };
export type CashMovement = { id: number; kind: MovementKind; amount: number; reason: string; createdAt: string; createdByName: string; voidedAt: string | null; voidedByName: string | null };
export type CashSummary = {
  openingAmount: number;
  byMethod: Record<CashMethod, { count: number; total: number }>;
  collected: number; cashPayments: number; incomes: number; expenses: number; expectedCash: number;
};
export type CashDetail = { session: CashSession; summary: CashSummary; payments: CashPayment[]; backdated: CashPayment[]; movements: CashMovement[] };

export const cashAmount = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CASH_AMOUNT ? value : null;

const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Cifras de una caja. Solo el efectivo está en la gaveta; los otros medios se resumen aparte. */
export function summarizeCash(openingAmount: number, payments: Pick<CashPayment, "amount" | "method">[], movements: Pick<CashMovement, "kind" | "amount" | "voidedAt">[]): CashSummary {
  const byMethod = Object.fromEntries(CASH_METHODS.map(method => [method, { count: 0, total: 0 }])) as CashSummary["byMethod"];
  for (const payment of payments) { byMethod[payment.method].count += 1; byMethod[payment.method].total += payment.amount; }
  const live = movements.filter(movement => !movement.voidedAt);
  const sum = (kind: MovementKind) => live.filter(movement => movement.kind === kind).reduce((total, movement) => total + movement.amount, 0);
  const incomes = sum("ingreso"), expenses = sum("gasto"), cashPayments = byMethod.efectivo.total;
  return {
    openingAmount, byMethod, cashPayments, incomes, expenses,
    collected: payments.reduce((total, payment) => total + payment.amount, 0),
    expectedCash: openingAmount + cashPayments + incomes - expenses,
  };
}

/** Quedó abierta de un día para otro (días de Chile). */
export const openOvernight = (session: Pick<CashSession, "openedAt" | "closedAt">, today: string) => !session.closedAt && chileDay(session.openedAt) < today;

export type DifferenceTone = "ok" | "falta" | "sobra";
export function differenceOf(counted: number, expected: number): { amount: number; tone: DifferenceTone } {
  const amount = counted - expected;
  return { amount, tone: amount === 0 ? "ok" : amount < 0 ? "falta" : "sobra" };
}

const ready = new WeakSet<CashDb>();
export async function ensureCash(db: CashDb) {
  if (ready.has(db)) return;
  for (const sql of CASH_DDL) await db.prepare(sql).run();
  ready.add(db);
}

type SessionRow = {
  id: number; opened_at: string; opened_by_name: string; previous_fund: number | null; opening_amount: number; opening_note: string;
  closed_at: string | null; closed_by_name: string | null; expected_cash: number | null; counted_cash: number | null; left_fund: number | null; close_note: string;
};
const sessionView = (row: SessionRow): CashSession => ({
  id: row.id, openedAt: row.opened_at, openedByName: row.opened_by_name, previousFund: row.previous_fund, openingAmount: row.opening_amount, openingNote: row.opening_note,
  closedAt: row.closed_at, closedByName: row.closed_by_name, expectedCash: row.expected_cash, countedCash: row.counted_cash, leftFund: row.left_fund, closeNote: row.close_note,
});
const SESSION_COLUMNS = "id, opened_at, opened_by_name, previous_fund, opening_amount, opening_note, closed_at, closed_by_name, expected_cash, counted_cash, left_fund, close_note";

export async function openCashSession(db: CashDb, ownerId: string): Promise<CashSession | null> {
  await ensureCash(db);
  const row = await db.prepare(`SELECT ${SESSION_COLUMNS} FROM cash_sessions WHERE owner_id = ? AND holder_id = '' AND closed_at IS NULL`).bind(ownerId).first<SessionRow>();
  return row ? sessionView(row) : null;
}
async function sessionById(db: CashDb, ownerId: string, id: number): Promise<CashSession | null> {
  await ensureCash(db);
  const row = await db.prepare(`SELECT ${SESSION_COLUMNS} FROM cash_sessions WHERE owner_id = ? AND id = ?`).bind(ownerId, id).first<SessionRow>();
  return row ? sessionView(row) : null;
}
export async function closedCashSessions(db: CashDb, ownerId: string, limit = 90): Promise<CashSession[]> {
  await ensureCash(db);
  const { results } = await db.prepare(`SELECT ${SESSION_COLUMNS} FROM cash_sessions WHERE owner_id = ? AND holder_id = '' AND closed_at IS NOT NULL ORDER BY closed_at DESC, id DESC LIMIT ?`).bind(ownerId, limit).all<SessionRow>();
  return results.map(sessionView);
}

type PaymentRow = { id: number; patient_id: number; patient_name: string | null; amount: number; method: string; concept: string; paid_on: string; created_at: string };
const paymentView = (row: PaymentRow): CashPayment => ({
  id: row.id, patientId: row.patient_id, patientName: row.patient_name ?? "", amount: row.amount,
  method: (CASH_METHODS as readonly string[]).includes(row.method) ? row.method as CashMethod : "otro",
  concept: row.concept, paidOn: row.paid_on, createdAt: row.created_at,
});
const PAYMENT_SELECT = "SELECT p.id, p.patient_id, n.name AS patient_name, p.amount, p.method, p.concept, p.paid_on, p.created_at FROM payments p LEFT JOIN patients n ON n.id = p.patient_id AND n.owner_id = p.owner_id";
/** Los pagos traídos desde otra plataforma son historia: nunca entran a una caja. */
const NOT_IMPORTED = "(p.request_id IS NULL OR p.request_id NOT LIKE 'imp:%')";
const FOREVER = "9999";

export async function cashDetail(db: CashDb, ownerId: string, id: number): Promise<CashDetail | null> {
  const session = await sessionById(db, ownerId, id);
  if (!session) return null;
  const openedOn = chileDay(session.openedAt);
  const [paid, moved] = await Promise.all([
    db.prepare(`${PAYMENT_SELECT} WHERE p.owner_id = ? AND p.created_at >= ? AND p.created_at <= ? AND ${NOT_IMPORTED} ORDER BY p.created_at, p.id`).bind(ownerId, session.openedAt, session.closedAt ?? FOREVER).all<PaymentRow>(),
    db.prepare("SELECT id, kind, amount, reason, created_at, created_by_name, voided_at, voided_by_name FROM cash_movements WHERE owner_id = ? AND session_id = ? ORDER BY created_at, id").bind(ownerId, id)
      .all<{ id: number; kind: string; amount: number; reason: string; created_at: string; created_by_name: string; voided_at: string | null; voided_by_name: string | null }>(),
  ]);
  const all = paid.results.map(paymentView);
  // Un cobro anotado ahora con fecha anterior a la apertura se recibió antes: se muestra, pero no suma.
  const payments = all.filter(payment => payment.paidOn >= openedOn), backdated = all.filter(payment => payment.paidOn < openedOn);
  const movements: CashMovement[] = moved.results.map(row => ({ id: row.id, kind: row.kind === "ingreso" ? "ingreso" : "gasto", amount: row.amount, reason: row.reason, createdAt: row.created_at, createdByName: row.created_by_name, voidedAt: row.voided_at, voidedByName: row.voided_by_name }));
  return { session, payments, backdated, movements, summary: summarizeCash(session.openingAmount, payments, movements) };
}

/** Cobros con fecha de hoy anotados sin una caja abierta: no suman a ninguna y se avisa. */
export async function paymentsOutsideCash(db: CashDb, ownerId: string, today: string): Promise<CashPayment[]> {
  await ensureCash(db);
  const { results } = await db.prepare(`${PAYMENT_SELECT} WHERE p.owner_id = ? AND p.paid_on = ? AND ${NOT_IMPORTED} AND NOT EXISTS (SELECT 1 FROM cash_sessions s WHERE s.owner_id = p.owner_id AND s.holder_id = '' AND p.created_at >= s.opened_at AND p.created_at <= COALESCE(s.closed_at, '${FOREVER}')) ORDER BY p.created_at, p.id`)
    .bind(ownerId, today).all<PaymentRow>();
  return results.map(paymentView);
}

export type Actor = { id: string; name: string };
export type CashResult<T = unknown> = { ok: true; value: T } | { ok: false; status: number; error: string };
const refuse = (error: string, status = 400): { ok: false; status: number; error: string } => ({ ok: false, status, error });
const changed = (result: unknown) => Number((result as { meta?: { changes?: number } })?.meta?.changes ?? 0);

export async function openCash(db: CashDb, ownerId: string, actor: Actor, input: { amount: unknown; note?: unknown }, now = new Date().toISOString()): Promise<CashResult<CashSession>> {
  const amount = cashAmount(input.amount);
  if (amount === null) return refuse("Escribe con cuánto efectivo abres la caja (puede ser 0).");
  if (await openCashSession(db, ownerId)) return refuse("Ya hay una caja abierta.", 409);
  const [last] = await closedCashSessions(db, ownerId, 1);
  try {
    await db.prepare("INSERT INTO cash_sessions (owner_id, opened_at, opened_by_id, opened_by_name, previous_fund, opening_amount, opening_note) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(ownerId, now, actor.id, actor.name.slice(0, 120), last?.leftFund ?? null, amount, line(input.note, 240)).run();
  } catch (cause) {
    // Otra persona la abrió al mismo tiempo: el índice impide dos cajas abiertas.
    if (await openCashSession(db, ownerId)) return refuse("Ya hay una caja abierta.", 409);
    throw cause;
  }
  return { ok: true, value: (await openCashSession(db, ownerId))! };
}

export async function addCashMovement(db: CashDb, ownerId: string, actor: Actor, input: { sessionId: unknown; kind: unknown; amount: unknown; reason: unknown; requestId?: unknown }, now = new Date().toISOString()): Promise<CashResult<CashDetail>> {
  const sessionId = Number(input.sessionId), amount = cashAmount(input.amount), reason = line(input.reason, 200);
  const kind = input.kind === "gasto" || input.kind === "ingreso" ? input.kind : null;
  if (!kind || !amount) return refuse("Escribe un monto mayor que 0.");
  if (reason.length < 3) return refuse(kind === "gasto" ? "Escribe en qué se gastó." : "Escribe de dónde viene el efectivo.");
  const detail = Number.isSafeInteger(sessionId) ? await cashDetail(db, ownerId, sessionId) : null;
  if (!detail) return refuse("Caja no encontrada.", 404);
  const requestId = line(input.requestId, 80) || null;
  if (requestId) {
    const repeated = await db.prepare("SELECT session_id FROM cash_movements WHERE owner_id = ? AND request_id = ?").bind(ownerId, requestId).first<{ session_id: number }>();
    if (repeated) return repeated.session_id === sessionId ? { ok: true, value: detail } : refuse("Esa solicitud pertenece a otra caja.", 409);
  }
  if (detail.session.closedAt) return refuse("Esa caja ya está cerrada.", 409);
  if (kind === "gasto" && amount > detail.summary.expectedCash) return refuse("El gasto supera el efectivo que debería haber en la caja. Revisa el monto o anota antes el ingreso.", 409);
  const result = await db.prepare("INSERT INTO cash_movements (owner_id, session_id, kind, amount, reason, created_at, created_by_id, created_by_name, request_id) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cash_sessions WHERE owner_id = ? AND id = ? AND closed_at IS NULL)")
    .bind(ownerId, sessionId, kind, amount, reason, now, actor.id, actor.name.slice(0, 120), requestId, ownerId, sessionId).run();
  if (!changed(result)) return refuse("Esa caja ya está cerrada.", 409);
  return { ok: true, value: (await cashDetail(db, ownerId, sessionId))! };
}

/** Un movimiento mal anotado se anula (queda a la vista); solo mientras la caja sigue abierta. */
export async function voidCashMovement(db: CashDb, ownerId: string, actor: Actor, movementId: unknown, now = new Date().toISOString()): Promise<CashResult<CashDetail>> {
  await ensureCash(db);
  const id = Number(movementId);
  const row = Number.isSafeInteger(id) ? await db.prepare("SELECT session_id, kind, amount, voided_at FROM cash_movements WHERE owner_id = ? AND id = ?").bind(ownerId, id).first<{ session_id: number; kind: string; amount: number; voided_at: string | null }>() : null;
  if (!row) return refuse("Movimiento no encontrado.", 404);
  const detail = (await cashDetail(db, ownerId, row.session_id))!;
  if (detail.session.closedAt) return refuse("Esa caja ya está cerrada.", 409);
  if (row.voided_at) return { ok: true, value: detail };
  if (row.kind === "ingreso" && row.amount > detail.summary.expectedCash) return refuse("Ese ingreso ya se usó en gastos. Anula primero el gasto.", 409);
  await db.prepare("UPDATE cash_movements SET voided_at = ?, voided_by_name = ? WHERE owner_id = ? AND id = ? AND voided_at IS NULL AND EXISTS (SELECT 1 FROM cash_sessions s WHERE s.owner_id = cash_movements.owner_id AND s.id = cash_movements.session_id AND s.closed_at IS NULL)")
    .bind(now, actor.name.slice(0, 120), ownerId, id).run();
  return { ok: true, value: (await cashDetail(db, ownerId, row.session_id))! };
}

/**
 * Cierra con el efectivo contado. `expected` es lo que la persona tenía a la vista: si mientras contaba entró un cobro
 * o un gasto, no se cierra y se pide revisar. El propio UPDATE vuelve a comprobarlo.
 */
export async function closeCash(db: CashDb, ownerId: string, actor: Actor, input: { sessionId: unknown; counted: unknown; leftFund: unknown; expected: unknown; note?: unknown }, now = new Date().toISOString()): Promise<CashResult<CashDetail>> {
  const sessionId = Number(input.sessionId), counted = cashAmount(input.counted), leftFund = cashAmount(input.leftFund);
  if (counted === null) return refuse("Cuenta el efectivo de la gaveta y escríbelo.");
  if (leftFund === null) return refuse("Escribe cuánto efectivo dejas para la próxima apertura (puede ser 0).");
  if (leftFund > counted) return refuse("No puedes dejar más efectivo del que contaste.");
  const detail = Number.isSafeInteger(sessionId) ? await cashDetail(db, ownerId, sessionId) : null;
  if (!detail) return refuse("Caja no encontrada.", 404);
  if (detail.session.closedAt) return refuse("Esa caja ya está cerrada.", 409);
  const stale = "Entró un cobro o un movimiento mientras contabas. Revisa el nuevo total y confirma otra vez.";
  const { expectedCash, cashPayments, incomes, expenses } = detail.summary;
  if (input.expected !== expectedCash) return refuse(stale, 409);
  const result = await db.prepare(
    "UPDATE cash_sessions SET closed_at = ?, closed_by_id = ?, closed_by_name = ?, expected_cash = ?, counted_cash = ?, left_fund = ?, close_note = ? WHERE owner_id = ? AND id = ? AND closed_at IS NULL " +
    `AND (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.owner_id = ? AND p.method = 'efectivo' AND p.created_at >= ? AND p.created_at <= ? AND p.paid_on >= ? AND ${NOT_IMPORTED}) = ? ` +
    "AND (SELECT COALESCE(SUM(CASE kind WHEN 'ingreso' THEN amount ELSE -amount END), 0) FROM cash_movements WHERE owner_id = ? AND session_id = ? AND voided_at IS NULL) = ?")
    .bind(now, actor.id, actor.name.slice(0, 120), expectedCash, counted, leftFund, line(input.note, 400), ownerId, sessionId,
      ownerId, detail.session.openedAt, now, chileDay(detail.session.openedAt), cashPayments, ownerId, sessionId, incomes - expenses).run();
  if (!changed(result)) return refuse(stale, 409);
  return { ok: true, value: (await cashDetail(db, ownerId, sessionId))! };
}

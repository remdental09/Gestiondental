// Lecturas administrativas de Niza por voz: estado de la caja y listas de «a quién llamar».
// Solo lectura: abrir o cerrar la caja, anotar gastos y marcar contactos siguen siendo de una persona (la plata
// la verifica siempre un humano). Niza lee cifras ya calculadas por /api/caja y /api/llamar; no suma ni estima.
import { CASH_METHODS, CASH_METHOD_LABEL, type CashDetail, type CashPayment } from "./cash.ts";
import { CALL_LISTS, CALL_LIST_LABEL, INACTIVE_MONTHS, type CallEntry, type CallList } from "./call-lists.ts";

export const liveAdminNames = new Set(["get_cash_status", "list_call_lists"]);

export const LIVE_ADMIN_INSTRUCTION = "Caja y recepción (solo lectura): «¿cómo va la caja?», «¿está abierta la caja?», «¿cuánto hay en efectivo?» → get_cash_status; lee solo lo que devuelve (open, collected, expectedCash, byMethod, expenses). Si open=false dilo así y, si trae lastFund, el fondo con que quedó la última. Nunca abras, cierres ni anotes movimientos en la caja: eso lo hace una persona en la pantalla Caja (abre open_section Caja si lo pide). «¿A quién tengo que llamar?», «¿quiénes están morosos?», «¿qué pacientes no tienen cita?» → list_call_lists (list = sinCita, inactivos, presupuestos o morosos; sin list trae las cuatro con su cantidad). Lee primero la cantidad y después los primeros nombres, en frases cortas, sin teléfonos. No envías mensajes ni marcas a nadie como contactado: dilo si te lo piden. Si hay más (truncated=true), pregunta si sigue con el resto.";

const NUMBER = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const pesos = (value: number) => "$" + Math.round(value).toLocaleString("es-CL");

export const liveAdminFunctions = [{
  type: "function" as const, name: "get_cash_status", strict: false,
  description: "Lee el estado de la caja de hoy: si está abierta, fondo inicial, cobrado por medio de pago, gastos, ingresos y efectivo esperado en la gaveta. Solo lectura: nunca abre, cierra ni anota movimientos. Úsala para «¿cómo va la caja?» o «¿cuánto llevo cobrado hoy?».",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}, {
  type: "function" as const, name: "list_call_lists", strict: false,
  description: "Lista a quién conviene llamar (recepción): sinCita = vinieron y no tienen cita futura; inactivos = hace meses que no vienen; presupuestos = presupuesto sin iniciar; morosos = tratamiento realizado sin pagar. Solo lectura: no envía mensajes ni marca contactos. Sin list devuelve las cuatro con su cantidad y los primeros nombres.",
  parameters: { type: "object", properties: {
    list: { type: "string", enum: [...CALL_LISTS], description: "Una lista en particular" },
    months: { type: "integer", enum: [...INACTIVE_MONTHS], description: "Meses sin venir para «inactivos» (por defecto 12)" },
    limit: { type: "integer", minimum: 1, maximum: 10, description: "Cuántos nombres traer por lista (por defecto 5)" },
  }, additionalProperties: false },
}];

type Raw = Record<string, unknown>;
type Fetcher = (url: string) => Promise<{ ok: boolean; data: Raw }>;

function cashForVoice(data: Raw): Raw {
  const detail = data.detail as CashDetail | null | undefined;
  const outside = Array.isArray(data.outside) ? data.outside as CashPayment[] : [];
  const lastFund = typeof data.lastFund === "number" ? data.lastFund : null;
  if (!detail || !detail.session || !detail.summary) {
    return { done: true, open: false, lastFund, paymentsOutsideCash: outside.length, message: "La caja de hoy no está abierta." + (lastFund !== null ? ` La última cerró dejando ${pesos(lastFund)} de fondo.` : "") };
  }
  const { session, summary } = detail;
  const byMethod = Object.fromEntries(CASH_METHODS.filter(method => NUMBER(summary.byMethod?.[method]?.count) > 0).map(method => [CASH_METHOD_LABEL[method], { pagos: NUMBER(summary.byMethod[method].count), total: NUMBER(summary.byMethod[method].total) }]));
  const movements = Array.isArray(detail.movements) ? detail.movements.filter(movement => !movement.voidedAt) : [];
  return {
    done: true, open: true, openedAt: session.openedAt, openedBy: session.openedByName,
    openingAmount: NUMBER(summary.openingAmount), collected: NUMBER(summary.collected), cashPayments: NUMBER(summary.cashPayments),
    incomes: NUMBER(summary.incomes), expenses: NUMBER(summary.expenses), expectedCash: NUMBER(summary.expectedCash), byMethod,
    movements: movements.length, paymentsOutsideCash: outside.length,
    message: `Caja abierta. Cobrado ${pesos(NUMBER(summary.collected))}; efectivo esperado en la gaveta ${pesos(NUMBER(summary.expectedCash))}.` + (outside.length ? ` Hay ${outside.length} pago${outside.length === 1 ? "" : "s"} registrado${outside.length === 1 ? "" : "s"} fuera de la caja.` : ""),
  };
}

function entryForVoice(entry: CallEntry): Raw {
  return { patientId: entry.patientId, name: entry.name, detail: entry.detail, contactedOn: entry.contactedOn, ...(entry.inTreatment ? { inTreatment: true } : {}), ...(entry.expired ? { expired: true } : {}), ...(typeof entry.owed === "number" ? { owed: entry.owed } : {}) };
}

export async function runLiveAdmin(name: string, args: Raw, call: Fetcher): Promise<Raw> {
  if (name === "get_cash_status") {
    const { ok, data } = await call("/api/caja");
    if (!ok) return { done: false, message: (typeof data.error === "string" ? data.error + " " : "") + "No des una cifra." };
    return cashForVoice(data);
  }
  if (name === "list_call_lists") {
    const wanted = typeof args.list === "string" && (CALL_LISTS as readonly string[]).includes(args.list) ? args.list as CallList : null;
    if (args.list !== undefined && args.list !== null && args.list !== "" && !wanted) return { done: false, message: "Esa lista no existe. Son sinCita, inactivos, presupuestos y morosos.", validLists: [...CALL_LISTS] };
    const months = (INACTIVE_MONTHS as readonly number[]).includes(Number(args.months)) ? Number(args.months) : null;
    const limit = Number.isInteger(args.limit) && Number(args.limit) >= 1 ? Math.min(Number(args.limit), 10) : 5;
    const { ok, data } = await call("/api/llamar" + (months ? `?meses=${months}` : ""));
    if (!ok || !data.lists || typeof data.lists !== "object") return { done: false, message: (typeof data.error === "string" ? data.error + " " : "") + "No des una cantidad." };
    const lists = data.lists as Partial<Record<CallList, CallEntry[]>>;
    const shown = wanted ? [wanted] : CALL_LISTS;
    const result = shown.map(list => {
      const entries = Array.isArray(lists[list]) ? lists[list] as CallEntry[] : [];
      return { list, label: CALL_LIST_LABEL[list], count: entries.length, truncated: entries.length > limit, entries: entries.slice(0, limit).map(entryForVoice) };
    });
    const total = result.reduce((sum, item) => sum + item.count, 0);
    return { done: true, lists: result, months: NUMBER(data.months) || undefined, readOnly: true, message: total ? "Léeles primero la cantidad de cada lista y después los primeros nombres. No se envió ni marcó nada." : "Las listas están vacías: no hay a quién llamar." };
  }
  return { done: false, message: "Esa consulta no existe." };
}

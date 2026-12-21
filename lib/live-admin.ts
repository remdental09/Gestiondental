// Lecturas administrativas de Niza por voz: estado de la caja y listas de «a quién llamar».
// Estas consultas son de lectura. Los cambios de caja se preparan con manage_clinic_operations.
import { CASH_METHODS, CASH_METHOD_LABEL, type CashDetail, type CashPayment } from "./cash.ts";
import { CALL_LISTS, CALL_LIST_LABEL, INACTIVE_MONTHS, type CallEntry, type CallList } from "./call-lists.ts";

export const liveAdminNames = new Set(["get_cash_status", "list_call_lists", "get_finance_report"]);

export const LIVE_ADMIN_INSTRUCTION = "Para leer rápidamente el estado de caja usa get_cash_status. Para abrir, cerrar, registrar o anular movimientos usa manage_clinic_operations con area caja y sus operaciones. La persona debe indicar los valores y confirmar. Para listas de contacto usa list_call_lists. No afirmes que se envió un mensaje por consultar la lista. Para finanzas, auditoría, cartera y producción usa get_finance_report. Comunica cifras del servidor, alcance y fechas; la cartera es actual, el saldo registrado no es utilidad contable. Para detalles usa nextOffset. No afirmes haber conciliado ni liquidado.";

const NUMBER = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const pesos = (value: number) => "$" + Math.round(value).toLocaleString("es-CL");

export const liveAdminFunctions = [{
  type: "function" as const, name: "get_finance_report", strict: false,
  description: "Informe financiero y auditoría de SpeakDent por período (CLP), con producción realizada, recaudación, gastos de caja, cartera actual, anticipos, alertas y actividad. El titular/admin ve clínica; dentista ve sus planes de autoría registrada. Para detalle elige sección y pagina. No liquida ni concilia automáticamente.",
  parameters: { type: "object", properties: { from: {type:"string",description:"Fecha inicial AAAA-MM-DD, por defecto inicio del mes"}, to: {type:"string",description:"Fecha final AAAA-MM-DD, por defecto hoy"}, section:{type:"string",enum:["summary","debtors","authors","services","methods","payments","movements","closures","events","adjustments","paymentAudit","alerts"]}, offset:{type:"integer",minimum:0} }, additionalProperties:false },
}, {
  type: "function" as const, name: "get_cash_status", strict: false,
  description: "Lee el estado de la caja de hoy: si está abierta, fondo inicial, cobrado por medio de pago, gastos, ingresos y efectivo esperado en la gaveta. Para cambios usa manage_clinic_operations. Úsala para «¿cómo va la caja?» o «¿cuánto llevo cobrado hoy?».",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}, {
  type: "function" as const, name: "list_call_lists", strict: false,
  description: "Lista a quién conviene llamar (recepción): sinCita = vinieron y no tienen cita futura; inactivos = hace meses que no vienen; presupuestos = presupuesto sin iniciar; morosos = tratamiento realizado sin pagar. Para morosos devuelve totalOwed (CLP de TODOS los deudores, antes de paginar) y count. Sigue nextOffset con la misma lista para obtener todos los nombres. Solo lectura: no envía mensajes ni marca contactos. Sin list devuelve las cuatro con su cantidad y los primeros nombres.",
  parameters: { type: "object", properties: {
    list: { type: "string", enum: [...CALL_LISTS], description: "Una lista en particular" },
    months: { type: "integer", enum: [...INACTIVE_MONTHS], description: "Meses sin venir para «inactivos» (por defecto 12)" },
    limit: { type: "integer", minimum: 1, maximum: 40, description: "Cuántos nombres traer por página (por defecto 5)" },
    offset: { type: "integer", minimum: 0, description: "Siguiente página de una sola lista; usa nextOffset hasta null." },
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
  if (name === "get_finance_report") {
    const sections=["summary","debtors","authors","services","methods","payments","movements","closures","events","adjustments","paymentAudit","alerts"];
    const section=args.section===undefined?"summary":String(args.section);
    if(!sections.includes(section)||[args.from,args.to].some(d=>d!==undefined&&(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)))||args.offset!==undefined&&(!Number.isSafeInteger(args.offset)||Number(args.offset)<0))return {done:false,message:"Indica fechas y sección válidas."};
    const params=new URLSearchParams();
    if(typeof args.from==="string")params.set("from",args.from);
    if(typeof args.to==="string")params.set("to",args.to);
    const {ok,data}=await call("/api/finanzas?"+params.toString());
    if(!ok||!data.summary||data.currency!=="CLP")return {done:false,message:"No se pudo verificar el informe. No des cifras."};
    const offset=Number(args.offset)||0, rows=data[section];
    if(section!=="summary"&&!Array.isArray(rows))return {done:false,message:"Detalle no disponible."};
    return {done:true,currency:data.currency,from:data.from,to:data.to,scope:data.scope,snapshotAt:data.snapshotAt,summary:data.summary,section,
      ...(Array.isArray(rows)?{count:rows.length,offset,entries:rows.slice(offset,offset+15),nextOffset:offset+15<rows.length?offset+15:null}:{}),
      message:"Cartera actual. El saldo registrado excluye costos no registrados y no es utilidad contable. Autoría de planes no equivale a ejecutor clínico. La bitácora histórica puede ser incompleta."};
  }
  if (name === "get_cash_status") {
    const { ok, data } = await call("/api/caja");
    if (!ok) return { done: false, message: (typeof data.error === "string" ? data.error + " " : "") + "No des una cifra." };
    return cashForVoice(data);
  }
  if (name === "list_call_lists") {
    const wanted = typeof args.list === "string" && (CALL_LISTS as readonly string[]).includes(args.list) ? args.list as CallList : null;
    if (args.list !== undefined && args.list !== null && args.list !== "" && !wanted) return { done: false, message: "Esa lista no existe. Son sinCita, inactivos, presupuestos y morosos.", validLists: [...CALL_LISTS] };
    const months = (INACTIVE_MONTHS as readonly number[]).includes(Number(args.months)) ? Number(args.months) : null;
    const limit = Number.isInteger(args.limit) && Number(args.limit) >= 1 ? Math.min(Number(args.limit), 40) : 5;
    const offset = Number.isSafeInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
    if (offset && !wanted) return { done: false, message: "Indica la lista que quieres continuar." };
    const { ok, data } = await call("/api/llamar" + (months ? `?meses=${months}` : ""));
    if (!ok || !data.lists || typeof data.lists !== "object") return { done: false, message: (typeof data.error === "string" ? data.error + " " : "") + "No des una cantidad." };
    const lists = data.lists as Partial<Record<CallList, CallEntry[]>>;
    const shown = wanted ? [wanted] : CALL_LISTS;
    if (shown.some(list => !Array.isArray(lists[list]))) return { done: false, message: "La lista no está completa. No des una cantidad." };
    const debtors = shown.includes("morosos") ? lists.morosos! : [];
    // La cartera no depende de la página ni de la aritmética del modelo.
    if (shown.includes("morosos") && debtors.some(entry => !Number.isSafeInteger(entry.owed) || Number(entry.owed) <= 0))
      return { done: false, message: "Hay saldos sin verificar. No des un total de deuda." };
    const totalOwed = debtors.reduce((sum, entry) => sum + (entry.owed ?? 0), 0);
    if (shown.includes("morosos") && !Number.isSafeInteger(totalOwed)) return { done: false, message: "No se pudo verificar el total de deuda." };
    const result = shown.map(list => {
      const entries = lists[list]!;
      const nextOffset = offset + limit < entries.length ? offset + limit : null;
      return { list, label: CALL_LIST_LABEL[list], count: entries.length, offset, nextOffset,
        truncated: offset > 0 || nextOffset !== null, entries: entries.slice(offset, offset + limit).map(entryForVoice),
        ...(list === "morosos" ? { totalOwed, totalOwedFormatted: pesos(totalOwed), currency: "CLP" } : {}) };
    });
    const total = result.reduce((sum, item) => sum + item.count, 0);
    const message = wanted === "morosos"
      ? `Hay ${debtors.length} pacientes con deuda por prestaciones realizadas; total de la cartera: ${pesos(totalOwed)} CLP.` + (result[0].nextOffset !== null ? " Hay más nombres: continúa con nextOffset si pidieron todos." : "")
      : total ? "Léeles primero la cantidad de cada lista y después los primeros nombres. No se envió ni marcó nada." : "Las listas están vacías: no hay a quién llamar.";
    return { done: true, lists: result, months: NUMBER(data.months) || undefined, readOnly: true, message };
  }
  return { done: false, message: "Esa consulta no existe." };
}

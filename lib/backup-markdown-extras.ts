import { chileDay } from "./chile-day.ts";
import { PHOTO_SLOTS } from "./orthodontics.ts";
import { PAYMENT_SCHEDULE_FREQUENCY_LABEL, type PaymentScheduleFrequency } from "./payment-schedule.ts";

/**
 * Texto legible de las demás partes de la ficha. Recorre lo guardado tal cual: un campo nuevo aparece aunque
 * todavía no tenga etiqueta. Los datos completos van además en el JSON del mismo documento.
 */
type Row = Record<string, unknown>;
export type MarkdownExtras = Record<string, Row[]>;
export type EvolutionRef = { id: number; clinicalDate?: string | null; recordedAt?: string | null; title: string };

const LABELS: Record<string, string> = {
  // Ficha ampliada
  socialName: "Nombre social", maritalStatus: "Estado civil", education: "Escolaridad", occupation: "Profesión u ocupación", taxId: "Identificación tributaria", gender: "Género", otherPhone: "Otro teléfono",
  homePhone: "Teléfono de casa", officePhone: "Teléfono de trabajo", address2: "Dirección complementaria", city: "Ciudad", holderType: "Tipo", patientType: "Tipo de paciente",
  institution: "Institución", agreement: "Convenio", insurance: "Previsión", insurer: "Aseguradora", branch: "Sucursal", attendingDentist: "Cirujano dentista tratante",
  referral: "Cómo llegó", companions: "Acompañantes", responsibles: "Responsables", name: "Nombre", relationship: "Parentesco", phone: "Teléfono",
  // Endodoncia
  cases: "Casos", tooth: "Pieza", type: "Tratamiento", openedOn: "Inicio", complaint: "Motivo", pain: "Dolor", tests: "Pruebas", frio: "Frío", calor: "Calor",
  electrico: "Test eléctrico", percusion: "Percusión", palpacion: "Palpación apical", mordida: "Test de mordida", movilidad: "Movilidad", sondaje: "Sondaje periodontal",
  pulpal: "Diagnóstico pulpar", periapical: "Diagnóstico periapical", difficulty: "Dificultad", diagnosisNotes: "Notas del diagnóstico", canals: "Conductos",
  apparentLength: "Longitud aparente (mm)", apexLocator: "Localizador apical (mm)", workingLength: "Longitud de trabajo (mm)", reference: "Referencia",
  apexDistance: "Distancia al ápice (mm)", masterFile: "Lima maestra", masterCone: "Cono maestro", notes: "Notas", sessions: "Sesiones", date: "Fecha", steps: "Pasos",
  irrigants: "Irrigantes", medication: "Medicación", temporary: "Sellado provisorio", obturation: "Obturación", technique: "Técnica", sealer: "Cemento",
  coronalSeal: "Sellado coronario", rx: "Radiografías", imageId: "Adjunto", stage: "Etapa", followUps: "Controles", pai: "Índice periapical", symptoms: "Síntomas",
  outcome: "Resultado", nextControlDate: "Próximo control", closedReason: "Motivo de cierre", prior: "Tratamiento previo", priorYear: "Año del tratamiento previo", finished: "Finalizado",
  // Ortodoncia
  diagnosis: "Diagnóstico", facial: "Características faciales", oclusal: "Análisis oclusal y dentario", dentoalveolar: "Dentoalveolar", articulador: "Montaje en articulador",
  periodontal: "Periodontal", atm: "ATM y musculatura", viaAerea: "Vía aérea", cefalometrico: "Análisis cefalométrico", claseEsqueletica: "Clase esquelética", value: "Hallazgo",
  plan: "Plan", startDate: "Inicio", estimatedMonths: "Meses estimados", plannedControls: "Controles planificados", xrayType: "Radiografía", appliances: "Aparatología",
  otherAppliance: "Otra aparatología", cementationUpper: "Cementación superior", cementationLower: "Cementación inferior", objective: "Objetivo", controls: "Controles",
  upperArch: "Arco superior", lowerArch: "Arco inferior", aligner: "Alineador", elastics: "Elásticos", hygiene: "Higiene", templates: "Plantillas de fotografías",
  label: "Nombre", photos: "Fotografías (adjuntos)",
  // Filas guardadas
  kind: "Tipo", text: "Texto", created_at: "Registrado", due_on: "Fecha prevista", reason: "Motivo", note: "Nota", status: "Estado", created_by: "Registrado por",
  code: "Código", title: "Título", findings: "Hallazgos", evidence: "Respaldo del texto", origin: "Origen", minutes: "Duración (minutos)", professional: "Profesional",
  start_at: "Inicio", end_at: "Término", all_day: "Todo el día", arrived_at: "Llegada", in_box_at: "Entrada al box", done_at: "Término de la atención",
};
for (const slot of PHOTO_SLOTS) LABELS[slot.key] = slot.label;
const YES_NO: Record<string, string> = { si: "Sí", no: "No" };

const label = (key: string) => LABELS[key] ?? key;
const oneLine = (value: unknown) => String(value).replace(/\s*\n\s*/g, " ");
const day = (iso: unknown) => (typeof iso === "string" && iso ? chileDay(iso).split("-").reverse().join("-") : "sin fecha");
const money = (n: unknown) => "$" + Math.round(Number(n) || 0).toLocaleString("es-CL");
/** Día de un evento del calendario. Uno de día completo se guarda con su fecha, sin hora real: pasarlo a hora de Chile lo corría al día anterior. */
const eventDay = (event: Row) => event.all_day && typeof event.start_at === "string" ? event.start_at.slice(0, 10).split("-").reverse().join("-") : day(event.start_at);
/** «1998-05-01» → «01-05-1998»; las marcas con hora se muestran por su día en Chile. */
const shown = (key: string, value: unknown): string => {
  if (key === "tooth" && Number.isInteger(Number(value)) && Number(value) > 10) return `${Math.floor(Number(value) / 10)}.${Number(value) % 10}`;
  if (typeof value === "boolean") return value ? "Sí" : "No";
  const textValue = oneLine(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(textValue)) return textValue.split("-").reverse().join("-");
  if (/^\d{4}-\d{2}-\d{2}T/.test(textValue)) return day(textValue);
  return YES_NO[textValue] ?? textValue;
};
/** Lo no registrado (vacío, cero, «no») no se escribe; los identificadores internos tampoco. */
const empty = (value: unknown): boolean => value === null || value === undefined || value === "" || value === 0 || value === false
  || (Array.isArray(value) ? value.every(empty) : typeof value === "object" && Object.entries(value as Row).every(([key, inner]) => key === "id" || key === "version" || empty(inner)));

function outline(value: Row, depth = 0): string[] {
  const pad = "  ".repeat(depth);
  return Object.entries(value).flatMap(([key, inner]) => {
    if (key === "id" || key === "version" || empty(inner)) return [];
    if (Array.isArray(inner)) {
      if (inner.every(item => typeof item !== "object")) return [`${pad}- **${label(key)}:** ${inner.map(item => shown(key, item)).join(", ")}`];
      return [`${pad}- **${label(key)}:**`, ...inner.filter(item => !empty(item)).flatMap((item, index) => [`${pad}  - ${index + 1}.`, ...outline(item as Row, depth + 2)])];
    }
    if (typeof inner === "object") return [`${pad}- **${label(key)}:**`, ...outline(inner as Row, depth + 1)];
    return [`${pad}- **${label(key)}:** ${shown(key, inner)}`];
  });
}

const section = (title: string, lines: string[]) => lines.length ? [`## ${title}`, "", ...lines, ""] : [];
const block = (body: unknown) => String(body ?? "").trim() || "(sin texto)";

export function extrasMarkdown(extras: MarkdownExtras, evolutions: EvolutionRef[], budgets: { id: number; title: string }[], appointments: { id?: number; day: string; time: string }[] = []): string[] {
  const rows = (key: string) => extras[key] ?? [];
  const removed = new Map(rows("removedEvolutions").map(row => [Number(row.evolution_id), row]));
  const evolutionName = (id: unknown) => {
    const found = evolutions.find(item => item.id === Number(id));
    if (found) return `${day(found.clinicalDate ?? found.recordedAt)} · ${found.title}`;
    const gone = removed.get(Number(id));
    return gone ? `${day(gone.clinical_date ?? gone.recorded_at)} · ${gone.title} (eliminada)` : `evolución ${id}`;
  };
  const budgetName = (id: unknown) => budgets.find(item => item.id === Number(id))?.title ?? (id ? `presupuesto ${id}` : "");
  const stored = (key: string) => rows(key).flatMap(row => outline((row.data ?? {}) as Row).concat(row.finished ? ["- **Finalizado:** Sí"] : []));
  const out: string[] = [];

  out.push(...section("Ficha ampliada", stored("profile")));
  out.push(...section("Alertas", rows("alerts").map(row => `- **${row.kind === "administrativa" ? "Administrativa" : "Médica"}:** ${oneLine(row.text)}`)));
  out.push(...section("Controles", rows("controls").map(row => `- ${shown("due_on", row.due_on)} · ${oneLine(row.reason)} · ${row.status}${row.note ? ` · ${oneLine(row.note)}` : ""}`)));
  out.push(...section("Diagnósticos", rows("diagnoses").map(row => `- ${oneLine(row.title)}${row.code ? ` (${row.code})` : ""}${row.tooth ? ` · pieza ${shown("tooth", row.tooth)}` : ""} · ${evolutionName(row.evolution_id)}${row.findings ? ` · ${oneLine(row.findings)}` : ""}`)));
  out.push(...section("Endodoncia", stored("endodontics")));
  if (rows("endodonticHistory").length) out.push("_Endodoncia: hay versiones anteriores guardadas por fecha (" + rows("endodonticHistory").map(row => shown("date", row.day)).join(", ") + "); van completas en los datos estructurados._", "");
  out.push(...section("Ortodoncia", stored("orthodontics")));
  out.push(...section("Controles periimplantarios", rows("periimplantAssessments").flatMap(row => {
    const sites = row.sites && typeof row.sites === "object" ? row.sites as Row : {};
    const tri = (value: unknown) => value === true ? "sí" : value === false ? "no" : "sin consignar";
    const details = Object.entries(sites).map(([site, value]) => {
      const reading = value && typeof value === "object" ? value as Row : {};
      const fields = [reading.probingDepth !== null && reading.probingDepth !== undefined ? `sondaje ${reading.probingDepth} mm` : "",
        reading.mucosalMargin !== null && reading.mucosalMargin !== undefined ? `margen ${reading.mucosalMargin} mm` : "",
        reading.bleeding !== null && reading.bleeding !== undefined ? `sangrado: ${tri(reading.bleeding)}` : "",
        reading.suppuration !== null && reading.suppuration !== undefined ? `supuración: ${tri(reading.suppuration)}` : ""].filter(Boolean);
      return fields.length ? `  - ${site.toUpperCase()}: ${fields.join("; ")}` : "";
    }).filter(Boolean);
    return [`- **Pieza ${oneLine(row.tooth)} · ${day(row.exam_date)}**`, ...details,
      row.keratinized_width !== null && row.keratinized_width !== undefined ? `  - Ancho de mucosa queratinizada: ${row.keratinized_width} mm` : "",
      row.plaque !== null && row.plaque !== undefined ? `  - Placa visible: ${tri(row.plaque === 1 || row.plaque === true)}` : "",
      row.note ? `  - Observaciones: ${oneLine(row.note)}` : ""].filter(Boolean);
  })));
  out.push(...section("Correcciones de evoluciones", rows("evolutionEdits").flatMap(row => [
    `### ${evolutionName(row.evolution_id)} · texto anterior, corregido el ${day(row.edited_at)} por ${oneLine(row.edited_by)}`, "", `**${oneLine(row.previous_title)}**`, "", block(row.previous_body), "",
  ])));
  out.push(...section("Evoluciones eliminadas", rows("removedEvolutions").flatMap(row => [
    `### ${day(row.clinical_date ?? row.recorded_at)} · ${oneLine(row.title)}`, "",
    `> **Eliminada** el ${day(row.removed_at)} por ${oneLine(row.removed_by)}. Motivo: ${oneLine(row.reason)}`, "", block(row.body), "",
  ])));
  out.push(...section("Autoría", [
    ...rows("evolutionAuthors").map(row => `- ${evolutionName(row.evolution_id)} · ${oneLine(row.author_name || row.author_email)}`),
    ...rows("budgetAuthors").map(row => `- Presupuesto «${budgetName(row.budget_id)}» · ${oneLine(row.author_name || row.author_email)}`),
  ]));
  const payments = rows("payments");
  if (payments.length) out.push("## Pagos", "", "| Fecha | Monto | Medio | Concepto | Presupuesto |", "|---|---|---|---|---|",
    ...payments.map(row => `| ${shown("paid_on", row.paid_on)} | ${money(row.amount)} | ${oneLine(row.method ?? "")} | ${oneLine(row.concept ?? "").replace(/\|/g, "/")} | ${budgetName(row.budget_id).replace(/\|/g, "/")} |`), "",
    `**Total recibido:** ${money(payments.reduce((sum, row) => sum + (Number(row.amount) || 0), 0))}`, "",
    ...rows("paymentAllocations").map(row => `- Abono del ${shown("paid_on", payments.find(item => item.id === row.payment_id)?.paid_on)}: ${money(row.amount)} a «${oneLine(row.item_label)}»`), "");
  const paymentSchedules = rows("paymentSchedules");
  const paymentScheduleInstallments = rows("paymentScheduleInstallments");
  const paymentScheduleAllocations = rows("paymentScheduleAllocations");
  if (paymentSchedules.length) {
    out.push("## Planes de cuotas", "");
    for (const schedule of paymentSchedules) {
      const state = schedule.status === "active" ? "Activo" : "Reemplazado";
      out.push(`- ${budgetName(schedule.budget_id)} · ${state} · ${PAYMENT_SCHEDULE_FREQUENCY_LABEL[schedule.frequency as PaymentScheduleFrequency] ?? shown("frequency", schedule.frequency)} · ${Number(schedule.installment_count) || 0} cuotas · total planificado ${money(schedule.total_amount)}`);
      for (const installment of paymentScheduleInstallments.filter(row => row.schedule_id === schedule.id)) {
        const paid = paymentScheduleAllocations.filter(row => row.installment_id === installment.id).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
        out.push(`  - Cuota ${installment.number}: vence ${shown("due_on", installment.due_on)} · ${money(installment.amount)} · abonado ${money(paid)} · saldo ${money(Math.max(0, Number(installment.amount) - paid))}`);
      }
    }
    out.push("");
  }
  // «cancelled» no prueba que la cita se haya cancelado: también queda así al desconectar un calendario o dejar de sincronizarlo.
  out.push(...section("Citas de la agenda", rows("calendarEvents").map(row => `- ${eventDay(row)} · ${oneLine(row.title)}${row.status === "cancelled" ? " · no vigente en la agenda sincronizada" : ""}`)));
  out.push(...section("Asistencia", rows("attendance").map(row => {
    const visit = row.source === "app" ? appointments.find(item => item.id === Number(row.ref_id)) : null;
    const event = row.source === "cal" ? rows("calendarEvents").find(item => item.id === Number(row.ref_id)) : null;
    const when = visit ? `${shown("date", visit.day)} ${visit.time}` : event ? eventDay(event) : `cita ${row.ref_id}`;
    return `- ${when} · ${oneLine(row.status)}`;
  })));
  return out;
}

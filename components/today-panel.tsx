"use client";

import { useMemo, useRef, useState } from "react";
import { CalendarClock, Check, MessageCircle, Search, Wallet } from "lucide-react";
import { PatientBriefCard } from "@/components/patient-brief-card";
import { RecentPatientsDropdown } from "@/components/recent-patients-dropdown";
import type { BriefBudget, BriefNote } from "@/lib/patient-brief";
import { chileDay } from "@/lib/chile-day";
import { confirmationLink } from "@/lib/confirmacion-whatsapp";
import { answerLink, answerTokenFor, LINK_FAILED, refOfEventId, registerAnswerLink } from "@/lib/enlace-confirmacion";
import { selectableStatuses } from "@/lib/role-policy";
import { agendaForDay, todayConfirmation, type EventHints, nextDay, pendingBalances, quickSearch, todayAgenda, type TodayBudget, type TodayEvent, type TodayPatient, type TodayPayment } from "@/lib/today-agenda";

const money = (amount: number) => "$" + amount.toLocaleString("es-CL");
const hourFormat = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" });
const hour = (iso: string) => hourFormat.format(new Date(iso));
const longDate = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" });

/** Panel del día: lo que importa ahora (próximo paciente, citas, saldos) y un buscador que abre la ficha por nombre o RUT. */
export function TodayPanel({ patients, events, budgets, payments, clinicName, spaceRole, attendance = {}, marks, refreshTick, onConfirm, notes = [], plans = [], onOpenPatient, onOpenAgenda }: {
  spaceRole?: string;
  attendance?: Record<string, string>;
  marks: { confirmed: Record<number, string>; declined: number[]; hints?: EventHints };
  refreshTick: number;
  onConfirm: (event: TodayEvent) => Promise<string>;
  patients: Array<TodayPatient & { allergies?: string }>;
  events: Array<TodayEvent>;
  budgets: TodayBudget[];
  payments: TodayPayment[];
  clinicName?: string;
  /** Evoluciones y planes de tratamiento, para el resumen previo a la cita. */
  notes?: Array<BriefNote & { patientId: number }>;
  plans?: Array<BriefBudget & { patientId: number }>;
  onOpenPatient: (id: number) => void;
  onOpenAgenda: () => void;
}) {
  const [query, setQuery] = useState("");
  const [recentOpen, setRecentOpen] = useState(false);
  const { confirmed, hints } = marks;
  const declined = useMemo(() => new Set(marks.declined), [marks.declined]);
  const [confirmError, setConfirmError] = useState("");
  const [confirming, setConfirming] = useState<number | null>(null);
  const confirmationLock = useRef(false);
  const [linkError, setLinkError] = useState("");
  /** Solo quien puede avisar por WhatsApp incluye el enlace «Confirmar / Anular». */
  const canAskByLink = selectableStatuses(spaceRole, ["notificada_whatsapp"]).length > 0;
  // Guardar con el mismo flujo de asistencia de la agenda general (app y cal), no con la API antigua solo de Google.
  const markConfirmed = async (event: TodayEvent) => {
    if (confirmationLock.current || !todayConfirmation(event, attendance, confirmed, declined).canConfirm) return;
    confirmationLock.current = true;
    setConfirming(event.id);
    setConfirmError("");
    try {
      const error = await onConfirm(event);
      if (error) setConfirmError(error);
    } catch (failure) {
      setConfirmError(failure instanceof Error ? failure.message : "No se pudo guardar la confirmación. Reintenta.");
    } finally { confirmationLock.current = false; setConfirming(null); }
  };
  // El reloj y las confirmaciones son los mismos que usa Agenda. Al volver a la
  // pestaña también se actualiza el día aunque no se haya modificado una cita.
  const now = useMemo(() => new Date(), [refreshTick, events]);
  const items = useMemo(() => todayAgenda(events, patients, now, hints), [events, patients, hints, now]);
  const balances = useMemo(() => pendingBalances(patients, budgets, payments), [patients, budgets, payments]);
  const results = useMemo(() => quickSearch(patients, query), [patients, query]);
  const tomorrow = useMemo(() => agendaForDay(events, patients, nextDay(chileDay(now.toISOString())), hints), [events, patients, hints, now]);
  const focus = items.find(item => item.state === "ahora") ?? items.find(item => item.state === "siguiente");
  const pending = items.filter(item => item.state !== "pasada");
  const pastCount = items.length - pending.length;

  const confirmRow = (event: TodayEvent, patient: TodayPatient | null) => {
    const mark = todayConfirmation(event, attendance, confirmed, declined);
    const target = canAskByLink ? { ...refOfEventId(event.id), day: chileDay(event.startAt), start: hour(event.startAt) } : null;
    const link = patient ? confirmationLink(patient.phone, { patientName: patient.name, day: chileDay(event.startAt), start: hour(event.startAt), clinicName, confirmed: mark.done, link: target ? answerLink(answerTokenFor(target)) : undefined }) : null;
    const send = () => { if (target) void registerAnswerLink(target).then(ok => setLinkError(ok ? "" : LINK_FAILED)); };
    const done = mark.done;
    const allowed = selectableStatuses(spaceRole, ["confirmada"]).length > 0;
    return <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      {mark.declined && <span className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900" data-testid="today-declined">Avisó que no asistirá</span>}
      {link
        ? <a href={link} target="_blank" rel="noopener noreferrer" onClick={send} className="inline-flex items-center gap-1 rounded-lg border border-[#25a244]/40 bg-[#f1fbf4] px-2.5 py-1.5 text-xs font-semibold text-[#17692e] transition hover:bg-[#e2f6e8]" data-testid="today-whatsapp"><MessageCircle className="size-4" aria-hidden="true" />WhatsApp</a>
        : <span className="text-xs text-[#6e6b7b]" title={patient ? "El paciente no tiene un celular chileno válido en su ficha." : "No se reconoce la ficha de esta cita."}>{patient ? "Sin celular" : "Sin ficha"}</span>}
      <button type="button" onClick={() => void markConfirmed(event)} disabled={confirming !== null || !allowed || !mark.canConfirm} aria-pressed={done} data-testid="today-confirm" className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${done ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-[#dfd8d2] bg-white text-[#534f61] hover:bg-[#f8f2ed]"}`}><Check className="size-4" aria-hidden="true" />{confirming === event.id ? "Guardando…" : done ? "Confirmada" : mark.closed ? "Cita cerrada" : "Marcar confirmada"}</button>
    </div>;
  };

  return <section aria-label="Tu día" data-testid="today-panel" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] [&>*]:min-w-0">
    <div className="surface fx-rise">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold">Tu día</h2>
        <p className="text-sm first-letter:uppercase text-[#6e6b7b]">{longDate.format(now)}</p>
      </div>
      {focus
        ? <div className="mt-4 rounded-xl border-l-4 border-primary bg-[#faf8fc] p-4 [overflow-wrap:anywhere]" data-testid="today-focus">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6b7b]">{focus.state === "ahora" ? "En curso" : "Siguiente paciente"} · {hour(focus.event.startAt)}</p>
          <p className="mt-1 text-xl font-semibold text-[#37353e]">{focus.patient?.name ?? focus.event.title}</p>
          {focus.patient && focus.event.title && !focus.event.title.toLowerCase().includes(focus.patient.name.toLowerCase().split(" ")[0]) && <p className="text-sm text-[#646072]">{focus.event.title}</p>}
          {focus.patient
            ? <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" onClick={() => onOpenPatient(focus.patient!.id)} className="rounded-lg bg-[#594775] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#4b3b62]" data-testid="today-open-ficha">Abrir ficha</button>{focus.state === "siguiente" && confirmRow(focus.event, focus.patient)}</div>
            : <p className="mt-2 text-xs text-[#6e6b7b]">Busca la ficha por nombre o RUT para abrirla.</p>}
          {focus.patient && <PatientBriefCard key={focus.patient.id} patientId={focus.patient.id} legacyAllergies={(focus.patient as { allergies?: string }).allergies} notes={notes.filter(note => note.patientId === focus.patient!.id)} budgets={plans.filter(plan => plan.patientId === focus.patient!.id)} payments={payments.filter(payment => payment.patientId === focus.patient!.id)} />}
        </div>
        : <p className="mt-4 text-sm leading-6 text-[#565163]" data-testid="today-empty">{items.length > 0 ? "Ya no quedan citas por atender hoy." : "No hay citas programadas para hoy."}</p>}
      {pending.length > 1 && <ul className="mt-4 divide-y divide-[#f5ede6]">{pending.filter(item => item !== focus).map(item => <li key={item.event.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
        <span className="min-w-0 truncate"><strong className="mr-2 tabular-nums">{hour(item.event.startAt)}</strong>{item.patient?.name ?? item.event.title}</span>
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-3">{item.patient && <button type="button" onClick={() => onOpenPatient(item.patient!.id)} className="text-sm font-medium text-[#594775] hover:underline">Abrir ficha</button>}{confirmRow(item.event, item.patient)}</span>
      </li>)}</ul>}
      {linkError && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">{linkError}</p>}
      {pastCount > 0 && <p className="mt-3 text-xs text-[#6e6b7b]">{pastCount} {pastCount === 1 ? "cita ya pasó" : "citas ya pasaron"} hoy.</p>}
      {tomorrow.length > 0 && <div className="mt-5 border-t border-[#f5ede6] pt-4" data-testid="today-tomorrow">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">Mañana · confirmar citas</h3><p className="text-xs text-[#6e6b7b]">{tomorrow.filter(item => todayConfirmation(item.event, attendance, confirmed, declined).done).length} de {tomorrow.length} confirmadas</p></div>
        <ul className="mt-2 divide-y divide-[#f5ede6]">{tomorrow.map(item => <li key={item.event.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"><span className="min-w-0 truncate"><strong className="mr-2 tabular-nums">{hour(item.event.startAt)}</strong>{item.patient?.name ?? item.event.title}</span>{confirmRow(item.event, item.patient)}</li>)}</ul>
      </div>}
      {confirmError && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">{confirmError}</p>}
      <button type="button" onClick={onOpenAgenda} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#f2eff7] px-4 text-sm font-semibold text-primary hover:bg-[#e9e4f1]"><CalendarClock className="size-4" aria-hidden="true" />Ver agenda completa</button>
    </div>

    <div className="space-y-5">
      <div className="surface fx-rise" style={{ animationDelay: "70ms" }}>
        <label htmlFor="today-search" className="flex items-center gap-2 text-sm font-semibold"><Search className="size-4" aria-hidden="true" />Buscar paciente</label>
        <div className="relative mt-2" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setRecentOpen(false); }}><input id="today-search" data-testid="today-search" value={query} onChange={event => setQuery(event.target.value)} onFocus={() => setRecentOpen(true)} placeholder="Nombre o RUT" autoComplete="off" className="w-full rounded-lg border border-[#dfd8d2] bg-white px-3 py-2.5 text-base outline-none focus:border-[#594775] focus:ring-2 focus:ring-[#594775]/20" /><RecentPatientsDropdown patients={patients} query={query} open={recentOpen} onOpen={id => { setRecentOpen(false); onOpenPatient(id); }}/></div>
        {query.trim().length >= 2 && (results.length > 0
          ? <ul className="mt-2 space-y-1" data-testid="today-search-results">{results.map(patient => <li key={patient.id}><button type="button" onClick={() => onOpenPatient(patient.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-[#f8f2ed]"><span className="truncate font-medium">{patient.name}</span><span className="shrink-0 text-xs text-[#6e6b7b]">{patient.rut}</span></button></li>)}</ul>
          : <p role="status" className="mt-2 text-sm text-[#625d70]">Sin coincidencias. Prueba con otro apellido o el RUT.</p>)}
      </div>
      {balances.length > 0 && <div className="surface fx-rise" style={{ animationDelay: "140ms" }} data-testid="today-balances">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4" aria-hidden="true" />Deuda por prestaciones realizadas</h3>
        <p className="text-xs text-[#6e6b7b]">Se excluyen presupuestos sin iniciar y pagos no asociados a un plan.</p>
        <ul className="mt-2 divide-y divide-[#f5ede6]">{balances.map(({ patient, owed }) => <li key={patient.id}><button type="button" onClick={() => onOpenPatient(patient.id)} className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:text-[#594775]"><span className="truncate">{patient.name}</span><strong className="shrink-0 tabular-nums">{money(owed)}</strong></button></li>)}</ul>
      </div>}
    </div>
  </section>;
}

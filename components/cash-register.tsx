"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Lock, Printer, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CASH_METHODS, CASH_METHOD_LABEL, MOVEMENT_LABEL, differenceOf, openOvernight, type CashDetail, type CashPayment, type CashSession, type MovementKind } from "@/lib/cash";
import { clp } from "@/lib/dashboard";
import { printNode } from "@/lib/print-node";

type Current = { today: string; detail: CashDetail | null; outside: CashPayment[]; lastFund: number | null };
const TZ = "America/Santiago";
const dayTime = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }).format(new Date(iso));
const clock = (iso: string) => new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }).format(new Date(iso));

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "No se pudo leer la caja.");
  return data;
}
async function send(body: Record<string, unknown>) {
  const response = await fetch("/api/caja", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(data.error || "No se pudo guardar en la caja.");
}

/** Monto en pesos: solo cifras, con puntos de miles mientras se escribe. null = vacío (distinto de 0). */
function MoneyInput({ id, value, onChange, autoFocus }: { id: string; value: number | null; onChange: (value: number | null) => void; autoFocus?: boolean }) {
  return <div className="relative max-w-52">
    <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#6b6a7c]">$</span>
    <Input id={id} data-testid={id} inputMode="numeric" autoComplete="off" autoFocus={autoFocus} className="pl-7 text-base tabular-nums" value={value === null ? "" : value.toLocaleString("es-CL")}
      onChange={event => { const digits = event.target.value.replace(/\D/g, "").slice(0, 10); onChange(digits ? Math.min(Number(digits), 1_000_000_000) : null); }}/>
  </div>;
}

function Difference({ counted, expected }: { counted: number; expected: number }) {
  const { amount, tone } = differenceOf(counted, expected);
  return <span data-testid="cash-difference" className={"inline-block rounded-full px-3 py-1 text-sm font-semibold " + (tone === "ok" ? "bg-emerald-100 text-emerald-900" : tone === "falta" ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900")}>
    {tone === "ok" ? "Cuadra" : tone === "falta" ? `Faltan ${clp(-amount)}` : `Sobran ${clp(amount)}`}
  </span>;
}

function Tile({ label, value, strong, testId }: { label: string; value: string; strong?: boolean; testId?: string }) {
  return <div className={"rounded-xl border p-3 " + (strong ? "border-[#473a6d] bg-[#f3f1f7]" : "border-[#e6e4ee]")}>
    <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6a7c]">{label}</p>
    <p data-testid={testId} className={"mt-1 font-semibold tabular-nums text-[#26243a] " + (strong ? "text-2xl" : "text-lg")}>{value}</p>
  </div>;
}

/** Resumen y movimientos de una caja; sirve para la abierta, para las cerradas y para imprimir. */
function CashSheet({ detail, onOpenPatient, onVoid, busy }: { detail: CashDetail; onOpenPatient: (id: number) => void; onVoid?: (movementId: number) => void; busy?: boolean }) {
  const { session, summary, payments, backdated, movements } = detail;
  const rows = [
    ...payments.map(payment => ({ key: `p${payment.id}`, at: payment.createdAt, payment, movement: null })),
    ...movements.map(movement => ({ key: `m${movement.id}`, at: movement.createdAt, payment: null, movement })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return <div className="space-y-4">
    <p className="text-sm text-[#615f73]">Abierta el {dayTime(session.openedAt)} por {session.openedByName}.{session.closedAt ? ` Cerrada el ${dayTime(session.closedAt)} por ${session.closedByName}.` : ""}{session.openingNote ? ` ${session.openingNote}` : ""}</p>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
      <div className="col-span-2 lg:col-span-1"><Tile strong testId="cash-expected" label={session.closedAt ? "Efectivo esperado" : "Efectivo en caja"} value={clp(session.expectedCash ?? summary.expectedCash)}/></div>
      <Tile label="Saldo inicial" value={clp(summary.openingAmount)}/>
      <Tile label={`Cobros en efectivo (${summary.byMethod.efectivo.count})`} value={clp(summary.cashPayments)} testId="cash-payments"/>
      <Tile label="Ingresos de efectivo" value={clp(summary.incomes)}/>
      <Tile label="Gastos" value={summary.expenses ? `− ${clp(summary.expenses)}` : clp(0)} testId="cash-expenses"/>
    </div>
    {session.previousFund !== null && session.previousFund !== session.openingAmount && <p className="text-sm text-amber-900">El cierre anterior dejó {clp(session.previousFund)} y esta caja abrió con {clp(session.openingAmount)}.</p>}
    {session.closedAt && session.countedCash !== null && session.expectedCash !== null && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#e6e4ee] p-3 text-sm" data-testid="cash-close-result">
      <span>Contado: <strong>{clp(session.countedCash)}</strong></span><Difference counted={session.countedCash} expected={session.expectedCash}/>
      <span>Fondo dejado: <strong>{clp(session.leftFund ?? 0)}</strong></span><span>Retirado: <strong>{clp(session.countedCash - (session.leftFund ?? 0))}</strong></span>
      {session.closeNote && <span className="basis-full text-[#615f73]">Nota: {session.closeNote}</span>}
    </div>}
    <div className="rounded-xl border border-[#e6e4ee] p-3">
      <p className="text-sm font-semibold">Total recaudado: <span data-testid="cash-collected">{clp(summary.collected)}</span></p>
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#615f73]">{CASH_METHODS.map(method => <span key={method}>{CASH_METHOD_LABEL[method]}: {clp(summary.byMethod[method].total)} ({summary.byMethod[method].count})</span>)}</p>
      <p className="mt-1 text-xs text-[#6b6a7c]">Solo el efectivo está en la gaveta; los otros medios se revisan con el banco o la máquina de tarjetas.</p>
    </div>
    {rows.length === 0 ? <p className="rounded-xl bg-[#f6f5fa] p-4 text-sm text-[#615f73]">Sin movimientos todavía. Los cobros que registres en las fichas aparecen aquí solos.</p>
      : <ul className="divide-y divide-[#ebeaf1] rounded-xl border border-[#e6e4ee]" data-testid="cash-rows">
        {rows.map(({ key, payment, movement }) => payment
          ? <li key={key} className="flex items-start gap-3 p-3 text-sm" data-testid="cash-payment-row">
            <span className="w-11 shrink-0 tabular-nums text-[#6b6a7c]">{clock(payment.createdAt)}</span>
            <span className="min-w-0 flex-1"><button type="button" onClick={() => onOpenPatient(payment.patientId)} className="block max-w-full text-left font-semibold text-[#473a6d] hover:underline">{payment.patientName || "Paciente"}</button>{payment.concept && <span className="block text-[#615f73]">{payment.concept}</span>}</span>
            <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3"><span className="order-2 rounded-full bg-[#efeef4] px-2 py-0.5 text-xs font-semibold text-[#3a2f5a] sm:order-1">{CASH_METHOD_LABEL[payment.method]}</span>
              <span className="order-1 whitespace-nowrap text-right font-semibold tabular-nums sm:order-2 sm:w-24">{clp(payment.amount)}</span></span>
          </li>
          : movement && <li key={key} className={"flex items-start gap-3 p-3 text-sm " + (movement.voidedAt ? "text-[#8a889a]" : "")} data-testid="cash-movement-row">
            <span className="w-11 shrink-0 tabular-nums text-[#6b6a7c]">{clock(movement.createdAt)}</span>
            <span className="min-w-0 flex-1"><span className={"font-semibold " + (movement.voidedAt ? "line-through" : "")}>{movement.reason}</span><span className="block text-[#6b6a7c]">{MOVEMENT_LABEL[movement.kind]} · {movement.createdByName}{movement.voidedAt ? ` · Anulado por ${movement.voidedByName}` : ""}</span></span>
            <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">{onVoid && !movement.voidedAt && <button type="button" disabled={busy} onClick={() => { if (window.confirm(`¿Anular «${movement.reason}» por ${clp(movement.amount)}? Queda a la vista, pero deja de sumar.`)) onVoid(movement.id); }} className="order-2 min-h-9 rounded-lg px-2 text-xs font-semibold text-red-800 hover:underline sm:order-1 print:hidden">Anular</button>}
              <span className={"order-1 whitespace-nowrap text-right font-semibold tabular-nums sm:order-2 sm:w-24 " + (movement.voidedAt ? "line-through" : movement.kind === "gasto" ? "text-red-800" : "text-emerald-800")}>{movement.kind === "gasto" ? "− " : "+ "}{clp(movement.amount)}</span></span>
          </li>)}
      </ul>}
    {backdated.length > 0 && <p className="text-sm text-[#615f73]" data-testid="cash-backdated">{backdated.length === 1 ? "Un cobro anotado" : `${backdated.length} cobros anotados`} con fecha anterior a la apertura ({clp(backdated.reduce((total, payment) => total + payment.amount, 0))}) no {backdated.length === 1 ? "suma" : "suman"} a esta caja.</p>}
  </div>;
}

function OpenForm({ lastFund, busy, onSubmit }: { lastFund: number | null; busy: boolean; onSubmit: (amount: number, note: string) => void }) {
  const [amount, setAmount] = useState<number | null>(lastFund);
  const [note, setNote] = useState("");
  return <form className="surface space-y-4" data-testid="cash-open-form" onSubmit={event => { event.preventDefault(); if (amount !== null) onSubmit(amount, note); }}>
    <div><h2 className="text-lg font-semibold">No hay una caja abierta</h2><p className="text-sm text-[#615f73]">Cuenta el efectivo de la gaveta y ábrela. Desde ahí, los cobros de las fichas entran solos.</p></div>
    <div><label htmlFor="cash-opening" className="mb-1 block text-sm font-semibold">Efectivo con que abres</label><MoneyInput id="cash-opening" value={amount} onChange={setAmount}/>
      {lastFund !== null && <p className={"mt-1 text-sm " + (amount !== null && amount !== lastFund ? "text-amber-900" : "text-[#6b6a7c]")}>El último cierre dejó {clp(lastFund)}.{amount !== null && amount !== lastFund ? ` Hay ${clp(Math.abs(amount - lastFund))} de ${amount < lastFund ? "menos" : "más"}.` : ""}</p>}</div>
    <div><label htmlFor="cash-opening-note" className="mb-1 block text-sm font-semibold">Nota (opcional)</label><Input id="cash-opening-note" value={note} onChange={event => setNote(event.target.value)} maxLength={240}/></div>
    <Button type="submit" disabled={busy || amount === null} data-testid="cash-open">Abrir caja</Button>
  </form>;
}

function MovementForm({ kind, busy, onCancel, onSubmit }: { kind: MovementKind; busy: boolean; onCancel: () => void; onSubmit: (amount: number, reason: string, requestId: string) => void }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  // Un doble toque o un reintento no anota dos veces el mismo movimiento.
  const requestId = useRef<string>("");
  const submit = (event: FormEvent) => { event.preventDefault(); if (!amount || reason.trim().length < 3) return; requestId.current ||= crypto.randomUUID(); onSubmit(amount, reason, requestId.current); };
  return <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-xl border border-[#cfc9e3] bg-[#f6f5fa] p-3" data-testid="cash-movement-form">
    <div><label htmlFor="cash-movement-amount" className="mb-1 block text-sm font-semibold">{kind === "gasto" ? "Monto del gasto" : "Efectivo que entra"}</label><MoneyInput id="cash-movement-amount" value={amount} onChange={value => { requestId.current = ""; setAmount(value); }} autoFocus/></div>
    <div className="min-w-48 flex-1"><label htmlFor="cash-movement-reason" className="mb-1 block text-sm font-semibold">{kind === "gasto" ? "En qué se gastó" : "De dónde viene"}</label><Input id="cash-movement-reason" value={reason} maxLength={200} onChange={event => { requestId.current = ""; setReason(event.target.value); }} placeholder={kind === "gasto" ? "Insumos, envío, retiro…" : "Sencillo para vueltos…"}/></div>
    <Button type="submit" disabled={busy || !amount || reason.trim().length < 3} data-testid="cash-movement-save">Guardar</Button>
    <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
  </form>;
}

function CloseForm({ detail, busy, onCancel, onSubmit }: { detail: CashDetail; busy: boolean; onCancel: () => void; onSubmit: (counted: number, leftFund: number, note: string) => void }) {
  const expected = detail.summary.expectedCash;
  const [counted, setCounted] = useState<number | null>(null);
  const [fund, setFund] = useState<number | null>(null);
  const [note, setNote] = useState("");
  // Se propone dejar lo mismo con que se abrió (sin pasar de lo contado); la persona puede cambiarlo.
  const leftFund = fund ?? (counted === null ? null : Math.min(detail.session.openingAmount, counted));
  const tooMuch = counted !== null && leftFund !== null && leftFund > counted;
  return <form className="space-y-3 rounded-xl border border-[#473a6d] bg-white p-4" data-testid="cash-close-form" onSubmit={event => { event.preventDefault(); if (counted !== null && leftFund !== null && !tooMuch) onSubmit(counted, leftFund, note); }}>
    <h3 className="text-base font-semibold">Cerrar caja</h3>
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div><label htmlFor="cash-counted" className="mb-1 block text-sm font-semibold">Efectivo que contaste</label><MoneyInput id="cash-counted" value={counted} onChange={setCounted} autoFocus/></div>
      <p className="text-sm">Debería haber <strong>{clp(expected)}</strong></p>
      {counted !== null && <Difference counted={counted} expected={expected}/>}
    </div>
    <div><label htmlFor="cash-fund" className="mb-1 block text-sm font-semibold">Fondo que dejas para la próxima apertura</label><MoneyInput id="cash-fund" value={leftFund} onChange={value => setFund(value ?? 0)}/>
      {counted !== null && leftFund !== null && <p className={"mt-1 text-sm " + (tooMuch ? "text-red-800" : "text-[#6b6a7c]")}>{tooMuch ? "No puedes dejar más de lo que contaste." : `Retiras ${clp(counted - leftFund)}.`}</p>}</div>
    <div><label htmlFor="cash-close-note" className="mb-1 block text-sm font-semibold">Nota (opcional){counted !== null && counted !== expected ? ": explica la diferencia" : ""}</label><Input id="cash-close-note" value={note} maxLength={400} onChange={event => setNote(event.target.value)}/></div>
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || counted === null || tooMuch} data-testid="cash-close-confirm">Confirmar cierre</Button><Button type="button" variant="outline" onClick={onCancel}>Seguir con la caja abierta</Button></div>
  </form>;
}

export function CashRegisterSection({ onOpenPatient }: { onOpenPatient: (patientId: number) => void }) {
  const [view, setView] = useState<"actual" | "cerradas">("actual");
  const [current, setCurrent] = useState<Current | null>(null);
  const [closed, setClosed] = useState<CashSession[] | null>(null);
  const [shown, setShown] = useState<CashDetail | null>(null);
  const [form, setForm] = useState<MovementKind | "cierre" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sheet = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try { setCurrent(await read<Current>("/api/caja")); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo leer la caja."); }
  }, []);
  useEffect(() => {
    queueMicrotask(() => { void load(); });
    // Al volver a la pestaña se traen los cobros registrados mientras tanto.
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  const act = async (body: Record<string, unknown>, done?: () => void) => {
    setBusy(true); setError("");
    try { await send(body); done?.(); await load(); }
    catch (cause) { const message = cause instanceof Error ? cause.message : "No se pudo guardar en la caja."; await load(); setError(message); }
    finally { setBusy(false); }
  };
  const showClosed = async () => {
    setView("cerradas"); setShown(null); setError("");
    try { setClosed((await read<{ sessions: CashSession[] }>("/api/caja?cerradas=1")).sessions); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo leer la caja."); }
  };
  const showDetail = async (id: number) => {
    setError("");
    try { setShown((await read<{ detail: CashDetail }>(`/api/caja?id=${id}`)).detail); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo leer la caja."); }
  };

  const detail = current?.detail ?? null;
  const outsideCash = (current?.outside ?? []).filter(payment => payment.method === "efectivo");
  return <div className="space-y-4" data-testid="cash-section">
    <div className="inline-flex rounded-lg bg-[#efeef4] p-1" role="tablist" aria-label="Vista de la caja">
      {([["actual", "Caja actual"], ["cerradas", "Cajas cerradas"]] as const).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={view === key} data-testid={`cash-view-${key}`} onClick={() => { if (key === "cerradas") void showClosed(); else { setView("actual"); setShown(null); void load(); } }}
          className={"min-h-11 rounded-md px-4 text-sm font-semibold sm:min-h-9 " + (view === key ? "bg-white shadow" : "text-[#615f73]")}>{label}</button>)}
    </div>
    {error && <p role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}<button type="button" className="font-semibold underline" onClick={() => void load()}>Reintentar</button></p>}

    {view === "actual" && (!current ? !error && <p role="status" className="surface text-sm text-[#6b6a7c]">Cargando la caja…</p> : <>
      {detail && openOvernight(detail.session, current.today) && <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="cash-overnight"><AlertTriangle className="mt-0.5 size-4 shrink-0"/><span>Esta caja sigue abierta desde el {dayTime(detail.session.openedAt)}. Cuenta el efectivo, ciérrala y abre la de hoy.</span></p>}
      {current.outside.length > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" data-testid="cash-outside">Hoy hay {current.outside.length === 1 ? "un cobro anotado" : `${current.outside.length} cobros anotados`} sin caja abierta ({clp(current.outside.reduce((total, payment) => total + payment.amount, 0))}; en efectivo {clp(outsideCash.reduce((total, payment) => total + payment.amount, 0))}). No {current.outside.length === 1 ? "suma" : "suman"} a ninguna caja: si ese efectivo está en la gaveta, anótalo como ingreso o inclúyelo al abrir.</p>}
      {!detail ? <OpenForm key={current.lastFund ?? "primera"} lastFund={current.lastFund} busy={busy} onSubmit={(amount, note) => void act({ action: "abrir", amount, note })}/> : <div className="surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="size-5 text-[#473a6d]"/>Caja abierta</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setForm("gasto")} data-testid="cash-add-expense"><ArrowDownCircle className="mr-1 size-4"/>Anotar gasto</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setForm("ingreso")} data-testid="cash-add-income"><ArrowUpCircle className="mr-1 size-4"/>Ingresar efectivo</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => printNode(sheet.current)}><Printer className="mr-1 size-4"/>Imprimir</Button>
            <Button type="button" size="sm" onClick={() => { setForm("cierre"); void load(); }} data-testid="cash-start-close"><Lock className="mr-1 size-4"/>Cerrar caja</Button>
          </div>
        </div>
        {(form === "gasto" || form === "ingreso") && <MovementForm key={form} kind={form} busy={busy} onCancel={() => setForm(null)} onSubmit={(amount, reason, requestId) => void act({ action: "movimiento", sessionId: detail.session.id, kind: form, amount, reason, requestId }, () => setForm(null))}/>}
        {form === "cierre" && <CloseForm key={detail.session.id} detail={detail} busy={busy} onCancel={() => setForm(null)} onSubmit={(counted, leftFund, note) => void act({ action: "cerrar", sessionId: detail.session.id, counted, leftFund, note, expected: detail.summary.expectedCash }, () => setForm(null))}/>}
        <div ref={sheet}><h2 className="mb-2 hidden text-lg font-semibold print:block">Caja abierta</h2><CashSheet detail={detail} onOpenPatient={onOpenPatient} busy={busy} onVoid={movementId => void act({ action: "anular", movementId })}/></div>
      </div>}
    </>)}

    {view === "cerradas" && (shown ? <div className="surface space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setShown(null)}>Volver a la lista</Button><Button type="button" variant="outline" size="sm" onClick={() => printNode(sheet.current)}><Printer className="mr-1 size-4"/>Imprimir</Button></div>
      <div ref={sheet}><h2 className="mb-2 text-lg font-semibold">Caja cerrada</h2><CashSheet detail={shown} onOpenPatient={onOpenPatient}/></div>
    </div> : !closed ? !error && <p role="status" className="surface text-sm text-[#6b6a7c]">Cargando cajas…</p> : closed.length === 0 ? <p className="surface text-sm text-[#615f73]">Todavía no hay cajas cerradas.</p>
      : <ul className="surface divide-y divide-[#ebeaf1]" data-testid="cash-closed-list">
        {closed.map(session => <li key={session.id}><button type="button" onClick={() => void showDetail(session.id)} className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-left text-sm hover:bg-[#f6f5fa]" data-testid="cash-closed-row">
          <span><strong className="block">{dayTime(session.closedAt!)}</strong><span className="text-[#6b6a7c]">Abierta el {dayTime(session.openedAt)} · cerró {session.closedByName}</span></span>
          <span className="flex flex-wrap items-center gap-3"><span>Contado <strong className="tabular-nums">{clp(session.countedCash ?? 0)}</strong></span><Difference counted={session.countedCash ?? 0} expected={session.expectedCash ?? 0}/></span>
        </button></li>)}
      </ul>)}
  </div>;
}

/** Aviso en Inicio solo si la caja quedó abierta de un día para otro. */
export function CashHomeNotice({ onOpen }: { onOpen: () => void }) {
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => { let alive = true; void read<{ overnightSince: string | null }>("/api/caja?aviso=1").then(data => { if (alive) setSince(data.overnightSince); }).catch(() => undefined); return () => { alive = false; }; }, []);
  if (!since) return null;
  return <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-left" data-testid="cash-home-notice">
    <span className="flex items-center gap-3"><AlertTriangle className="size-5 text-amber-800"/><span><strong className="block text-amber-950">La caja quedó abierta</strong><span className="text-sm text-amber-900">Está abierta desde el {dayTime(since)}.</span></span></span>
    <span className="text-sm font-semibold text-amber-950 underline">Ir a la caja</span>
  </button>;
}

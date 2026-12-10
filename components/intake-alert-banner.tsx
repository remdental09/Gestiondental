"use client";

import { Bell, BellOff, ClipboardCheck, X } from "lucide-react";
import { intakeAlertText, intakeArrivalTime, type IntakeAlertItem } from "@/lib/intake-alert";

/**
 * Banner flotante «X envió su preingreso»: se ve en cualquier sección, sin datos clínicos (solo nombre y hora).
 * Desaparece solo cuando el preingreso se atiende (ficha creada o eliminado) o al cerrarlo en este equipo.
 */
export function IntakeAlertBanner({ items, sound, onOpen, onDismiss, onToggleSound }: { items: IntakeAlertItem[]; sound: boolean; onOpen: (item: IntakeAlertItem) => void; onDismiss: () => void; onToggleSound: () => void }) {
  if (!items.length) return null;
  const [first] = items;
  const time = intakeArrivalTime(first.receivedAt);
  return <div role="status" aria-live="polite" data-testid="intake-alert" className="fixed bottom-3 left-3 right-3 z-50 rounded-xl border border-[#ef895f] bg-white p-3 shadow-[0_12px_32px_-12px_rgba(89,71,117,.55)] motion-safe:animate-in motion-safe:slide-in-from-bottom-4 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[26rem]">
    <div className="flex items-start gap-3">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-[#fdebe2] text-[#c95f35]"><ClipboardCheck className="size-5"/></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[#37353e]" data-testid="intake-alert-text">{intakeAlertText(items)}</p>
        <p className="text-xs text-[#6e6b7b]">{time ? `Llegó ${time}. ` : ""}Revísalo y crea la ficha.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onOpen(first)} className="inline-flex min-h-9 items-center rounded-lg bg-[#594775] px-3 text-sm font-semibold text-white hover:bg-[#4b3b62]" data-testid="intake-alert-open">{items.length > 1 ? "Ver preingresos" : "Abrir preingreso"}</button>
          <button type="button" onClick={onToggleSound} aria-pressed={sound} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#594775] hover:bg-[#f7f1eb]" data-testid="intake-alert-sound">{sound ? <Bell className="size-4"/> : <BellOff className="size-4"/>}{sound ? "Sonido activado" : "Sin sonido"}</button>
        </div>
      </div>
      <button type="button" onClick={onDismiss} aria-label="Cerrar aviso" className="grid size-9 shrink-0 place-items-center rounded-lg text-[#6e6b7b] hover:bg-[#f7f1eb]" data-testid="intake-alert-dismiss"><X className="size-4"/></button>
    </div>
  </div>;
}

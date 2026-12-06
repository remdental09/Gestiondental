"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TRASH_DAYS } from "@/lib/budget-trash";

export type TrashedBudget = { id: number; groupId: number; title: string; total: number; isAlternative: boolean; deletedAt: string; daysLeft: number };

/** Papelera de presupuestos del paciente. `version` cambia al eliminar o restaurar para volver a leerla. */
export function BudgetTrash({ patientId, version, onLoad, onRestore }: {
  patientId: number;
  version: number;
  onLoad: (patientId: number) => Promise<TrashedBudget[]>;
  onRestore: (budgetId: number) => Promise<void>;
}) {
  const [rows, setRows] = useState<TrashedBudget[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    onLoad(patientId).then(result => { if (!cancelled) { setRows(result); setError(""); } }).catch(() => { if (!cancelled) setError("No se pudo cargar la papelera. Lo eliminado sigue guardado: vuelve a abrir la pestaña."); });
    return () => { cancelled = true; };
    // onLoad cambia en cada dibujo de la ficha; solo importan el paciente y la versión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, version]);
  // Una fila por eliminación: las alternativas vuelven junto con su plan.
  const groups = rows.filter(row => row.id === row.groupId || !rows.some(other => other.id === row.groupId));
  if (!groups.length) return error ? <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-2 text-sm text-rose-900">{error}</p> : null;
  const restore = async (id: number) => {
    setBusy(true); setError("");
    try { await onRestore(id); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo restaurar."); } finally { setBusy(false); }
  };
  return <details className="mt-4 rounded-xl border border-dashed border-[#e9e0d8] p-3 text-sm" data-testid="budget-trash">
    <summary className="flex min-h-9 cursor-pointer items-center gap-2 font-semibold text-[#534f61]"><Trash2 className="size-4" aria-hidden="true"/>Papelera ({groups.length})</summary>
    <p className="mt-1 text-xs text-[#6e6b7b]">Se pueden restaurar durante {TRASH_DAYS} días; después se borran definitivamente.</p>
    {error && <p role="alert" className="mt-2 rounded-lg bg-rose-50 p-2 text-rose-900">{error}</p>}
    <ul className="mt-2 space-y-2">{groups.map(row => {
      const extra = rows.filter(other => other.groupId === row.groupId && other.id !== row.id).length;
      return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#fdfaf8] p-2">
        <span className="min-w-0 break-words">N° {row.id} · <strong>{row.title}</strong> · ${row.total.toLocaleString("es-CL")}{extra ? ` · con ${extra} alternativa${extra === 1 ? "" : "s"}` : ""}<span className="block text-xs text-[#6e6b7b]">Se borra en {row.daysLeft} día{row.daysLeft === 1 ? "" : "s"}</span></span>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void restore(row.id)} data-testid={`budget-restore-${row.id}`}><RotateCcw className="mr-1 size-4"/>Restaurar</Button>
      </li>;
    })}</ul>
  </details>;
}

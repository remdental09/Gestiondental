"use client";
/**
 * Borradores de presupuesto sin guardar de la ficha (los que Niza o el editor dejaron en el servidor).
 * Antes no se veían en ninguna parte: Niza decía «tienes un borrador» y la pestaña mostraba «Aún no hay planes».
 * Solo aparece si hay alguno; abrir y descartar los hace el profesional.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { draftRequest } from "@/lib/budget-draft-client";

type Choice = { draftId: string; title: string; statusLabel: string; items: number; firstItems: string[]; total: number; updatedAt: string; budgetId: number | null };

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export function BudgetOpenDrafts({ patientId, version, onOpen }: { patientId: number; version: number; onOpen: (draftId: string) => Promise<string | null> }) {
  const [drafts, setDrafts] = useState<Choice[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    void draftRequest("list", { patientId }).then(result => {
      if (live && result.ok === true && Array.isArray(result.drafts)) setDrafts(result.drafts as Choice[]);
    });
    return () => { live = false; };
  }, [patientId, version, reload]);
  // Lo que Niza crea, edita, guarda o descarta por voz se refleja aquí sin recargar.
  useEffect(() => {
    const refresh = () => setReload(n => n + 1);
    window.addEventListener("gd-budget-drafts-changed", refresh);
    window.addEventListener("gd-clinical-updated", refresh);
    return () => { window.removeEventListener("gd-budget-drafts-changed", refresh); window.removeEventListener("gd-clinical-updated", refresh); };
  }, []);
  if (!drafts.length) return null;
  const open = async (draftId: string) => {
    setBusy(draftId); setMessage(null);
    try { const problem = await onOpen(draftId); if (problem) { setMessage(problem); setReload(n => n + 1); } }
    finally { setBusy(null); }
  };
  const discard = async (draft: Choice) => {
    setBusy(draft.draftId); setMessage(null);
    try {
      const result = await draftRequest("discard", { draftId: draft.draftId });
      if (result.discarded === true || result.alreadyClosed === true) setDrafts(list => list.filter(d => d.draftId !== draft.draftId));
      else setMessage(String(result.message ?? "No se pudo descartar."));
    } finally { setBusy(null); setConfirmId(null); }
  };
  return (
    <section className="rounded-xl border border-dashed border-[#b6a6cd] bg-[#fbf8f5] p-4" data-testid="budget-open-drafts" data-niza-budget-draft-list={patientId}>
      <h4 className="text-sm font-semibold text-[#4b3f5e]">Borradores sin guardar ({drafts.length})</h4>
      <p className="mt-1 text-xs text-[#646072]">Todavía no son presupuestos. Ábrelos para terminarlos y guardarlos, o descártalos.</p>
      <ul className="mt-3 space-y-2">
        {drafts.map(draft => (
          <li key={draft.draftId} data-niza-budget-draft-id={draft.draftId} data-niza-budget-draft-label={[draft.title,...draft.firstItems].join(" · ")} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block font-medium text-[#173f43]">{draft.title}{draft.budgetId ? " · cambios al N° " + draft.budgetId : ""}</span>
              <span className="block text-xs text-[#6e6b7b]">
                {draft.items ? draft.items + (draft.items === 1 ? " prestación" : " prestaciones") + (draft.firstItems.length ? ": " + draft.firstItems.join(", ") : "") : "Sin prestaciones"}
                {draft.total ? " · $" + draft.total.toLocaleString("es-CL") : ""} · {draft.statusLabel} · {when(draft.updatedAt)}
              </span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy !== null} onClick={() => void open(draft.draftId)}>Abrir</Button>
              <AlertDialog open={confirmId === draft.draftId} onOpenChange={open => { if (!busy) setConfirmId(open ? draft.draftId : null); }}>
                <AlertDialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={busy !== null}>Descartar</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>¿Descartar este borrador?</AlertDialogTitle>
                    <AlertDialogDescription>{draft.title}{draft.firstItems.length ? " · " + draft.firstItems.join(", ") : ""}. Los presupuestos guardados se conservan.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy !== null}>Cancelar</AlertDialogCancel>
                    <AlertDialogAction disabled={busy !== null} onClick={event => { event.preventDefault(); void discard(draft); }}>Descartar borrador</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </span>
          </li>
        ))}
      </ul>
      {message && <p role="status" className="mt-2 text-sm text-amber-900">{message}</p>}
    </section>
  );
}

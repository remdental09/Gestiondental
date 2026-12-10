"use client";

import { Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export type PacientePorEliminar = { id: number; name: string; rut?: string };

/** Advertencia antes de eliminar un paciente completo. Lo que queda enfocado es conservarlo. */
export function DeletePatientDialog({ target, busy, onCancel, onConfirm }: { target: PacientePorEliminar | null; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return <AlertDialog open={target !== null} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    {target && <AlertDialogContent data-testid="delete-patient-dialog">
      <AlertDialogHeader>
        <AlertDialogTitle className="text-[#a43542]">Vas a eliminar un paciente</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-2 text-sm text-[#37353e]">
            <p className="break-words text-xl font-bold text-[#37353e]" data-testid="delete-patient-name">{target.name}</p>
            {target.rut && <p>{target.rut}</p>}
            <p className="text-[#6e6b7b]">Se borra su ficha completa: evoluciones, odontograma, presupuestos, pagos, citas, documentos e imágenes. No se puede deshacer. ¿Estás de acuerdo?</p>
          </div>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter className="flex-col sm:flex-row">
        <AlertDialogCancel className="min-h-11" disabled={busy}>No, conservar</AlertDialogCancel>
        <AlertDialogAction className="min-h-11 !bg-[#a43542] !text-white hover:!bg-[#8c2c38]" disabled={busy} onClick={event => { event.preventDefault(); onConfirm(); }}><Trash2 className="size-4" />{busy ? "Eliminando…" : "Sí, eliminar"}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>;
}

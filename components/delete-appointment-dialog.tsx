"use client";

import { Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { CitaPorBorrar } from "@/lib/borrar-cita";

/** Advertencia antes de eliminar una cita. Lo que queda enfocado es conservarla. */
export function DeleteAppointmentDialog({ target, onCancel, onConfirm }: { target: CitaPorBorrar | null; onCancel: () => void; onConfirm: () => void }) {
  return <AlertDialog open={target !== null} onOpenChange={open => { if (!open) onCancel(); }}>
    {target && <AlertDialogContent data-testid="delete-appointment-dialog">
      <AlertDialogHeader>
        <AlertDialogTitle className="text-[#a43542]">Vas a eliminar una cita</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-2 text-sm text-[#37353e]">
            <p className="break-words text-xl font-bold text-[#37353e]">{target.who}</p>
            <p className="font-medium first-letter:uppercase">{target.when}</p>
            {target.detail && <p className="break-words">{target.detail}</p>}
            <p className="text-[#6e6b7b]">También se borra de tu Google Calendar y no se puede deshacer. ¿Estás de acuerdo?</p>
          </div>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter className="flex-col sm:flex-row">
        <AlertDialogCancel className="min-h-11">No, conservar</AlertDialogCancel>
        <AlertDialogAction className="min-h-11 !bg-[#a43542] !text-white hover:!bg-[#8c2c38]" onClick={onConfirm}><Trash2 className="size-4" />Sí, eliminar</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>;
}

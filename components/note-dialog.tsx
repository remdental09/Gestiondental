"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** En el teléfono, el alto realmente visible: al abrir el teclado la ventana se achica y «Guardar» queda a la vista. */
function useVisibleArea(active: boolean) {
  const [area, setArea] = useState<{ top: number; height: number }>();
  useEffect(() => {
    const view = window.visualViewport;
    if (!active || !view) return;
    const phone = window.matchMedia("(max-width: 639px)");
    // Con zoom de pellizco no se toca: ahí el área visible no es la que dejó el teclado.
    const update = () => setArea(phone.matches && view.scale < 1.05 ? { top: view.offsetTop, height: view.height } : undefined);
    update();
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => { view.removeEventListener("resize", update); view.removeEventListener("scroll", update); setArea(undefined); };
  }, [active]);
  return area;
}

/** «Nueva evolución»: casi toda la ventana es para el registro clínico. */
export function NoteDialog({ open, patientName, title, onTitle, body, onBody, onDictate, onSave, onClose, saving, error }: {
  open: boolean; patientName: string; title: string; onTitle: (value: string) => void; body: string; onBody: (value: string) => void;
  onDictate: () => void; onSave: () => void; onClose: () => void; saving: boolean; error: string;
}) {
  const area = useVisibleArea(open);
  const record = useRef<HTMLTextAreaElement | null>(null);
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent
      data-testid="note-dialog"
      showCloseButton={false}
      style={area}
      // En computador se escribe de inmediato; en el teléfono el teclado sale recién al tocar el cuadro.
      onOpenAutoFocus={event => { event.preventDefault(); if (window.matchMedia("(min-width: 640px)").matches) record.current?.focus(); else (event.currentTarget as HTMLElement | null)?.focus(); }}
      className="flex min-h-0 flex-col gap-0 overflow-hidden border-[#e9e0d8] bg-white p-0 max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:h-[85dvh] sm:max-w-3xl">
      {/* Cerrar en el flujo normal de la cabecera: el cierre sticky genérico se superponía al nombre del paciente en móviles. */}
      <DialogHeader className="shrink-0 flex-row items-start justify-between gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-left sm:px-5 sm:pt-5">
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-base sm:text-lg">Nueva evolución</DialogTitle>
          <DialogDescription className="mt-1 break-words">Paciente: <strong className="text-[#37353e]">{patientName}</strong></DialogDescription>
        </div>
        <DialogClose asChild>
          <Button type="button" variant="outline" aria-label="Cerrar ventana" title="Cerrar ventana" className="size-11 shrink-0 rounded-full border-[#bbb6c9] text-[#594775] shadow-none" data-testid="note-close"><X className="size-5" aria-hidden="true"/></Button>
        </DialogClose>
      </DialogHeader>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3 sm:px-5" data-testid="note-fields">
        <label className="shrink-0 text-xs font-semibold text-[#646072]" htmlFor="note-title">Título (opcional)</label>
        <Input id="note-title" aria-label="Título" value={title} onChange={event => onTitle(event.target.value)} placeholder="Ej.: Control odontológico" className="h-10 min-w-0 shrink-0 text-base" />
        <label className="shrink-0 text-xs font-semibold text-[#646072]" htmlFor="note-record">Registro clínico</label>
        <Textarea id="note-record" ref={record} aria-label="Registro clínico" value={body} onChange={event => onBody(event.target.value)} placeholder="Motivo, hallazgos, procedimiento, indicaciones…" lang="es-CL" spellCheck className="field-sizing-fixed min-h-28 min-w-0 flex-1 resize-none text-base leading-relaxed md:text-base" />
        {body.trim() && <p className="shrink-0 text-xs text-[#646072]">Revisa piezas y dosis antes de guardar.</p>}
        {error && <p role="alert" className="shrink-0 break-words text-sm font-medium text-[#a43542]">{error}</p>}
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-[#efe7df] bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex sm:justify-end sm:px-5 sm:pb-5" data-testid="note-actions">
        <Button type="button" variant="outline" className="min-h-11 min-w-0 whitespace-normal px-2 text-center sm:px-4" onClick={onDictate} data-testid="note-dictate-ai"><Mic className="size-4 shrink-0" />{body.trim() ? "Corregir con IA" : "Dictar con IA"}</Button>
        <Button type="button" className="min-h-11 min-w-0 bg-[#594775] px-2 hover:bg-[#4b3b62] sm:px-10" onClick={onSave} disabled={saving}>{saving ? "Guardando…" : "Guardar"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

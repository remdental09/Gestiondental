"use client";
import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      style={area}
      // En computador se escribe de inmediato; en el teléfono el teclado sale recién al tocar el cuadro.
      onOpenAutoFocus={event => { event.preventDefault(); if (window.matchMedia("(min-width: 640px)").matches) record.current?.focus(); else (event.currentTarget as HTMLElement | null)?.focus(); }}
      className="flex flex-col gap-2 overflow-y-auto border-[#e9e0d8] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:h-[85dvh] sm:max-w-3xl sm:p-5">
      <DialogHeader className="shrink-0 gap-1 pr-9 text-left">
        <DialogTitle className="text-base">Nueva evolución</DialogTitle>
        <DialogDescription className="truncate">Paciente: <strong className="text-[#37353e]">{patientName}</strong></DialogDescription>
      </DialogHeader>
      <Input aria-label="Título" value={title} onChange={event => onTitle(event.target.value)} placeholder="Título (opcional)" className="h-9 shrink-0" />
      <Textarea ref={record} aria-label="Registro clínico" value={body} onChange={event => onBody(event.target.value)} placeholder="Registro clínico: motivo, hallazgos, procedimiento, indicaciones…" lang="es-CL" spellCheck className="field-sizing-fixed min-h-32 flex-1 resize-none text-base leading-relaxed md:text-base" />
      {body.trim() && <p className="shrink-0 text-xs text-[#646072]">Revisa piezas y dosis antes de guardar.</p>}
      {error && <p role="alert" className="shrink-0 text-sm font-medium text-[#a43542]">{error}</p>}
      <div className="flex shrink-0 gap-2 sm:justify-end">
        <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={onDictate} data-testid="note-dictate-ai"><Mic className="mr-2 size-4" />{body.trim() ? "Corregir con IA" : "Dictar con IA"}</Button>
        <Button type="button" className="h-11 flex-1 bg-[#594775] hover:bg-[#4b3b62] sm:flex-none sm:px-10" onClick={onSave} disabled={saving}>{saving ? "Guardando…" : "Guardar"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

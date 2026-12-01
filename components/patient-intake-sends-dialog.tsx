"use client";

import { useCallback, useEffect, useState } from "react";
import { ListChecks, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { IntakeSend, IntakeSendState } from "@/lib/intake-sends";

const STATE: Record<IntakeSendState, { label: string; style: string }> = {
  esperando: { label: "Esperando respuesta", style: "bg-amber-50 text-amber-900 border-amber-200" },
  recibido: { label: "Recibido", style: "bg-emerald-50 text-emerald-900 border-emerald-200" },
  ficha: { label: "Ficha creada", style: "bg-[#efeef4] text-[#473a6d] border-[#dddbe6]" },
  vencido: { label: "Vencido sin respuesta", style: "bg-rose-50 text-rose-900 border-rose-200" },
};
const ORIGIN = { correo: "Enviado por correo", enlace: "Enlace copiado o compartido", qr: "QR de sala de espera" } as const;
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(iso));

/** Todos los formularios de preingreso que salieron, con su fecha, destino y estado. */
export function PatientIntakeSendsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [sends, setSends] = useState<IntakeSend[] | null>(null);
  const [limit, setLimit] = useState(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/ingreso-paciente/envios", { cache: "no-store" });
      const data = await response.json() as { sends?: IntakeSend[]; limit?: number; error?: string };
      if (!response.ok || !data.sends) throw new Error(data.error || "No se pudo cargar el listado.");
      setSends(data.sends); setLimit(data.limit ?? 200);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo cargar el listado.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { if (open) void load(); }, [open, load]);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-2xl" data-testid="patient-intake-sends">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><ListChecks className="size-5 text-[#473a6d]"/>Listado de envíos de preingreso</DialogTitle>
        <DialogDescription>Cada formulario que se envió, del más reciente al más antiguo. «Recibido» significa que el paciente ya respondió y falta crear su ficha en «Nuevo paciente».</DialogDescription>
      </DialogHeader>
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
      {!sends && !error && <p role="status" className="text-sm text-[#615f73]">Cargando envíos…</p>}
      {sends && !sends.length && <p className="rounded-lg border border-[#e6e4ee] bg-[#f7f6fa] p-3 text-sm text-[#615f73]">Aún no hay envíos. Cuando prepare un formulario aparecerá aquí.</p>}
      {sends && sends.length > 0 && <ul className="divide-y divide-[#e6e4ee] rounded-lg border border-[#e6e4ee]">
        {sends.map(send => <li key={send.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm" data-testid="patient-intake-send">
          <div className="min-w-0">
            <p className="font-semibold text-[#35343f]">{send.name ?? send.sentTo ?? "Sin nombre aún"}</p>
            <p className="text-xs leading-5 text-[#6b6a7c]">
              {send.sentTo ? <>Enviado a {send.sentTo}{send.emailStatus === "failed" ? " · el correo no pudo salir" : ""}</> : ORIGIN[send.origin]} · {when(send.createdAt)}
              {send.receivedAt && send.origin !== "qr" ? <> · respondió {when(send.receivedAt)}</> : null}
              {send.state === "esperando" ? <> · vence {when(send.expiresAt)}</> : null}
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${STATE[send.state].style}`}>{STATE[send.state].label}</span>
        </li>)}
      </ul>}
      {sends && sends.length >= limit && <p className="text-xs text-[#6b6a7c]">Se muestran los últimos {limit} envíos.</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => void load()} disabled={busy}><RefreshCw className={`mr-2 size-4 ${busy ? "animate-spin" : ""}`}/>Actualizar</Button>
        <Button type="button" className="bg-[#473a6d] hover:bg-[#3a2f5a]" onClick={() => onOpenChange(false)}>Cerrar</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

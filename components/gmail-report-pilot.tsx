"use client";
import { useState } from "react";
import { demoGmailReportDetection } from "@/lib/gmail-report-pilot-demo";
export function GmailReportPilot() {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof demoGmailReportDetection> | null>(null);
  return <div className="rounded-xl border border-[#e9e0d8] bg-white p-4" data-testid="gmail-report-pilot">
    <h3 className="font-semibold text-[#594775]">Recepción automática desde Gmail · Piloto</h3>
    <p className="mt-1 text-sm text-[#646072]">Sin otra cuenta ni filtros. Por ahora solo prueba con correos ficticios, sin conexión real.</p>
    <button className="mt-3 min-h-11 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white" aria-expanded={open} type="button" onClick={() => setOpen(!open)}>Conectar correo (piloto)</button>
    {open && <div className="mt-3 space-y-3" data-testid="gmail-report-consent-preview">
      <p className="text-sm">En la integración definitiva Google solicitará permiso de lectura de Gmail. SpeakDent buscará solo mensajes relacionados con informes, sin modificar ni borrar correo. El permiso real de Google no se puede limitar a esos mensajes específicos.</p>
      <p className="text-sm">Los archivos relevantes llegarán a la bandeja de informes; la ficha se confirma por el profesional. Esta demostración no solicita credenciales ni guarda archivos.</p>
      <button type="button" className="min-h-11 rounded-xl border border-[#594775] px-4 text-sm font-semibold text-[#594775]" onClick={() => setResult(demoGmailReportDetection())}>Probar con correos de demostración</button>
      {result && <div className="rounded-lg bg-[#f7f1eb] p-3 text-sm" role="status">
        <strong>{result.candidates.length} informes detectados para revisar.</strong>
        <p>Imagenología: {result.candidates.filter(c => c.suggestedInbox === "imagen").length}. Exámenes y pases: {result.candidates.filter(c => c.suggestedInbox === "medico").length}. Tipo pendiente: {result.candidates.filter(c => c.suggestedInbox === "pendiente").length}.</p>
        <p>{result.decisions.filter(d => d.status === "ignore").length} mensajes descartados. {result.decisions.filter(d => d.status === "portal").length} enlace sin adjunto pendiente.</p>
        <p>Ningún correo real leído, ningún archivo guardado ni ficha modificada.</p>
      </div>}
    </div>}
  </div>;
}

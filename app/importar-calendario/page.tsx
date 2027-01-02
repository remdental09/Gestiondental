"use client";

import { useState } from "react";
import { ImportFile, ImportPage } from "@/components/import-file";
import { calendarPreview, type CalendarBatch } from "@/lib/calendar-preview";

const schedule = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" });

export default function ImportarCalendario() {
  const [batch, setBatch] = useState<CalendarBatch | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function select(file: File) {
    setBatch(null); setFileName(""); setError(""); setMessage(""); setBusy("reading");
    try {
      if (file.size > 200000) throw new Error("El archivo supera el máximo de 200 KB.");
      setBatch(calendarPreview(JSON.parse(await file.text())));
      setFileName(file.name);
    } catch (e) {
      setError(e instanceof SyntaxError ? "El archivo no contiene JSON válido. Revisa el formato y vuelve a seleccionarlo."
        : e instanceof Error ? e.message : "No se pudo abrir el archivo.");
    } finally { setBusy(null); }
  }

  async function save() {
    if (!batch || busy) return;
    setBusy("saving"); setError(""); setMessage("");
    try {
      const response = await fetch("/api/clinical", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "importCalendarEvents", calendarId: batch.calendarId, events: batch.events }),
      });
      const result = await response.json() as { error?: string; count?: number; imported?: boolean };
      if (!response.ok || !result.imported) throw new Error(result.error || "No se pudieron guardar las citas.");
      if (result.count !== batch.events.length) throw new Error("No se pudo verificar el lote completo. Revisa la agenda antes de reintentar.");
      setMessage((result.count === 1 ? "1 cita verificada" : result.count + " citas verificadas") + " en la ficha. Abre Agenda para ver la semana.");
      setBatch(null); setFileName("");
    } catch (e) {
      setError(e instanceof SyntaxError ? "No se pudo verificar la importación. Revisa la agenda antes de reintentar."
        : e instanceof Error ? e.message : "No se pudo importar.");
    } finally { setBusy(null); }
  }

  return <ImportPage title="Importar citas de Google Calendar" back="Volver a la ficha"
    description="Revisa las citas antes de guardarlas en tu agenda privada. Si vuelves a importar las mismas citas, se actualizarán sus horarios.">
    <section className="surface">
      <ImportFile id="calendar-file" label="Archivo de calendario" hint="JSON · Hasta 200 KB y 250 citas" disabled={!!busy}
        reading={busy === "reading"} name={fileName} onSelect={select} />
      {batch && <>
        <h2 className="mt-6 font-semibold">{batch.events.length === 1 ? "1 cita" : batch.events.length + " citas"} · Hora de Chile</h2>
        <ul className="mt-2 max-h-[45dvh] divide-y divide-border overflow-y-auto border-y border-border text-sm">
          {batch.events.map(e => <li key={e.eventId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-3">
            <span className="font-medium">{e.title}{e.status === "cancelled" && <span className="ml-2 text-red-800">Cancelada</span>}</span>
            <time dateTime={e.startAt} className="tabular-nums text-[#625d70]">{schedule.format(new Date(e.startAt))}</time>
          </li>)}
        </ul>
        <button type="button" disabled={!!busy} onClick={() => void save()} className="mt-5 min-h-11 w-full rounded-xl bg-primary px-5 py-3 font-medium text-white disabled:opacity-60 sm:w-auto">
          {busy ? "Guardando…" : "Guardar citas"}
        </button>
      </>}
      {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    </section>
  </ImportPage>;
}

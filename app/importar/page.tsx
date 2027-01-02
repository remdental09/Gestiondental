"use client";

import { useState } from "react";
import Link from "next/link";
import { ImportFile, ImportPage } from "@/components/import-file";

type Preview = { name: string; patientAlreadyLinked: boolean; notesToCreate: number; notesAlreadyPresent: number; sameNameMatches: number };
type ImportCounts = { patientsCreated: number; notesCreated: number; patientsExisting: number; notesExisting: number };

export default function Importar() {
  const [payload, setPayload] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview[] | null>(null);
  const [task, setTask] = useState<"reading" | "reviewing" | "saving" | null>(null);
  const busy = task !== null;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function changePayload(value: string) {
    setPayload(value); setPreview(null); setMessage(""); setError("");
  }

  async function loadFile(file: File) {
    setTask("reading"); setFileName(""); changePayload("");
    try {
      if (file.size > 250000) throw new Error("El archivo supera el máximo de 250 KB.");
      const value = await file.text();
      if (!Array.isArray(JSON.parse(value))) throw new Error("El archivo debe contener un lote de fichas.");
      changePayload(value); setFileName(file.name);
    } catch (e) {
      setError(e instanceof SyntaxError ? "El archivo no contiene JSON válido. Revisa el formato y vuelve a seleccionarlo."
        : e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally { setTask(null); }
  }

  async function submit(confirmed: boolean) {
    setError(""); setMessage(""); setTask(confirmed ? "saving" : "reviewing");
    try {
      if (payload.length > 250000) throw new Error("El lote supera el máximo de 250 KB.");
      const records: unknown = JSON.parse(payload);
      if (!Array.isArray(records)) throw new Error("Selecciona un archivo con una lista de fichas.");
      const response = await fetch("/api/clinical", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: confirmed ? "importDriveRecords" : "previewDriveRecords", records }),
      });
      const body: unknown = await response.json().catch(() => {
        throw new Error(confirmed ? "No se pudo verificar la importación. Revisa las fichas antes de reintentar."
          : "No se recibió una vista previa válida. Vuelve a revisar el archivo.");
      });
      if (!body || typeof body !== "object") throw new Error("No se recibió un resultado válido.");
      const result = body as { error?: string; preview?: Preview[]; result?: ImportCounts };
      if (!response.ok) throw new Error(result.error || "No se pudo completar la operación.");
      if (!confirmed) {
        if (!Array.isArray(result.preview) || result.preview.some(row => !row || typeof row.name !== "string" ||
          typeof row.patientAlreadyLinked !== "boolean" ||
          ![row.notesToCreate, row.notesAlreadyPresent, row.sameNameMatches].every(n => Number.isSafeInteger(n) && n >= 0))) throw new Error("El servidor no devolvió una vista previa válida.");
        setPreview(result.preview); return;
      }
      if (!result.result || ![result.result.patientsCreated, result.result.patientsExisting,
        result.result.notesCreated, result.result.notesExisting].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("No se recibió la confirmación de la importación. Revisa las fichas antes de reintentar.");
      const counts = result.result;
      setMessage(`Importación verificada: ${counts.patientsCreated} pacientes y ${counts.notesCreated} evoluciones incorporadas. ${counts.patientsExisting} pacientes y ${counts.notesExisting} evoluciones ya estaban presentes.`);
      setPayload(""); setFileName(""); setPreview(null);
    } catch (e) {
      setError(e instanceof SyntaxError ? "Revisa el formato JSON de los registros."
        : e instanceof Error ? e.message : "Error de importación.");
    } finally { setTask(null); }
  }

  const ambiguous = preview?.some(item => item.sameNameMatches > 0) ?? false;
  return <ImportPage title="Importar fichas de Drive" back="Volver a Pacientes"
    description="Selecciona el archivo preparado desde Drive. Revisa las fichas y las evoluciones antes de confirmar la importación.">
    <section className="surface">
      <ImportFile id="import-file" label="Archivo de fichas" hint="JSON · Hasta 250 KB" name={fileName}
        disabled={busy} reading={task === "reading"} onSelect={loadFile} />
      <p className="mt-3 text-xs leading-5 text-[#646072]">Se conservan los documentos originales. Las fichas se identifican por su carpeta y las evoluciones por documento y fecha. Las fechas no consignadas permanecen sin fecha; las notas conservan su texto original.</p>
      <button type="button" disabled={busy || !payload.trim()} onClick={() => void submit(false)} className="mt-4 min-h-11 w-full rounded-xl bg-primary px-6 py-3 font-medium text-white disabled:opacity-60 sm:w-auto">{task === "reviewing" ? "Revisando…" : "Revisar archivo"}</button>
    </section>
    {preview && <section className="surface mt-5" aria-label="Vista previa de importación">
      <h2 className="font-semibold">Vista previa</h2>
      <p role="status" className="mt-1 text-sm text-[#625d70]">{preview.length === 0 ? "No hay fichas en el lote." : preview.length === 1 ? "1 ficha" : preview.length + " fichas"}</p>
      <ul className="mt-3 divide-y divide-border border-y border-border text-sm">
        {preview.map((item, index) => <li key={index} className="grid gap-2 py-3 sm:grid-cols-2 sm:items-center sm:gap-6">
          <div>
            <p className="font-semibold">{item.name}</p>
            <p className={item.sameNameMatches ? "text-amber-800" : "text-[#625d70]"}>
              {item.sameNameMatches ? "Coincidencia por aclarar" : item.patientAlreadyLinked ? "Ficha existente" : "Ficha nueva"}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-3">
            <div><dt className="text-xs text-[#625d70]">Evoluciones nuevas</dt><dd className="font-semibold tabular-nums">{item.notesToCreate}</dd></div>
            <div><dt className="text-xs text-[#625d70]">Ya presentes</dt><dd className="font-semibold tabular-nums">{item.notesAlreadyPresent}</dd></div>
          </dl>
        </li>)}
      </ul>
      {ambiguous && <p role="alert" className="mt-3 text-sm text-amber-800">Hay nombres que coinciden con fichas sin vincular. Se debe identificar la ficha correcta antes de importar este lote.</p>}
      <button type="button" disabled={busy || ambiguous || !preview.length} onClick={() => void submit(true)} className="mt-4 min-h-11 w-full rounded-xl bg-primary px-6 py-3 font-medium text-white disabled:opacity-60 sm:w-auto">{task === "saving" ? "Guardando…" : "Confirmar importación"}</button>
    </section>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{message} <Link href="/" className="underline">Abrir pacientes</Link></p>}
    <details className="mt-4 rounded-xl border border-border bg-white px-4 py-1"><summary className="cursor-pointer py-3 text-sm font-semibold text-primary">Pegar un lote revisado</summary>
      <label className="mt-4 block text-sm font-medium" htmlFor="records">Registros clínicos</label>
      <textarea id="records" disabled={busy} className="mt-2 min-h-56 w-full rounded-xl border border-[#ddd4cd] p-4 font-mono text-sm" value={payload} onChange={e => { changePayload(e.target.value); setFileName(""); }} spellCheck={false} />
    </details>
    <details className="mt-4 rounded-xl border border-border bg-white px-4 py-1"><summary className="cursor-pointer py-3 text-sm font-semibold text-primary">Importar con ChatGPT</summary><p className="pb-3 text-sm leading-6 text-[#646072]">Conecta Google Drive y Gestión Dental en la conversación. Si el conector ya está instalado pero ChatGPT no puede usar sus herramientas, abre una conversación nueva con ambos conectores y pide importar las fichas. La sesión del sitio y las herramientas de cada conversación se gestionan por separado.</p></details>
    <p className="mt-5 text-xs leading-5 text-[#646072]">Este importador incorpora datos básicos y evoluciones. Los odontogramas, periodontogramas, citas, presupuestos e imágenes requieren su propio registro estructurado.</p>
  </ImportPage>;
}

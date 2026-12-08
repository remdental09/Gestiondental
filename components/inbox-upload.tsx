"use client";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { INBOX_MAX_ATTACHMENTS } from "@/lib/inbound-mail";

export type UploadKind = "" | "examen" | "pase";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50";

/** Sube archivos a la bandeja desde el celular o el computador, con las instrucciones a la vista. */
export function InboxUpload({ medical, onUploaded }: { medical: boolean; onUploaded: (ids: number[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const kind = useRef<UploadKind>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choose = (value: UploadKind) => { kind.current = value; input.current?.click(); };

  const send = async (files: File[]) => {
    setBusy(true); setError("");
    const ids: number[] = [], problems: string[] = [];
    if (files.length > INBOX_MAX_ATTACHMENTS) problems.push(`Se suben hasta ${INBOX_MAX_ATTACHMENTS} archivos cada vez.`);
    for (const file of files.slice(0, INBOX_MAX_ATTACHMENTS)) {
      try {
        // Las fotos del celular se achican sin perder la letra del documento.
        const { prepareImageUpload } = await import("@/lib/image-compress");
        const ready = (await prepareImageUpload(file, 2400)).file;
        const data = new FormData();
        data.set("file", ready); data.set("name", ready.name); data.set("kind", kind.current);
        const response = await fetch("/api/inbox", { method: "POST", body: data });
        const result = await response.json().catch(() => ({})) as { id?: number; error?: string };
        if (!response.ok || !result.id) throw new Error(result.error || "No se pudo subir.");
        ids.push(result.id);
      } catch (reason) { problems.push(`«${file.name}»: ${reason instanceof Error ? reason.message : "no se pudo subir."}`); }
    }
    setError(problems.join(" ")); setBusy(false);
    if (ids.length) onUploaded(ids);
  };

  return <div className="rounded-2xl border border-[#e9e0d8] bg-white p-4" data-testid="inbox-upload">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#594775]"><Upload className="size-4" aria-hidden="true"/>Subir desde tu equipo</h3>
    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[#646072]">
      <li>{medical ? "Toca «Subir examen» o «Subir pase»" : "Toca «Subir archivo»"} y elige el archivo o saca una foto (PDF, JPG o PNG, hasta 10 MB).</li>
      <li>¿Te llegó por WhatsApp? Primero guárdalo en «Fotos» o en «Archivos» (en el computador, en una carpeta).</li>
      <li>Revisa lo que leyó la IA, elige el paciente y toca «Asignar».</li>
    </ol>
    <div className="mt-3 flex flex-wrap gap-2">
      {medical ? <>
        <button type="button" className={button} disabled={busy} onClick={() => choose("examen")}>{busy ? "Subiendo…" : "Subir examen"}</button>
        <button type="button" className={button} disabled={busy} onClick={() => choose("pase")}>{busy ? "Subiendo…" : "Subir pase"}</button>
      </> : <button type="button" className={button} disabled={busy} onClick={() => choose("")}>{busy ? "Subiendo…" : "Subir archivo"}</button>}
    </div>
    <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" aria-label="Archivo para subir" onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void send(files); }}/>
    {error && <p role="alert" className="mt-2 text-sm font-medium text-[#a43542]">{error}</p>}
    <p className="mt-2 text-xs text-[#6e6b7b]">Para leerlo va una copia del archivo a OpenAI, y puede incluir el nombre del paciente impreso. Lo que no asignes se borra a los 30 días.</p>
  </div>;
}

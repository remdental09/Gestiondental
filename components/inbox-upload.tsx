"use client";
import { useRef, useState } from "react";
import { ClipboardPaste, Upload } from "lucide-react";
import { filesFromClipboard, filesFromPaste } from "@/lib/clipboard-files";
import { INBOX_MAX_ATTACHMENTS } from "@/lib/inbound-mail";
import { WORD_ACCEPT } from "@/lib/word-report";

export type UploadKind = "" | "examen" | "pase" | "dispositivo";
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50";

const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#d8cec6] bg-white px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:opacity-50";

/** Sube archivos a la bandeja desde el celular o el computador, con las instrucciones a la vista. */
export function InboxUpload({ medical, onUploaded }: { medical: boolean; onUploaded: (ids: number[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const kind = useRef<UploadKind>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choose = (value: UploadKind) => {
    kind.current = value;
    if (!input.current) return;
    // Un dispositivo médico se registra con la foto de su etiqueta: no se ofrecen PDF ni Word.
    input.current.accept = value === "dispositivo" ? PHOTO_ACCEPT : `application/pdf,${PHOTO_ACCEPT},${WORD_ACCEPT}`;
    input.current.click();
  };
  /** Recuadro para pegar a mano, cuando el botón no pudo leer lo copiado. */
  const [pasteBox, setPasteBox] = useState(false);
  const paste = async (value: UploadKind) => {
    kind.current = value; setError("");
    try {
      const files = await filesFromClipboard(await navigator.clipboard.read(), value || "pegado");
      if (files.length) { setPasteBox(false); await send(files); return; }
      setError("No encontré una foto copiada. Cópiala otra vez, o pégala en el recuadro.");
    } catch { setError("El navegador no dejó leer lo copiado. Pégalo en el recuadro."); }
    setPasteBox(true);
  };
  const pasted = (event: React.ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.textContent = "";
    const files = filesFromPaste(event.clipboardData);
    if (!files.length) { setError("Lo copiado no es una foto ni un PDF. El iPhone no pega PDF: guárdalo en «Archivos» y usa «Subir»."); return; }
    setPasteBox(false);
    void send(files);
  };

  const send = async (files: File[]) => {
    setBusy(true); setError("");
    const ids: number[] = [], problems: string[] = [];
    if (files.length > INBOX_MAX_ATTACHMENTS) problems.push(`Se suben hasta ${INBOX_MAX_ATTACHMENTS} archivos cada vez.`);
    for (const file of files.slice(0, INBOX_MAX_ATTACHMENTS)) {
      try {
        // Las fotos del celular se achican sin perder la letra del documento.
        const { convertReceiptImage, prepareImageUpload } = await import("@/lib/image-compress");
        // Una foto HEIC del iPhone se pasa a JPEG aquí: el servidor no la puede abrir.
        const photo = await convertReceiptImage(file).catch(() => { throw new Error("no se pudo abrir la foto HEIC. Compártela como JPG."); });
        const ready = (await prepareImageUpload(photo, 2400)).file;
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
    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#594775]"><Upload className="size-4" aria-hidden="true"/>Subir o pegar</h3>
    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[#646072]">
      <li>{medical ? "Toca «Subir examen», «Subir pase» o «Subir dispositivo médico»" : "Toca «Subir archivo»"} y elige el archivo o saca una foto (PDF, Word, LibreOffice, RTF, foto JPG, PNG, WebP o HEIC, hasta 10 MB; los documentos de texto se pasan a PDF).</li>
      <li>¿Te llegó una foto por WhatsApp? Mantenla presionada, toca «Copiar» y aquí {medical ? "el botón «Pegar» que corresponda" : "«Pegar»"}. Un PDF no se puede pegar en el iPhone: guárdalo en «Archivos» y súbelo.</li>
      <li>Revisa lo que leyó la IA, elige el paciente y toca «Asignar».</li>
      {medical && <li>La foto de un dispositivo médico (implante, injerto, membrana…) se añade sola a «Productos» de la ficha, con lo leído en su etiqueta.</li>}
    </ol>
    <div className="mt-3 flex flex-wrap gap-2">
      {medical ? <>
        <button type="button" className={button} disabled={busy} onClick={() => choose("examen")}>{busy ? "Subiendo…" : "Subir examen"}</button>
        <button type="button" className={button} disabled={busy} onClick={() => choose("pase")}>{busy ? "Subiendo…" : "Subir pase"}</button>
        <button type="button" className={button} disabled={busy} onClick={() => choose("dispositivo")}>{busy ? "Subiendo…" : "Subir dispositivo médico"}</button>
      </> : <button type="button" className={button} disabled={busy} onClick={() => choose("")}>{busy ? "Subiendo…" : "Subir archivo"}</button>}
    </div>
    <div className="mt-2 flex flex-wrap gap-2">
      {(medical ? [["examen", "Pegar examen"], ["pase", "Pegar pase"], ["dispositivo", "Pegar dispositivo"]] as const : [["", "Pegar"]] as const).map(([value, label]) => <button key={label} type="button" className={secondary} disabled={busy} onClick={() => void paste(value)}><ClipboardPaste className="size-4" aria-hidden="true"/>{label}</button>)}
    </div>
    {pasteBox && <div contentEditable suppressContentEditableWarning role="textbox" aria-label="Pegar aquí" onPaste={pasted} onInput={event => { event.currentTarget.textContent = ""; }} className="mt-2 min-h-16 rounded-xl border-2 border-dashed border-[#d8cec6] bg-[#fbf8f5] p-3 text-sm text-[#594775] empty:before:content-['Mantén_presionado_aquí_y_elige_«Pegar»_(en_computador,_Ctrl+V)']" data-testid="inbox-paste-box"/>}
    <input ref={input} type="file" multiple accept={`application/pdf,${PHOTO_ACCEPT},${WORD_ACCEPT}`} className="hidden" aria-label="Archivo para subir" onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void send(files); }}/>
    {error && <p role="alert" className="mt-2 text-sm font-medium text-[#a43542]">{error}</p>}
    <p className="mt-2 text-xs text-[#6e6b7b]">Para leerlo va una copia del archivo a OpenAI, y puede incluir el nombre del paciente impreso. Lo que no asignes se borra a los 30 días.</p>
  </div>;
}

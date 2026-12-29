"use client";
/* eslint-disable @next/next/no-img-element -- Las rutas de la bandeja son autenticadas y cargan con la sesión del navegador. */
import { documentLabel, isDocumentType } from "@/lib/word-report";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, FileText, RefreshCw, Trash2 } from "lucide-react";
import type { ClinicalImage } from "@/app/clinical-data";
import { preselected, suggestPatients } from "@/lib/inbox-match";
import { identifyImage } from "@/components/radiograph-review";
import type { InboxItem } from "@/components/report-review";
import { patientImageDescription } from "@/lib/patient-image-view";
import { buildImageTree } from "@/lib/image-tree";
import { cleanTooth } from "@/lib/biomedical-products";
import { registerDevice } from "@/lib/device-register";
import { isMedicalKind, medicalNote, MEDICAL_IMAGE_KIND, MEDICAL_LABEL, reportNote, SUMMARY_MAX, type MedicalKind } from "@/lib/report-reading";
import { InboxSenders } from "@/components/inbox-senders";
import { InboxUpload } from "@/components/inbox-upload";
import { GmailReportPilot } from "@/components/gmail-report-pilot";
import { GMAIL_REPORT_PILOT_AVAILABLE } from "@/lib/gmail-report-pilot";

type PatientRef = { id: number; name: string; rut?: string };
type Kind = "informe" | "radiografia" | "tomografia" | MedicalKind;
export type InboxMode = "imagen" | "medico";
type Edit = Partial<{ kind: Kind; patientId: number | ""; center: string; radiologist: string; reportDate: string; exam: string; summary: string; tooth: string }>;
type SortKey = "id" | "kind" | "patient" | "center" | "radiologist" | "date";

const KIND_LABEL: Record<Kind, string> = { informe: "Informe", radiografia: "Radiografía", tomografia: "Tomografía", ...MEDICAL_LABEL };
const isPdf = (item: InboxItem) => item.contentType === "application/pdf";
/** Word, LibreOffice, RTF o texto: se guardan tal como llegaron y se descargan para abrirlos. */
const isDocument = (item: InboxItem) => isDocumentType(item.contentType);
/** Lo que la IA dijo que es; si no lo sabe, un PDF se trata como informe y una imagen como radiografía. */
const guessKind = (item: InboxItem): Kind => item.docKind in KIND_LABEL ? item.docKind as Kind : isPdf(item) || isDocument(item) ? "informe" : "radiografia";
const cell = "w-full min-w-0 rounded-md border border-[#e6dbd2] bg-white px-2 py-2 text-sm hover:border-[#a29cbb] focus:border-[#594775] focus:outline-none";
const head = "border-b border-[#e9e0d8] bg-[#f9f4ef] px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[#594775]";
const button = "inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold disabled:opacity-50";

/** Lo propio de cada bandeja. Ambas llegan al mismo correo; el tipo de archivo decide en cuál aparece. */
const MODES = {
  imagen: {
    title: "Imagenología recibida", what: "Informes, radiografías y tomografías", reads: "La IA lee centro, radiólogo, fecha, examen y el nombre del paciente; tú confirmas a qué ficha va cada archivo.",
    center: "Centro radiológico", signer: "Radiólogo que firma", signerShort: "Radiólogo", exam: "Examen", testId: "received-imaging",
    empty: "Aún no hay nada. Súbelo desde tu equipo, o reenvía a informes@speakdent.cl un correo con el informe o la radiografía adjunta (PDF, Word, LibreOffice, RTF, JPG, PNG o WebP), y aparecerá aquí.",
  },
  medico: {
    title: "Exámenes, pases y dispositivos médicos", what: "Exámenes médicos, pases médicos y fotos de dispositivos médicos", reads: "La IA lee de quién es, quién lo emite y la fecha, y copia la conclusión o las indicaciones. Revisa contra el archivo y confirma a qué ficha va.",
    center: "Laboratorio o centro", signer: "Profesional que firma", signerShort: "Profesional", exam: "Examen o motivo", testId: "received-medical",
    empty: "Aún no hay nada. Súbelo desde tu equipo, o reenvía a informes@speakdent.cl un correo con el examen o el pase adjunto (PDF, Word, LibreOffice, RTF, JPG, PNG o WebP), y aparecerá aquí. Si algo no se reconoció solo, está en «Imagenología recibida»: cámbiale el tipo y pasará aquí.",
  },
} as const;
/** Qué se pide en cada fila: un dispositivo médico no tiene laboratorio ni firma, sino marca, pieza e indicaciones. */
const labelsOf = (mode: InboxMode, kind: Kind) => kind === "dispositivo"
  ? { center: "Marca o fabricante", signer: "Pieza FDI (si corresponde)", date: "Fecha de colocación", exam: "Dispositivo médico", summary: "Indicaciones", summaryMax: 600 }
  : { center: MODES[mode].center, signer: MODES[mode].signer, date: "Fecha", exam: MODES[mode].exam, summary: "Conclusión o indicaciones", summaryMax: SUMMARY_MAX };
/** Archivo recién asignado: dónde quedó en la ficha, para verlo con un toque. Un dispositivo médico lleva además su registro. */
type AddedFile = { imageId: number; patientId: number; patientName: string; title: string; where: string; device?: { id: number; unread: boolean } };
const inMode = (mode: InboxMode, item: InboxItem) => isMedicalKind(item.docKind) === (mode === "medico");

/** Bandeja de lo que llegó por correo a informes@speakdent.cl o se subió desde el equipo, para asignar cada archivo a su paciente. */
export function ReceivedImagingSection({ mode = "imagen", initialImageId = null, focusNonce, patients, onSaved, onOpenPatient, onOpenProduct, onOpenImage, onInboxChanged, gmailPilot = GMAIL_REPORT_PILOT_AVAILABLE }: { gmailPilot?: boolean; mode?: InboxMode; initialImageId?: number | null; focusNonce?: number; patients: readonly PatientRef[]; onSaved: (image: ClinicalImage) => void; onOpenPatient: (id: number) => void; onOpenProduct?: (patientId: number, productId: number) => void; onOpenImage?: (patientId: number, imageId: number) => void; onInboxChanged: () => void }) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "id", dir: -1 });
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [added, setAdded] = useState<AddedFile[]>([]);
  const addedRef = useRef<HTMLDivElement>(null);
  const lastAdded = added[0]?.imageId;
  // El aviso se lleva a la vista: en el celular quedaba fuera de la pantalla y no se sabía dónde fue a parar el archivo.
  useEffect(() => { if (lastAdded) addedRef.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [lastAdded]);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const handledFocus = useRef("");
  const polls = useRef(0);
  const text = MODES[mode];
  const medical = mode === "medico";

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/inbox", { cache: "no-store" });
      const data = await response.json() as { items?: InboxItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer la bandeja.");
      setItems(data.items ?? []); setError(""); onInboxChanged();
      return data.items ?? [];
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer la bandeja."); }
    finally { setLoaded(true); }
  }, [onInboxChanged]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (initialImageId === null || !loaded) return;
    const focusKey = `${mode}:${initialImageId}:${focusNonce ?? ""}`;
    if (handledFocus.current === focusKey) return;
    handledFocus.current = focusKey;
    const item = items.find(candidate => candidate.id === initialImageId && inMode(mode, candidate));
    if (!item) { setNotice("Ese archivo ya no está en esta bandeja. Actualiza la sección y vuelve a buscarlo."); return; }
    setPreviewId(item.id);
    requestAnimationFrame(() => previewRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, [initialImageId, focusNonce, loaded, items, mode]);
  // Mientras la IA lee archivos recién llegados, la tabla se refresca sola unas cuantas veces.
  const reading = items.some(item => item.readStatus === "pendiente");
  useEffect(() => {
    if (!reading) { polls.current = 0; return; }
    const timer = setInterval(() => { if (++polls.current <= 12) void load(); }, 5000);
    return () => clearInterval(timer);
  }, [reading, load]);

  /** Lo recién subido se lee de a uno; si la IA lo pone en la otra bandeja, se dice dónde quedó. */
  const uploaded = async (ids: number[]) => {
    setNotice(ids.length === 1 ? "Archivo subido. Revisa abajo, elige el paciente y toca «Asignar»." : `${ids.length} archivos subidos. Revisa abajo cada uno y toca «Asignar».`);
    await load();
    for (const id of ids) {
      await fetch(`/api/inbox/${id}/leer`, { method: "POST" }).catch(() => undefined);
      const item = (await load())?.find(other => other.id === id);
      if (item && !inMode(mode, item)) setNotice(`«${item.name}» quedó en «${MODES[medical ? "imagen" : "medico"].title}».`);
    }
  };

  const edit = (id: number, patch: Edit) => setEdits(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  const suggestions = useMemo(() => new Map(items.map(item => [item.id, suggestPatients(item.patientName, item.patientRut ?? "", patients)])), [items, patients]);
  /** Con una sola coincidencia se propone; con varias, o si el RUT contradice al nombre, el profesional elige. */
  const chosenPatient = (item: InboxItem): number | "" => {
    const own = edits[item.id]?.patientId;
    if (own !== undefined) return own;
    const suggestion = suggestions.get(item.id);
    return suggestion ? preselected(suggestion) : "";
  };
  const value = (item: InboxItem) => {
    const kind = edits[item.id]?.kind ?? guessKind(item), device = kind === "dispositivo";
    return {
    kind, tooth: edits[item.id]?.tooth ?? "",
    center: edits[item.id]?.center ?? item.center, radiologist: edits[item.id]?.radiologist ?? item.radiologist,
    // La fecha leída en una etiqueta es de fabricación o vencimiento, y la de recepción no dice cuándo se colocó: queda vacía.
    reportDate: edits[item.id]?.reportDate ?? (device ? "" : item.reportDate || item.examDate), exam: edits[item.id]?.exam ?? item.exam,
    // Las indicaciones de un dispositivo las da el profesional: nunca se rellenan con lo leído.
    summary: edits[item.id]?.summary ?? (device ? "" : item.summary ?? ""),
    };
  };
  const toothInput = (item: InboxItem, tooth: string) => <input aria-label="Pieza FDI" className={cell} value={tooth} inputMode="decimal" maxLength={4} onChange={event => edit(item.id, { tooth: event.target.value })} placeholder="Pieza, ej.: 3.6"/>;

  const rows = useMemo(() => {
    const patientName = (item: InboxItem) => patients.find(patient => patient.id === chosenPatient(item))?.name ?? item.patientName;
    const keyOf = (item: InboxItem): string | number => {
      const current = value(item);
      return sort.key === "id" ? item.id : sort.key === "kind" ? current.kind : sort.key === "patient" ? patientName(item).toLocaleLowerCase("es") : sort.key === "center" ? current.center.toLocaleLowerCase("es") : sort.key === "radiologist" ? current.radiologist.toLocaleLowerCase("es") : current.reportDate;
    };
    return items.filter(item => inMode(mode, item) && (!onlyOpen || chosenPatient(item) === "")).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0) * sort.dir);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chosenPatient/value dependen de items, edits y suggestions.
  }, [items, edits, suggestions, sort, onlyOpen, patients, mode]);

  const sortBy = (key: SortKey) => setSort(previous => ({ key, dir: previous.key === key ? (previous.dir === 1 ? -1 : 1) : key === "id" ? -1 : 1 }));
  const header = (key: SortKey, label: string) => <th className={head} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}><button type="button" className="inline-flex max-w-full items-center gap-1 text-left uppercase" onClick={() => sortBy(key)}>{label}{sort.key === key && (sort.dir === 1 ? <ArrowUp className="size-3 shrink-0"/> : <ArrowDown className="size-3 shrink-0"/>)}</button></th>;

  const reread = async (item: InboxItem) => {
    setBusyId(item.id); setError("");
    try {
      const response = await fetch(`/api/inbox/${item.id}/leer`, { method: "POST" });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "No se pudo leer el archivo.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer el archivo."); await load(); }
    finally { setBusyId(null); }
  };
  /** Si el tipo elegido es de la otra bandeja, el archivo se guarda así y pasa allá. */
  const changeKind = async (item: InboxItem, kind: Kind) => {
    if (isMedicalKind(kind) === medical) { edit(item.id, { kind }); setNotice(""); return; }
    setBusyId(item.id); setError("");
    try {
      const response = await fetch(`/api/inbox/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ docKind: kind }) });
      if (!response.ok) throw new Error("No se pudo cambiar el tipo.");
      setItems(list => list.map(other => other.id === item.id ? { ...other, docKind: kind } : other));
      setEdits(previous => { const next = { ...previous }; delete next[item.id]; return next; });
      setNotice(`«${item.name}» pasó a «${MODES[medical ? "imagen" : "medico"].title}».`);
      onInboxChanged();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo cambiar el tipo."); }
    finally { setBusyId(null); }
  };
  /** Qué dice el documento y por qué se propone (o no) una ficha. */
  const hint = (item: InboxItem) => {
    const suggestion = suggestions.get(item.id), found = suggestion?.matches ?? [];
    const said = [item.patientName ? `«${item.patientName}»` : "", item.patientRut ? `RUT ${item.patientRut}` : ""].filter(Boolean).join(" · ");
    if (!said) return "";
    const why = suggestion?.conflict ? " · el RUT no coincide con la ficha, revisa" : !found.length ? " · sin ficha que coincida" : found.length > 1 ? ` · ${found.length} posibles, elige` : suggestion?.by === "rut" ? " · coincide el RUT" : "";
    return `Dice: ${said}${why}`;
  };
  const discard = async (item: InboxItem) => {
    setBusyId(item.id); setError("");
    try { await fetch(`/api/inbox/${item.id}`, { method: "DELETE" }); setItems(list => list.filter(other => other.id !== item.id)); onInboxChanged(); }
    finally { setBusyId(null); }
  };
  const assign = async (item: InboxItem) => {
    const patientId = chosenPatient(item);
    if (patientId === "") return;
    setBusyId(item.id); setError("");
    try {
      const current = value(item), device = current.kind === "dispositivo";
      const tooth = device ? cleanTooth(current.tooth) : "";
      if (device && !item.contentType.startsWith("image/")) throw new Error("Un dispositivo médico se registra con una foto (JPG, PNG o WebP) de su etiqueta. Si es un documento, elige «Examen médico».");
      if (device && current.tooth.trim() && !tooth) throw new Error("Revisa la pieza: escríbela en FDI, por ejemplo 3.6, o déjala vacía.");
      const response = await fetch(`/api/inbox/${item.id}`, { cache: "no-store" });
      if (!response.ok) throw new Error("No se pudo abrir el archivo de la bandeja.");
      const file = new File([await response.blob()], item.name, { type: item.contentType });
      const fields = { centro: current.center, radiologo: current.radiologist, fechaInforme: current.reportDate, fechaExamen: "", examen: current.exam };
      let kind: ClinicalImage["kind"] = "Radiografía", note: string;
      if (isMedicalKind(current.kind)) {
        kind = MEDICAL_IMAGE_KIND[current.kind];
        note = medicalNote(current.kind, { center: current.center, signer: device ? "" : current.radiologist, date: current.reportDate, exam: current.exam, summary: current.summary });
      }
      else if (current.kind === "informe") note = reportNote(fields);
      else if (current.kind === "tomografia") { kind = "Captura CBCT"; note = reportNote({ ...fields, examen: current.exam || "Tomografía" }).replace(/^Informe/, "Tomografía"); }
      else {
        // Una radiografía suelta: la app reconoce de qué tipo es, igual que al subirla desde la ficha.
        const decision = file.type.startsWith("image/") ? await identifyImage(file) : null;
        const name = decision && decision.action === "radiografia" ? decision.type.name : "Radiografía";
        note = patientImageDescription([current.center, current.reportDate ? `examen ${current.reportDate.split("-").reverse().join("-")}` : "", current.radiologist ? `firma ${current.radiologist}` : ""].filter(Boolean).join(" · "), "Radiografía", name);
      }
      const { prepareImageUpload } = await import("@/lib/image-compress");
      const { file: ready, thumb } = await prepareImageUpload(file, device ? 2400 : undefined);
      const data = new FormData();
      data.set("file", ready); data.set("name", ready.name); data.set("patientId", String(patientId)); data.set("kind", kind); data.set("note", note);
      if (tooth) data.set("tooth", tooth.replace(".", ""));
      if (thumb) data.set("thumb", thumb, "miniatura.jpg");
      const saved = await fetch("/api/images", { method: "POST", body: data });
      const result = await saved.json() as { error?: string; image?: ClinicalImage };
      if (!saved.ok || !result.image) throw new Error(result.error || "No se pudo guardar en la ficha.");
      const patientName = patients.find(patient => patient.id === patientId)?.name ?? "";
      let placed: AddedFile;
      if (!device) {
        const [branch] = buildImageTree([{ ...result.image, contentType: item.contentType }]);
        placed = { imageId: result.image.id, patientId, patientName, title: `${KIND_LABEL[current.kind]} «${item.name}»`, where: `«${["Imagenología", branch?.label, branch?.leaves[0]?.label].filter(Boolean).join(" › ")}»` };
      } else {
        try {
          // El código se busca en la foto original; la etiqueta la lee la IA. Queda en «Productos», por revisar.
          const { readCodes } = await import("@/lib/code-reader");
          const codes = await readCodes(file).catch(() => []);
          const typed = edits[item.id];
          const { product, unread } = await registerDevice((url, init) => fetch(url, init), {
            patientId, imageId: result.image.id, tooth, placedOn: current.reportDate, note: current.summary,
            typed: { model: typed?.exam, brand: typed?.center }, hint: { model: item.exam, brand: item.center },
          }, codes);
          placed = { imageId: result.image.id, patientId, patientName, title: ["Dispositivo médico", product.model || current.exam, product.brand, product.tooth && `pieza ${product.tooth}`].filter(Boolean).join(" · "), where: "«Productos», por revisar", device: { id: product.id, unread } };
        } catch (reason) {
          // Sin registro no queda una foto suelta en la ficha: el archivo sigue en la bandeja para reintentar.
          await fetch(`/api/images/${result.image.id}`, { method: "DELETE" }).catch(() => undefined);
          throw reason;
        }
      }
      await fetch(`/api/inbox/${item.id}`, { method: "DELETE" }).catch(() => undefined);
      setItems(list => list.filter(other => other.id !== item.id)); onInboxChanged();
      onSaved(result.image);
      setAdded(list => [placed, ...list].slice(0, 5));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo asignar el archivo."); }
    finally { setBusyId(null); }
  };

  const sortedPatients = useMemo(() => [...patients].sort((a, b) => a.name.localeCompare(b.name, "es")), [patients]);
  return <section className="surface space-y-4" data-testid={text.testId} aria-label={text.title}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">{text.title}</h2><p className="mt-1 max-w-3xl text-sm text-[#646072]">{text.what}: súbelos desde tu equipo o reenvíalos a <strong>informes@speakdent.cl</strong> desde el correo con que ingresas (u otro que autorices abajo). {text.reads}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-9 items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4" checked={onlyOpen} onChange={event => setOnlyOpen(event.target.checked)}/>Solo sin paciente</label>
        <label className="flex min-h-9 items-center gap-1 text-xs font-medium text-[#646072] 2xl:hidden">Ordenar
          <select aria-label="Ordenar por" className="max-w-32 rounded-md border border-[#d8cec6] bg-white px-2 py-1.5 text-xs text-[#594775]" value={sort.key} onChange={event => { const key = event.target.value as SortKey; setSort({ key, dir: key === "id" ? -1 : 1 }); }}>
            <option value="id">Recibido</option><option value="kind">Tipo</option><option value="patient">Paciente</option><option value="center">Centro</option><option value="radiologist">{text.signerShort}</option><option value="date">Fecha</option>
          </select>
        </label>
        <button type="button" className={`${button} border border-[#d8cec6] bg-white text-[#594775] 2xl:hidden`} onClick={() => setSort(previous => ({ ...previous, dir: previous.dir === 1 ? -1 : 1 }))} aria-label={sort.dir === 1 ? "Orden ascendente" : "Orden descendente"} title={sort.dir === 1 ? "Orden ascendente" : "Orden descendente"}>{sort.dir === 1 ? <ArrowUp className="size-4"/> : <ArrowDown className="size-4"/>}</button>
        <button type="button" className={`${button} border border-[#d8cec6] bg-white text-[#594775]`} onClick={() => void load()}><RefreshCw className="size-4" aria-hidden="true"/>Actualizar</button>
      </div>
    </div>
    {gmailPilot && <GmailReportPilot/>}
    <InboxUpload medical={medical} onUploaded={ids => void uploaded(ids)}/>
    <InboxSenders/>
    {notice && <p role="status" className="text-sm font-medium text-[#1d6b3a]">{notice}</p>}
    {added.length > 0 && <div ref={addedRef} className="space-y-2">{added.map(file => <div key={file.imageId} role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b9dccb] bg-[#eefaf3] p-3" data-testid="file-added">
      <p className="min-w-0 flex-1 basis-60 break-words text-sm text-[#1f5a40]"><strong>Guardado en la ficha de {file.patientName}.</strong> {file.title}. Está en {file.where}.{file.device?.unread ? " No se pudo leer la etiqueta: completa los datos mirando la foto." : ""}</p>
      {file.device ? onOpenProduct && <button type="button" className={`${button} min-h-11 bg-[#1f6e4d] text-white hover:bg-[#18583d]`} onClick={() => onOpenProduct(file.patientId, file.device!.id)}>Ver y dar indicaciones</button>
        : onOpenImage && <button type="button" className={`${button} min-h-11 bg-[#1f6e4d] text-white hover:bg-[#18583d]`} onClick={() => onOpenImage(file.patientId, file.imageId)}>Ver en la ficha</button>}
    </div>)}</div>}
    {medical && reading && <p role="status" className="text-sm text-[#594775]">Hay archivos recién llegados que la IA todavía está leyendo.</p>}
    {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
    {previewId !== null && items.find(item => item.id === previewId) && <div ref={previewRef} className="space-y-2 rounded-xl border-2 border-[#594775] bg-white p-3" data-testid="received-file-preview" data-voice-image-id={previewId}>
      {(() => { const item = items.find(candidate => candidate.id === previewId)!; return <><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Archivo abierto · {KIND_LABEL[guessKind(item)]}</h3><p className="break-all text-sm text-[#646072]">{item.name}{item.exam ? ` · ${item.exam}` : ""}</p></div><button type="button" className={button + " border border-[#d8cec6] bg-white text-[#594775]"} onClick={() => setPreviewId(null)}>Cerrar vista</button></div>
      {isDocument(item) ? <p className="rounded-lg border bg-[#fbf8f5] p-4 text-sm"><FileText className="mb-2 size-7 text-[#594775]" aria-hidden="true"/>Este archivo es de {documentLabel(item.contentType)}: se abre con tu programa. <a href={"/api/inbox/" + item.id} className="font-semibold text-[#594775] underline">Descargar {item.name}</a></p> : isPdf(item) ? <iframe src={"/api/inbox/" + item.id} title={item.name} className="h-[70vh] min-h-[420px] w-full rounded-lg border bg-white"/> : <img src={"/api/inbox/" + item.id} alt={item.exam || item.name} className="max-h-[75vh] w-full rounded-lg bg-black object-contain"/>}</>; })()}
    </div>}
    {!loaded ? <p className="rounded-xl border border-dashed border-[#e9e0d8] p-5 text-center text-sm text-[#6e6b7b]" role="status">Cargando la bandeja…</p>
      : !items.some(item => inMode(mode, item)) ? <p className="rounded-xl border border-dashed border-[#e9e0d8] p-6 text-center text-sm text-[#6e6b7b]">{text.empty}</p>
      : <>
        <div className="grid min-w-0 gap-3 2xl:hidden" data-testid={`${text.testId}-cards`}>
          {rows.map(item => {
            const current = value(item), found = suggestions.get(item.id)?.matches ?? [], chosen = chosenPatient(item), busy = busyId === item.id, labels = labelsOf(mode, current.kind);
            return <article key={item.id} className="min-w-0 rounded-xl border border-[#e9e0d8] bg-white p-3 shadow-sm sm:p-4">
              <div className="flex min-w-0 items-start gap-3">
                <a href={"/api/inbox/" + item.id} target="_blank" rel="noreferrer" className="flex w-16 shrink-0 flex-col items-center gap-1 text-xs text-[#594775]" aria-label={"Ver " + item.name}>
                  {isPdf(item) || isDocument(item) ? <span className="flex size-16 items-center justify-center rounded-lg bg-[#edf3f3]"><FileText className="size-7"/></span> : <img src={"/api/inbox/" + item.id} alt="" loading="lazy" className="size-16 rounded-lg bg-black/5 object-cover"/>}
                  <span className="line-clamp-2 w-full break-all text-center">{item.name}</span>
                </a>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="break-words text-xs font-semibold text-[#594775] sm:text-sm">{item.receivedOn}{item.subject ? " · " + item.subject : ""}</p>
                  {item.readStatus === "pendiente" && <span className="mt-1 block text-xs font-semibold text-[#594775]" role="status">Leyendo con IA…</span>}
                  {item.readStatus === "fallido" && <button type="button" className="mt-1 text-xs font-semibold text-[#a43542] underline" disabled={busy} onClick={() => void reread(item)}>Leer con IA</button>}
                  {hint(item) && <p className="mt-1 break-words text-xs text-[#646072]">{hint(item)}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-stretch gap-2">
                  <button type="button" className={button + " min-h-10 bg-[#594775] px-3 text-white hover:bg-[#4b3b62]"} disabled={busy || chosen === ""} onClick={() => void assign(item)}>{busy ? current.kind === "dispositivo" ? "Leyendo…" : "Guardando…" : "Asignar"}</button>
                  <div className="flex justify-end gap-2">
                    {chosen !== "" && <button type="button" className={button + " border border-[#d8cec6] bg-white px-2 text-[#594775]"} onClick={() => onOpenPatient(Number(chosen))} aria-label="Abrir la ficha del paciente" title="Abrir ficha"><ExternalLink className="size-4"/></button>}
                    <button type="button" className={button + " border border-transparent px-2 text-[#a43542] hover:bg-[#fbeff1]"} disabled={busy} onClick={() => void discard(item)} aria-label="Descartar archivo" title="Descartar"><Trash2 className="size-4"/></button>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid min-w-0 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                <label className="min-w-0 text-xs font-semibold text-[#646072]">Tipo
                  <select aria-label="Tipo de archivo" className={cell} value={current.kind} disabled={busy} onChange={event => void changeKind(item, event.target.value as Kind)}>{(Object.keys(KIND_LABEL) as Kind[]).map(kind => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}</select>
                </label>
                <label className="min-w-0 text-xs font-semibold text-[#646072]">Paciente
                  <select aria-label="Paciente" className={cell} value={String(chosen)} onChange={event => edit(item.id, { patientId: event.target.value ? Number(event.target.value) : "" })}><option value="">Elegir paciente…</option>{found.length > 0 && <optgroup label="Coincidencias con lo leído">{found.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</optgroup>}<optgroup label="Todos los pacientes">{sortedPatients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</optgroup></select>
                </label>
                <label className="min-w-0 text-xs font-semibold text-[#646072]">{labels.center}
                  <input aria-label={labels.center} className={cell} value={current.center} onChange={event => edit(item.id, { center: event.target.value })} placeholder="—"/>
                </label>
                <label className="min-w-0 text-xs font-semibold text-[#646072]">{labels.signer}
                  {current.kind === "dispositivo" ? toothInput(item, current.tooth) : <input aria-label={text.signer} className={cell} value={current.radiologist} onChange={event => edit(item.id, { radiologist: event.target.value })} placeholder="—"/>}
                </label>
                <label className="min-w-0 text-xs font-semibold text-[#646072]">{labels.date}
                  <input aria-label={labels.date} type="date" className={cell} value={current.reportDate} onChange={event => edit(item.id, { reportDate: event.target.value })}/>
                </label>
                <label className="min-w-0 text-xs font-semibold text-[#646072]">{labels.exam}
                  <input aria-label={labels.exam} className={cell} value={current.exam} onChange={event => edit(item.id, { exam: event.target.value })} placeholder="—"/>
                </label>
                {medical && <label className="min-w-0 text-xs font-semibold text-[#646072] sm:col-span-full">{labels.summary}{current.kind === "dispositivo" ? "" : " (copiado por la IA: revisa el archivo)"}
                  <textarea aria-label={labels.summary} rows={4} maxLength={labels.summaryMax} className={cell} value={current.summary} onChange={event => edit(item.id, { summary: event.target.value })} placeholder="—"/>
                </label>}
              </div>
            </article>;
          })}
        </div>
        <div className="hidden overflow-hidden rounded-xl border border-[#e9e0d8] 2xl:block"><table className="w-full table-fixed border-collapse text-sm">
          <colgroup><col className="w-[9%]"/><col className="w-[11%]"/><col className="w-[10%]"/><col className="w-[16%]"/><col className="w-[12%]"/><col className="w-[12%]"/><col className="w-[10%]"/><col className="w-[10%]"/><col className="w-[10%]"/></colgroup>
        <thead><tr><th className={head}>Archivo</th>{header("id", "Recibido")}{header("kind", "Tipo")}{header("patient", "Paciente")}{header("center", text.center)}{header("radiologist", text.signer)}{header("date", "Fecha")}<th className={head}>{text.exam}</th><th className={head}>Acciones</th></tr></thead>
        <tbody>{rows.map(item => { const current = value(item), found = suggestions.get(item.id)?.matches ?? [], chosen = chosenPatient(item), busy = busyId === item.id, labels = labelsOf(mode, current.kind); return <tr key={item.id} className="border-b border-[#f6ede6] align-top odd:bg-white even:bg-[#fdfaf8]">
          <td className="break-words px-1 py-2"><a href={"/api/inbox/" + item.id} target="_blank" rel="noreferrer" className="flex w-full flex-col items-center gap-1 text-xs text-[#594775]" aria-label={"Ver " + item.name}>{isPdf(item) || isDocument(item) ? <span className="flex size-12 items-center justify-center rounded-lg bg-[#edf3f3]"><FileText className="size-6"/></span> : <img src={"/api/inbox/" + item.id} alt="" loading="lazy" className="size-12 rounded-lg bg-black/5 object-cover"/>}<span className="line-clamp-2 break-all text-center">{item.name}</span></a></td>
          <td className="break-words px-1 py-2 text-xs text-[#646072]">{item.receivedOn}{item.subject && <span className="block max-w-full break-words">{item.subject}</span>}{item.readStatus === "pendiente" && <span className="block font-semibold text-[#594775]" role="status">Leyendo…</span>}{item.readStatus === "fallido" && <button type="button" className="mt-1 font-semibold text-[#a43542] underline" disabled={busy} onClick={() => void reread(item)}>Leer con IA</button>}</td>
          <td className="px-1 py-2"><select aria-label="Tipo de archivo" className={cell} value={current.kind} disabled={busy} onChange={event => void changeKind(item, event.target.value as Kind)}>{(Object.keys(KIND_LABEL) as Kind[]).map(kind => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}</select></td>
          <td className="px-1 py-2"><select aria-label="Paciente" className={cell} value={String(chosen)} onChange={event => edit(item.id, { patientId: event.target.value ? Number(event.target.value) : "" })}><option value="">Elegir paciente…</option>{found.length > 0 && <optgroup label="Coincidencias con lo leído">{found.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</optgroup>}<optgroup label="Todos los pacientes">{sortedPatients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}</optgroup></select>
            {hint(item) && <span className="mt-1 block break-words text-xs text-[#646072]">{hint(item)}</span>}</td>
          <td className="px-1 py-2"><input aria-label={labels.center} className={cell} value={current.center} onChange={event => edit(item.id, { center: event.target.value })} placeholder={current.kind === "dispositivo" ? labels.center : "—"}/></td>
          <td className="px-1 py-2">{current.kind === "dispositivo" ? toothInput(item, current.tooth) : <input aria-label={text.signer} className={cell} value={current.radiologist} onChange={event => edit(item.id, { radiologist: event.target.value })} placeholder="—"/>}</td>
          <td className="px-1 py-2"><input aria-label={labels.date} type="date" className={cell} value={current.reportDate} onChange={event => edit(item.id, { reportDate: event.target.value })}/>{current.kind === "dispositivo" && <span className="mt-1 block text-xs text-[#646072]">{labels.date}</span>}</td>
          <td className="px-1 py-2"><input aria-label={labels.exam} className={cell} value={current.exam} onChange={event => edit(item.id, { exam: event.target.value })} placeholder={current.kind === "dispositivo" ? labels.exam : "—"}/>{medical && <textarea aria-label={labels.summary} title={current.kind === "dispositivo" ? undefined : "Copiado por la IA: revisa el archivo"} rows={4} maxLength={labels.summaryMax} className={cell + " mt-1 text-xs"} value={current.summary} onChange={event => edit(item.id, { summary: event.target.value })} placeholder={labels.summary}/>}</td>
          <td className="px-1 py-2"><div className="flex flex-wrap gap-1"><button type="button" className={button + " bg-[#594775] px-2 text-white hover:bg-[#4b3b62]"} disabled={busy || chosen === ""} onClick={() => void assign(item)}>{busy ? current.kind === "dispositivo" ? "Leyendo…" : "Guardando…" : "Asignar"}</button>
            {chosen !== "" && <button type="button" className={button + " border border-[#d8cec6] bg-white px-2 text-[#594775]"} onClick={() => onOpenPatient(Number(chosen))} aria-label="Abrir la ficha del paciente"><ExternalLink className="size-4"/></button>}
            <button type="button" className={button + " text-[#a43542] hover:bg-[#fbeff1]"} disabled={busy} onClick={() => void discard(item)} aria-label="Descartar archivo"><Trash2 className="size-4"/></button></div></td>
        </tr>; })}</tbody></table></div>
      </>}
  </section>;
}

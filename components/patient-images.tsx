"use client";
/* eslint-disable @next/next/no-img-element -- Clinical image routes are authenticated and must load with the browser session. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Images } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { ClinicalImage } from "@/app/clinical-data";
import { CaptureLink } from "@/components/capture-link";
import { CutOffer, type Offer } from "@/components/cut-offer";
import { cutViews } from "@/lib/capture-crop";
import type { DetectedView } from "@/lib/capture-detect";
import { ImageLienzo } from "@/components/image-lienzo";
import { scrollBelowHeader } from "@/lib/scroll-below-header";
import { ReportReview, readReport, type ReportHold } from "@/components/report-review";
import { REPORT_MAX_BYTES, REPORT_TYPES, reportNote } from "@/lib/report-reading";
import { WORD_ACCEPT, looksLikeTextDocument } from "@/lib/word-report";
import { formatFdi } from "@/app/clinical-data";
import { RadiographCanvas } from "@/components/radiograph-canvas";
import { RadiographReview, identifyImage, verifyCapture, verifyRadiograph, VERIFY_STORAGE_KEY, type RadiographHold } from "@/components/radiograph-review";
import { patientImageDescription, patientImageHasCapacity, patientImageKind, PATIENT_IMAGE_VIEWS, PERMANENT_LOWER_IMAGE_TEETH, PERMANENT_UPPER_IMAGE_TEETH, PRIMARY_LOWER_IMAGE_TEETH, PRIMARY_UPPER_IMAGE_TEETH, type ImageTooth, type PatientImageView, type RadiographType } from "@/lib/patient-image-view";

const MAX_SIZE = 12 * 1024 * 1024;
const MAX_IMAGES = 100;
const formats = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
type PatientOffer = Offer & { note: string; kind: ClinicalImage["kind"]; view: PatientImageView; tooth: ImageTooth | null };

const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50";
const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#d8cec6] bg-white px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:opacity-50";
/** Imágenes y PDF de un pegado: Safari en iPhone a veces entrega el archivo solo en `files`, no en `items`. */
const clipboardImages = (data: DataTransfer | null): File[] => {
  if (!data) return [];
  const isPdf = (file: File) => file.type === "application/pdf" || (!file.type && file.name.toLowerCase().endsWith(".pdf"));
  // Safari a veces entrega el PDF sin tipo: se le pone para que pase la validación.
  const fix = (file: File) => file.type || !isPdf(file) ? file : new File([file], file.name, { type: "application/pdf" });
  const wanted = (file: File) => file.type.startsWith("image/") || isPdf(file);
  const fromItems = [...data.items].filter(item => item.kind === "file").map(item => item.getAsFile()).filter((file): file is File => !!file).filter(wanted).map(fix);
  return fromItems.length ? fromItems : [...data.files].filter(wanted).map(fix);
};
/** Qué llegó realmente al pegar, para entender por qué no se reconoció. */
const clipboardSummary = (data: DataTransfer | null) => data ? [...new Set([...data.items].map(item => `${item.kind}:${item.type || "sin tipo"}`))].join(", ") || "nada" : "nada";
/** Aviso al pegar algo que no sirvió: si no llegó nada, es el iPhone, que no entrega archivos PDF al pegar. */
const pasteProblem = (data: DataTransfer | null, what: string, upload: string) => clipboardSummary(data) === "nada"
  ? `El iPhone no permite pegar archivos PDF en la página (solo imágenes). Usa «${upload}» y elige el PDF desde Archivos.`
  : `Lo copiado no es ${what} (llegó: ${clipboardSummary(data)}). Usa «${upload}».`;
const cbctNote = (text: string) => text.trim() ? `${text.trim()} · Tomografía` : "Tomografía";
const chip = (on: boolean) => `min-h-11 rounded-full border px-3 text-sm font-medium ${on ? "border-[#594775] bg-[#594775] text-white" : "border-[#e6dcd3] bg-white text-[#594775]"}`;

export function PatientImages({ active, patientName, patientId, images, voiceFocus, onAdd, onRemove }: {
  active: boolean;
  patientId: number;
  patientName: string;
  images: ClinicalImage[];
  voiceFocus?: { patientId: number; imageId: number; nonce: number } | null;
  onAdd: (files: File[], kind: ClinicalImage["kind"], note: string, tooth?: number | null) => Promise<void>;
  onRemove: (id: number) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previews = useRef(new Set<string>());
  const offered = useRef(0);
  const busyRef = useRef(false);
  /** Modo por defecto: la app reconoce si es tomografía o qué radiografía es, y el profesional solo confirma si hay duda. */
  const [auto, setAuto] = useState(true);
  const [kind, setKind] = useState<ClinicalImage["kind"]>("Captura CBCT");
  const [view, setView] = useState<PatientImageView>("Transversal");
  const [dentition, setDentition] = useState<"permanent" | "primary">("permanent");
  const [selectedTooth, setSelectedTooth] = useState<ImageTooth | null>(null);
  const [toothFilter, setToothFilter] = useState<"all" | "none" | number>("all");
  const [note, setNote] = useState("");
  const [radiograph, setRadiograph] = useState<RadiographType | null>(null);
  const [choosingRadiograph, setChoosingRadiograph] = useState(false);
  const [verify, setVerify] = useState(() => { try { return localStorage.getItem(VERIFY_STORAGE_KEY) !== "no"; } catch { return true; } });
  const [holds, setHolds] = useState<RadiographHold[]>([]);
  const [checked, setChecked] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showLienzo, setShowLienzo] = useState(true);
  useEffect(() => {
    if (!active || !voiceFocus || voiceFocus.patientId !== patientId) return;
    setToothFilter("all");
    setShowLienzo(true);
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      const viewer = document.querySelector('[data-testid="image-lienzo"]');
      const bar = document.querySelector('[data-testid="ficha-dictar-bar"]');
      scrollBelowHeader(viewer, (bar?.getBoundingClientRect().height ?? 0) + 12);
    }));
    return () => cancelAnimationFrame(frame);
  }, [active, patientId, voiceFocus]);
  const [reports, setReports] = useState<ReportHold[]>([]);
  const reportInput = useRef<HTMLInputElement>(null);
  const reportCount = useRef(0);
  const [windows, setWindows] = useState(false);
  const [offers, setOffers] = useState<PatientOffer[]>([]);

  const preview = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    previews.current.add(url);
    return url;
  }, []);
  const release = (urls: string[]) => urls.forEach(url => { URL.revokeObjectURL(url); previews.current.delete(url); });
  useEffect(() => {
    setWindows(/Windows/i.test(navigator.userAgent));
    const urls = previews.current;
    return () => { urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);

  const save = useCallback(async (files: File[], as: ClinicalImage["kind"], description: string, tooth: ImageTooth | null = selectedTooth) => {
    if (!files.length) return;
    if (!patientImageHasCapacity(images.length, files.length, MAX_IMAGES)) throw new Error(`Máximo ${MAX_IMAGES} imágenes por paciente.`);
    if (files.some(file => !formats.includes(file.type))) throw new Error("Selecciona archivos JPG, PNG, WebP o PDF. Las series DICOM no se admiten.");
    if (files.some(file => file.size > MAX_SIZE)) throw new Error("Cada archivo debe pesar menos de 12 MB.");
    await onAdd(files, as, description.trim(), tooth);
  }, [images.length, onAdd, selectedTooth]);

  /** La captura vigente (definida más abajo), para usarla también con archivos subidos o pegados. */
  const captureRef = useRef<(file: File, view: PatientImageView, tooth: ImageTooth | null, radiograph: string | null, confirmed: boolean, note: string) => Promise<"saved" | "held" | "busy" | "failed">>(null);
  const receive = useCallback(async (selected: File[]) => {
    if (!selected.length || busyRef.current) return;
    if (selected.some(file => !formats.includes(file.type))) { setError("Selecciona archivos JPG, PNG, WebP o PDF. Las series DICOM no se admiten."); return; }
    if (selected.some(file => file.size > MAX_SIZE)) { setError("Cada archivo debe pesar menos de 12 MB."); return; }
    if (!patientImageHasCapacity(images.length, selected.length, MAX_IMAGES)) { setError(`Máximo ${MAX_IMAGES} imágenes por paciente.`); return; }

    setError("");
    const selectedKind = patientImageKind(view);
    const plain: File[] = [];
    const found: PatientOffer[] = [];
    if (auto) {
      busyRef.current = true; setBusy(true);
      const notes: string[] = [];
      try {
        const documents: File[] = [];
        for (const original of selected) {
          if (!original.type.startsWith("image/")) { documents.push(original); continue; }
          setChecked("Reconociendo la imagen…");
          // 1) Ventana de Blue Sky: se reconoce sin IA. 2) Lo demás: la IA propone y las reglas simples contrastan.
          const cuts = await cutViews(original, "all", null, { date: null, partsOnly: true });
          if (cuts.length) {
            found.push({ id: ++offered.current, target: patientId, original, url: preview(original),
              cuts: cuts.map(cutItem => ({ ...cutItem, url: preview(cutItem.file) })), chosen: [cuts[0].view], note: note.trim(), kind: "Captura CBCT", view: cuts[0].view, tooth: selectedTooth });
            continue;
          }
          const decision = verify ? await identifyImage(original) : { action: "preguntar" as const, message: "La verificación con IA está apagada." };
          if (decision.action === "radiografia") { await save([original], "Radiografía", patientImageDescription(note, "Radiografía", decision.type.name), selectedTooth); notes.push(`✓ ${decision.message}`); }
          else if (decision.action === "tomografia") { await save([original], "Captura CBCT", cbctNote(note), selectedTooth); notes.push(`✓ ${decision.message}`); }
          else setHolds(list => [...list, { id: ++offered.current, file: original, url: preview(original), tooth: selectedTooth, note: note.trim(), requested: null, ask: true,
            verdict: { state: "no-coincide", found: decision.suggest ?? "otra", message: decision.message } }]);
        }
        if (documents.length) await save(documents, "Radiografía", note.trim() ? `${note.trim()} · Documento PDF` : "Documento PDF", selectedTooth);
        setNote("");
        setChecked(notes.slice(-3).join(" · "));
      } catch (reason) { setChecked(""); setError(reason instanceof Error ? reason.message : "No se pudieron guardar las imágenes."); }
      finally { busyRef.current = false; setBusy(false); }
      if (found.length) setOffers(list => [...list, ...found]);
      return;
    }
    if (selectedKind === "Captura CBCT") {
      busyRef.current = true;
      setBusy(true);
      try {
        for (const original of selected) {
          if (!original.type.startsWith("image/")) { plain.push(original); continue; }
          const cuts = await cutViews(original, "all", null, { date: null, partsOnly: true });
          if (!cuts.length) { plain.push(original); continue; }
          found.push({ id: ++offered.current, target: patientId, original, url: preview(original),
            cuts: cuts.map(cutItem => ({ ...cutItem, url: preview(cutItem.file) })),
            chosen: [cuts.find(cutItem => cutItem.view === view)?.view ?? cuts[0].view], note: note.trim(), kind: selectedKind, view, tooth: selectedTooth });
        }
      } finally { busyRef.current = false; setBusy(false); }
    } else plain.push(...selected);

    if (found.length) setOffers(list => [...list, ...found]);
    // Lo marcado como captura CBCT que no es una ventana de Blue Sky puede ser una radiografía 2D: se comprueba antes de guardar.
    let toSave = plain;
    if (plain.length && selectedKind === "Captura CBCT" && verify) {
      busyRef.current = true; setBusy(true);
      try {
        const clear: File[] = [];
        for (const file of plain) {
          if (!file.type.startsWith("image/")) { clear.push(file); continue; }
          setChecked("Verificando el tipo con IA…");
          const verdict = await verifyCapture(file);
          if (verdict.state === "no-coincide") { setHolds(list => [...list, { id: ++offered.current, file, url: preview(file), tooth: selectedTooth, note: note.trim(), requested: null, from: view, verdict }]); setNote(""); }
          else clear.push(file);
        }
        toSave = clear;
      } finally { setChecked(""); busyRef.current = false; setBusy(false); }
    }
    if (plain.length && selectedKind === "Radiografía" && verify) {
      // Una por una: cada imagen se verifica antes de guardarse.
      for (const file of plain) {
        const send = () => captureRef.current!(file, view, selectedTooth, radiograph?.name ?? null, false, note);
        let result = await send();
        // Puede estar entrando una captura de la capturadora: se espera el turno para no perder el archivo.
        while (result === "busy") { await new Promise(resolve => window.setTimeout(resolve, 500)); result = await send(); }
        if (result === "failed") break;
      }
    } else if (toSave.length) {
      try {
        const description = patientImageDescription(note, view, radiograph?.name);
        await save(toSave, selectedKind, description);
        setNote("");
      } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudieron guardar las imágenes."); }
    }
  }, [auto, images.length, kind, note, patientId, preview, radiograph, save, selectedTooth, verify, view]);

  const chooseFiles = (selected: FileList | null) => { if (selected?.length) void receive(Array.from(selected)); };
  const receiveReport = async (selected: File[]) => {
    let file = selected[0];
    if (!file || busyRef.current) return;
    if (/^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
      const { convertReceiptImage } = await import("@/lib/image-compress");
      const photo = await convertReceiptImage(file).catch(() => null);
      if (!photo) { setError("No pude abrir esa foto HEIC. Compártela como JPG y súbela de nuevo."); return; }
      file = photo;
    }
    // Hay centros que mandan el informe en Word, LibreOffice, RTF o texto: se pasa a PDF aquí mismo, con su texto, y sigue el camino de siempre.
    if (!(REPORT_TYPES as readonly string[]).includes(file.type) && looksLikeTextDocument(file.name) && file.size <= REPORT_MAX_BYTES) {
      setChecked("Pasando el documento a PDF…");
      const { wordToPdf } = await import("@/lib/word-report");
      const converted = await wordToPdf(new Uint8Array(await file.arrayBuffer()), file.name).catch(() => null);
      setChecked("");
      if (!converted) { setError("No pude leer ese documento. Ábrelo y guárdalo como PDF («Archivo» → «Guardar como» → PDF), y súbelo de nuevo."); return; }
      file = new File([converted.bytes as BlobPart], converted.name, { type: "application/pdf" });
    }
    if (!(REPORT_TYPES as readonly string[]).includes(file.type)) { setError("El informe debe ser PDF, Word, LibreOffice, RTF, texto, o una foto JPG, PNG, WebP o HEIC."); return; }
    if (file.size > Math.min(MAX_SIZE, REPORT_MAX_BYTES)) { setError("El informe debe pesar menos de 10 MB."); return; }
    if (!patientImageHasCapacity(images.length, 1, MAX_IMAGES)) { setError(`Máximo ${MAX_IMAGES} imágenes por paciente.`); return; }
    setError(""); busyRef.current = true; setBusy(true); setChecked("Leyendo el informe…");
    try {
      const { fields, notice } = await readReport(file);
      setReports(list => [...list, { id: ++reportCount.current, file, fields, notice }]);
    } finally { busyRef.current = false; setBusy(false); setChecked(""); }
  };
  const saveReport = async (item: ReportHold) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      await save([item.file], "Radiografía", reportNote(item.fields, note), selectedTooth);
      setReports(list => list.filter(other => other.id !== item.id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo guardar el informe."); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const pasteReport = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const files = clipboardImages(event.clipboardData);
    event.preventDefault();
    event.currentTarget.textContent = "";
    if (!files.length) { setError(pasteProblem(event.clipboardData, "un informe en PDF o imagen", "Subir informe")); return; }
    setError("");
    void receiveReport(files);
  };
  const pasteInZone = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const files = clipboardImages(event.clipboardData);
    event.preventDefault();
    event.currentTarget.textContent = "";
    if (!files.length) { setError(pasteProblem(event.clipboardData, "una imagen ni un PDF", "Subir imagen")); return; }
    setError("");
    void receive(files);
  };

  useEffect(() => {
    if (!active) return;
    const onPaste = (event: ClipboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("[contenteditable='true']")) return;
      // En un campo de texto solo se interviene si lo copiado es una imagen sin texto; el texto se pega normal.
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea") && event.clipboardData?.getData("text/plain")) return;
      const files = clipboardImages(event.clipboardData);
      if (files.length) { event.preventDefault(); void receive(files); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active, receive]);

  const closeOffer = (offer: PatientOffer) => {
    release([offer.url, ...offer.cuts.map(cutItem => cutItem.url)]);
    setOffers(list => list.filter(item => item.id !== offer.id));
  };
  const toggleCut = (offer: PatientOffer, cutItem: DetectedView) => setOffers(list => list.map(item => item.id !== offer.id ? item
    : { ...item, cuts: item.cuts, chosen: item.chosen.includes(cutItem) ? item.chosen.filter(other => other !== cutItem) : [...item.chosen, cutItem] }));
  const saveCuts = async (offer: PatientOffer) => {
    if (busyRef.current || offer.target !== patientId) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const wanted = offer.cuts.filter(cutItem => offer.chosen.includes(cutItem.view));
      if (!patientImageHasCapacity(images.length, wanted.length, MAX_IMAGES)) throw new Error(`Máximo ${MAX_IMAGES} imágenes por paciente.`);
      for (const cutItem of wanted) {
        await save([cutItem.file], "Captura CBCT", patientImageDescription(offer.note, cutItem.view), offer.tooth);
        setOffers(list => list.map(item => item.id !== offer.id ? item
          : { ...item, cuts: item.cuts.filter(other => other.view !== cutItem.view), chosen: item.chosen.filter(other => other !== cutItem.view) }));
      }
      closeOffer(offer);
      setNote("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudieron guardar los cortes seleccionados."); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const saveWhole = async (offer: PatientOffer) => {
    if (busyRef.current || offer.target !== patientId) return;
    busyRef.current = true; setBusy(true); setError("");
    try { await save([offer.original], offer.kind, patientImageDescription(offer.note, offer.view), offer.tooth); closeOffer(offer); setNote(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo guardar la imagen completa."); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const capture = async (file: File, capturedView: PatientImageView, capturedTooth: ImageTooth | null = selectedTooth, capturedRadiograph: string | null = radiograph?.name ?? null, confirmed = false, capturedNote = note): Promise<"saved" | "held" | "busy" | "failed"> => {
    if (busyRef.current) return "busy";
    busyRef.current = true; setBusy(true); setError("");
    try {
      let notice = "", radiographName = capturedRadiograph;
      if (verify && !confirmed && capturedView === "Radiografía" && file.type.startsWith("image/")) {
        setChecked("Verificando el tipo con IA…");
        const verdict = await verifyRadiograph(file, capturedRadiograph);
        if (verdict.state === "no-coincide") {
          setHolds(list => [...list, { id: ++offered.current, file, url: preview(file), tooth: capturedTooth, note: capturedNote, requested: capturedRadiograph, verdict }]);
          setChecked(""); setNote("");
          return "held";
        }
        notice = verdict.state === "coincide" ? `✓ ${verdict.message}` : `Quedó guardada sin verificar. ${verdict.message}`;
        // Sin tipo marcado, queda guardada con el que reconoció la IA.
        if (verdict.state === "coincide" && !radiographName && verdict.type) radiographName = verdict.type.name;
      }
      await save([file], patientImageKind(capturedView), patientImageDescription(capturedNote, capturedView, radiographName), capturedTooth);
      setNote(""); setChecked(notice);
      return "saved";
    } catch (reason) {
      setChecked("");
      setError(reason instanceof Error ? reason.message : "No se pudo guardar la captura.");
      return "failed";
    } finally { busyRef.current = false; setBusy(false); }
  };
  useEffect(() => { captureRef.current = capture; });
  const dropHold = (item: RadiographHold) => { release([item.url]); setHolds(list => list.filter(other => other.id !== item.id)); };
  /** `keep`: como lo pidió el profesional; `relabel`: como lo que reconoció la IA; `cbct`: como captura CBCT. */
  const saveHold = async (item: RadiographHold, mode: "keep" | "relabel" | "cbct") => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const { found } = item.verdict;
      if (mode === "cbct" || (mode === "relabel" && found === "tomografia")) await save([item.file], "Captura CBCT", cbctNote(item.note), item.tooth);
      else if (mode === "keep" && item.from) await save([item.file], "Captura CBCT", patientImageDescription(item.note, item.from), item.tooth);
      else await save([item.file], "Radiografía", patientImageDescription(item.note, "Radiografía", mode === "relabel" && typeof found === "object" ? found.name : item.requested), item.tooth);
      dropHold(item);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo guardar la imagen."); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const upperTeeth = dentition === "permanent" ? PERMANENT_UPPER_IMAGE_TEETH : PRIMARY_UPPER_IMAGE_TEETH;
  const lowerTeeth = dentition === "permanent" ? PERMANENT_LOWER_IMAGE_TEETH : PRIMARY_LOWER_IMAGE_TEETH;
  const visibleImages = images.filter(image => toothFilter === "all" || (toothFilter === "none" ? image.tooth == null : image.tooth === toothFilter));
  const imageTeeth = [...new Set(images.flatMap(image => image.tooth == null ? [] : [image.tooth]))].sort((a, b) => a - b);
  const toothRow = (teeth: readonly ImageTooth[]) => <div className="grid grid-cols-8 gap-1 sm:grid-cols-16" role="group">{teeth.map(tooth => <button key={tooth} type="button" aria-label={`Pieza FDI ${formatFdi(tooth)}`} aria-pressed={selectedTooth === tooth} onClick={() => setSelectedTooth(previous => previous === tooth ? null : tooth)} className={`min-h-10 rounded-lg border px-1 text-xs font-semibold ${selectedTooth === tooth ? "border-[#594775] bg-[#594775] text-white" : "border-[#e6dcd3] bg-white text-[#594775] hover:border-[#897aa0]"}`}>{formatFdi(tooth)}</button>)}</div>;

  return <div className="surface space-y-5" data-testid="patient-images" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void receive([...event.dataTransfer.files]); }}>
    <div className="flex flex-col items-stretch gap-3 rounded-xl border border-[#ead2d6] bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4"><button type="button" className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#b4233b] px-5 text-base font-bold text-white shadow-sm transition-colors hover:bg-[#922033] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b4233b] focus-visible:ring-offset-2 disabled:opacity-50 sm:w-auto" aria-expanded={showLienzo} data-testid="ver-imagenes" onClick={() => setShowLienzo(value => !value)}><Images className="size-5" aria-hidden="true"/>{showLienzo ? "Ocultar imágenes" : "Ver imágenes"}</button><div className="flex flex-wrap items-center gap-2"><label className="text-sm font-medium">Pieza<select aria-label="Filtrar imágenes por pieza" value={String(toothFilter)} onChange={event => setToothFilter(event.target.value === "all" || event.target.value === "none" ? event.target.value : Number(event.target.value))} className="ml-2 h-10 rounded-lg border border-[#e9e0d8] bg-white px-2"><option value="all">Todas las piezas</option><option value="none">Sin pieza asignada</option>{imageTeeth.map(tooth => <option key={tooth} value={tooth}>FDI {formatFdi(tooth)}</option>)}</select></label><span className="text-xs text-[#646072]">{visibleImages.length} de {images.length}</span></div></div>
    {showLienzo && <ImageLienzo key={`${toothFilter}-${voiceFocus?.nonce ?? "manual"}`} images={visibleImages} initialSelectedId={voiceFocus?.imageId} onRemove={onRemove} onClose={() => setShowLienzo(false)}/>}
    <section className="rounded-xl border border-[#d8cec6] bg-[#fbf8f5] p-4" data-testid="patient-image-capturer-install">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[#37353e]">Instala la capturadora de imágenes</h3><p className="mt-1 text-sm text-[#646072]">Captura cortes directamente desde Blue Sky Plan y guárdalos en esta ficha. Requiere Windows 10 u 11.</p></div><a href="/descargas/capturadora-speakdent-prueba.zip" download className={`${primary} shrink-0`}><Download className="size-4" aria-hidden="true"/>Descargar capturadora</a></div>
      <ol className="mt-3 grid gap-1 pl-5 text-sm text-[#504c5a] sm:grid-cols-2">
        <li>Descarga y descomprime el ZIP en una carpeta fija del computador.</li>
        <li>Abre <strong>CapturadoraSpeakDent.exe</strong>. No requiere instalador; puedes aceptar que inicie con Windows.</li>
        <li>En la primera ejecución, pulsa «Marcar vistas» y marca Transversal, Axial, Panorámica y Vista 3D.</li>
        <li>Vuelve aquí, pulsa «Conectar capturadora» y acepta el permiso del navegador. Deben estar en el mismo computador.</li>
      </ol>
      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs leading-5 text-amber-950">Versión de prueba sin firma digital: Windows puede mostrar un aviso al abrirla. Confirma que descargaste el archivo desde SpeakDent y revisa el aviso antes de ejecutarla. Si cambias la disposición de Blue Sky Plan, vuelve a marcar las vistas.</p>
    </section>
    <div><h3 className="font-semibold">Imágenes y documentos clínicos</h3><p className="mt-1 text-sm text-[#646072]">Adjunta radiografías, capturas CBCT o documentos PDF a este paciente. Las vistas quedan disponibles aquí, aunque no exista una ficha de implantología.</p></div>
    <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">{!auto && <label className="text-sm font-medium">Tipo<select value={kind} onChange={event => { const nextKind = event.target.value as ClinicalImage["kind"]; setKind(nextKind); setView(nextKind === "Radiografía" ? "Radiografía" : "Transversal"); if (nextKind === "Radiografía") setChoosingRadiograph(true); }} className="mt-1 block h-10 w-full rounded-lg border border-[#e9e0d8] bg-white px-2"><option>Captura CBCT</option><option>Radiografía</option></select></label>}<label className="text-sm font-medium">Descripción (opcional)<Input value={note} onChange={event => setNote(event.target.value)} className="mt-1" placeholder="Ej. planificación de zona 3.6"/></label></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Vista de la captura"><button type="button" aria-pressed={auto} className={chip(auto)} onClick={() => setAuto(true)} data-testid="image-auto">Automático</button>{PATIENT_IMAGE_VIEWS.map(item => <button key={item} type="button" aria-pressed={!auto && view === item} className={chip(!auto && view === item)} onClick={() => { setAuto(false); setView(item); setKind(patientImageKind(item)); if (item === "Radiografía") setChoosingRadiograph(true); }} aria-haspopup={item === "Radiografía" ? "dialog" : undefined}>{item === "Radiografía" && radiograph ? `Radiografía · ${radiograph.label}` : item}</button>)}</div>
    <RadiographCanvas open={choosingRadiograph} selected={radiograph} onSelect={type => { setRadiograph(type); setChoosingRadiograph(false); }} onClose={() => setChoosingRadiograph(false)}/>
    {(auto || view === "Radiografía") && <div className="rounded-xl border border-[#e9e0d8] p-3">
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-[#594775]"><input type="checkbox" className="size-4" checked={verify} data-testid="radiograph-verify" onChange={event => { const next = event.target.checked; setVerify(next); setChecked(""); try { localStorage.setItem(VERIFY_STORAGE_KEY, next ? "si" : "no"); } catch { /* sin almacenamiento: vale por esta vez */ } }}/>Verificar el tipo con IA</label>
      <p className="text-xs text-[#646072]">{auto ? "Envía una copia reducida de la imagen a OpenAI para reconocer si es tomografía o qué radiografía es, y la guarda donde corresponde; si hay duda, te pregunta." : "Antes de guardar, envía una copia reducida de la imagen a OpenAI para avisarte si no es lo que elegiste."} La copia puede mostrar datos impresos en la imagen. La IA puede equivocarse.</p>
      {checked && <p role="status" className="mt-1 text-sm font-semibold text-[#594775]" data-testid="radiograph-checked">{checked}</p>}
    </div>}
    {holds.map(item => <RadiographReview key={item.id} item={item} busy={busy} onKeep={() => void saveHold(item, "keep")} onRelabel={() => void saveHold(item, "relabel")} onCbct={() => void saveHold(item, "cbct")} onDiscard={() => dropHold(item)}/>)}
    {active && windows && <CaptureLink key={patientId} target="paciente" patientName={patientName} view={view} busy={busy} tooth={selectedTooth} detail={radiograph?.name ?? null} onCapture={capture} onProblem={setError}/>}
    <section className="space-y-3 rounded-xl border border-[#e9e0d8] p-3" data-testid="patient-image-tooth-chart" aria-label="Odontograma para ordenar imágenes">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-semibold">Pieza FDI para próximas imágenes (opcional)</h4><p className="text-xs text-[#646072]">Elige una pieza para asociarla a las próximas capturas o archivos. Si no eliges ninguna, quedarán como imágenes generales.</p></div><div className="flex gap-2" role="group" aria-label="Dentición">{(["permanent", "primary"] as const).map(item => <button key={item} type="button" aria-pressed={dentition === item} onClick={() => setDentition(item)} className={chip(dentition === item)}>{item === "permanent" ? "Permanente" : "Temporal"}</button>)}</div></div>
      <div className="pb-1"><div className="min-w-0 space-y-1"><p className="text-[11px] font-medium text-[#646072]">Arcada superior</p>{toothRow(upperTeeth)}<p className="pt-1 text-[11px] font-medium text-[#646072]">Arcada inferior</p>{toothRow(lowerTeeth)}</div></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" className={secondary} aria-pressed={selectedTooth === null} onClick={() => setSelectedTooth(null)}>Sin pieza</button><p role="status" className="text-sm font-semibold text-[#594775]">{selectedTooth === null ? "Próximas imágenes: generales" : `Próximas imágenes: FDI ${formatFdi(selectedTooth)}`}</p></div>
    </section>
    <input ref={inputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" className="sr-only" aria-label="Seleccionar imágenes o documentos clínicos" onChange={event => { chooseFiles(event.target.files); event.target.value = ""; }} data-testid="patient-image-file"/>
    <button type="button" className={`${primary} w-full`} disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? "Preparando imagen…" : <><ImagePlus className="size-4" aria-hidden="true"/>Subir imagen</>}</button>
    {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
    <div className="space-y-1">
      <div contentEditable suppressContentEditableWarning inputMode="none" role="textbox" aria-label="Pegar aquí la imagen o PDF copiado" data-testid="patient-image-paste-zone" data-placeholder="Pegar aquí: toca este recuadro y elige «Pegar»" onPaste={pasteInZone} onInput={event => { event.currentTarget.textContent = ""; }}
        className="min-h-24 rounded-xl border-2 border-dashed border-[#594775] bg-[#fbf8f5] px-3 py-8 text-center text-sm font-semibold text-[#594775] outline-none focus:border-solid focus:bg-white empty:before:content-[attr(data-placeholder)]"/>
      <p className="text-center text-xs text-[#646072]">En computador también sirve Ctrl+V (⌘V en Mac).</p>
    </div>
    <section className="space-y-2 rounded-xl border border-[#e9e0d8] p-3" data-testid="patient-report-box" aria-label="Informe radiológico">
      <div><h4 className="font-semibold">Pegar o subir informe</h4><p className="text-xs text-[#646072]">Para el informe de un centro radiológico (normalmente PDF). También puedes reenviar el correo con el informe a informes@speakdent.cl (desde el correo con que ingresas) y aparecerá aquí abajo. La IA lee el centro, la fecha y el tipo de examen; tú lo revisas y lo guardas. Va una copia del informe a OpenAI, y puede incluir el nombre del paciente impreso.</p></div>
      <input ref={reportInput} type="file" accept={`application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,${WORD_ACCEPT}`} className="sr-only" aria-label="Seleccionar informe radiológico" data-testid="patient-report-file" onChange={event => { void receiveReport(Array.from(event.target.files ?? [])); event.target.value = ""; }}/>
      <button type="button" className={`${secondary} w-full`} disabled={busy} data-testid="subir-informe" onClick={() => reportInput.current?.click()}>Subir informe</button>
      <div contentEditable suppressContentEditableWarning inputMode="none" role="textbox" aria-label="Pegar aquí el informe copiado" data-testid="patient-report-paste-zone" data-placeholder="Pegar informe: toca este recuadro y elige «Pegar»" onPaste={pasteReport} onInput={event => { event.currentTarget.textContent = ""; }}
        className="min-h-16 rounded-xl border-2 border-dashed border-[#897aa0] bg-white px-3 py-5 text-center text-sm font-semibold text-[#594775] outline-none focus:border-solid empty:before:content-[attr(data-placeholder)]"/>
    </section>
    {reports.map(item => <ReportReview key={item.id} item={item} busy={busy} onChange={fields => setReports(list => list.map(other => other.id === item.id ? { ...other, fields } : other))} onSave={() => void saveReport(item)} onDiscard={() => setReports(list => list.filter(other => other.id !== item.id))}/>)}
    <p className="text-xs leading-5 text-[#646072]">JPG, PNG, WebP o PDF; hasta 12 MB por archivo y {MAX_IMAGES} archivos por paciente. No se carga el volumen CBCT completo. Las capturas no sustituyen el estudio original para diagnóstico.</p>
    {offers.map(offer => <div key={offer.id}><p className="mb-1 text-sm font-semibold text-[#594775]">Al confirmar, se guardará {offer.tooth === null ? "como imagen general" : `en la pieza FDI ${formatFdi(offer.tooth)}`}.</p><CutOffer offer={offer} waiting={offers.length - 1} patientName={patientName} view={offer.view} busy={busy}
      onToggle={cutView => toggleCut(offer, cutView)} onSaveCuts={() => void saveCuts(offer)} onSaveWhole={() => void saveWhole(offer)} onDiscard={() => closeOffer(offer)}/></div>)}
  </div>;
}


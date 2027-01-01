"use client";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Box, Download, ExternalLink, Eye, Folder, Pencil, Trash2, Upload } from "lucide-react";
import { CadcamHelp } from "@/components/cadcam-help";
import { pickDriveFiles, type PickedFile } from "@/components/drive-picker";
import { CADCAM_ACCEPT, CADCAM_ARCHES, CADCAM_JOBS, CADCAM_MAX_BYTES, CADCAM_SCANNERS, CADCAM_SOFTWARES, CADCAM_STATUSES, cadcamFileName, cadcamFormat, guessArch, type CadcamKind } from "@/lib/cadcam";

const CadViewer = lazy(() => import("@/components/cad-viewer").then(module => ({ default: module.CadViewer })));
type Item = { id: number; kind: CadcamKind; name: string; format: string; size: number; takenOn: string; arch: string; source: string; job: string; software: string; teeth: string; status: string; note: string; viewable: boolean; storage: "app" | "drive" | "enlace"; isFolder: boolean; driveUrl: string };
type Space = { usedBytes: number; quotaBytes: number; pct: number; warning: boolean; exceeded: boolean; drive: { connected: boolean; email: string | null; picker: boolean } };
type Entry = { id: string; path: string; name: string; size: number; viewable: boolean };
type Source = "archivo" | "carpeta" | "enlace" | "elegir";
type Viewing = { url: string; format: string; name: string; key: string };
type Sent = { ok: boolean; error?: string; item?: Item };
/** Envía un archivo como cuerpo de la solicitud, con avance; nunca falla con una excepción. */
const sendFile = (url: string, blob: Blob, onProgress: (percent: number) => void) => new Promise<Sent>(resolve => {
  const request = new XMLHttpRequest();
  request.open("POST", url);
  request.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total * 100); };
  request.onerror = () => resolve({ ok: false, error: "Se cortó la conexión." });
  request.onload = () => {
    let data: { item?: Item; error?: string } = {};
    try { data = JSON.parse(request.responseText); } catch { /* respuesta sin cuerpo */ }
    resolve(request.status >= 200 && request.status < 300 ? { ok: true, item: data.item } : { ok: false, error: data.error || "No se pudo subir el archivo." });
  };
  request.send(blob);
});
const isApple = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const relativePath = (file: File) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
type Fields = { name: string; takenOn: string; arch: string; source: string; job: string; software: string; teeth: string; status: string; note: string };

const TITLE: Record<CadcamKind, { tab: string; add: string; empty: string }> = {
  escaneo: { tab: "Escaneos", add: "Subir escaneo", empty: "Aún no hay escaneos. Sube aquí las impresiones del escáner intraoral o de modelo (STL, PLY, OBJ…)." },
  diseno: { tab: "Diseños", add: "Subir diseño", empty: "Aún no hay diseños. Sube aquí el resultado de exocad, 3Shape u otro programa (STL, ZIP…)." },
};
const input = "min-h-10 w-full rounded-lg border border-[#d8cec6] bg-white px-3 text-sm focus:border-[#594775] focus:outline-none";
const button = "inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold disabled:opacity-50";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });
const day = (value: string) => value ? value.split("-").reverse().join("-") : "";
const megabytes = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const blank = (kind: CadcamKind, name = ""): Fields => ({ name, takenOn: today(), arch: kind === "escaneo" ? guessArch(name) : "", source: "", job: "", software: "", teeth: "", status: kind === "diseno" ? "En diseño" : "", note: "" });
const fromItem = (item: Item): Fields => ({ name: item.name, takenOn: item.takenOn, arch: item.arch, source: item.source, job: item.job, software: item.software, teeth: item.teeth, status: item.status, note: item.note });

function FieldsForm({ kind, fields, onChange, nameLabel }: { kind: CadcamKind; fields: Fields; onChange: (patch: Partial<Fields>) => void; nameLabel?: string }) {
  const label = "block text-sm font-medium";
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    {nameLabel && <label className={`${label} sm:col-span-2`}>{nameLabel}<input className={input} value={fields.name} maxLength={220} onChange={event => onChange({ name: event.target.value })}/></label>}
    <label className={label}>{kind === "escaneo" ? "Fecha del escaneo" : "Fecha del diseño"}<input className={input} type="date" value={fields.takenOn} onChange={event => onChange({ takenOn: event.target.value })}/></label>
    {kind === "escaneo" ? <>
      <label className={label}>Arcada<select className={input} value={fields.arch} onChange={event => onChange({ arch: event.target.value })}><option value="">Sin indicar</option>{CADCAM_ARCHES.map(arch => <option key={arch}>{arch}</option>)}</select></label>
      <label className={`${label} sm:col-span-2`}>Escáner o laboratorio de origen<input className={input} list="cadcam-scanners" value={fields.source} maxLength={80} placeholder="iTero, Medit, TRIOS…" onChange={event => onChange({ source: event.target.value })}/></label>
    </> : <>
      <label className={label}>Trabajo<input className={input} list="cadcam-jobs" value={fields.job} maxLength={80} placeholder="Corona, puente, guía…" onChange={event => onChange({ job: event.target.value })}/></label>
      <label className={label}>Programa de diseño<input className={input} list="cadcam-softwares" value={fields.software} maxLength={80} placeholder="exocad, 3Shape…" onChange={event => onChange({ software: event.target.value })}/></label>
      <label className={label}>Piezas (FDI)<input className={input} inputMode="numeric" value={fields.teeth} maxLength={60} placeholder="11, 21" onChange={event => onChange({ teeth: event.target.value })}/></label>
      <label className={label}>Estado<select className={input} value={fields.status} onChange={event => onChange({ status: event.target.value })}><option value="">Sin indicar</option>{CADCAM_STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
    </>}
    <label className={`${label} sm:col-span-2`}>Nota<textarea className={`${input} py-2`} rows={2} value={fields.note} maxLength={2000} onChange={event => onChange({ note: event.target.value })}/></label>
    <datalist id="cadcam-scanners">{CADCAM_SCANNERS.map(item => <option key={item} value={item}/>)}</datalist>
    <datalist id="cadcam-jobs">{CADCAM_JOBS.map(item => <option key={item} value={item}/>)}</datalist>
    <datalist id="cadcam-softwares">{CADCAM_SOFTWARES.map(item => <option key={item} value={item}/>)}</datalist>
  </div>;
}

/** Pestaña CAD/CAM de la ficha: escaneos 3D y resultados de diseño del paciente, con visor 3D para STL, PLY y OBJ.
 *  Los archivos y carpetas (por ejemplo, las de exocad) se guardan en la app o en el Drive del profesional. */
export function CadcamPanel({ patientId, active }: { patientId: number; active: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [space, setSpace] = useState<Space | null>(null);
  const [kind, setKind] = useState<CadcamKind>("escaneo");
  const [adding, setAdding] = useState(false);
  const [source, setSource] = useState<Source>("archivo");
  const [storage, setStorage] = useState<"app" | "drive">("app");
  const [file, setFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<File[]>([]);
  const [fields, setFields] = useState<Fields>(blank("escaneo"));
  const [link, setLink] = useState("");
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<Fields>(blank("escaneo"));
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [entries, setEntries] = useState<{ list: Entry[]; truncated: boolean } | "cargando" | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const apple = isApple();

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/cadcam?patientId=${patientId}`, { cache: "no-store" });
      const data = await response.json() as { items?: Item[]; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer el módulo CAD/CAM.");
      setItems(data.items ?? []); setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer el módulo CAD/CAM."); }
    finally { setLoaded(true); }
  }, [patientId]);
  const loadSpace = useCallback(async () => {
    try { const response = await fetch("/api/cadcam/estado", { cache: "no-store" }); if (response.ok) setSpace(await response.json() as Space); } catch { /* sin medidor */ }
  }, []);
  useEffect(() => { if (active) { void load(); void loadSpace(); } }, [active, load, loadSpace]);
  useEffect(() => { try { if (localStorage.getItem("cadcam-storage") === "drive") setStorage("drive"); } catch { /* sin memoria del navegador */ } }, []);
  const driveReady = Boolean(space?.drive.connected);
  const busy = progress !== null;

  const reset = () => { setFile(null); setFolderFiles([]); setLink(""); setPicked([]); setProgress(null); setStep(""); };
  const openAdd = (next: CadcamKind) => { setKind(next); setAdding(true); setSource("archivo"); reset(); setFields(blank(next)); setError(""); setNotice(""); };
  const chooseStorage = (next: "app" | "drive") => { setStorage(next); try { localStorage.setItem("cadcam-storage", next); } catch { /* sin memoria del navegador */ } };

  const choose = (chosen: File | null) => {
    setError("");
    if (!chosen) return;
    const name = cadcamFileName(chosen.name);
    if (!cadcamFormat(name)) { setError("Formato no aceptado. Usa STL, PLY, OBJ, 3MF, STEP, DCM, XML, ZIP, 7Z, PDF, JPG o PNG."); return; }
    if (chosen.size > CADCAM_MAX_BYTES) { setError(`El archivo pesa ${megabytes(chosen.size)} y el máximo es ${CADCAM_MAX_BYTES / 1024 / 1024} MB. Comprímelo en ZIP o exporta una malla más liviana.`); return; }
    setFile(chosen); setFields(previous => ({ ...previous, name, arch: kind === "escaneo" ? previous.arch || guessArch(name) : "" }));
  };
  const chooseFolder = (chosen: FileList | null) => {
    setError("");
    const list = Array.from(chosen ?? []).filter(item => item.size > 0);
    if (!list.length) return;
    setFolderFiles(list); setFields(previous => ({ ...previous, name: relativePath(list[0]).split("/")[0] || "Carpeta" }));
  };

  const finish = (item: Item | undefined, message = "") => {
    if (item) setItems(previous => [item, ...previous.filter(current => current.id !== item.id)]);
    setAdding(false); reset(); setError(""); setNotice(message); void loadSpace(); void load();
  };
  const params = () => ({ patientId: String(patientId), kind, name: fields.name, takenOn: fields.takenOn, arch: fields.arch, source: fields.source, job: fields.job, software: fields.software, teeth: fields.teeth, status: fields.status, note: fields.note });
  const post = async (url: string, body: object) => {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({})) as { item?: Item; error?: string };
    if (!response.ok || !data.item) throw new Error(data.error || "No se pudo completar.");
    return data.item;
  };

  const openPicker = async () => {
    setError(""); setNotice("");
    try {
      const response = await fetch("/api/cadcam/picker", { cache: "no-store" });
      const config = await response.json() as { apiKey?: string; appId?: string; accessToken?: string; error?: string };
      if (!response.ok || !config.apiKey || !config.appId || !config.accessToken) throw new Error(config.error || "El selector de Drive no está disponible.");
      const chosen = await pickDriveFiles({ apiKey: config.apiKey, appId: config.appId, accessToken: config.accessToken });
      if (chosen.length) setPicked(chosen);
    } catch (reason) { setError(reason instanceof Error && reason.message !== "script" && reason.message !== "picker" ? reason.message : "No se pudo abrir el selector de Google Drive. Revisa tu conexión e intenta otra vez."); }
  };
  const upload = async () => {
    setError(""); setNotice("");
    try {
      if (source === "elegir" && picked.length) {
        setProgress(0);
        const response = await fetch("/api/cadcam/vincular", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...params(), ids: picked.map(item => item.id) }) });
        const data = await response.json().catch(() => ({})) as { items?: Item[]; skipped?: string[]; error?: string };
        if (!response.ok || !data.items) throw new Error(data.error || "No se pudo vincular.");
        setItems(previous => [...data.items!, ...previous]);
        const skipped = data.skipped ?? [];
        finish(undefined, `${data.items.length} archivo(s) vinculados desde tu Drive; no se copiaron.${skipped.length ? ` Sin vincular: ${skipped.slice(0, 2).join(" · ")}${skipped.length > 2 ? "…" : ""}` : ""}`); return;
      }
      if (source === "enlace") { setProgress(0); finish(await post("/api/cadcam/enlace", { ...params(), url: link }), "Carpeta vinculada. La app guarda el enlace; los archivos siguen en tu Drive."); return; }
      if (source === "archivo" && file) {
        setProgress(0);
        const sent = await sendFile(`/api/cadcam?${new URLSearchParams({ ...params(), storage })}`, file, percent => setProgress(Math.round(percent)));
        if (!sent.ok) { setProgress(null); setError(sent.error || "No se pudo subir el archivo."); return; }
        finish(sent.item, storage === "drive" ? "Guardado en tu Drive." : "Guardado en la app."); return;
      }
      if (source === "carpeta" && folderFiles.length) {
        setProgress(0); setStep("Creando la carpeta en tu Drive…");
        const folder = await post("/api/cadcam/carpeta", params());
        const usable = folderFiles.filter(item => item.size <= CADCAM_MAX_BYTES), failures: string[] = folderFiles.filter(item => item.size > CADCAM_MAX_BYTES).map(item => `${relativePath(item)}: supera ${CADCAM_MAX_BYTES / 1024 / 1024} MB`);
        for (let index = 0; index < usable.length; index++) {
          const item = usable[index], path = relativePath(item).split("/").slice(1).join("/") || item.name;
          setStep(`Subiendo ${index + 1} de ${usable.length}: ${item.name}`);
          const sent = await sendFile(`/api/cadcam/${folder.id}/archivo?${new URLSearchParams({ path })}`, item, percent => setProgress(Math.round((index + percent / 100) / usable.length * 100)));
          if (!sent.ok) failures.push(`${path}: ${sent.error}`);
        }
        finish(folder, failures.length ? `Carpeta subida con ${failures.length} archivo(s) sin subir: ${failures.slice(0, 3).join(" · ")}${failures.length > 3 ? "…" : ""}` : `Carpeta subida a tu Drive (${usable.length} archivos).`);
      }
    } catch (reason) { setProgress(null); setStep(""); setError(reason instanceof Error ? reason.message : "No se pudo completar."); }
  };
  const canSave = source === "elegir" ? picked.length > 0 : source === "archivo" ? Boolean(file) && (storage === "app" || driveReady) : source === "carpeta" ? folderFiles.length > 0 && driveReady : link.trim().length > 10;

  const save = async (item: Item) => {
    setError("");
    const response = await fetch(`/api/cadcam/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
    const data = await response.json().catch(() => ({})) as { item?: Item; error?: string };
    if (!response.ok || !data.item) { setError(data.error || "No se pudieron guardar los cambios."); return; }
    setItems(previous => previous.map(current => current.id === item.id ? data.item as Item : current)); setEditing(null);
  };
  const remove = async (item: Item) => {
    setError("");
    const response = await fetch(`/api/cadcam/${item.id}`, { method: "DELETE" });
    if (!response.ok) { setError("No se pudo quitar el archivo."); return; }
    setItems(previous => previous.filter(current => current.id !== item.id)); setConfirmId(null); void loadSpace();
    setNotice(item.storage === "app" ? "" : "Se quitó de la ficha; lo que está en tu Drive no se borró.");
    if (viewing?.key.startsWith(`${item.id}:`) || viewing?.key === String(item.id)) setViewing(null);
  };
  const toggleContents = async (item: Item) => {
    if (open === item.id) { setOpen(null); setEntries(null); return; }
    setOpen(item.id); setEntries("cargando");
    try {
      const response = await fetch(`/api/cadcam/${item.id}/contenido`, { cache: "no-store" });
      const data = await response.json() as { entries?: Entry[]; truncated?: boolean; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer la carpeta.");
      setEntries({ list: data.entries ?? [], truncated: Boolean(data.truncated) });
    } catch (reason) { setEntries(null); setOpen(null); setError(reason instanceof Error ? reason.message : "No se pudo leer la carpeta."); }
  };

  const shown = items.filter(item => item.kind === kind);
  const detail = (item: Item) => (item.kind === "escaneo"
    ? [item.arch, item.source]
    : [item.job, item.teeth && `piezas ${item.teeth}`, item.software, item.status]).filter(Boolean).join(" · ");
  const where = (item: Item) => item.storage === "app" ? "En la app" : item.storage === "drive" ? "En tu Drive" : "Enlace a Drive";
  const outline = `${button} border border-[#d8cec6] bg-white text-[#594775]`;

  return <section className="surface space-y-4" data-live-record="cadcam" data-live-editing={adding || editing !== null || undefined} data-testid="cadcam-panel" aria-label="CAD/CAM">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-xl font-semibold"><Box className="size-5 text-[#594775]" aria-hidden="true"/>CAD/CAM</h2><p className="mt-1 max-w-2xl text-sm text-[#646072]">Escaneos 3D del paciente y resultados de diseño (exocad u otro programa), sueltos o como carpeta completa. STL, PLY y OBJ se ven y giran aquí; lo demás se guarda y se descarga.</p></div>
      <div className="flex items-center gap-3">
        <button type="button" className={`${button} bg-[#594775] text-white`} onClick={() => openAdd(kind)}><Upload className="size-4" aria-hidden="true"/>{TITLE[kind].add}</button>
        <CadcamHelp kind={kind} picker={Boolean(space?.drive.picker)}/>
      </div>
    </div>
    {space && <div className="rounded-xl border border-[#e9e0d8] bg-[#fdfaf8] p-3 text-sm" data-testid="cadcam-space">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">Espacio de la app: {megabytes(space.usedBytes)} de {megabytes(space.quotaBytes)}</span><span className="text-xs text-[#6e6b7b]">{space.drive.connected ? `Drive conectado: ${space.drive.email}` : "Drive no conectado"}</span></div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#efe8e2]" role="progressbar" aria-label="Espacio usado" aria-valuenow={space.pct} aria-valuemin={0} aria-valuemax={100}><div className={`h-full ${space.exceeded ? "bg-[#a43542]" : space.warning ? "bg-[#c98a1b]" : "bg-[#594775]"}`} style={{ width: `${Math.max(2, space.pct)}%` }}/></div>
      <p className="mt-2 text-xs text-[#646072]">{space.exceeded ? "Ya no cabe nada más en la app. " : space.warning ? "Te queda poco espacio. " : ""}Lo que guardes en tu Google Drive no usa este espacio{space.drive.connected ? "." : "; conéctalo en Configuración."}</p>
    </div>}
    <div className="inline-flex rounded-xl border border-[#d8cec6] bg-[#f9f4ef] p-1" role="tablist" aria-label="Tipo de archivo">
      {(["escaneo", "diseno"] as const).map(option => <button key={option} type="button" role="tab" aria-selected={kind === option} className={`min-h-10 rounded-lg px-4 text-sm font-semibold ${kind === option ? "bg-white text-[#594775] shadow-sm" : "text-[#6e6b7b]"}`} onClick={() => { setKind(option); setAdding(false); setEditing(null); setConfirmId(null); setOpen(null); }}>{TITLE[option].tab} <span className="text-xs font-normal">({items.filter(item => item.kind === option).length})</span></button>)}
    </div>
    {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
    {notice && <p role="status" className="text-sm font-medium text-[#1e6b3a]">{notice}</p>}
    {adding && <div className="space-y-3 rounded-xl border border-[#e9e0d8] bg-[#fdfaf8] p-4" data-testid="cadcam-add">
      <div className="inline-flex flex-wrap rounded-xl border border-[#d8cec6] bg-white p-1" role="tablist" aria-label="Qué subir">
        {([["archivo", "Un archivo"], ["carpeta", "Una carpeta"], ...(space?.drive.picker ? [["elegir", "Elegir de mi Drive"] as const] : []), ["enlace", "Enlazar carpeta de Drive"]] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={source === value} disabled={busy} className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${source === value ? "bg-[#594775] text-white" : "text-[#594775]"}`} onClick={() => { setSource(value); reset(); setError(""); }}>{label}</button>)}
      </div>
      {source === "archivo" && <fieldset className="space-y-1" disabled={busy}><legend className="text-sm font-medium">Guardar en</legend>
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="radio" name="cadcam-storage" checked={storage === "app"} onChange={() => chooseStorage("app")}/>La app (usa tu espacio)</label>
        <label className={`flex min-h-9 items-center gap-2 text-sm ${driveReady ? "" : "text-[#8e8b98]"}`}><input type="radio" name="cadcam-storage" disabled={!driveReady} checked={storage === "drive"} onChange={() => chooseStorage("drive")}/>Mi Google Drive{driveReady ? "" : " (conéctalo en Configuración)"}</label></fieldset>}
      {source === "archivo" && <><input ref={picker} type="file" accept={CADCAM_ACCEPT} className="hidden" onChange={event => { choose(event.target.files?.[0] ?? null); event.target.value = ""; }}/>
        <button type="button" className={outline} disabled={busy} onClick={() => picker.current?.click()}>{file ? "Cambiar archivo" : "Elegir archivo"}</button>
        {file && <p className="text-sm text-[#646072]">{file.name} · {megabytes(file.size)}</p>}</>}
      {source === "carpeta" && <>
        <p className="text-sm text-[#646072]">Sube la carpeta completa (por ejemplo, la de exocad con sus archivos de fresado) a tu Google Drive, ordenada por paciente. Se elige desde un computador.</p>
        {!driveReady && <p className="text-sm font-medium text-[#a43542]">Conecta Google Drive en Configuración para subir carpetas.</p>}
        {apple && <p className="text-sm font-medium text-[#a43542]">El iPhone y el iPad no permiten elegir carpetas. Hazlo desde un computador o comprime la carpeta en ZIP y súbela como archivo.</p>}
        {/* @ts-expect-error webkitdirectory no está en los tipos de React, pero Chrome, Edge y Safari de escritorio lo usan */}
        <input ref={folderPicker} type="file" webkitdirectory="" multiple className="hidden" onChange={event => { chooseFolder(event.target.files); event.target.value = ""; }}/>
        <button type="button" className={outline} disabled={busy || apple || !driveReady} onClick={() => folderPicker.current?.click()}>{folderFiles.length ? "Cambiar carpeta" : "Elegir carpeta"}</button>
        {folderFiles.length > 0 && <p className="text-sm text-[#646072]">{fields.name} · {folderFiles.length} archivos · {megabytes(folderFiles.reduce((sum, item) => sum + item.size, 0))}</p>}</>}
      {source === "elegir" && <>
        <p className="text-sm text-[#646072]">Elige archivos que ya tienes en tu Google Drive (STL, PLY, OBJ, ZIP…). No se copian: se quedan donde están y la app los lee desde ahí.</p>
        <button type="button" className={outline} disabled={busy} onClick={() => void openPicker()}>{picked.length ? "Elegir otros" : "Abrir mi Drive"}</button>
        {picked.length > 0 && <ul className="space-y-0.5 text-sm text-[#646072]">{picked.slice(0, 8).map(item => <li key={item.id} className="truncate">{item.name}</li>)}{picked.length > 8 && <li>y {picked.length - 8} más</li>}</ul>}</>}
      {source === "enlace" && <>
        <p className="text-sm text-[#646072]">Pega el enlace de una carpeta que ya tienes en Drive. La app solo guarda el enlace y un botón para abrirla: no puede ver lo que hay dentro.</p>
        <label className="block text-sm font-medium">Enlace de la carpeta<input className={input} value={link} placeholder="https://drive.google.com/drive/folders/…" onChange={event => setLink(event.target.value)}/></label></>}
      {(file || folderFiles.length > 0 || picked.length > 0 || source === "enlace") && <FieldsForm kind={kind} fields={fields} onChange={patch => setFields(previous => ({ ...previous, ...patch }))} nameLabel={source === "archivo" ? "Nombre" : source === "elegir" ? undefined : "Nombre de la carpeta"}/>}
      {busy && <><div role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-[#efe8e2]"><div className="h-full bg-[#594775] transition-all" style={{ width: `${progress}%` }}/></div>{step && <p className="truncate text-xs text-[#646072]" role="status">{step}</p>}</>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${button} bg-[#594775] text-white`} disabled={!canSave || busy} onClick={() => void upload()}>{busy ? `Subiendo… ${progress}%` : source === "enlace" || source === "elegir" ? "Vincular" : "Guardar en la ficha"}</button>
        <button type="button" className={outline} disabled={busy} onClick={() => { setAdding(false); reset(); setError(""); }}>Cancelar</button>
      </div>
    </div>}
    {viewing && <Suspense fallback={<p className="rounded-xl bg-white p-5 text-sm text-[#6e6b7b]" role="status">Abriendo el visor 3D…</p>}><CadViewer key={viewing.key} url={viewing.url} format={viewing.format} name={viewing.name} onClose={() => setViewing(null)}/></Suspense>}
    {!loaded ? <p className="rounded-xl border border-dashed border-[#e9e0d8] p-5 text-center text-sm text-[#6e6b7b]" role="status">Cargando…</p>
      : !shown.length ? <p className="rounded-xl border border-dashed border-[#e9e0d8] p-6 text-center text-sm text-[#6e6b7b]">{TITLE[kind].empty}</p>
      : <ul className="space-y-3">{shown.map(item => <li key={item.id} className="rounded-xl border border-[#e9e0d8] bg-white p-3" data-testid="cadcam-item">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><p className="flex items-center gap-1 break-all text-sm font-semibold">{item.isFolder && <Folder className="size-4 shrink-0 text-[#594775]" aria-hidden="true"/>}{item.name}</p>
            <p className="mt-0.5 text-xs text-[#6e6b7b]"><span className="mr-1 rounded bg-[#f7f1eb] px-1.5 py-0.5 font-semibold uppercase text-[#594775]">{item.isFolder ? "carpeta" : item.format}</span>{item.storage !== "enlace" ? `${megabytes(item.size)} · ` : ""}{where(item)}{item.takenOn ? ` · ${day(item.takenOn)}` : ""}</p>
            {detail(item) && <p className="mt-1 text-sm">{detail(item)}</p>}
            {item.note && <p className="mt-1 whitespace-pre-wrap text-sm text-[#646072]">{item.note}</p>}</div>
          <div className="flex flex-wrap items-center gap-2">
            {item.isFolder && item.storage === "drive" && <button type="button" className={outline} aria-expanded={open === item.id} onClick={() => void toggleContents(item)}>{open === item.id ? "Ocultar contenido" : "Ver contenido"}</button>}
            {item.viewable && <button type="button" className={outline} onClick={() => setViewing({ key: String(item.id), url: `/api/cadcam/${item.id}`, format: item.format, name: item.name })}><Eye className="size-4" aria-hidden="true"/>Ver en 3D</button>}
            {item.driveUrl && <a className={outline} href={item.driveUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" aria-hidden="true"/>Abrir en Drive</a>}
            {!item.isFolder && <a className={outline} href={`/api/cadcam/${item.id}`} download={item.name}><Download className="size-4" aria-hidden="true"/>Descargar</a>}
            <button type="button" aria-label={`Editar ${item.name}`} className={outline} onClick={() => { setEditing(editing === item.id ? null : item.id); setDraft(fromItem(item)); setConfirmId(null); }}><Pencil className="size-4" aria-hidden="true"/></button>
            {confirmId === item.id
              ? <><button type="button" data-live-confirm className={`${button} bg-[#a43542] text-white`} onClick={() => void remove(item)}>{item.storage === "app" ? "Sí, eliminar" : "Sí, quitar de la ficha"}</button><button type="button" className={`${button} border border-[#d8cec6] bg-white`} onClick={() => setConfirmId(null)}>No</button></>
              : <button type="button" data-live-opens aria-label={`Eliminar ${item.name}`} className={`${button} text-[#a43542] hover:bg-[#fbeaec]`} onClick={() => { setConfirmId(item.id); setEditing(null); }}><Trash2 className="size-4" aria-hidden="true"/></button>}
          </div>
        </div>
        {confirmId === item.id && item.storage !== "app" && <p className="mt-2 text-xs text-[#646072]">Se quita de esta ficha. Lo que está en tu Google Drive no se borra.</p>}
        {open === item.id && <div className="mt-3 border-t border-[#f5ede6] pt-3">
          {entries === "cargando" ? <p className="text-sm text-[#646072]" role="status">Leyendo la carpeta en Drive…</p>
            : entries && <><ul className="space-y-1">{entries.list.map(entry => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 break-all">{entry.path} <span className="text-xs text-[#6e6b7b]">{megabytes(entry.size)}</span></span>
              <span className="flex gap-2">{entry.viewable && <button type="button" className="text-xs font-semibold text-[#594775] underline" onClick={() => setViewing({ key: `${item.id}:${entry.id}`, url: `/api/cadcam/${item.id}/archivo?f=${entry.id}`, format: cadcamFormat(entry.name), name: entry.path })}>Ver en 3D</button>}<a className="text-xs font-semibold text-[#594775] underline" href={`/api/cadcam/${item.id}/archivo?f=${entry.id}`} download={entry.name}>Descargar</a></span></li>)}</ul>
              {!entries.list.length && <p className="text-sm text-[#646072]">La carpeta está vacía.</p>}
              {entries.truncated && <p className="mt-1 text-xs text-[#6e6b7b]">Se muestran los primeros {entries.list.length} archivos; el resto está en Drive.</p>}</>}
        </div>}
        {editing === item.id && <div className="mt-3 space-y-3 border-t border-[#f5ede6] pt-3">
          <FieldsForm kind={item.kind} fields={draft} nameLabel="Nombre" onChange={patch => setDraft(previous => ({ ...previous, ...patch }))}/>
          <div className="flex gap-2"><button type="button" className={`${button} bg-[#594775] text-white`} onClick={() => void save(item)}>Guardar cambios</button><button type="button" className={outline} onClick={() => setEditing(null)}>Cancelar</button></div>
        </div>}
      </li>)}</ul>}
  </section>;
}

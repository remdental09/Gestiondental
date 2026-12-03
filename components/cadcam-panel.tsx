"use client";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Box, Download, Eye, Pencil, Trash2, Upload } from "lucide-react";
import { CADCAM_ACCEPT, CADCAM_ARCHES, CADCAM_JOBS, CADCAM_MAX_BYTES, CADCAM_SCANNERS, CADCAM_SOFTWARES, CADCAM_STATUSES, cadcamFileName, cadcamFormat, guessArch, type CadcamKind } from "@/lib/cadcam";

const CadViewer = lazy(() => import("@/components/cad-viewer").then(module => ({ default: module.CadViewer })));
type Item = { id: number; kind: CadcamKind; name: string; format: string; size: number; takenOn: string; arch: string; source: string; job: string; software: string; teeth: string; status: string; note: string; viewable: boolean };
type Fields = { name: string; takenOn: string; arch: string; source: string; job: string; software: string; teeth: string; status: string; note: string };

const TITLE: Record<CadcamKind, { tab: string; add: string; empty: string }> = {
  escaneo: { tab: "Escaneos", add: "Subir escaneo", empty: "Aún no hay escaneos. Sube aquí las impresiones del escáner intraoral o de modelo (STL, PLY, OBJ…)." },
  diseno: { tab: "Diseños", add: "Subir diseño", empty: "Aún no hay diseños. Sube aquí el resultado de exocad, 3Shape u otro programa (STL, ZIP…)." },
};
const input = "min-h-10 w-full rounded-lg border border-[#c9c4da] bg-white px-3 text-sm focus:border-[#473a6d] focus:outline-none";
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

/** Pestaña CAD/CAM de la ficha: escaneos 3D y resultados de diseño del paciente, con visor 3D para STL, PLY y OBJ. */
export function CadcamPanel({ patientId, active }: { patientId: number; active: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [kind, setKind] = useState<CadcamKind>("escaneo");
  const [adding, setAdding] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<Fields>(blank("escaneo"));
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState<Item | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<Fields>(blank("escaneo"));
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/cadcam?patientId=${patientId}`, { cache: "no-store" });
      const data = await response.json() as { items?: Item[]; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer el módulo CAD/CAM.");
      setItems(data.items ?? []); setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer el módulo CAD/CAM."); }
    finally { setLoaded(true); }
  }, [patientId]);
  useEffect(() => { if (active) void load(); }, [active, load]);

  const choose = (chosen: File | null) => {
    setError("");
    if (!chosen) return;
    const name = cadcamFileName(chosen.name);
    if (!cadcamFormat(name)) { setError("Formato no aceptado. Usa STL, PLY, OBJ, 3MF, STEP, DCM, XML, ZIP, 7Z, PDF, JPG o PNG."); return; }
    if (chosen.size > CADCAM_MAX_BYTES) { setError(`El archivo pesa ${megabytes(chosen.size)} y el máximo es ${CADCAM_MAX_BYTES / 1024 / 1024} MB. Comprímelo en ZIP o exporta una malla más liviana.`); return; }
    setFile(chosen); setFields(previous => ({ ...previous, name, arch: kind === "escaneo" ? previous.arch || guessArch(name) : "" }));
  };
  const openAdd = (next: CadcamKind) => { setKind(next); setAdding(true); setFile(null); setFields(blank(next)); setError(""); setProgress(null); };

  const upload = () => {
    if (!file) return;
    const params = new URLSearchParams({ patientId: String(patientId), kind, name: fields.name || file.name, takenOn: fields.takenOn, arch: fields.arch, source: fields.source, job: fields.job, software: fields.software, teeth: fields.teeth, status: fields.status, note: fields.note });
    const request = new XMLHttpRequest();
    request.open("POST", `/api/cadcam?${params}`);
    request.upload.onprogress = event => { if (event.lengthComputable) setProgress(Math.round(event.loaded / event.total * 100)); };
    request.onerror = () => { setProgress(null); setError("Se cortó la conexión. Intenta otra vez."); };
    request.onload = () => {
      setProgress(null);
      let data: { item?: Item; error?: string } = {};
      try { data = JSON.parse(request.responseText); } catch { /* respuesta sin cuerpo */ }
      if (request.status < 200 || request.status >= 300 || !data.item) { setError(data.error || "No se pudo subir el archivo."); return; }
      setItems(previous => [data.item as Item, ...previous]); setAdding(false); setFile(null); setError("");
    };
    setProgress(0); setError(""); request.send(file);
  };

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
    setItems(previous => previous.filter(current => current.id !== item.id)); setConfirmId(null);
    if (viewing?.id === item.id) setViewing(null);
  };

  const shown = items.filter(item => item.kind === kind);
  const detail = (item: Item) => (item.kind === "escaneo"
    ? [item.arch, item.source]
    : [item.job, item.teeth && `piezas ${item.teeth}`, item.software, item.status]).filter(Boolean).join(" · ");

  return <section className="surface space-y-4" data-testid="cadcam-panel" aria-label="CAD/CAM">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-xl font-semibold"><Box className="size-5 text-[#473a6d]" aria-hidden="true"/>CAD/CAM</h2><p className="mt-1 max-w-2xl text-sm text-[#615f73]">Escaneos 3D del paciente (intraoral o de modelo) y el resultado de los diseños hechos en exocad u otro programa. STL, PLY y OBJ se pueden ver y girar aquí; los demás formatos se guardan y se descargan.</p></div>
      <button type="button" className={`${button} bg-[#473a6d] text-white`} onClick={() => openAdd(kind)}><Upload className="size-4" aria-hidden="true"/>{TITLE[kind].add}</button>
    </div>
    <div className="inline-flex rounded-xl border border-[#c9c4da] bg-[#f3f1f7] p-1" role="tablist" aria-label="Tipo de archivo">
      {(["escaneo", "diseno"] as const).map(option => <button key={option} type="button" role="tab" aria-selected={kind === option} className={`min-h-10 rounded-lg px-4 text-sm font-semibold ${kind === option ? "bg-white text-[#473a6d] shadow-sm" : "text-[#6b6a7c]"}`} onClick={() => { setKind(option); setAdding(false); setEditing(null); setConfirmId(null); }}>{TITLE[option].tab} <span className="text-xs font-normal">({items.filter(item => item.kind === option).length})</span></button>)}
    </div>
    {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
    {adding && <div className="space-y-3 rounded-xl border border-[#dddbe6] bg-[#faf9fc] p-4">
      <input ref={picker} type="file" accept={CADCAM_ACCEPT} className="hidden" onChange={event => { choose(event.target.files?.[0] ?? null); event.target.value = ""; }}/>
      <button type="button" className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} onClick={() => picker.current?.click()}>{file ? "Cambiar archivo" : "Elegir archivo"}</button>
      {file && <><p className="text-sm text-[#615f73]">{file.name} · {megabytes(file.size)}</p>
        <FieldsForm kind={kind} fields={fields} onChange={patch => setFields(previous => ({ ...previous, ...patch }))} nameLabel="Nombre"/></>}
      {progress !== null && <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-[#e7e4ed]"><div className="h-full bg-[#473a6d] transition-all" style={{ width: `${progress}%` }}/></div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${button} bg-[#473a6d] text-white`} disabled={!file || progress !== null} onClick={upload}>{progress !== null ? `Subiendo… ${progress}%` : "Guardar en la ficha"}</button>
        <button type="button" className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} disabled={progress !== null} onClick={() => { setAdding(false); setFile(null); setError(""); }}>Cancelar</button>
      </div>
    </div>}
    {viewing && <Suspense fallback={<p className="rounded-xl bg-white p-5 text-sm text-[#6b6a7c]" role="status">Abriendo el visor 3D…</p>}><CadViewer key={viewing.id} url={`/api/cadcam/${viewing.id}`} format={viewing.format} name={viewing.name} onClose={() => setViewing(null)}/></Suspense>}
    {!loaded ? <p className="rounded-xl border border-dashed border-[#dddbe6] p-5 text-center text-sm text-[#6b6a7c]" role="status">Cargando…</p>
      : !shown.length ? <p className="rounded-xl border border-dashed border-[#dddbe6] p-6 text-center text-sm text-[#6b6a7c]">{TITLE[kind].empty}</p>
      : <ul className="space-y-3">{shown.map(item => <li key={item.id} className="rounded-xl border border-[#dddbe6] bg-white p-3" data-testid="cadcam-item">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><p className="break-all text-sm font-semibold">{item.name}</p>
            <p className="mt-0.5 text-xs text-[#6b6a7c]"><span className="mr-1 rounded bg-[#efeef4] px-1.5 py-0.5 font-semibold uppercase text-[#473a6d]">{item.format}</span>{megabytes(item.size)}{item.takenOn ? ` · ${day(item.takenOn)}` : ""}</p>
            {detail(item) && <p className="mt-1 text-sm">{detail(item)}</p>}
            {item.note && <p className="mt-1 whitespace-pre-wrap text-sm text-[#615f73]">{item.note}</p>}</div>
          <div className="flex flex-wrap items-center gap-2">
            {item.viewable && <button type="button" className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} onClick={() => setViewing(item)}><Eye className="size-4" aria-hidden="true"/>Ver en 3D</button>}
            <a className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} href={`/api/cadcam/${item.id}`} download={item.name}><Download className="size-4" aria-hidden="true"/>Descargar</a>
            <button type="button" aria-label={`Editar ${item.name}`} className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} onClick={() => { setEditing(editing === item.id ? null : item.id); setDraft(fromItem(item)); setConfirmId(null); }}><Pencil className="size-4" aria-hidden="true"/></button>
            {confirmId === item.id
              ? <><button type="button" className={`${button} bg-[#a43542] text-white`} onClick={() => void remove(item)}>Sí, eliminar</button><button type="button" className={`${button} border border-[#c9c4da] bg-white`} onClick={() => setConfirmId(null)}>No</button></>
              : <button type="button" aria-label={`Eliminar ${item.name}`} className={`${button} text-[#a43542] hover:bg-[#fbeaec]`} onClick={() => { setConfirmId(item.id); setEditing(null); }}><Trash2 className="size-4" aria-hidden="true"/></button>}
          </div>
        </div>
        {editing === item.id && <div className="mt-3 space-y-3 border-t border-[#ebeaf1] pt-3">
          <FieldsForm kind={item.kind} fields={draft} nameLabel="Nombre" onChange={patch => setDraft(previous => ({ ...previous, ...patch }))}/>
          <div className="flex gap-2"><button type="button" className={`${button} bg-[#473a6d] text-white`} onClick={() => void save(item)}>Guardar cambios</button><button type="button" className={`${button} border border-[#c9c4da] bg-white text-[#473a6d]`} onClick={() => setEditing(null)}>Cancelar</button></div>
        </div>}
      </li>)}</ul>}
  </section>;
}

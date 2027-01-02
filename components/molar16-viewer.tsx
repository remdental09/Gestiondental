"use client";

import { useEffect, useRef, useState } from "react";
import { Molar16Thumbnail } from "./molar16-thumbnail";
import { Expand, Minus, Plus, RotateCcw } from "lucide-react";
import { markFaces, molarPath, readMesh, type Model16, type Molar16State } from "@/lib/molar16";

const examples = [
  ["Molar sano", "Anatomía de referencia"],
  ["Caries oclusal", "Fosa central y fisuras"],
  ["Caries mesial profunda", "Cara proximal"],
  ["Resina MOD", "Mesial, oclusal y distal"],
  ["Amalgama oclusal", "Restauración metálica"],
  ["Compromiso pulpar", "Cámara y conductos"],
];
const views = ["Completa", "Oclusal", "Vestibular", "Mesial", "Palatina", "Distal"];
const viewFor = { O:1, V:2, M:3, P:4, D:5 };
const button = "inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-white/15 px-2 text-xs font-medium text-slate-100 hover:bg-white/10 aria-pressed:border-teal-200/50 aria-pressed:bg-teal-300/15 aria-pressed:text-teal-100 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-teal-200";
const initial = { spin:false, zoom:1, selectedView:-1, highlight:false, compare:false };
type Engine = ReturnType<typeof import("@/lib/molar16-engine.js").createMolarEngine>;

async function mesh(id: number, signal: AbortSignal) {
  const result = await fetch(molarPath + "mesh" + id + ".bin", {signal, credentials:"same-origin"});
  if (!result.ok) throw new Error("Malla no disponible");
  return readMesh(await result.arrayBuffer());
}

export function Molar16Viewer({ state, summary, through }: {
  state: Molar16State; summary: string[]; through?: string | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const studio = useRef<HTMLElement>(null);
  const engine = useRef<Engine | null>(null);
  const [example, setExample] = useState<Model16 | null>(null);
  const [photo,setPhoto] = useState(false);
  const [attempt,retry] = useState(0);
  const [phase,setPhase] = useState<"loading"|"ready"|"failed">("loading");
  const [controls,setControls] = useState(initial);
  const [alpha,setAlpha] = useState(17);
  const [noStill,setNoStill] = useState(false);
  const model = example ?? state.model;
  const mixed = !example && state.layers.length > 0;
  const selected = mixed ? 7 : model - 1;
  const title = controls.compare ? "Referencia sana" : mixed ? "Hallazgos por cara"
    : !example && model === 1 ? "Anatomía de referencia" : examples[model-1][0];
  // Group identical recorded findings without hiding material or stage.
  const byFinding = new Map<string, string[]>();
  for (const entry of summary) {
    const separator = entry.indexOf(": ");
    const detail = entry.slice(separator+2);
    const group = byFinding.get(detail) ?? [];
    group.push(entry.slice(0,separator));
    byFinding.set(detail,group);
  }
  const caption = Array.from(byFinding, ([detail,faces]) => faces.join(", ") + " · " + detail).join(" · ");
  // The parent keys the viewer to the snapshot. Keep the buffers and camera
  // through ordinary re-renders (saving indicators, panel selections, etc.).
  const snapshot = useRef(state).current;

  useEffect(() => {
    const abort = new AbortController();
    const fail = () => { if (!abort.signal.aborted) { setControls(initial); setPhase("failed"); } };
    async function start() {
      const ids = [...new Set([model, 1, ...(model === 6 ? [7] : [])])];
      const [mod, loaded] = await Promise.all([
        import("@/lib/molar16-engine.js"),
        Promise.all(ids.map(id => mesh(id, abort.signal))),
      ]);
      if (abort.signal.aborted || !canvas.current) return;
      const bytes: Uint8Array[] = [];
      ids.forEach((id,i) => { bytes[id-1] = loaded[i]; });
      if (mixed) bytes[7] = markFaces(bytes[0],snapshot.layers);
      const view = mixed ? viewFor[snapshot.layers[0].face] : -1;
      engine.current = mod.createMolarEngine(canvas.current,bytes,selected,setControls,fail,view);
      setPhase("ready");
    }
    start().catch(fail);
    return () => { abort.abort(); engine.current?.dispose(); engine.current = null; };
  },[attempt,model,mixed,selected,snapshot]);

  const choose = (next: Model16 | null) => {
    setExample(next); setControls(initial); setAlpha(17); setPhase("loading");
    setPhoto(false); setNoStill(false); retry(n => n+1);
  };
  const still = photo || phase === "failed";
  const ready = phase === "ready";
  const showPhoto = (enabled:boolean) => {
    if (controls.compare) engine.current?.toggleCompare();
    engine.current?.pause(); setPhoto(enabled);
  };

  return <section ref={studio} data-testid="molar16-viewer" data-model={model} data-phase={phase}
    aria-label="Visor 360° de la pieza 1.6"
    className="mb-3 min-w-0 rounded-xl bg-[#0c141b] text-slate-100 fullscreen:overflow-y-auto">
    <div className="flex flex-wrap items-center justify-between gap-1 border-b border-white/10 p-2">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={button} aria-pressed={!still} onClick={() => phase === "failed" ? choose(example) : showPhoto(false)}>3D interactivo</button>
        <button type="button" className={button} aria-pressed={photo} disabled={mixed || noStill} title={mixed ? "Combinación disponible en 3D" : "Imagen de Blender"} onClick={() => showPhoto(true)}>Render de estudio</button>
      </div>
      <div className="flex items-center gap-1">
        {document.fullscreenEnabled && <button type="button" className={button} aria-label="Alternar pantalla completa" onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen().catch(()=>{});
          else void studio.current?.requestFullscreen().catch(()=>{});
        }}><Expand size={15}/></button>}
      </div>
    </div>
    <div className="grid min-w-0 md:grid-cols-[minmax(0,1fr)_14rem]">
      <div className="min-w-0 bg-[radial-gradient(ellipse_at_center,#304551_0%,#15232d_54%,#0c141b_88%)]">
        <header className="flow-root px-3 pt-2 sm:px-5" aria-live="polite">
          {example && <button type="button" className={button+" float-right ml-1"} onClick={() => choose(null)}>Volver a ficha</button>}
          <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-teal-200">
            {example ? "Ejemplo " + example + " de 6" : through ? "Ficha · " + through : "Ficha · 1.6"} · Modelo ilustrativo
          </p>
          <h3 className="font-serif text-lg leading-tight text-white sm:text-2xl">{title}</h3>
          {!example && !controls.compare && summary.length > 0 && <p className="text-xs text-slate-300">{caption}</p>}
        </header>
        <div className="relative h-[clamp(200px,27dvh,340px)] md:h-[clamp(278px,40dvh,540px)]">
          <div className={still || !ready ? "invisible absolute inset-0" : "absolute inset-0"}>
            <canvas ref={canvas} tabIndex={still || !ready ? -1 : 0} onKeyDown={e=>{ if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-6]$/.test(e.key)) choose(Number(e.key) as Model16); }}
              aria-label="Pieza 1.6 en 3D. Arrastra o usa las flechas para girar, más y menos para acercar y alejar."
              className="absolute inset-0 size-full touch-none cursor-grab active:cursor-grabbing"/>
          </div>
          {still && (mixed || noStill) && <div className="relative mx-auto h-full max-w-full aspect-[420/576]">
            <Molar16Thumbnail state={example ? {model,layers:[]} : state}><p role="status">Imagen no disponible</p></Molar16Thumbnail>
          </div>}
          {still && !mixed && !noStill && <img src={molarPath+"studio"+model+".jpg"} alt={title+" · Blender"} className="absolute inset-0 size-full object-contain" onError={()=>{setNoStill(true);setPhoto(false)}}/>}
          {!still && !ready && <p role="status" className="grid h-full place-items-center text-sm">Cargando modelo 3D…</p>}
          {!still && ready && <div className="absolute top-1/2 right-2 flex -translate-y-1/2 flex-col items-center gap-1">
            <button type="button" aria-label="Acercar" className={button} onClick={()=>engine.current?.rescale(1.26)}><Plus size={16}/></button>
            <span className="text-xs tabular-nums">{controls.zoom.toFixed(1).replace(".0","").replace(".",",")}×</span>
            <button type="button" aria-label="Alejar" className={button} onClick={()=>engine.current?.rescale(1/1.26)}><Minus size={16}/></button>
            <button type="button" aria-label="Restablecer vista" className={button} onClick={()=>engine.current?.go(-1)}><RotateCcw size={16}/></button>
          </div>}
        </div>
        {phase === "failed" ? <div className="p-3 text-center text-sm" role="status">No se pudo cargar el 3D. <button type="button" className={button} onClick={()=>choose(example)}>Reintentar</button></div>
        : photo ? <p className="py-3 text-center text-xs text-slate-300">Blender · Cycles</p>
        : <fieldset disabled={!ready} className="min-w-0 px-2 pb-2">
          <p className="mb-2 text-center text-[11px] text-slate-300">Arrastra para girar · <span className="md:hidden">Pellizca para acercar</span><span className="hidden md:inline">Usa la rueda o dos dedos para acercar</span></p>
          <div className="mb-2 flex flex-wrap items-center justify-center gap-1">
            <button type="button" className={button} aria-pressed={controls.spin} onClick={()=>engine.current?.auto()}>{controls.spin ? "Pausar" : "Girar 360°"}</button>
            {selected !== 0 && <button type="button" className={button} aria-pressed={controls.compare} onClick={()=>engine.current?.toggleCompare()}>{controls.compare ? "Volver" : "Ver sano"}</button>}
            {selected !== 0 && model !== 6 && <button type="button" disabled={controls.compare} className={button} aria-pressed={controls.highlight} onClick={()=>engine.current?.toggleHighlight()}>Resaltar</button>}
            {model === 6 && <label className="flex items-center gap-1 text-xs">Opacidad <input type="range" data-molar16-opacity="" min="0" max="100" value={alpha} disabled={controls.compare} className="w-20 accent-teal-300" onChange={e=>{setAlpha(+e.target.value);engine.current?.setOpacity(+e.target.value/100)}}/></label>}
          </div>
          <div className="grid grid-cols-3 gap-1 lg:grid-cols-6" role="group" aria-label="Ángulo de la pieza">
            {views.map((name,i)=><button type="button" key={name} className={button} aria-pressed={controls.selectedView===i} onClick={()=>engine.current?.go(i)}>{name}</button>)}
          </div>
        </fieldset>}
      </div>
      <div className="min-w-0 border-t border-white/10 p-2 md:border-l md:border-t-0">
        <p className="mb-2 text-center text-[11px] text-slate-300">Ejemplos · No modifican la ficha</p>
        <div data-testid="molar16-menu" className="grid grid-cols-3 gap-1 md:grid-cols-1 md:gap-2" role="group" aria-label="Seis ejemplos de la pieza 1.6">
          {examples.map(([name,detail],i) => <button type="button" key={name} aria-pressed={example===i+1}
            className="flex min-w-0 flex-col items-center gap-1 rounded-lg border border-white/10 bg-white/5 p-1 text-center hover:bg-white/10 aria-pressed:border-teal-200/70 aria-pressed:bg-teal-300/10 md:flex-row md:gap-2 md:p-2 md:text-left"
            onClick={()=>choose((i+1) as Model16)}>
            <img src={molarPath+"card"+(i+1)+".jpg"} alt="" className="size-7 shrink-0 rounded-md object-cover md:size-12"/>
            <span className="text-[11px] font-medium leading-tight text-white md:text-xs">{name}<span className="mt-1 hidden text-[10px] font-normal text-slate-300 md:block">{detail}</span></span>
          </button>)}
        </div>
      </div>
    </div>
  </section>;
}

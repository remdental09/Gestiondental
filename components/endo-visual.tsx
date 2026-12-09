"use client";
/**
 * Endograma visual: mapa de la boca por estado, dibujo de la pieza con sus conductos y línea de avance.
 * Solo lee la ficha endodóntica; los formularios siguen siendo la única forma de editarla.
 */
import { Check, AlertTriangle } from "lucide-react";
import { caseStatus, type EndoCase, type EndoStatus } from "@/lib/endodontics";
import {
  CANAL_COLOR, CANAL_STATE_LABEL, STATUS_COLOR, archStatus, canalState, coronalState, lesionSize, progressSteps, rootForCanal, toothShape, typicalCanals,
  type CanalState, type ToothShape,
} from "@/lib/endo-visual";

const fdi = (tooth: number) => `${Math.floor(tooth / 10)}.${tooth % 10}`;
const fdate = (iso: string) => iso ? iso.split("-").reverse().join("-") : "";
const mm = (n: number) => String(n).replace(".", ",");

const UPPER_PERM = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER_PERM = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
const UPPER_PRIM = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65];
const LOWER_PRIM = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75];

/* ───────── Geometría de la pieza (orientación de pieza inferior: corona arriba) ───────── */
const CROWN: Record<ToothShape["kind"], string> = {
  incisivo: "M30 80 C24 55 22 25 30 12 Q50 6 70 12 C78 25 76 55 70 80 Z",
  canino: "M28 80 C20 55 22 30 34 18 L50 4 L66 18 C78 30 80 55 72 80 Z",
  premolar: "M24 80 C14 55 14 28 24 14 Q37 4 50 12 Q63 4 76 14 C86 28 86 55 76 80 Z",
  molar: "M12 80 C4 55 4 26 12 14 Q22 4 32 12 Q42 4 50 12 Q58 4 68 12 Q78 4 88 14 C96 26 96 55 88 80 Z",
};
const ROOT_SCALE = 1.6, CERVIX = 76;
const rootPath = (x: number, length: number, w: number) => {
  const L = length * ROOT_SCALE;
  return `M${x - w / 2} ${CERVIX} C${x - w / 2} ${CERVIX + L * 0.55} ${x - w / 6} ${CERVIX + L} ${x} ${CERVIX + L + 3} C${x + w / 6} ${CERVIX + L} ${x + w / 2} ${CERVIX + L * 0.55} ${x + w / 2} ${CERVIX} Z`;
};
const rootWidth = (shape: ToothShape) => shape.roots.length === 1 ? (shape.kind === "incisivo" ? 30 : 36) : shape.roots.length === 2 && shape.kind !== "molar" ? 24 : 32;
const chamber = (shape: ToothShape) => shape.kind === "molar" ? { x: 24, w: 52 } : shape.kind === "premolar" ? { x: 34, w: 32 } : { x: 40, w: 20 };

type DrawnCanal = { key: string; name: string; state: CanalState; x1: number; y1: number; x2: number; y2: number; wl: number; file: string; typical: boolean };

function layoutCanals(c: EndoCase, shape: ToothShape): DrawnCanal[] {
  const real = c.canals.map((k, i) => ({ key: k.id, name: k.name || `C${i + 1}`, state: canalState(c, k), wl: k.workingLength, file: k.masterFile, apexGap: k.apexDistance, typical: false }));
  const list = real.length ? real : typicalCanals(c.tooth).map(n => ({ key: n, name: n, state: "pendiente" as CanalState, wl: 0, file: "", apexGap: 0, typical: true }));
  const byRoot = new Map<number, typeof list>();
  list.forEach((k, i) => { const r = rootForCanal(shape, k.name, i); byRoot.set(r, [...(byRoot.get(r) ?? []), k]); });
  const out: DrawnCanal[] = [];
  for (const [r, items] of byRoot) {
    const root = shape.roots[r];
    const L = root.length * ROOT_SCALE;
    items.forEach((k, j) => {
      const spread = items.length > 1 ? (j - (items.length - 1) / 2) : 0;
      const gap = Math.min(k.apexGap, 3) * 3;
      out.push({ key: k.key, name: k.name, state: k.state, wl: k.wl, file: k.file, typical: k.typical,
        x1: root.x + spread * 9, y1: CERVIX - 6, x2: root.x + spread * 4, y2: CERVIX + L - 3 - gap });
    });
  }
  return out;
}

/** Dibujo de la pieza: corona, raíces, conductos por estado, sellado coronario y lesión periapical. */
export function EndoToothDrawing({ c, size = "md", onPick }: { c: EndoCase; size?: "md" | "lg"; onPick?: () => void }) {
  const shape = toothShape(c.tooth);
  const W = 160, OX = 30, H = Math.round(CERVIX + Math.max(...shape.roots.map(r => r.length)) * ROOT_SCALE + 26);
    const canals = layoutCanals(c, shape);
  const lesion = lesionSize(c);
  const coronal = coronalState(c);
  const ch = chamber(shape);
  const obturated = canals.some(k => k.state === "obturado");
  const label = `Pieza ${fdi(c.tooth)}: ${c.canals.length ? canals.map(k => `${k.name} ${CANAL_STATE_LABEL[k.state].toLowerCase()}${k.wl ? `, LT ${mm(k.wl)} mm` : ""}`).join("; ") : "conductos sin registrar"}${lesion ? "; lesión periapical" : ""}.`;
  const svg = <svg viewBox={`0 0 ${W} ${H}`} className={size === "lg" ? "h-72 w-auto" : "h-64 w-auto"} role="img" aria-label={label}>
    <g transform={shape.upper ? `translate(${OX} ${H}) scale(1 -1)` : `translate(${OX} 0)`}>
      {lesion > 0 && shape.roots.map(r => <ellipse key={`l${r.key}`} cx={r.x} cy={CERVIX + r.length * ROOT_SCALE + 4} rx={6 + lesion * 6} ry={5 + lesion * 5} fill="#fb7185" fillOpacity={0.28} stroke="#e11d48" strokeDasharray="3 3" strokeWidth={1.2} />)}
      {shape.roots.map(r => <path key={r.key} d={rootPath(r.x, r.length, rootWidth(shape))} fill="#fbf5ea" stroke="#a8977f" strokeWidth={1.5} />)}
      <path d={CROWN[shape.kind]} fill="#fffdf8" stroke="#a8977f" strokeWidth={1.5} />
      <rect x={ch.x} y={46} width={ch.w} height={30} rx={8} fill={obturated ? "#fed7aa" : "#fecdd3"} stroke={obturated ? "#ea580c" : "#f43f5e"} strokeOpacity={0.5} />
      {canals.map(k => <line key={k.key} x1={k.x1} y1={k.y1} x2={k.x2} y2={k.y2} stroke={CANAL_COLOR[k.state]} strokeWidth={k.state === "obturado" ? 6 : 4.5} strokeLinecap="round" strokeDasharray={k.typical ? "2 5" : k.state === "medicado" ? "6 4" : undefined} />)}
      {coronal === "abierta" && <rect x={ch.x + 4} y={10} width={ch.w - 8} height={38} rx={6} fill="#475569" fillOpacity={0.55} />}
      {coronal === "provisorio" && <path d={`M${ch.x - 2} 12 Q50 2 ${ch.x + ch.w + 2} 12 L${ch.x + ch.w} 44 L${ch.x} 44 Z`} fill="#fcd34d" stroke="#b45309" strokeWidth={1} />}
      {coronal === "definitivo" && <path d={`M${ch.x - 2} 12 Q50 2 ${ch.x + ch.w + 2} 12 L${ch.x + ch.w} 44 L${ch.x} 44 Z`} fill="#93c5fd" stroke="#1d4ed8" strokeWidth={1} />}
    </g>
  </svg>;
  return onPick
    ? <button type="button" onClick={onPick} aria-label={`Ver conductos de la pieza ${fdi(c.tooth)}`} className="flex shrink-0 justify-center rounded-xl border border-[#efe9e3] bg-[#fcfaf8] p-2 hover:border-[#0f766e]">{svg}</button>
    : <div className="flex shrink-0 justify-center rounded-xl border border-[#efe9e3] bg-[#fcfaf8] p-2">{svg}</div>;
}

/** Lista de conductos al lado del dibujo: color de avance, LT y lima. */
export function EndoCanalList({ c }: { c: EndoCase }) {
  if (!c.canals.length) return <p className="text-xs text-[#6e6b7b]">Conductos sin registrar: el dibujo muestra los típicos de esta pieza en punteado.</p>;
  return <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Conductos">
    {c.canals.map((k, i) => { const st = canalState(c, k); return <li key={k.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-[#efe9e3] bg-white px-2 py-1.5">
      <span className="inline-block h-2 w-5 shrink-0 rounded-full" style={{ background: CANAL_COLOR[st] }} />
      <strong className="text-sm text-[#38304a]">{k.name || `C${i + 1}`}</strong>
      <span className="min-w-0 text-[#5b5769]">{[k.workingLength ? `LT ${mm(k.workingLength)} mm` : "sin LT", k.masterFile && `lima ${k.masterFile}`].filter(Boolean).join(" · ")}</span>
      <span className="ml-auto shrink-0 text-[#6e6b7b]">{CANAL_STATE_LABEL[st]}</span>
    </li>; })}
  </ul>;
}

/** Leyenda única: colores de conductos, sellado y lesión. */
export function EndoLegend({ compact = false }: { compact?: boolean }) {
  const states: CanalState[] = ["pendiente", "medido", "preparado", "medicado", "obturado"];
  return <ul className={`flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#5b5769] ${compact ? "" : "rounded-lg bg-[#fcfaf8] p-2"}`} aria-label="Leyenda del dibujo">
    {states.map(s => <li key={s} className="flex items-center gap-1.5"><span className="inline-block h-1.5 w-5 rounded-full" style={{ background: CANAL_COLOR[s] }} />{CANAL_STATE_LABEL[s]}</li>)}
    <li className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-[#b45309] bg-[#fcd34d]" />Provisorio</li>
    <li className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-[#1d4ed8] bg-[#93c5fd]" />Restauración definitiva</li>
    <li className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-full border border-dashed border-[#e11d48] bg-[#fb7185]/30" />Lesión periapical</li>
  </ul>;
}

export const STEP_SECTION: Record<string, "Diagnóstico" | "Conductos" | "Sesiones" | "Obturación" | "Controles"> = {
  dx: "Diagnóstico", acceso: "Sesiones", lt: "Conductos", pqm: "Sesiones", obt: "Obturación", sello: "Obturación", ctrl: "Controles", previa: "Diagnóstico",
};

/** Resumen visual del caso: dibujo + línea de avance tocable. */
export function EndoCaseVisual({ c, today, onOpen }: { c: EndoCase; today: string; onOpen: (section: "Diagnóstico" | "Conductos" | "Sesiones" | "Obturación" | "Controles") => void }) {
  const steps = progressSteps(c, today);
  const done = steps.filter(s => s.done).length;
  return <div className="grid gap-4 rounded-2xl border border-[#e9e0d8] bg-white p-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:p-4" data-testid="endo-visual">
    <div className="flex flex-col items-center gap-2">
      <EndoToothDrawing c={c} onPick={() => onOpen("Conductos")} />
      <span className="text-xs text-[#6e6b7b]">{toothShape(c.tooth).upper ? "Superior: raíces hacia arriba, como en la RX" : "Inferior: raíces hacia abajo, como en la RX"}</span>
    </div>
    <div className="min-w-0 space-y-3">
      <EndoCanalList c={c} />
      <div className="flex items-center gap-3"><div className="h-2 flex-1 rounded-full bg-[#efe9e3]"><div className="h-2 rounded-full bg-[#0f766e] transition-[width] motion-reduce:transition-none" style={{ width: `${Math.round(done / steps.length * 100)}%` }} /></div><span className="text-xs font-semibold text-[#0f766e]">{done}/{steps.length}</span></div>
      <ol className="space-y-1.5" aria-label="Avance del tratamiento">
        {steps.map(s => <li key={s.key}><button type="button" onClick={() => onOpen(STEP_SECTION[s.key])} className={`flex w-full min-w-0 items-start gap-3 rounded-xl border px-3 py-2 text-left ${s.warn ? "border-rose-300 bg-rose-50" : s.done ? "border-teal-200 bg-teal-50/50" : "border-[#efe9e3] bg-white"} hover:border-[#0f766e]`} aria-label={`${s.label}: ${s.warn ? "atrasado" : s.done ? "hecho" : "pendiente"}${s.date ? ` el ${fdate(s.date)}` : ""}`}>
          <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${s.warn ? "bg-rose-600 text-white" : s.done ? "bg-[#0f766e] text-white" : "border-2 border-dashed border-[#cbd5e1]"}`}>{s.warn ? <AlertTriangle className="size-3.5" /> : s.done ? <Check className="size-3.5" /> : null}</span>
          <span className="min-w-0 flex-1"><span className="flex flex-wrap items-baseline justify-between gap-x-2"><strong className={`text-sm ${s.done || s.warn ? "text-[#38304a]" : "text-[#6e6b7b]"}`}>{s.label}</strong>{s.date && <span className="text-xs text-[#6e6b7b]">{fdate(s.date)}</span>}</span>{s.detail && <span className="block break-words text-xs text-[#5b5769]">{s.detail}</span>}</span>
        </button></li>)}
      </ol>
      <EndoLegend />
    </div>
  </div>;
}

/* ───────── Mapa de la boca ───────── */
function MiniTooth({ tooth, status }: { tooth: number; status?: EndoStatus }) {
  const shape = toothShape(tooth);
  const color = status ? STATUS_COLOR[status] : { fill: "#ffffff", stroke: "#d6cec6" };
  const w = rootWidth(shape);
  return <svg viewBox="0 0 100 230" className="h-10 w-full sm:h-14 lg:h-16" aria-hidden="true">
    <g transform={shape.upper ? "translate(0 230) scale(1 -1)" : undefined}>
      {shape.roots.map(r => <path key={r.key} d={rootPath(r.x, r.length * 0.85, w)} fill={color.fill} stroke={color.stroke} strokeWidth={5} />)}
      <path d={CROWN[shape.kind]} fill={color.fill} stroke={color.stroke} strokeWidth={5} />
      {status === "Obturado" || status === "Control atrasado" ? shape.roots.map(r => <line key={`c${r.key}`} x1={r.x} y1={70} x2={r.x} y2={CERVIX + r.length * 0.85 * ROOT_SCALE - 6} stroke="#ea580c" strokeWidth={8} strokeLinecap="round" />) : null}
    </g>
  </svg>;
}

/** Mapa de la boca: cada pieza pintada por el estado de su ficha más reciente; tocarla la abre o la prepara. */
export function EndoArch({ cases, today, selectedTooth, showPrimary, onTogglePrimary, onPick }: {
  cases: EndoCase[]; today: string; selectedTooth: number | null; showPrimary: boolean; onTogglePrimary: () => void;
  onPick: (tooth: number, caseId: string | null) => void;
}) {
  const map = archStatus(cases, today);
  const rows = showPrimary ? [UPPER_PRIM, LOWER_PRIM] : [UPPER_PERM, LOWER_PERM];
  const statuses: EndoStatus[] = ["Diagnóstico", "En curso", "Obturado", "Control atrasado", "Cerrado"];
  return <div className="space-y-2 rounded-2xl border border-[#e9e0d8] bg-[#fcfaf8] p-2 sm:p-3" data-testid="endo-arch">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-[#38304a]">Toca una pieza para abrir su ficha</p>
      <button type="button" onClick={onTogglePrimary} className="rounded-lg border border-[#e9e0d8] bg-white px-3 py-1.5 text-xs font-semibold text-[#594775]">{showPrimary ? "Ver permanentes" : "Ver temporales"}</button></div>
    {rows.map((row, ri) => <div key={ri} className={`grid gap-px ${ri === 0 ? "border-b border-dashed border-[#d6cec6] pb-1" : ""}`} style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
      {row.map((t, i) => { const info = map.get(t); const sel = selectedTooth === t; return <button key={t} type="button" onClick={() => onPick(t, info?.caseId ?? null)}
        aria-label={`Pieza ${fdi(t)}: ${info ? info.status : "sin ficha"}`} aria-pressed={sel} data-testid={`endo-arch-${t}`}
        className={`flex min-w-0 flex-col items-center rounded-md py-1 ${sel ? "bg-teal-100 ring-2 ring-[#0f766e]" : "hover:bg-white"} ${i === row.length / 2 ? "border-l border-dashed border-[#d6cec6]" : ""}`}>
        {ri === 0 && <span className="text-[9px] font-semibold leading-none text-[#6e6b7b] sm:text-[11px]">{fdi(t)}</span>}
        <MiniTooth tooth={t} status={info?.status} />
        {ri === 1 && <span className="text-[9px] font-semibold leading-none text-[#6e6b7b] sm:text-[11px]">{fdi(t)}</span>}
        {info && info.count > 1 && <span className="text-[9px] leading-none text-[#6e6b7b]">×{info.count}</span>}
      </button>; })}
    </div>)}
    <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-[#5b5769]" aria-label="Estados">
      {statuses.map(s => <li key={s} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border" style={{ background: STATUS_COLOR[s].fill, borderColor: STATUS_COLOR[s].stroke }} />{s}</li>)}
    </ul>
  </div>;
}

/** Colores de la etiqueta de estado, iguales al mapa. */
export const statusChipStyle = (c: EndoCase, today: string) => { const col = STATUS_COLOR[caseStatus(c, today)]; return { background: col.fill, color: col.text, borderColor: col.stroke }; };

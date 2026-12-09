/**
 * Lógica pura del endograma visual: qué forma tiene cada pieza, en qué estado va cada conducto
 * y qué pasos del tratamiento ya se hicieron. No cambia los datos guardados: solo los lee.
 */
import { caseStatus, type EndoCanal, type EndoCase, type EndoStatus } from "./endodontics.ts";

export type ToothKind = "incisivo" | "canino" | "premolar" | "molar";
export type RootSpec = { key: string; label: string; x: number; length: number };
export type ToothShape = { kind: ToothKind; upper: boolean; primary: boolean; roots: RootSpec[] };

/** Forma esquemática de la pieza (FDI). Las raíces van en coordenadas 0–100 de ancho. */
export function toothShape(tooth: number): ToothShape {
  const quadrant = Math.floor(tooth / 10), pos = tooth % 10;
  const primary = quadrant >= 5, upper = quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6;
  const kind: ToothKind = primary
    ? (pos <= 2 ? "incisivo" : pos === 3 ? "canino" : "molar")
    : (pos <= 2 ? "incisivo" : pos === 3 ? "canino" : pos <= 5 ? "premolar" : "molar");
  const single = (len: number): RootSpec[] => [{ key: "U", label: "Raíz", x: 50, length: len }];
  let roots: RootSpec[];
  if (kind === "incisivo") roots = single(primary ? 60 : 72);
  else if (kind === "canino") roots = single(primary ? 70 : 88);
  else if (kind === "premolar") roots = upper && pos === 4
    ? [{ key: "V", label: "Vestibular", x: 38, length: 66 }, { key: "P", label: "Palatina", x: 62, length: 66 }]
    : single(70);
  else roots = upper
    ? [{ key: "MV", label: "Mesiovestibular", x: 26, length: primary ? 50 : 62 }, { key: "P", label: "Palatina", x: 50, length: primary ? 56 : 70 }, { key: "DV", label: "Distovestibular", x: 74, length: primary ? 46 : 56 }]
    : [{ key: "M", label: "Mesial", x: 30, length: primary ? 50 : 64 }, { key: "D", label: "Distal", x: 70, length: primary ? 46 : 60 }];
  return { kind, upper, primary, roots };
}

/** Conductos típicos cuando aún no se registran (solo para dibujar en gris). */
export function typicalCanals(tooth: number): string[] {
  const s = toothShape(tooth);
  if (s.kind === "molar") return s.upper ? ["MV", "DV", "P"] : ["MV", "ML", "D"];
  if (s.roots.length === 2) return ["V", "P"];
  return ["Único"];
}

/** A qué raíz pertenece un conducto según su nombre; si no calza, se reparte en orden. */
export function rootForCanal(shape: ToothShape, name: string, index: number): number {
  const n = name.trim().toUpperCase();
  const find = (keys: string[]) => shape.roots.findIndex(r => keys.includes(r.key));
  if (shape.roots.length > 1) {
    const mesial = /^(M|MV|MV2|MB|ML|MESIAL)/.test(n), distal = /^(D|DV|DB|DL)/.test(n);
    if (shape.kind === "molar" && shape.upper) {
      if (/^(MV|MB|MESIO)/.test(n)) return find(["MV"]);
      if (/^(DV|DB|DISTO)/.test(n)) return find(["DV"]);
      if (/^(P|L|PALAT)/.test(n)) return find(["P"]);
    } else if (shape.kind === "molar") {
      if (mesial) return find(["M"]);
      if (distal) return find(["D"]);
    } else {
      if (/^(V|B)/.test(n)) return find(["V"]);
      if (/^(P|L)/.test(n)) return find(["P"]);
    }
  }
  return index % shape.roots.length;
}

export type CanalState = "pendiente" | "medido" | "preparado" | "medicado" | "obturado";
export const CANAL_STATE_LABEL: Record<CanalState, string> = {
  pendiente: "Sin trabajar", medido: "LT medida", preparado: "Preparado", medicado: "Con medicación", obturado: "Obturado",
};

const did = (c: EndoCase, step: string) => c.sessions.some(s => s.steps.includes(step));
const lastSession = (c: EndoCase) => c.sessions[c.sessions.length - 1];

/** Estado de avance de un conducto, leído de la ficha. */
export function canalState(c: EndoCase, k: Pick<EndoCanal, "workingLength">): CanalState {
  if (c.prior || c.obturation.date) return "obturado";
  const last = lastSession(c);
  if (last && last.medication && last.medication !== "Ninguna") return "medicado";
  if (did(c, "Preparación químico-mecánica")) return "preparado";
  if (k.workingLength > 0 || did(c, "Conductometría")) return "medido";
  return "pendiente";
}

/** Lesión periapical a dibujar: el último control manda sobre el diagnóstico inicial. 0 = sin lesión. */
export function lesionSize(c: EndoCase): 0 | 1 | 2 | 3 {
  const fromDx: 0 | 2 | 3 = /Absceso/.test(c.periapical) ? 3 : /Periodontitis apical/.test(c.periapical) ? 2 : 0;
  const last = [...c.followUps].reverse().find(f => f.pai || f.outcome === "Sanado" || f.outcome === "No sanado");
  if (!last) return fromDx;
  if (last.pai) return last.pai <= 2 ? 0 : last.pai >= 5 ? 3 : last.pai >= 4 ? 2 : 1;
  // Sin PAI, solo un resultado explícito cambia lo dibujado; «Incierto» o «En cicatrización» no inventan ni borran lesión.
  return last.outcome === "Sanado" ? 0 : (fromDx || 2);
}

export type CoronalState = "abierta" | "provisorio" | "definitivo" | "";
/** Lo que hay sobre la cámara: acceso abierto, provisorio o restauración definitiva. */
export function coronalState(c: EndoCase): CoronalState {
  const seal = c.obturation.coronalSeal || lastSession(c)?.temporary || "";
  if (/provisori/i.test(seal)) return "provisorio";
  if (/definitiva|Resina|Corona/.test(seal)) return "definitivo";
  if (seal) return "provisorio";
  if (c.sessions.length && did(c, "Acceso cameral")) return "abierta";
  return "";
}

export type ProgressStep = { key: string; label: string; done: boolean; date: string; detail: string; warn?: boolean };
const firstDate = (c: EndoCase, step: string) => c.sessions.find(s => s.steps.includes(step))?.date ?? "";

/** Línea de avance del tratamiento, de diagnóstico a controles. */
export function progressSteps(c: EndoCase, today: string): ProgressStep[] {
  if (c.prior) return [
    { key: "previa", label: "Endodoncia previa", done: true, date: "", detail: c.priorYear ? `Año ${c.priorYear}` : "Tratada antes de la consulta" },
    controlsStep(c, today),
  ];
  const allMeasured = c.canals.length > 0 && c.canals.every(k => k.workingLength > 0);
  const lastMed = [...c.sessions].reverse().find(s => s.medication && s.medication !== "Ninguna");
  return [
    { key: "dx", label: "Diagnóstico", done: Boolean(c.pulpal && c.periapical), date: c.openedOn, detail: [c.pulpal, c.periapical].filter(Boolean).join(" · ") || "Falta diagnóstico pulpar y periapical" },
    { key: "acceso", label: "Acceso", done: did(c, "Acceso cameral"), date: firstDate(c, "Acceso cameral"), detail: c.canals.length ? `${c.canals.length} ${c.canals.length === 1 ? "conducto" : "conductos"}` : "" },
    { key: "lt", label: "Conductometría", done: did(c, "Conductometría") || allMeasured, date: firstDate(c, "Conductometría"), detail: c.canals.filter(k => k.workingLength > 0).map(k => `${k.name || "C"} ${String(k.workingLength).replace(".", ",")}`).join(" · ") },
    { key: "pqm", label: "Preparación", done: did(c, "Preparación químico-mecánica"), date: firstDate(c, "Preparación químico-mecánica"), detail: lastMed ? `Medicación: ${lastMed.medication}` : "" },
    { key: "obt", label: "Obturación", done: Boolean(c.obturation.date), date: c.obturation.date, detail: [c.obturation.technique, c.obturation.sealer].filter(Boolean).join(" · ") },
    { key: "sello", label: "Sellado coronario", done: Boolean(c.obturation.coronalSeal) || did(c, "Sellado coronario"), date: c.obturation.coronalSeal ? c.obturation.date : firstDate(c, "Sellado coronario"), detail: c.obturation.coronalSeal },
    controlsStep(c, today),
  ];
}

function controlsStep(c: EndoCase, today: string): ProgressStep {
  const last = c.followUps[c.followUps.length - 1];
  const late = caseStatus(c, today) === "Control atrasado";
  const next = c.nextControlDate ? `próximo ${c.nextControlDate.split("-").reverse().join("-")}` : "";
  return {
    key: "ctrl", label: "Controles", done: c.followUps.length > 0, date: last?.date ?? "", warn: late,
    detail: [c.followUps.length ? `${c.followUps.length} ${c.followUps.length === 1 ? "control" : "controles"}${last?.outcome ? ` · ${last.outcome}` : ""}${last?.pai ? ` · PAI ${last.pai}` : ""}` : "", late ? `atrasado (${next.replace("próximo ", "")})` : next].filter(Boolean).join(" · "),
  };
}

/** Estado que pinta cada pieza en el mapa de la boca: el caso más reciente manda. */
export function archStatus(cases: EndoCase[], today: string): Map<number, { status: EndoStatus; caseId: string; count: number }> {
  const out = new Map<number, { status: EndoStatus; caseId: string; count: number }>();
  for (const c of [...cases].sort((a, b) => a.openedOn.localeCompare(b.openedOn))) {
    const prev = out.get(c.tooth);
    out.set(c.tooth, { status: caseStatus(c, today), caseId: c.id, count: (prev?.count ?? 0) + 1 });
  }
  return out;
}

/** Colores únicos del endograma (mapa, chips, leyenda). */
export const STATUS_COLOR: Record<EndoStatus, { fill: string; stroke: string; text: string }> = {
  "Diagnóstico": { fill: "#e2e8f0", stroke: "#64748b", text: "#334155" },
  "En curso": { fill: "#fde68a", stroke: "#b45309", text: "#78350f" },
  "Obturado": { fill: "#99f6e4", stroke: "#0f766e", text: "#134e4a" },
  "Control atrasado": { fill: "#fecdd3", stroke: "#be123c", text: "#881337" },
  "Cerrado": { fill: "#f1f5f9", stroke: "#94a3b8", text: "#64748b" },
};
export const CANAL_COLOR: Record<CanalState, string> = {
  pendiente: "#cbd5e1", medido: "#0ea5e9", preparado: "#0f766e", medicado: "#9333ea", obturado: "#ea580c",
};

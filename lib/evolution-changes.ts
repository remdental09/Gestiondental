import { describeFinding, facesLabel, planChartWrites, structureTranscript, surfacesNotApplied, type ChartAction, type ChartSnapshot, type OdontogramChange, type OdontogramSurface } from "./dictation/proposal.ts";
import { formatFdiTooth } from "./tooth-numbering.ts";
import { hasNoSurfaces, isLesionStatus, isNotInMouth, lesionBlocker } from "./tooth-status.ts";

/** Una tarjeta de la ventana «Se va a modificar el odontograma»: todo lo que cambia en una pieza. */
export type ChangeCard = {
  tooth: number;
  title: string;
  /** Cada línea: lo que había → lo que quedará. */
  lines: Array<{ label: string; before: string; after: string }>;
  ids: string[];
  /** Hay un aviso o una duda: arranca sin marcar. */
  review: boolean;
  note?: string;
};

const SURFACE_ORDER: OdontogramSurface[] = ["V", "P", "M", "D", "O"];

function surfaceBefore(chart: ChartSnapshot, tooth: number, surface: OdontogramSurface): string {
  const found = (chart.surfaces?.[tooth] ?? chart.surfaces?.[String(tooth) as unknown as number])?.[surface];
  if (!found || found.condition === "sound" || found.condition === "not_examined") return "Sin registro";
  return describeFinding(tooth, found as never, [surface]).replace(/\s*\(CIE.*$/i, "");
}

/** Lo que una evolución escrita o dictada cambiaría en el odontograma, sin tocar nada. Solo reglas: no sale texto de la ficha. */
export function proposeChangesFromEvolution(body: string, today: string, chart: ChartSnapshot, skipTeeth: number[] = []): { items: OdontogramChange[]; cards: ChangeCard[]; notices: string[] } {
  const proposal = structureTranscript(body, { today });
  const skip = new Set(skipTeeth);
  const items = proposal.odontogram.filter((item) => {
    if (item.conflict || item.coherence === "incoherente" || skip.has(item.tooth)) return false;
    if (item.kind === "status") return item.status !== undefined && (chart.teeth?.[item.tooth] ?? "Sin hallazgos") !== item.status
      && !(chart.extras?.[item.tooth] ?? []).includes(item.status);
    if (item.kind === "crown") return (chart.teeth?.[item.tooth] ?? "") !== (item.foundation === "implant" ? "Implante" : "Corona") || !chart.crowns?.[item.tooth];
    if (item.kind === "surface" && item.surface && item.finding) {
      const current = (chart.surfaces?.[item.tooth] ?? chart.surfaces?.[String(item.tooth) as unknown as number])?.[item.surface];
      return !current || current.condition !== item.finding.condition || (Boolean(item.finding.restorationMaterial) && current.restorationMaterial !== item.finding.restorationMaterial);
    }
    return false;
  });
  const checked = fitToMouth(items, chart);
  return { ...checked, cards: cardsFromChanges(checked.items, chart) };
}

/**
 * Contrasta lo propuesto con las piezas que no están en boca (ausentes, sin erupcionar o exfoliadas): lo que no se puede
 * registrar se quita y se dice; un cambio de su estado queda sin marcar, para que el profesional lo confirme.
 */
function fitToMouth(items: OdontogramChange[], chart: ChartSnapshot): { items: OdontogramChange[]; notices: string[] } {
  const notices = new Set<string>();
  const kept: OdontogramChange[] = [];
  for (const item of items) {
    const current = chart.teeth?.[item.tooth];
    if (!isNotInMouth(current)) { kept.push(item); continue; }
    const label = `${formatFdiTooth(item.tooth)} figura «${current}»`;
    if (item.kind === "surface") {
      // Si la misma evolución cambia la pieza a un estado con caras (p. ej. indicación de exodoncia), se ofrecen sin marcar.
      const next = items.find((other) => other.tooth === item.tooth && other.kind === "status")?.status;
      if (hasNoSurfaces(next ?? current)) { notices.add(`La pieza ${label}: no se le registran caras en el odontograma.`); continue; }
    }
    if (item.kind === "status" && item.status && isLesionStatus(item.status) && lesionBlocker(current)) {
      notices.add(`La pieza ${label}: no se le registra «${item.status}» en el odontograma.`);
      continue;
    }
    const counts = item.status === "Ausente" && current !== "Ausente" ? " «Ausente» cuenta como pieza perdida en el índice de caries." : "";
    kept.push({ ...item, advisory: item.advisory ?? `La pieza ${label}: confirma antes de cambiarla.${counts}` });
  }
  return { items: kept, notices: [...notices] };
}

/**
 * Escribe en el odontograma lo aceptado de una evolución ya guardada. El servidor solo devuelve un odontograma cuando la
 * nota registra un implante o una corona; en los demás casos se parte del que muestra la ficha. Cada cambio se intenta
 * por separado: uno rechazado no deja sin guardar los de las otras piezas, y se informa.
 */
export async function applyAcceptedChanges<Chart extends ChartSnapshot>(input: {
  patientId: number; noteId: number; chart: Chart; accepted: OdontogramChange[];
  save: (action: ChartAction) => Promise<{ odontogram?: Chart | null }>;
}): Promise<{ chart: Chart; pending: string[] }> {
  let chart = input.chart;
  const pending = surfacesNotApplied(input.chart, input.accepted).map((entry) => entry.message);
  for (const [index, action] of planChartWrites(input.patientId, input.chart, input.chart, input.accepted).entries()) {
    try {
      const result = await input.save({ ...action, sourceEvolutionId: input.noteId, sourceActionId: `${input.noteId}:${action.sourceActionId || `chart-${index}`}`.slice(0, 180) });
      if (result.odontogram) chart = result.odontogram;
    } catch (cause) {
      pending.push(`FDI ${formatFdiTooth(action.tooth)}: ${cause instanceof Error ? cause.message : "no se pudo guardar"}`);
    }
  }
  return { chart, pending };
}

/** Agrupa cambios propuestos por pieza en tarjetas de antes → después. */
export function cardsFromChanges(items: OdontogramChange[], chart: ChartSnapshot): ChangeCard[] {
  const byTooth = new Map<number, OdontogramChange[]>();
  for (const item of items) byTooth.set(item.tooth, [...(byTooth.get(item.tooth) ?? []), item]);
  const cards: ChangeCard[] = [...byTooth].sort((a, b) => a[0] - b[0]).map(([tooth, list]) => {
    const lines: ChangeCard["lines"] = [];
    const surfaces = list.filter((item) => item.kind === "surface" && item.surface && item.finding);
    for (const item of [...surfaces].sort((a, b) => SURFACE_ORDER.indexOf(a.surface!) - SURFACE_ORDER.indexOf(b.surface!))) {
      lines.push({
        label: `Cara ${facesLabel(tooth, [item.surface!])}`,
        before: surfaceBefore(chart, tooth, item.surface!),
        after: describeFinding(tooth, item.finding!, [item.surface!]).replace(/\s*\(CIE.*$/i, ""),
      });
    }
    for (const item of list.filter((entry) => entry.kind !== "surface")) {
      const after = item.kind === "crown" ? (item.foundation === "implant" ? "Implante con corona" : `Corona${item.material ? ` de ${item.material.toLowerCase()}` : ""}`) : item.status ?? "";
      lines.push({ label: "Estado de la pieza", before: chart.teeth?.[tooth] ?? "Sin hallazgos", after });
    }
    const advisory = list.find((item) => item.advisory || item.coherence === "reemplaza" || item.conflict);
    return {
      tooth, title: `Pieza ${formatFdiTooth(tooth)}`, lines, ids: list.map((item) => item.id), review: Boolean(advisory),
      ...(advisory ? { note: advisory.advisory ?? (advisory.conflict ? "La IA y las reglas no coinciden: revísalo." : "Reemplaza lo ya registrado: revísalo.") } : {}),
    };
  });
  return cards;
}

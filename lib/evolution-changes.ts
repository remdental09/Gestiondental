import { applyEvolutionPolicy, describeFinding, facesLabel, planChartWrites, structureTranscript, surfacesNotApplied, toothMentions, type ChartAction, type ChartSnapshot, type OdontogramChange, type OdontogramSurface } from "./dictation/proposal.ts";
import { doneTodayText, ENDO_ACT, FACE_WORD, fillingDone, noteSentences, PROVISIONAL, sealantDone } from "./dictation/done-today.ts";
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
  /** Hay una corona sin material dictado: la hoja lo pregunta antes de guardar. */
  askMaterial?: boolean;
};

const SURFACE_ORDER: OdontogramSurface[] = ["V", "P", "M", "D", "O"];

function surfaceBefore(chart: ChartSnapshot, tooth: number, surface: OdontogramSurface): string {
  const found = (chart.surfaces?.[tooth] ?? chart.surfaces?.[String(tooth) as unknown as number])?.[surface];
  if (!found || found.condition === "sound" || found.condition === "not_examined") return "Sin registro";
  return describeFinding(tooth, found as never, [surface]).replace(/\s*\(CIE.*$/i, "");
}

/** Lo que una evolución escrita o dictada cambiaría en el odontograma, sin tocar nada. Solo reglas: no sale texto de la ficha. */
export function proposeChangesFromEvolution(body: string, today: string, chart: ChartSnapshot, skipTeeth: number[] = []): { items: OdontogramChange[]; cards: ChangeCard[]; notices: string[] } {
  // Los mismos filtros que el dictado: plan, pieza incluida, corona retirada, corona sobre implante y sentido clínico
  // (lo que reemplaza algo registrado sin un hecho que lo explique queda sin marcar).
  const proposal = applyEvolutionPolicy(structureTranscript(body, { today }), chartRows(chart), body);
  const filtered = (proposal.policyNotes ?? []).filter((note) => /no se propone|no se marca|no se copia|queda fuera del odontograma|no se cambia/.test(note));
  const skip = new Set(skipTeeth);
  const items = proposal.odontogram.filter((item) => {
    // La corona escrita a mano que cubre caras sí se ofrece: la proyección automática la pone, pero no saca las caras del dibujo.
    // …y la corona sin material también: es la ocasión de preguntarlo.
    if (item.conflict || (skip.has(item.tooth) && !item.coversFaces && !item.underCrown && !(item.kind === "crown" && !item.material))) return false;
    const status = chart.teeth?.[item.tooth] ?? "Sin hallazgos";
    if (item.kind === "status") return item.status !== undefined && status !== item.status
      // «Implante» dicho junto a su corona sobre una pieza que ya es implante con pilar no le quita el pilar.
      && !(item.status === "Implante" && status === "Implante con pilar")
      && !(chart.extras?.[item.tooth] ?? []).includes(item.status);
    if (item.kind === "crown") {
      const crown = chart.crowns?.[item.tooth];
      if (item.foundation !== "implant") return status !== "Corona" || !crown;
      // Ya hay corona sobre ese implante: solo se ofrece (sin marcar) si se dictó otro material.
      return !(isImplantStatus(status) && crown) || Boolean(item.material && item.material !== crown.material);
    }
    if (item.kind === "surface" && item.surface && item.finding) {
      const current = (chart.surfaces?.[item.tooth] ?? chart.surfaces?.[String(item.tooth) as unknown as number])?.[item.surface];
      return !current || current.condition !== item.finding.condition || (Boolean(item.finding.restorationMaterial) && current.restorationMaterial !== item.finding.restorationMaterial);
    }
    return false;
  });
  const checked = fitToMouth(items, chart);
  return { items: checked.items, notices: [...new Set([...filtered, ...checked.notices, ...missingFaceNotices(body, today, checked.items)])], cards: cardsFromChanges(checked.items, chart) };
}

/** Lo que se hizo en una pieza pero no se puede marcar porque falta la cara: se pregunta en vez de callar. */
function missingFaceNotices(body: string, today: string, items: OdontogramChange[]): string[] {
  const all = noteSentences(body);
  const withFace = new Set(items.filter((item) => item.kind === "surface").map((item) => item.tooth));
  // «… en la 4.6 y otra restauración en la 3.6»: cada una dice (o no) su cara.
  const teethIn = (text: string) => toothMentions(text).flatMap((found) => (found.ok ? [found.tooth] : []));
  const asked = noteSentences(doneTodayText(body)).flatMap((line) => line.split(/\s+y\s+(?=otr[ao]s?\s)/iu).map((part, index) => (index ? `Se realiza ${part}` : part))).filter((sentence) => {
    const filling = fillingDone(sentence);
    if (!filling && !sealantDone(sentence)) return false;
    const own = teethIn(sentence);
    // Sin pieza en la frase, es la de la frase anterior que la nombra.
    const teeth = own.length ? own : teethIn(all.slice(0, Math.max(0, all.indexOf(sentence))).reverse().find((other) => teethIn(other).length) ?? "");
    // La obturación provisoria que sella una endodoncia entre sesiones no lleva cara.
    if (filling && PROVISIONAL.test(sentence) && all.some((other) => ENDO_ACT.test(other)
      && (!own.length || other === sentence || teethIn(other).some((tooth) => teeth.includes(tooth))))) return false;
    const marked = new Set(structureTranscript(sentence, { today }).odontogram.filter((item) => item.kind === "surface").map((item) => item.tooth));
    // Cara dicha para toda la frase: ya está dicha, aunque las reglas no la conviertan en propuesta.
    if (FACE_WORD.test(sentence) && !marked.size) return false;
    // Si la nota ya marca una cara en esas piezas, no se vuelve a preguntar.
    return !teeth.length || teeth.some((tooth) => !marked.has(tooth) && !withFace.has(tooth));
  });
  return [...new Set(asked)].map((sentence) => `Falta la cara: «${sentence.replace(/\.$/, "")}». No se marca en el odontograma; vuelve y agrégala a la nota, o márcala en la pieza.`);
}

const isImplantStatus = (status: string | undefined) => status === "Implante" || status === "Implante con pilar";

function chartRows(chart: ChartSnapshot) {
  return Object.entries(chart.teeth ?? {}).map(([key, status]) => {
    const tooth = Number(key), foundation = chart.crowns?.[tooth]?.foundation, extras = chart.extras?.[tooth];
    return { tooth, status, ...(foundation ? { foundation } : {}), ...(extras?.length ? { extras } : {}) };
  });
}

/** Estado principal en que quedaría la pieza con estos cambios (las lesiones se suman, no lo cambian). */
function nextPrimary(list: OdontogramChange[]): string | undefined {
  if (list.some((item) => item.kind === "crown" && item.foundation === "implant")) return "Implante";
  const found = list.find((item) => item.kind !== "surface" && (item.kind === "crown" || (item.status && !isLesionStatus(item.status))));
  return found ? (found.kind === "crown" ? "Corona" : found.status) : undefined;
}

/**
 * Quita lo que la pieza no puede tener (caras en implantes o piezas fuera de boca; lesiones donde el servidor las rechaza)
 * y lo dice; cambiar una pieza que no está en boca queda sin marcar, para que el profesional lo confirme.
 */
function fitToMouth(items: OdontogramChange[], chart: ChartSnapshot): { items: OdontogramChange[]; notices: string[] } {
  const notices = new Set<string>();
  const kept: OdontogramChange[] = [];
  for (const item of items) {
    const current = chart.teeth?.[item.tooth];
    const next = nextPrimary(items.filter((other) => other.tooth === item.tooth));
    const effective = next ?? current;
    const label = !next || next === current ? `${formatFdiTooth(item.tooth)} figura «${current}»` : `${formatFdiTooth(item.tooth)} quedaría «${next}»`;
    if (item.kind === "surface" && hasNoSurfaces(effective)) { notices.add(`La pieza ${label}: no se le registran caras en el odontograma.`); continue; }
    if (item.kind === "status" && item.status && isLesionStatus(item.status) && lesionBlocker(effective)) {
      notices.add(`La pieza ${label}: no se le registra «${item.status}» en el odontograma.`);
      continue;
    }
    if (!isNotInMouth(current)) { kept.push(item); continue; }
    const counts = item.status === "Ausente" && current !== "Ausente" ? " «Ausente» cuenta como pieza perdida en el índice de caries." : "";
    kept.push({ ...item, advisory: item.advisory ?? `La pieza ${formatFdiTooth(item.tooth)} figura «${current}»: confirma antes de cambiarla.${counts}` });
  }
  return { items: kept, notices: [...notices] };
}

/** Lo registrado que se borraría al aplicar los cambios de una pieza, y si eso exige un toque explícito. */
function lossesFor(tooth: number, list: OdontogramChange[], chart: ChartSnapshot): { lost: string[]; confirm: boolean } {
  const current = chart.teeth?.[tooth], next = nextPrimary(list), crown = chart.crowns?.[tooth];
  const lost: string[] = [];
  let confirm = false;
  const surfaces = chart.surfaces?.[tooth] ?? chart.surfaces?.[String(tooth) as unknown as number] ?? {};
  if (next && next !== current) {
    if (hasNoSurfaces(next) && Object.values(surfaces).some((found) => found && found.condition !== "sound" && found.condition !== "not_examined")) lost.push("las caras registradas");
    const keepsCrown = next === "Corona" || (next === "Implante" && (crown?.foundation === "implant" || list.some((item) => item.kind === "crown"))) || next === "Implante con pilar";
    if (crown && !keepsCrown) { lost.push(`la corona registrada (${crown.material.toLowerCase() || "sin material"})`); confirm = true; }
    if (lesionBlocker(next)) {
      const lesions = [...(current && isLesionStatus(current) ? [current] : []), ...(chart.extras?.[tooth] ?? [])];
      if (lesions.length) lost.push(`las lesiones registradas (${lesions.join(", ").toLowerCase()})`);
    }
    // Quitar un implante o una corona ya registrados siempre pide el toque.
    if ((isImplantStatus(current) && !isImplantStatus(next)) || (current === "Corona" && next !== "Corona")) confirm = true;
  }
  const material = list.find((item) => item.kind === "crown")?.material;
  if (crown?.material && list.some((item) => item.kind === "crown") && material !== crown.material) { lost.push(`el material de la corona registrada (${crown.material.toLowerCase()})`); confirm = true; }
  // «Sin caries» sobre una cara con caries u obturación registrada borraría ese registro.
  if (list.some((item) => item.kind === "surface" && item.surface && item.finding?.condition === "sound" && surfaces[item.surface] && !["sound", "not_examined"].includes(surfaces[item.surface]!.condition))) { lost.push("el hallazgo registrado en esa cara"); confirm = true; }
  return { lost, confirm };
}

/** Lo que define a una pieza en el odontograma, sin el historial: para saber si cambió mientras se revisaba. */
function toothFingerprint(chart: ChartSnapshot, tooth: number): string {
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined && v !== "").sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, stable(v)]))
      : value;
  const surfaces = chart.surfaces?.[tooth] ?? chart.surfaces?.[String(tooth) as unknown as number] ?? {};
  // La lectura de la ficha completa la corona dicha en una evolución: eso no es un cambio de la pieza.
  const crown = chart.crowns?.[tooth] as (NonNullable<ChartSnapshot["crowns"]>[number] & { source?: string }) | undefined;
  return JSON.stringify(stable([chart.teeth?.[tooth] ?? "Sin hallazgos", [...(chart.extras?.[tooth] ?? [])].sort(), surfaces, crown && crown.source !== "evolution" ? crown : {}, chart.missingReason?.[tooth] ?? ""]));
}

/**
 * Escribe en el odontograma lo aceptado de una evolución ya guardada, partiendo de la ficha recién leída (`chart`).
 * Una pieza que cambió desde que se mostró la ventana (`shown`) no se pisa. Cada cambio se intenta por separado:
 * uno rechazado no deja sin guardar los de las otras piezas, y se informa.
 */
export async function applyAcceptedChanges<Chart extends ChartSnapshot>(input: {
  patientId: number; noteId: number; shown: ChartSnapshot; chart: Chart; accepted: OdontogramChange[];
  save: (action: ChartAction) => Promise<{ odontogram?: Chart | null }>;
  /** Piezas que la proyección de la evolución escribe sola al guardarla. */
  projectedTeeth?: number[];
}): Promise<{ chart: Chart; pending: string[]; applied: number[] }> {
  let chart = input.chart;
  // La corona escrita a mano ya la puso la proyección de la evolución al guardar: ese cambio no es de otra persona.
  const projected = (tooth: number) => Boolean(input.projectedTeeth?.includes(tooth)) && input.accepted.some((item) => item.tooth === tooth && item.kind === "crown"
    && toothFingerprint({ ...input.shown, teeth: { ...input.shown.teeth, [tooth]: item.foundation === "implant" ? "Implante" : "Corona" } }, tooth) === toothFingerprint(input.chart, tooth));
  const changed = new Set(input.accepted.map((item) => item.tooth).filter((tooth) => toothFingerprint(input.shown, tooth) !== toothFingerprint(input.chart, tooth) && !projected(tooth)));
  const accepted = input.accepted.filter((item) => !changed.has(item.tooth));
  const pending = [
    ...[...changed].map((tooth) => `FDI ${formatFdiTooth(tooth)}: la pieza cambió en el odontograma mientras revisabas; no se aplicó.`),
    ...surfacesNotApplied(input.chart, accepted).map((entry) => entry.message),
  ];
  const failed = new Set<number>();
  for (const [index, action] of planChartWrites(input.patientId, input.chart, input.chart, accepted).entries()) {
    try {
      const result = await input.save({ ...action, sourceEvolutionId: input.noteId, sourceActionId: `${input.noteId}:${action.sourceActionId || `chart-${index}`}`.slice(0, 180) });
      if (result.odontogram) chart = result.odontogram;
    } catch (cause) {
      failed.add(action.tooth);
      pending.push(`FDI ${formatFdiTooth(action.tooth)}: ${cause instanceof Error ? cause.message : "no se pudo guardar"}`);
    }
  }
  return { chart, pending, applied: [...new Set(accepted.map((item) => item.tooth))].filter((tooth) => !failed.has(tooth)) };
}

/** Agrupa cambios propuestos por pieza en tarjetas de antes → después. */
export function cardsFromChanges(items: OdontogramChange[], chart: ChartSnapshot): ChangeCard[] {
  const byTooth = new Map<number, OdontogramChange[]>();
  for (const item of items) byTooth.set(item.tooth, [...(byTooth.get(item.tooth) ?? []), item]);
  const cards: ChangeCard[] = [...byTooth].sort((a, b) => a[0] - b[0]).map(([tooth, list]) => {
    const lines: ChangeCard["lines"] = [];
    const surfaces = list.filter((item) => item.kind === "surface" && item.surface && item.finding && !item.underCrown);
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
    const losses = lossesFor(tooth, list, chart);
    const note = [
      list.some((item) => item.coversFaces) && (list.some((item) => item.underCrown) || Object.keys(chart.surfaces?.[tooth] ?? {}).length > 0)
        ? "La corona cubre las caras: salen del dibujo y quedan en la historia de la pieza." : "",
      advisory ? advisory.advisory ?? (advisory.conflict ? "La IA y las reglas no coinciden: revísalo." : "Reemplaza lo ya registrado: revísalo.") : "",
      losses.lost.length ? `Al guardar se reemplaza o se quita: ${losses.lost.join("; ")}.` : "",
    ].filter(Boolean).join(" ");
    return {
      tooth, title: `Pieza ${formatFdiTooth(tooth)}`, lines, ids: list.map((item) => item.id), review: Boolean(advisory) || losses.confirm,
      ...(list.some((item) => item.kind === "crown" && !item.material) && !chart.crowns?.[tooth]?.material ? { askMaterial: true } : {}),
      ...(note ? { note } : {}),
    };
  });
  return cards;
}

/** Materiales de prótesis fija como los nombra el dentista (el valor guardado es el de la ficha). */
export const CROWN_MATERIAL_CHOICES = [["Zirconio", "Zirconio"], ["Disilicato", "Disilicato de litio"], ["Metal cerámica", "Metal porcelana"], ["PMMA", "PMMA"], ["Resina", "Resina"], ["Otro", "Otro"]] as const;

/** Pone en las coronas sin material el que se eligió en la hoja. */
export function withCrownMaterials<T extends OdontogramChange>(items: T[], materials: Record<number, string> = {}): T[] {
  return items.map((item) => item.kind === "crown" && !item.material && materials[item.tooth] ? { ...item, material: materials[item.tooth] as T["material"] } : item);
}

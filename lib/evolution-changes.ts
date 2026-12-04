import { applyEvolutionPolicy, describeFinding, facesLabel, planChartWrites, structureTranscript, surfacesNotApplied, toothMentions, type ChartAction, type ChartSnapshot, type OdontogramChange, type OdontogramSurface } from "./dictation/proposal.ts";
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
  // Los mismos filtros que el dictado: plan, pieza incluida, corona retirada, corona sobre implante y sentido clínico
  // (lo que reemplaza algo registrado sin un hecho que lo explique queda sin marcar).
  const proposal = applyEvolutionPolicy(structureTranscript(body, { today }), chartRows(chart), body);
  const filtered = (proposal.policyNotes ?? []).filter((note) => /no se propone|no se marca|no se copia|queda fuera del odontograma|no se cambia/.test(note));
  const skip = new Set(skipTeeth);
  const items = proposal.odontogram.filter((item) => {
    if (item.conflict || skip.has(item.tooth)) return false;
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
  // Una endodoncia sin etapa dicha no se ofrece sobre una pieza que ya tiene un estado que se perdería o que ya la incluye.
  const offered = items.filter((item) => !(item.status === "Endodoncia en proceso" && item.advisory && /^(?:Endodoncia|Corona|Implante|Ausente)/.test(chart.teeth?.[item.tooth] ?? "")));
  const checked = fitToMouth(offered, chart);
  return { items: checked.items, notices: [...new Set([...filtered, ...checked.notices, ...missingFaceNotices(body, proposal.clarifications, checked.items)])], cards: cardsFromChanges(checked.items, chart) };
}

/** Sellante aplicado en la sesión. */
const SEALANT_APPLIED = /(?<!\p{L})(?:(?:se\s+(?:realiz[aó]|aplic[aó])\s+(?:(?:el|un|los)\s+)?|aplicaci[oó]n\s+de\s+)sellantes?)(?!\p{L})/iu;
/** Restauración hecha en la sesión: un hallazgo («se observa…») o una obturación antigua no cuentan. */
const FILLING_DONE = /(?<!\p{L})se\s+(?:(?:re)?(?:realiz|efect[uú]|coloc|dej)\p{L}*|obtura|restaura|reconstruye)(?!\p{L})[^.;]*?(?<!\p{L})(?:restauraci\p{L}*|obturaci[oó]n|obturaciones|reconstrucci[oó]n|resina|amalgama|ion[oó]mero)(?!\p{L})/iu;
const NOT_YET = /(?<!\p{L})(?:planific\p{L}*|pr[oó]xim\p{L}*|se\s+indic\p{L}*|program\p{L}*|no\s+se)(?!\p{L})/iu;
/** Secciones que arma la app o que no son lo hecho hoy: no se pregunta por sus líneas. */
const NOT_TODAY_SECTION = /^(?:examen \(odontograma\)|prestaciones \(arancel\)|diagn[oó]sticos?(?: \(cie-11\))?|plan de tratamiento|transcripci[oó]n completa|examen|anamnesis y antecedentes|motivo de consulta|indicaciones|presupuesto)\s*:?$/iu;
const SECTION_HEADER = /^(?:procedimientos(?: realizados)?)\s*:?$/iu;

function doneToday(body: string): string {
  let skipping = false;
  return body.split("\n").filter((line) => {
    const header = line.trim();
    if (NOT_TODAY_SECTION.test(header)) skipping = true;
    else if (SECTION_HEADER.test(header)) skipping = false;
    else return !skipping;
    return false;
  }).join("\n");
}

/** Lo que se hizo en una pieza pero no se puede marcar porque falta la cara: se pregunta en vez de callar. */
function missingFaceNotices(body: string, clarifications: string[], items: OdontogramChange[]): string[] {
  const quoted = new Set(clarifications.flatMap((text) => text.match(/^Falta la superficie del hallazgo: «([^]*)»\.$/u)?.[1] ?? []));
  const withFace = new Set(items.filter((item) => item.kind === "surface").map((item) => item.tooth));
  const sentences = doneToday(body).split(/\n+|(?<=[.;])\s+/u).map((sentence) => sentence.trim()).filter((sentence) => {
    if (NOT_YET.test(sentence)) return false;
    // Si la nota ya marca una cara en esas piezas, no se vuelve a preguntar.
    const teeth = toothMentions(sentence).filter((found) => found.ok);
    if (teeth.length && teeth.every((found) => withFace.has(found.tooth))) return false;
    if (quoted.has(sentence) && FILLING_DONE.test(sentence)) return true;
    // Sin cara dicha, ni siquiera «fosas y fisuras», las reglas no proponen el sellante.
    return SEALANT_APPLIED.test(sentence) && teeth.length > 0 && !structureTranscript(sentence, { today: "2000-01-01" }).odontogram.length;
  });
  return [...new Set(sentences)].map((sentence) => `Falta la cara: «${sentence.replace(/\.$/, "")}». No se marca en el odontograma; vuelve y agrégala a la nota, o márcala en la pieza.`);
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
}): Promise<{ chart: Chart; pending: string[]; applied: number[] }> {
  let chart = input.chart;
  const changed = new Set(input.accepted.map((item) => item.tooth).filter((tooth) => toothFingerprint(input.shown, tooth) !== toothFingerprint(input.chart, tooth)));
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
    const losses = lossesFor(tooth, list, chart);
    const note = [
      advisory ? advisory.advisory ?? (advisory.conflict ? "La IA y las reglas no coinciden: revísalo." : "Reemplaza lo ya registrado: revísalo.") : "",
      losses.lost.length ? `Al guardar se reemplaza o se quita: ${losses.lost.join("; ")}.` : "",
    ].filter(Boolean).join(" ");
    return {
      tooth, title: `Pieza ${formatFdiTooth(tooth)}`, lines, ids: list.map((item) => item.id), review: Boolean(advisory) || losses.confirm,
      ...(note ? { note } : {}),
    };
  });
  return cards;
}

/**
 * Presupuesto en un solo paso (21-dic-2026, Luis: «hay que simplificar los presupuestos; la ruta es complicada»).
 * Niza entrega todo lo dicho de una vez y aquí, por código, se buscan las prestaciones del arancel, las piezas y los valores.
 * Nada se rechaza en bloque: lo que se entiende queda en el borrador y lo que falta vuelve como una sola pregunta.
 */
import { budgetSurfaces, editVoiceBudget, spokenPesos, type VoiceTariff } from "./live-budget.ts";
import { chargedPerTooth, quickCodeFor, whereFromSpeech, orderNumbering } from "./quick-budget.ts";
export { orderNumbering } from "./quick-budget.ts";
import { formatFdiTooth, type ToothNumbering } from "./tooth-numbering.ts";
import { zoneLabel, zoneTeeth } from "./treatment-zones.ts";
import type { BudgetItem } from "./budget-plans.ts";
import { assertedCrownTerm, crownVariants, crownMaterials, isCrownTreatment } from "./niza-budget-fidelity.ts";

export type CatalogTariff = VoiceTariff & { group: string; original: string };
type Option = { label: string; price: number | null; tariffKey: string };
export type OneStepProblem = { treatment: string; reason: string };
export type OneStepResult = { targetsByInput: number[][]; items: BudgetItem[]; added: number; updated: number; repeated: number; problems: OneStepProblem[]; options: Record<string, Option[]> };

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FILLER = new Set(["de", "del", "la", "el", "los", "las", "en", "con", "por", "para", "un", "una", "y", "o", "a", "al", "incluye", "incluido"]);
/** Palabras con contenido, sin plural: «coronas de zirconio» = «corona zirconio». */
const words = (text: string) => [...new Set(plain(text).split(" ").filter((w) => w && !FILLER.has(w)).map((w) => w.length > 4 ? w.replace(/(?<=[aeiou])s$|(?<=[lnrdz])es$/, "") : w))];
const priced = (t: VoiceTariff) => (t.price ?? 0) > 0;
const better = (a: CatalogTariff, b: CatalogTariff) => Number(b.favorite) - Number(a.favorite) || Number(priced(b)) - Number(priced(a)) || a.label.length - b.label.length;

// La similitud léxica de una PFU no identifica su indicación. Una sustitución, una corona sobre
// implante, una provisoria y un retiro son prestaciones distintas, aunque compartan casi todo el nombre.
const crownName = (s: string) => plain(s).replace(/\b(?:protesis fija unitaria|corona fija unitaria|pfu)\b/g, "corona unitaria")
  .replace(/\b(?:sobre|en|de) (?:un |el )?diente natural\b/g, "sobre diente natural").replace(/\bcirconio\b/g, "zirconio");
// Una precisión del material puede referirse a la misma corona. No sustituir ni cobrar dos veces.
function possibleCrownRevision(before:BudgetItem,next:BudgetItem){
  if(before.teeth?.length!==1||next.teeth?.length!==1||before.teeth[0]!==next.teeth[0]||before.phase!==next.phase)return false;
  const a=crownName(before.label),b=crownName(next.label);
  const onImplant=/^corona\b.*\b(?:sobre implante|implanto ?soportada)\b/;
  const generic=/^corona(?: unitaria)? (?:sobre implante|implanto ?soportada)(?: cad ?cam)?$/;
  return onImplant.test(a)&&onImplant.test(b)&&(generic.test(a)||generic.test(b))
    &&!/\b(provisoria|temporal|provisional|retiro|reparacion)\b/.test(a+" "+b);
}
function compatibleCrownTariff(query: string, tariff: CatalogTariff): boolean {
  const said = plain(query);
  if (!isCrownTreatment(said)) return true;
  const label = plain(tariff.label), original = plain(tariff.original);
  if (!isCrownTreatment(label) && !isCrownTreatment(original)) return false;
  for (const variant of crownVariants) {
    // El código original también cuenta: renombrar una prestación no cambia su indicación.
    if (assertedCrownTerm(query,variant) !== (assertedCrownTerm(tariff.label,variant) || assertedCrownTerm(tariff.original,variant))) return false;
  }
  const material = crownMaterials.filter(m => assertedCrownTerm(query,m));
  const candidates = crownMaterials.filter(m => assertedCrownTerm(tariff.label,m) || assertedCrownTerm(tariff.original,m));
  return !material.length || !candidates.length || material.some(m => candidates.includes(m));
}

/** Aranceles parecidos a lo dicho, del más cercano al menos; tolera conectores, plurales y palabras de más. */
export function similarTariffs<T extends CatalogTariff>(query: string, tariffs: readonly T[], limit = 12): T[] {
  const said = words(query);
  if (!said.length) return [];
  return tariffs.filter(t => compatibleCrownTariff(query, t)).flatMap((tariff) => {
    const has = words(`${tariff.label} ${tariff.original} ${tariff.group} ${tariff.key}`);
    const hits = said.filter((w) => has.some((h) => h === w || w.length > 3 && h.startsWith(w))).length;
    return hits ? [{ tariff, hits }] : [];
  }).sort((a, b) => b.hits - a.hits || better(a.tariff, b.tariff)).filter((entry, _i, all) => entry.hits === all[0].hits || entry.hits * 2 > said.length)
    .slice(0, limit).map((entry) => entry.tariff);
}

/**
 * Prestación segura del arancel: el nombre exacto, la regla clínica del dictado o un nombre casi igual.
 * Si no hay una sola respuesta segura devuelve null: se conserva el nombre dicho y no se inventa ni el código ni el valor.
 */
export function matchTariff(treatment: string, tooth: number | null, faces: number, tariffs: readonly CatalogTariff[]): CatalogTariff | null {
  const name = plain(treatment);
  if (isCrownTreatment(name)) {
    // Solo una correspondencia inequívoca de nombre (incluidos los sinónimos de PFU).
    // No usar el código rápido ni un resultado aproximado: ambos pueden incorporar un acto/material no dicho.
    const candidates = tariffs.filter(t => compatibleCrownTariff(treatment, t) &&
      crownName(t.label) === crownName(treatment) &&
      !crownMaterials.some(m => assertedCrownTerm(t.original,m) && !assertedCrownTerm(treatment,m)));
    return candidates.length === 1 ? candidates[0] : null;
  }
  const exact = tariffs.filter((t) => plain(t.label) === name || plain(t.original) === name).sort(better);
  if (exact.length) return exact.find(priced) ?? exact[0];
  const code = tariffs.some(t => t.key.startsWith("catalog:")) ? quickCodeFor(treatment, tooth, faces) : null;
  const byCode = code ? tariffs.find((t) => t.key === "catalog:" + code) : undefined;
  if (byCode) return byCode;
  const said = words(treatment);
  const close = tariffs.filter((t) => { const has = words(t.label); return said.length > 0 && said.every((w) => has.includes(w)) && said.length / has.length > 0.6; });
  return close.length === 1 ? close[0] : null;
}

/** Niza solo vincula nombres vigentes inequívocos. Un parecido sirve para preguntar, nunca para cobrar. */
export function assignedTariff(label:string, tariffs:readonly CatalogTariff[], key?:unknown) {
  if(key!==undefined)return tariffs.find(t=>t.key===key&&(!label.trim()||plain(t.label)===plain(label)));
  const exact=tariffs.filter(t=>plain(t.label)===plain(label));
  const own=exact.filter(t=>t.key.startsWith("custom:"));
  const selected=own.length?own:exact;
  if(selected.length!==1)return;
  const t=selected[0];
  return isCrownTreatment(plain(label))?matchTariff(label,null,0,[t])??undefined:t;
}
export const tariffClarification="No encontré una prestación única en tu arancel. ¿Cuál de las disponibles quieres usar?";
const itemKey = (item: BudgetItem) => [item.code ?? item.customTariffId ?? plain(item.label), (item.teeth ?? []).join(","), item.zone ?? "", (item.surfaces ?? []).join("")].join("|");
export const whereText = (item: Pick<BudgetItem, "teeth" | "zone">) => item.zone ? zoneLabel(item.zone) : (item.teeth ?? []).map(formatFdiTooth).join(", ");
const text = (value: unknown) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";

const GROUP_UNITS = new Set<string>(["grupo", "sextante", "cuadrante", "arcada", "boca"]);

/** Aplica al borrador las prestaciones dichas. Repetir la misma orden no duplica filas: solo completa o corrige su valor. */
export function applyOneStep(current: readonly BudgetItem[], incoming: readonly unknown[], ctx: { requireTariff?:boolean; tariffs: readonly CatalogTariff[]; numbering?: ToothNumbering | null; discountPercent?: unknown }): OneStepResult {
  const problems: OneStepProblem[] = [], options: Record<string, Option[]> = {};
  let items = [...current], added = 0, updated = 0, repeated = 0;
  const rows = incoming.map((raw) => raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {});
  const numberings = orderNumbering(rows.map((r) => text(r.where) || "boca completa"), ctx.numbering);
  const touched = new Set<number>();
  const targetsByInput = rows.map((): number[] => []);
  let resolved: number[] | undefined;

  /** Corrige valor o descuento de una fila ya anotada; si no cambia nada es la misma orden repetida. */
  const patchRow = (index: number, price: number | null, discount: unknown, name: string) => {
    const old = items[index];
    touched.add(index);
    resolved?.push(index);
    const row = {
      ...(price !== null && old.unitPrice !== price && !(old.unitPrice === undefined && old.amount === price) ? { unitPrice: price } : {}),
      ...(discount !== undefined && discount !== (old.discountPercent ?? 0) ? { discountPercent: discount } : {}),
    };
    if (!Object.keys(row).length) { repeated++; return; }
    const result = editVoiceBudget("x", items, { operation: "update", index, row });
    if (result.ok) { items = result.items; updated++; } else problems.push({ treatment: name, reason: result.message });
  };

  // «Hazle un 10 % de descuento», sin nombrar prestaciones: va a todo lo anotado.
  if (!rows.length && ctx.discountPercent !== undefined) items.forEach((item, i) => { if (item.label.trim()) patchRow(i, null, ctx.discountPercent, item.label); });
  for (const [n, row] of rows.entries()) {
    resolved = targetsByInput[n];
    const discount = row.discountPercent ?? ctx.discountPercent, numbering = numberings[n];
    const spoken = text(row.treatment).slice(0, 180);
    const base = spoken.replace(/[,;]?\s+seg[uú]n\s+(?:(?:el|mi|tu)\s+)?arancel[.!]?$/iu, "").trim();
    const canonical = ctx.requireTariff && base!==spoken && !ctx.tariffs.some(t=>plain(t.label)===plain(spoken))
      ? assignedTariff(base,ctx.tariffs)?.label : undefined;
    const treatment = canonical ?? spoken, where = text(row.where), saidPrice = text(row.price);
    const name = treatment || (typeof row.index === "number" ? items[row.index]?.label ?? "" : "") || "prestación";
    const price = saidPrice ? spokenPesos(saidPrice) : null;
    if (saidPrice && price === null && !/^(?:segun |usar |aplicar )?(?:(?:el|mi|tu) )?arancel$/.test(plain(saidPrice))) problems.push({ treatment: name, reason: `no me quedó claro el valor «${saidPrice}»: ¿cuántos pesos son?` });
    if (row.index !== undefined) {
      if (typeof row.index !== "number" || !items[row.index]?.label.trim()) problems.push({ treatment: name, reason: "esa prestación no está en el borrador" });
      else if (price !== null || discount !== undefined) patchRow(row.index, price, discount, name);
      else if (!saidPrice || /\barancel$/.test(plain(saidPrice))) problems.push({ treatment: name, reason: "¿qué valor tiene?" });
      continue;
    }
    if (!treatment) { problems.push({ treatment: name, reason: "¿qué tratamiento es?" }); continue; }
    if (!numbering) { problems.push({ treatment, reason: `¿«${where}» es en numeración FDI o chilena?` }); continue; }
    const place = where ? whereFromSpeech(where, numbering) : { teeth: [], zones: [], problems: [] };
    if (place.problems.length) { problems.push({ treatment, reason: `${place.problems[0]}: ¿en qué pieza o zona va?` }); continue; }
    const surfaces = row.surfaces === undefined ? [] : budgetSurfaces(row.surfaces);
    if (!surfaces) { problems.push({ treatment, reason: "¿en qué caras: mesial, oclusal, distal, vestibular o palatina?" }); continue; }

    // «Las coronas a 300 mil», sin pieza: pone el valor en las filas ya anotadas que no lo tienen.
    if (!where && price !== null) {
      const open = items.flatMap((item, i) => item.label.trim() && !item.amount && !touched.has(i) && plain(item.label) === plain(treatment) ? [i] : []);
      if (open.length) { for (const i of open) patchRow(i, price, discount, treatment); continue; }
    }

    const together = row.priceIsTotal === true && place.teeth.length + place.zones.length > 1;
    let teeth = place.teeth, zones = place.zones;
    // La unidad de cobro del arancel manda (grupo, sextante, arcada… = una fila); sin una unidad que lo diga, decide el tratamiento.
    const covered = zones.flatMap((z) => zoneTeeth(z));
    const first = ctx.requireTariff ? assignedTariff(treatment,ctx.tariffs) : matchTariff(treatment, teeth[0] ?? (chargedPerTooth(treatment) ? covered[0] : undefined) ?? null, surfaces.length, ctx.tariffs);
    if(ctx.requireTariff&&!first){
      const choices=similarTariffs(treatment,ctx.tariffs,3).map(t=>t.label);
      problems.push({treatment,reason:tariffClarification+(choices.length?" Opciones disponibles: "+choices.join(", ")+".":"")});
      continue;
    }
    const perTooth = first?.unit === "pieza" || first?.unit === "cara" || !GROUP_UNITS.has(first?.unit ?? "") && chargedPerTooth(treatment);
    if (zones.length && perTooth && !together) {
      // «Cuadrante 2, exodoncia» se cobra por pieza. Con una zona enorme no se adivina.
      if (covered.length > 16) { problems.push({ treatment, reason: "se cobra por pieza: ¿en qué piezas?" }); continue; }
      teeth = [...new Set([...teeth, ...covered])]; zones = [];
    }
    const eachTooth = teeth.length > 1 && !together && perTooth;
    const targets: Array<{ teeth?: number[]; zone?: string }> = [
      ...(eachTooth ? teeth.map((t) => ({ teeth: [t] })) : teeth.length ? [{ teeth }] : []), ...zones.map((zone) => ({ zone })),
    ];
    if (!targets.length) targets.push({});
    if (together && zones.length) { problems.push({ treatment, reason: "¿cuál es el valor de cada zona?" }); continue; }

    for (const target of targets) {
      const tariff = eachTooth && !ctx.requireTariff ? matchTariff(treatment, target.teeth![0], surfaces.length, ctx.tariffs) : first;
      const result = editVoiceBudget("x", [], { operation: "add", row: {
        label: treatment.replace(/^./, (c) => c.toUpperCase()), ...target, ...(tariff ? { tariffKey: tariff.key } : {}), ...(price !== null ? { unitPrice: price } : {}),
        ...(surfaces.length ? { surfaces } : {}), ...(row.quantity !== undefined ? { quantity: row.quantity } : {}), ...(text(row.phase) ? { phase: text(row.phase) } : {}), ...(text(row.detail) ? { area: text(row.detail) } : {}),
        ...(discount !== undefined ? { discountPercent: discount } : {}),
      } }, tariff ?? undefined);
      if (!result.ok) { problems.push({ treatment, reason: result.message }); break; }
      const next = result.items[0];
      if (!tariff && price === null) options[next.label] = similarTariffs(treatment, ctx.tariffs, 3).map((t) => ({ label: t.label, price: t.price, tariffKey: t.key }));
      const index = items.findIndex((item) => itemKey(item) === itemKey(next));
      if (index >= 0) {
        patchRow(index, price, discount, treatment);
        continue;
      }
      if(items.some(item=>possibleCrownRevision(item,next))){
        problems.push({treatment,reason:"Ya hay una corona sobre implante en "+whereText(next)+". ¿Quieres editar la existente o agregar otra?"});
        continue;
      }
      items = [...items.filter((item) => item.label.trim() || item.amount), next];
      resolved.push(items.length - 1);
      added++;
    }
  }
  return { items, added, updated, repeated, problems, options, targetsByInput };
}

const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
/** Resumen listo para decir y la única pregunta que falta, si falta algo. */
export function oneStepSpeech(items: readonly BudgetItem[], total: number, problems: readonly OneStepProblem[], options: OneStepResult["options"], alreadyAsked: ReadonlySet<string> = new Set()) {
  const groups = new Map<string, { label: string; places: string[]; amount: number; count: number }>();
  for (const item of items) if (item.label.trim()) {
    const key = item.label + "|" + item.amount, place = whereText(item), group = groups.get(key) ?? { label: item.label, places: [], amount: item.amount, count: 0 };
    group.count++; if (place) group.places.push(place); groups.set(key, group);
  }
  const lines = [...groups.values()].map((g) => g.label + (g.places.length ? " en " + g.places.join(", ") : "") + (g.amount ? ", " + pesos(g.amount) + (g.count > 1 ? " cada una" : "") : ", sin valor"));
  const missing = [...new Set(items.filter((i) => i.label.trim() && !i.amount && !alreadyAsked.has(i.label)).map((i) => i.label))];
  const ask = problems.map((p) => `${p.treatment}: ${p.reason}`);
  if (missing.length) {
    const hint = missing.length === 1 ? (options[missing[0]] ?? []).filter((o) => (o.price ?? 0) > 0) : [];
    ask.push("¿Qué valor tiene " + missing.join(" y ") + (hint.length ? " (en tu arancel: " + hint.map((o) => o.label + " " + pesos(o.price!)).join("; ") + ")" : "") + ", o lo dejo por definir?");
  }
  return { summary: lines.length ? lines.join("; ") + ". Total " + pesos(total) + "." : "", question: ask.join(" ") };
}

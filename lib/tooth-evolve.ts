/**
 * «Evolucionar la pieza» a mano: el clínico registra qué se hizo en una pieza o zona (40 accesos por especialidad,
 * repetidas en odontología: preventivas, operatoria, prótesis fija e incrustaciones/overlays, prótesis
 * removible, endodoncia, periodoncia, cirugía, implantes y ortodoncia, más lesión o nota), con su fecha.
 * Traduce el gesto a pasos idempotentes para el odontograma y la evolución clínica. Lógica pura.
 */
import { faceName } from "./tooth-story.ts";
import { NO_SURFACES_ERROR, hasNoSurfaces, isEruptionStatus, isNotInMouth, lesionBlockedError, lesionBlocker } from "./tooth-status.ts";
import type { OdontogramSurface } from "../app/clinical-data.ts";
import { parseZone, zoneOptions, zoneSummary, zoneValue } from "./treatment-zones.ts";
import { EVOLVE_HISTORY_CATALOG } from "./tooth-evolve-catalog.ts";

export const EVOLVE_MATERIALS = ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"] as const;
export const CROWN_MATERIALS = ["Zirconio", "Disilicato", "Metal cerámica", "PMMA", "Resina", "Otro"] as const;
export const INLAY_SUBTYPES = ["Overlay", "Onlay", "Inlay", "Endocrown"] as const;
export const INLAY_MATERIALS = ["Disilicato", "Cerámica / porcelana", "Resina / cerómero", "Zirconio", "Metal", "Otro"] as const;
export const VENEER_SUBTYPES = ["Indirecta cerámica / disilicato", "Directa de resina"] as const;
export const POST_SUBTYPES = ["Perno de fibra y muñón", "Perno-muñón colado", "Reconstrucción de muñón"] as const;
export const BRIDGE_ROLES = ["Pilar de puente", "Póntico (intermediario)"] as const;
export const REMOVABLE_KINDS = ["Parcial metálica", "Parcial acrílica", "Parcial flexible", "Total acrílica"] as const;
export const REMOVABLE_STAGES = ["Instalación / entrega", "Impresión / prueba", "Reparación / rebasado"] as const;
export const DESTARTRAJE_SCOPES = ["supragingival y profilaxis", "subgingival"] as const;
export const ORTHO_ACTIONS = [
  "Instalación / control de bracket o aditamento",
  "Entrega de contención / retenedor",
  "Plano de relajación / alivio oclusal",
] as const;

const PROVISIONAL = new Set(["Cavit", "IRM", "Eugenato"]);

export type EvolveInput =
  | { kind: "obturacion"; surfaces: OdontogramSurface[]; material: string }
  | { kind: "sellante"; surfaces: OdontogramSurface[] }
  | { kind: "destartraje"; scope: typeof DESTARTRAJE_SCOPES[number] }
  | { kind: "fluor" }
  | { kind: "corona"; material: string; provisional?: boolean }
  | { kind: "incrustacion"; subtype: typeof INLAY_SUBTYPES[number]; surfaces: OdontogramSurface[]; material: string; provisional?: boolean }
  | { kind: "carilla"; subtype: typeof VENEER_SUBTYPES[number]; provisional?: boolean }
  | { kind: "perno"; subtype: typeof POST_SUBTYPES[number] }
  | { kind: "puente"; role: typeof BRIDGE_ROLES[number]; material: string; provisional?: boolean }
  | { kind: "protesis_removible"; prosthesisKind: typeof REMOVABLE_KINDS[number]; stage: typeof REMOVABLE_STAGES[number] }
  | { kind: "implante"; status: "Implante" | "Implante con pilar"; crownMaterial?: string; provisional?: boolean }
  | { kind: "extraccion"; reason: "caries" | "other" | "unknown" }
  | { kind: "endodoncia"; status: string }
  | { kind: "pulido_radicular" }
  | { kind: "ortodoncia"; actionKind: typeof ORTHO_ACTIONS[number] }
  | { kind: "lesion"; status: string }
  | { kind: "prestacion"; label: string }
  | { kind: "nota" };

export type EvolveTarget = { kind: "tooth"; tooth: number } | { kind: "zone"; zone: string };
export type EvolveDestination = "odontograma" | "historial";
const TOOTH_ONLY = new Set<EvolveInput["kind"]>(["obturacion", "sellante", "corona", "incrustacion", "carilla", "perno", "puente", "implante", "extraccion", "endodoncia", "lesion"]);
export const canEvolveZone = (input: EvolveInput) => !TOOTH_ONLY.has(input.kind);
/** No se infiere una marca a partir del nombre de la prestación o del texto dictado. */
export const evolveDestination = (tooth: number, input: EvolveInput, date: string, status?: string): EvolveDestination =>
  evolveSteps(tooth, input, date, "", status).some(step => step.action === "setToothSurface" || step.action === "setToothStatus" || step.action === "setCrownDetails") ? "odontograma" : "historial";

export type EvolveStep = { action: string; [key: string]: unknown };

export const KIND_LABEL: Record<EvolveInput["kind"], string> = {
  obturacion: "Obturación",
  sellante: "Sellante",
  destartraje: "Destartraje / profilaxis",
  fluor: "Flúor barniz",
  corona: "Corona",
  incrustacion: "Incrustación / Overlay",
  carilla: "Carilla estética",
  perno: "Perno / muñón",
  puente: "Prótesis fija (puente)",
  protesis_removible: "Prótesis removible",
  implante: "Implante",
  extraccion: "Extracción (pieza ausente)",
  endodoncia: "Endodoncia",
  pulido_radicular: "Pulido radicular",
  ortodoncia: "Ortodoncia / contención / plano",
  lesion: "Lesión apical o fractura",
  prestacion: "Otra prestación preconfigurada",
  nota: "Solo una nota",
};

export type EvolveSpecialty =
  | "Básicas"
  | "Operatoria"
  | "Prótesis fija"
  | "Prótesis removible"
  | "Conductos"
  | "Cirugía / Implantes"
  | "Perio / Orto";

export type EvolvePreset = {
  id: string;
  label: string;
  specialty: EvolveSpecialty;
  kind: EvolveInput["kind"];
  /** El lugar que la aplicación propone; siempre se puede corregir antes de confirmar. */
  suggestedScope?: "tooth" | "boca" | "arcada" | "cuadrante" | "sextante";
  defaults?: {
    material?: string;
    crownMaterial?: string;
    provisional?: boolean;
    inlaySubtype?: typeof INLAY_SUBTYPES[number];
    inlayMaterial?: string;
    veneerSubtype?: typeof VENEER_SUBTYPES[number];
    postSubtype?: typeof POST_SUBTYPES[number];
    bridgeRole?: typeof BRIDGE_ROLES[number];
    removableKind?: typeof REMOVABLE_KINDS[number];
    removableStage?: typeof REMOVABLE_STAGES[number];
    destartrajeScope?: typeof DESTARTRAJE_SCOPES[number];
    endoStatus?: string;
    orthoAction?: typeof ORTHO_ACTIONS[number];
    implantStatus?: "Implante" | "Implante con pilar";
  };
};

/** Accesos estructurados: solo estos tipos pueden modificar marcas del odontograma. */
const CORE_EVOLVE_PRESETS: readonly EvolvePreset[] = [
  { id: "destartraje", label: "Destartraje y profilaxis", specialty: "Básicas", kind: "destartraje", suggestedScope: "boca", defaults: { destartrajeScope: "supragingival y profilaxis" } },
  { id: "sellante", label: "Sellante por pieza", specialty: "Básicas", kind: "sellante" },
  { id: "fluor", label: "Flúor barniz", specialty: "Básicas", kind: "fluor", suggestedScope: "boca" },
  { id: "resina", label: "Resina compuesta", specialty: "Operatoria", kind: "obturacion", defaults: { material: "Resina compuesta" } },
  { id: "ionomero", label: "Vidrio ionómero", specialty: "Operatoria", kind: "obturacion", defaults: { material: "Vidrio ionómero" } },
  { id: "provisoria_op", label: "Obturación provisoria", specialty: "Operatoria", kind: "obturacion", defaults: { material: "Cavit" } },
  { id: "corona_pfu", label: "Corona unitaria (PFU)", specialty: "Prótesis fija", kind: "corona", defaults: { crownMaterial: "Zirconio", provisional: false } },
  { id: "corona_prov", label: "Corona provisoria", specialty: "Prótesis fija", kind: "corona", defaults: { crownMaterial: "Resina", provisional: true } },
  { id: "overlay", label: "Overlay / Onlay / Inlay", specialty: "Prótesis fija", kind: "incrustacion", defaults: { inlaySubtype: "Overlay", inlayMaterial: "Disilicato", provisional: false } },
  { id: "carilla", label: "Carilla estética", specialty: "Prótesis fija", kind: "carilla", defaults: { veneerSubtype: "Indirecta cerámica / disilicato", provisional: false } },
  { id: "perno", label: "Perno y muñón", specialty: "Prótesis fija", kind: "perno", defaults: { postSubtype: "Perno de fibra y muñón" } },
  { id: "puente", label: "Puente fijo (pilar/póntico)", specialty: "Prótesis fija", kind: "puente", defaults: { bridgeRole: "Pilar de puente", crownMaterial: "Zirconio", provisional: false } },
  { id: "pr_parcial", label: "Prótesis parcial removible", specialty: "Prótesis removible", kind: "protesis_removible", suggestedScope: "arcada", defaults: { removableKind: "Parcial metálica", removableStage: "Instalación / entrega" } },
  { id: "pr_total", label: "Prótesis total removible", specialty: "Prótesis removible", kind: "protesis_removible", suggestedScope: "arcada", defaults: { removableKind: "Total acrílica", removableStage: "Instalación / entrega" } },
  { id: "endo_proceso", label: "Endodoncia en proceso", specialty: "Conductos", kind: "endodoncia", defaults: { endoStatus: "Endodoncia en proceso" } },
  { id: "endo_terminada", label: "Endodoncia terminada", specialty: "Conductos", kind: "endodoncia", defaults: { endoStatus: "Endodoncia terminada" } },
  { id: "pulido_radicular", label: "Pulido radicular", specialty: "Perio / Orto", kind: "pulido_radicular", suggestedScope: "sextante" },
  { id: "extraccion", label: "Exodoncia", specialty: "Cirugía / Implantes", kind: "extraccion" },
  { id: "implante", label: "Implante dental", specialty: "Cirugía / Implantes", kind: "implante" },
  { id: "ortodoncia", label: "Ortodoncia / plano", specialty: "Perio / Orto", kind: "ortodoncia", defaults: { orthoAction: "Instalación / control de bracket o aditamento" } },
  { id: "examen", label: "Examen clínico", specialty: "Básicas", kind: "prestacion", suggestedScope: "boca" },
  { id: "higiene", label: "Educación de higiene oral", specialty: "Básicas", kind: "prestacion", suggestedScope: "boca" },
  { id: "profilaxis", label: "Profilaxis", specialty: "Básicas", kind: "prestacion", suggestedScope: "boca" },
  { id: "amalgama", label: "Obturación de amalgama", specialty: "Operatoria", kind: "obturacion", defaults: { material: "Amalgama" } },
  { id: "reparacion_obturacion", label: "Reparación de obturación", specialty: "Operatoria", kind: "obturacion", defaults: { material: "Resina compuesta" } },
  { id: "recubrimiento_pulpar", label: "Recubrimiento pulpar", specialty: "Operatoria", kind: "prestacion" },
  { id: "acceso_cameral", label: "Acceso cameral", specialty: "Conductos", kind: "prestacion" },
  { id: "pulpectomia", label: "Pulpectomía", specialty: "Conductos", kind: "prestacion" },
  { id: "retratamiento", label: "Retratamiento de conductos", specialty: "Conductos", kind: "prestacion" },
  { id: "puente_provisorio", label: "Puente fijo provisorio", specialty: "Prótesis fija", kind: "puente", defaults: { bridgeRole: "Pilar de puente", crownMaterial: "Resina", provisional: true } },
  { id: "pontico", label: "Póntico de puente", specialty: "Prótesis fija", kind: "puente", defaults: { bridgeRole: "Póntico (intermediario)", crownMaterial: "Zirconio", provisional: false } },
  { id: "impresion_removible", label: "Impresión para prótesis removible", specialty: "Prótesis removible", kind: "prestacion", suggestedScope: "arcada" },
  { id: "reparacion_removible", label: "Reparación o rebasado de prótesis", specialty: "Prótesis removible", kind: "prestacion", suggestedScope: "arcada" },
  { id: "injerto", label: "Injerto óseo", specialty: "Cirugía / Implantes", kind: "prestacion" },
  { id: "sutura", label: "Retiro de suturas", specialty: "Cirugía / Implantes", kind: "prestacion" },
  { id: "pilar_implante", label: "Instalación de pilar de implante", specialty: "Cirugía / Implantes", kind: "implante", defaults: { implantStatus: "Implante con pilar" } },
  { id: "sondaje", label: "Sondaje periodontal", specialty: "Perio / Orto", kind: "prestacion", suggestedScope: "sextante" },
  { id: "destartraje_sub", label: "Destartraje subgingival", specialty: "Perio / Orto", kind: "destartraje", suggestedScope: "sextante", defaults: { destartrajeScope: "subgingival" } },
  { id: "mantencion_perio", label: "Mantención periodontal", specialty: "Perio / Orto", kind: "prestacion", suggestedScope: "boca" },
  { id: "control_orto", label: "Control o activación de ortodoncia", specialty: "Perio / Orto", kind: "prestacion", suggestedScope: "arcada" },
];

/** 40 prestaciones por especialidad. Las adicionales crean evolución sin inferir dibujos. */
export const EVOLVE_PRESETS: readonly EvolvePreset[] = [
  ...CORE_EVOLVE_PRESETS,
  ...Object.entries(EVOLVE_HISTORY_CATALOG).flatMap(([specialty, labels]) =>
    labels.slice(0, Math.max(0, 40 - CORE_EVOLVE_PRESETS.filter(preset => preset.specialty === specialty).length))
      .map((label, index): EvolvePreset => ({
        id: `catalogo-${Object.keys(EVOLVE_HISTORY_CATALOG).indexOf(specialty)}-${index}`,
        label,
        specialty: specialty as EvolveSpecialty,
        kind: "prestacion",
        suggestedScope: specialty === "Prótesis removible" ? "arcada"
          : specialty === "Perio / Orto" && /periodontal|periodontograma|placa|sangrado|bolsas|radicular|destartraje|gingivectomía/i.test(label) ? "sextante"
          : specialty === "Básicas" && /higiene|placa|profilaxis|fluor|integral|inicial|preventiv|dieta|tabaco|alta/i.test(label) ? "boca"
          : "tooth",
      }))),
];

export function suggestEvolveTarget(preset: EvolvePreset, tooth: number): EvolveTarget {
  if (!preset.suggestedScope || preset.suggestedScope === "tooth") return { kind: "tooth", tooth };
  const dentition = Math.floor(tooth / 10) >= 5 ? "temp" : "perm";
  const key = preset.suggestedScope === "arcada"
    ? ([1, 2, 5, 6].includes(Math.floor(tooth / 10)) ? "arc-sup" : "arc-inf")
    : preset.suggestedScope;
  const option = zoneOptions(dentition).find(item => item.key === key || item.group === key && item.teeth.includes(tooth));
  return option ? { kind: "zone", zone: zoneValue(dentition, option.key) } : { kind: "tooth", tooth };
}

/** Valida el formulario; devuelve el mensaje para el clínico o null si está listo para guardar. */
export function evolveProblem(input: EvolveInput, note: string, date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Elige la fecha en que se hizo.";
  if (date > today) return "La fecha no puede ser futura.";
  if (input.kind === "obturacion" && !input.surfaces.length) return "Marca al menos una cara obturada.";
  if (input.kind === "obturacion" && !input.material) return "Elige el material de la obturación.";
  if (input.kind === "sellante" && !input.surfaces.length) return "Marca al menos una cara sellada.";
  if (input.kind === "corona" && !input.material) return "Elige el material de la corona.";
  if (input.kind === "incrustacion" && !input.material) return "Elige el material de la incrustación.";
  if (input.kind === "puente" && !input.material) return "Elige el material del puente.";
  if (input.kind === "lesion" && !input.status) return "Elige la lesión.";
  if (input.kind === "endodoncia" && !input.status) return "Elige en qué quedó la endodoncia.";
  if (input.kind === "prestacion" && !input.label?.trim()) return "Elige una prestación.";
  if (input.kind === "nota" && !note.trim()) return "Escribe la evolución de la pieza.";
  return null;
}

/** Los guardados, en orden, que aplica el gesto. Todos llevan la fecha clínica elegida. */
export function evolveSteps(tooth: number, input: EvolveInput, date: string, note: string, status?: string): EvolveStep[] {
  const detail = note.trim().slice(0, 300);
  const meta = (title?: string) => ({ clinicalDate: date, ...(title ? { historyTitle: title } : {}), ...(detail ? { historyDetail: detail } : {}) });
  const temp = "provisional" in input && input.provisional ? " provisoria" : "";
  switch (input.kind) {
    case "obturacion":
      return input.surfaces.map(surface => ({
        action: "setToothSurface", tooth, surface,
        finding: { condition: "restored", depth: null, icdas: null, activity: null, restorationMaterial: input.material, restorationStage: PROVISIONAL.has(input.material) ? "provisional" : "definitive" },
        ...meta(`Obturación en ${faceName(surface, tooth)}`),
      }));
    case "sellante":
      return input.surfaces.map(surface => ({
        action: "setToothSurface", tooth, surface,
        finding: { condition: "sealant", depth: null, icdas: null, activity: null },
        ...meta(`Sellante en ${faceName(surface, tooth)}`),
      }));
    case "destartraje": {
      const scope = input.scope ?? "supragingival";
      return [{ action: "addToothNote", tooth, text: detail ? `Destartraje ${scope}. ${detail}` : `Destartraje ${scope} y pulido coronario`, clinicalDate: date }];
    }
    case "fluor":
      return [{ action: "addToothNote", tooth, text: detail ? `Aplicación de flúor barniz. ${detail}` : "Aplicación de flúor barniz", clinicalDate: date }];
    case "corona":
      // Sobre una pieza con implante, la corona va sobre el implante: no lo reemplaza.
      if (isImplant(status)) return [{ action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "implant", ...meta(`Corona${temp} sobre implante (${input.material})`) }];
      return [
        { action: "setToothStatus", tooth, status: "Corona", ...(input.provisional ? {} : { clearSurfaces: true }), ...meta(`Corona${temp} colocada`) },
        { action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "tooth", clinicalDate: date, historyTitle: `Corona${temp} de ${input.material}` },
      ];
    case "incrustacion": {
      const subtype = input.subtype ?? "Overlay";
      const surfaces = input.surfaces ?? [];
      const title = `${subtype}${input.provisional ? " provisorio" : ""} (${input.material})`;
      if (surfaces.length > 0) {
        return surfaces.map(surface => ({
          action: "setToothSurface", tooth, surface,
          finding: { condition: "other_restoration", depth: null, icdas: null, activity: null },
          ...meta(`${title} en ${faceName(surface, tooth)}`),
        }));
      }
      return [{ action: "addToothNote", tooth, text: detail ? `${title}. ${detail}` : title, clinicalDate: date }];
    }
    case "carilla": {
      const subtype = input.subtype ?? "Cerámica";
      const title = `Carilla vestibular${input.provisional ? " provisoria" : ""} (${subtype})`;
      return [{
        action: "setToothSurface", tooth, surface: "V",
        finding: { condition: "other_restoration", depth: null, icdas: null, activity: null },
        ...meta(title),
      }];
    }
    case "perno": {
      const subtype = input.subtype ?? "Perno fibra de vidrio";
      return [{ action: "addToothNote", tooth, text: detail ? `${subtype}. ${detail}` : `${subtype} instalado`, clinicalDate: date }];
    }
    case "puente": {
      const role = input.role ?? "Pilar de puente";
      const tempBridge = input.provisional ? " provisorio" : "";
      if (role === "Pilar de puente") {
        if (isImplant(status)) {
          return [{ action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "implant", ...meta(`Pilar de puente${tempBridge} sobre implante (${input.material})`) }];
        }
        return [
          { action: "setToothStatus", tooth, status: "Corona", ...(input.provisional ? {} : { clearSurfaces: true }), ...meta(`Pilar de puente${tempBridge}`) },
          { action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "tooth", clinicalDate: date, historyTitle: `Pilar de puente${tempBridge} de ${input.material}` },
        ];
      }
      return [{ action: "addToothNote", tooth, text: detail ? `Póntico de puente${tempBridge} (${input.material}). ${detail}` : `Póntico de puente${tempBridge} (${input.material})`, clinicalDate: date }];
    }
    case "protesis_removible": {
      const prosthesisKind = input.prosthesisKind ?? "Parcial acrílica";
      const stage = input.stage ?? "Instalación / entrega";
      return [{ action: "addToothNote", tooth, text: detail ? `Prótesis removible (${prosthesisKind}): ${stage.toLowerCase()}. ${detail}` : `Prótesis removible (${prosthesisKind}): ${stage.toLowerCase()}`, clinicalDate: date }];
    }
    case "implante": {
      // Si el implante ya estaba y solo se agrega la corona, no se registra otra instalación.
      if (isImplant(status) && input.crownMaterial) return [{ action: "setCrownDetails", tooth, material: input.crownMaterial, shade: "", foundation: "implant", ...meta(`Corona${temp} sobre implante (${input.crownMaterial})`) }];
      const steps: EvolveStep[] = [{ action: "setToothStatus", tooth, status: input.status, ...meta(input.status === "Implante" ? "Implante colocado" : "Implante con pilar") }];
      if (input.crownMaterial) steps.push({ action: "setCrownDetails", tooth, material: input.crownMaterial, shade: "", foundation: "implant", clinicalDate: date, historyTitle: `Corona${temp} sobre implante (${input.crownMaterial})` });
      return steps;
    }
    case "extraccion": {
      const steps: EvolveStep[] = [{ action: "setToothStatus", tooth, status: "Ausente", ...meta("Extracción: pieza ausente") }];
      if (input.reason !== "unknown") steps.push({ action: "setToothMissingReason", tooth, reason: input.reason, clinicalDate: date });
      return steps;
    }
    case "endodoncia":
      return [{ action: "setToothStatus", tooth, status: input.status, ...meta(input.status) }];
    case "pulido_radicular":
      return [{ action: "addToothNote", tooth, text: detail ? `Pulido radicular / curetaje periodontal. ${detail}` : "Pulido radicular / curetaje periodontal", clinicalDate: date }];
    case "ortodoncia": {
      const actionKind = input.actionKind ?? "Control / activación";
      return [{ action: "addToothNote", tooth, text: detail ? `Ortodoncia: ${actionKind.toLowerCase()}. ${detail}` : `Ortodoncia: ${actionKind.toLowerCase()}`, clinicalDate: date }];
    }
    case "lesion":
      return [{ action: "setToothStatus", tooth, status: input.status, ...meta(`Diagnóstico: ${input.status}`) }];
    case "prestacion":
      return [{ action: "addToothNote", tooth, text: detail ? `${input.label ?? "Prestación"}. ${detail}` : input.label ?? "Prestación", clinicalDate: date }];
    case "nota":
      return [{ action: "addToothNote", tooth, text: note.trim().slice(0, 400), clinicalDate: date }];
  }
}

/** Motivo por el que la pieza, en su estado actual, no admite lo elegido. Se revisa antes de crear la evolución. */
export function evolveBlocker(status: string | undefined, input: EvolveInput): string | null {
  if (input.kind === "obturacion" || input.kind === "sellante" || input.kind === "incrustacion" || input.kind === "carilla") {
    if (hasNoSurfaces(status)) return NO_SURFACES_ERROR;
    if (input.kind === "sellante" && status === "Corona") return "Una pieza con corona no tiene superficie para sellar.";
    return null;
  }
  if (input.kind === "corona" && isNotInMouth(status)) {
    return `La pieza figura «${status}»: no se puede registrar una corona. Cambia primero su estado.`;
  }
  if (input.kind === "perno") {
    if (isNotInMouth(status) || isImplant(status)) return `La pieza figura «${status}»: un perno o muñón requiere una pieza natural en boca.`;
    return null;
  }
  if (input.kind === "puente") {
    if (input.role === "Pilar de puente" && isNotInMouth(status)) return `La pieza figura «${status}»: no puede registrarse como pilar de puente. Cambia primero su estado o elige «Póntico».`;
    if (input.role === "Póntico (intermediario)" && !isNotInMouth(status)) return "Un póntico reemplaza una pieza ausente: marca primero la pieza como Ausente o elige «Pilar de puente».";
    return null;
  }
  if (input.kind === "protesis_removible") {
    if (isEruptionStatus(status)) return `La pieza figura «${status}»: no corresponde registrar una prótesis removible.`;
    return null;
  }
  if (input.kind === "destartraje" || input.kind === "fluor" || input.kind === "pulido_radicular" || input.kind === "ortodoncia") {
    if (isNotInMouth(status)) return `La pieza figura «${status}»: no está en boca para registrar este procedimiento.`;
    return null;
  }
  if (input.kind !== "lesion" && input.kind !== "endodoncia") return null;
  const blocker = lesionBlocker(status);
  return blocker ? lesionBlockedError(input.status, blocker) : null;
}

/**
 * La evolución de la ficha que acompaña al gesto. La pieza va en el título (así queda en su historial y en el filtro por pieza)
 * y lo hecho va bajo «Procedimientos realizados»; una lesión es un diagnóstico y una nota no es ninguna de las dos cosas.
 */
export function evolveNote(tooth: number, input: EvolveInput, note: string, status?: string): { title: string; body: string } {
  const fdi = `FDI ${Math.floor(tooth / 10)}.${tooth % 10}`;
  const detail = note.trim().slice(0, input.kind === "nota" ? 400 : 300);
  const done = (() => {
    switch (input.kind) {
      case "obturacion": return `obturación en ${input.surfaces.map(surface => faceName(surface, tooth)).join(", ")} (${input.material})`;
      case "sellante": return `sellante en ${input.surfaces.map(surface => faceName(surface, tooth)).join(", ")}`;
      case "destartraje": return `destartraje ${input.scope ?? "supragingival"} y pulido coronario`;
      case "fluor": return "aplicación de flúor barniz";
      // Una provisoria lo dice en la misma línea, para que el tratamiento no se dé por terminado.
      case "corona": return `${isImplant(status) ? crownOnImplant(input.material, input.provisional) : `corona${input.provisional ? " provisoria" : ""} de ${crownText(input.material)}`} colocada`;
      case "incrustacion": {
        const subtype = (input.subtype ?? "Overlay").toLowerCase();
        const surfaces = input.surfaces ?? [];
        const faces = surfaces.length ? ` en ${surfaces.map(surface => faceName(surface, tooth)).join(", ")}` : "";
        return `incrustación tipo ${subtype} ${input.provisional ? "provisoria" : "definitiva colocada"} de ${crownText(input.material)}${faces}`;
      }
      case "carilla": return `carilla vestibular (${(input.subtype ?? "Cerámica").toLowerCase()}) ${input.provisional ? "provisoria" : "definitiva colocada"}`;
      case "perno": return `${(input.subtype ?? "Perno fibra de vidrio").toLowerCase()} instalado`;
      case "puente": {
        const role = (input.role ?? "Pilar de puente").toLowerCase();
        return input.provisional
          ? `puente fijo provisorio: ${role} de ${crownText(input.material)}`
          : `se cementa el puente fijo (${role} de ${crownText(input.material)})`;
      }
      case "protesis_removible": {
        const prosthesisKind = (input.prosthesisKind ?? "Parcial acrílica").toLowerCase();
        const stage = input.stage ?? "Instalación / entrega";
        if (stage === "Instalación / entrega") return `se instala la prótesis removible (${prosthesisKind})`;
        if (stage === "Impresión / prueba") return `impresión y prueba de prótesis removible (${prosthesisKind})`;
        return `reparación de prótesis removible (${prosthesisKind})`;
      }
      case "implante":
        if (isImplant(status) && input.crownMaterial) return `${crownOnImplant(input.crownMaterial, input.provisional)} colocada`;
        return `${input.status === "Implante" ? "implante colocado" : "implante con pilar"}${input.crownMaterial ? `, con ${crownOnImplant(input.crownMaterial, input.provisional)}` : ""}`;
      case "extraccion": return isImplant(status) ? "explantación (pieza ausente)" : `extracción${input.reason === "caries" ? " por caries" : ""} (pieza ausente)`;
      case "endodoncia": return input.status.toLowerCase();
      case "pulido_radicular": return "pulido radicular / curetaje periodontal";
      case "ortodoncia": {
        const actionKind = input.actionKind ?? "Control / activación";
        return actionKind === "Entrega de contención / retenedor"
          ? "entrega de retenedor de ortodoncia"
          : `${actionKind.toLowerCase()} (ortodoncia)`;
      }
      case "lesion": return input.status;
      case "prestacion": return (input.label ?? "Prestación").toLowerCase();
      case "nota": return "";
    }
  })();
  const title = `Pieza ${fdi} · ${input.kind === "nota" ? "Evolución" : KIND_LABEL[input.kind]}`;
  if (input.kind === "nota") return { title, body: detail };
  const heading = input.kind === "lesion" ? "Diagnóstico" : "Procedimientos realizados";
  return { title, body: [`${heading}\n- ${fdi}: ${done}.`, detail && `Observaciones\n${detail}`].filter(Boolean).join("\n\n") };
}

/** Una prestación de zona produce una sola evolución; nunca asigna marcas a todas las piezas de la zona. */
export function evolveZoneNote(zone: string, input: EvolveInput, note: string): { title: string; body: string } {
  const parsed = parseZone(zone);
  if (!parsed || parsed.option.usesTeeth || !canEvolveZone(input)) throw new Error("Elige un alcance válido para esta prestación.");
  const location = zoneSummary(zone);
  const detail = note.trim().slice(0, 300);
  const procedure = input.kind === "destartraje" ? `destartraje ${input.scope}`
    : input.kind === "fluor" ? "aplicación de flúor barniz"
    : input.kind === "pulido_radicular" ? "pulido radicular / curetaje periodontal"
    : input.kind === "protesis_removible" ? `prótesis removible (${input.prosthesisKind}): ${input.stage.toLowerCase()}`
    : input.kind === "ortodoncia" ? `ortodoncia: ${input.actionKind.toLowerCase()}`
    : input.kind === "prestacion" ? input.label ?? "Prestación" : "nota clínica";
  return {
    title: `${input.kind === "prestacion" ? input.label ?? "Prestación" : KIND_LABEL[input.kind]} · ${location}`,
    body: [`Procedimientos realizados\n- ${location}: ${procedure}.`, detail && `Observaciones\n${detail}`].filter(Boolean).join("\n\n"),
  };
}

/** «Otro» solo no se entiende dentro de una frase. */
const crownText = (material: string) => (material === "Otro" ? "otro material" : material);
const crownOnImplant = (material: string, provisional?: boolean) => provisional ? `corona provisoria de ${crownText(material)} sobre implante` : `corona sobre implante de ${crownText(material)}`;
const isImplant = (status: string | undefined) => status === "Implante" || status === "Implante con pilar";

/** Resumen para la confirmación antes de guardar. */
export function evolveSummary(tooth: number, input: EvolveInput, date: string): string {
  const day = date.split("-").reverse().join("-");
  switch (input.kind) {
    case "obturacion": return `obturación en ${input.surfaces.map(surface => faceName(surface, tooth)).join(", ")} (${input.material}), fechada ${day}`;
    case "sellante": return `sellante en ${input.surfaces.map(surface => faceName(surface, tooth)).join(", ")}, fechado ${day}`;
    case "destartraje": return `destartraje ${input.scope ?? "supragingival"}, fechado ${day}`;
    case "fluor": return `flúor barniz, fechado ${day}`;
    case "corona": return `corona${input.provisional ? " provisoria" : ""} de ${crownText(input.material)}, fechada ${day}`;
    case "incrustacion": return `${(input.subtype ?? "Overlay").toLowerCase()}${input.provisional ? " provisorio" : ""} de ${crownText(input.material)}, fechado ${day}`;
    case "carilla": return `carilla vestibular (${(input.subtype ?? "Cerámica").toLowerCase()}), fechada ${day}`;
    case "perno": return `${(input.subtype ?? "Perno fibra de vidrio").toLowerCase()}, fechado ${day}`;
    case "puente": return `${(input.role ?? "Pilar de puente").toLowerCase()}${input.provisional ? " provisorio" : ""} de ${crownText(input.material)}, fechado ${day}`;
    case "protesis_removible": return `prótesis removible ${(input.prosthesisKind ?? "Parcial acrílica").toLowerCase()} (${(input.stage ?? "Instalación / entrega").toLowerCase()}), fechada ${day}`;
    case "implante": return `${input.status.toLowerCase()}${input.crownMaterial ? ` con corona${input.provisional ? " provisoria" : ""} de ${crownText(input.crownMaterial)}` : ""}, fechado ${day}`;
    case "extraccion": return `extracción (pieza ausente), fechada ${day}`;
    case "endodoncia": return `${input.status.toLowerCase()}, fechado ${day}`;
    case "pulido_radicular": return `pulido radicular, fechado ${day}`;
    case "ortodoncia": return `${(input.actionKind ?? "Control / activación").toLowerCase()}, fechado ${day}`;
    case "lesion": return `${input.status}, fechado ${day}`;
    case "prestacion": return `${input.label ?? "Prestación"}, fechado ${day}`;
    case "nota": return `nota de evolución, fechada ${day}`;
  }
}

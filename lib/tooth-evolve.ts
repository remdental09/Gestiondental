/**
 * «Evolucionar la pieza» a mano: el clínico registra qué se hizo en una pieza ya diagnosticada (obturación, corona, implante,
 * extracción, endodoncia, lesión o solo una nota), con su fecha. Aquí se traduce ese gesto a los guardados que el odontograma ya conoce,
 * para que cada paso deje su hito fechado y la película de la pieza gane una etapa. Lógica pura.
 */
import { faceName } from "./tooth-story.ts";
import { NO_SURFACES_ERROR, hasNoSurfaces, isNotInMouth, lesionBlockedError, lesionBlocker } from "./tooth-status.ts";
import type { OdontogramSurface } from "../app/clinical-data.ts";

export const EVOLVE_MATERIALS = ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"] as const;
export const CROWN_MATERIALS = ["Zirconio", "Disilicato", "Metal cerámica", "Resina", "Otro"] as const;
const PROVISIONAL = new Set(["Cavit", "IRM", "Eugenato"]);

export type EvolveInput =
  | { kind: "obturacion"; surfaces: OdontogramSurface[]; material: string }
  | { kind: "corona"; material: string; provisional?: boolean }
  | { kind: "implante"; status: "Implante" | "Implante con pilar"; crownMaterial?: string; provisional?: boolean }
  | { kind: "extraccion"; reason: "caries" | "other" | "unknown" }
  | { kind: "endodoncia"; status: string }
  | { kind: "lesion"; status: string }
  | { kind: "nota" };

export type EvolveStep = { action: string; [key: string]: unknown };

export const KIND_LABEL: Record<EvolveInput["kind"], string> = { obturacion: "Obturación", corona: "Corona", implante: "Implante", extraccion: "Extracción (pieza ausente)", endodoncia: "Endodoncia", lesion: "Lesión apical o fractura", nota: "Solo una nota" };

/** Valida el formulario; devuelve el mensaje para el clínico o null si está listo para guardar. */
export function evolveProblem(input: EvolveInput, note: string, date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Elige la fecha en que se hizo.";
  if (date > today) return "La fecha no puede ser futura.";
  if (input.kind === "obturacion" && !input.surfaces.length) return "Marca al menos una cara obturada.";
  if (input.kind === "obturacion" && !input.material) return "Elige el material de la obturación.";
  if (input.kind === "corona" && !input.material) return "Elige el material de la corona.";
  if (input.kind === "lesion" && !input.status) return "Elige la lesión.";
  if (input.kind === "endodoncia" && !input.status) return "Elige en qué quedó la endodoncia.";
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
    case "corona":
      // Sobre una pieza con implante, la corona va sobre el implante: no lo reemplaza.
      if (isImplant(status)) return [{ action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "implant", ...meta(`Corona${temp} sobre implante (${input.material})`) }];
      return [
        { action: "setToothStatus", tooth, status: "Corona", ...meta(`Corona${temp} colocada`) },
        { action: "setCrownDetails", tooth, material: input.material, shade: "", foundation: "tooth", clinicalDate: date, historyTitle: `Corona${temp} de ${input.material}` },
      ];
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
    case "lesion":
      return [{ action: "setToothStatus", tooth, status: input.status, ...meta(`Diagnóstico: ${input.status}`) }];
    case "nota":
      return [{ action: "addToothNote", tooth, text: note.trim().slice(0, 400), clinicalDate: date }];
  }
}

/** Motivo por el que la pieza, en su estado actual, no admite lo elegido. Se revisa antes de crear la evolución. */
export function evolveBlocker(status: string | undefined, input: EvolveInput): string | null {
  if (input.kind === "obturacion" && hasNoSurfaces(status)) return NO_SURFACES_ERROR;
  if (input.kind === "corona" && isNotInMouth(status)) return `La pieza figura «${status}»: no se puede registrar una corona. Cambia primero su estado.`;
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
      // Una provisoria lo dice en la misma línea, para que el tratamiento no se dé por terminado.
      case "corona": return `${isImplant(status) ? crownOnImplant(input.material, input.provisional) : `corona${input.provisional ? " provisoria" : ""} de ${crownText(input.material)}`} colocada`;
      case "implante":
        if (isImplant(status) && input.crownMaterial) return `${crownOnImplant(input.crownMaterial, input.provisional)} colocada`;
        return `${input.status === "Implante" ? "implante colocado" : "implante con pilar"}${input.crownMaterial ? `, con ${crownOnImplant(input.crownMaterial, input.provisional)}` : ""}`;
      case "extraccion": return isImplant(status) ? "explantación (pieza ausente)" : `extracción${input.reason === "caries" ? " por caries" : ""} (pieza ausente)`;
      case "endodoncia": return input.status.toLowerCase();
      case "lesion": return input.status;
      case "nota": return "";
    }
  })();
  const title = `Pieza ${fdi} · ${input.kind === "nota" ? "Evolución" : KIND_LABEL[input.kind]}`;
  if (input.kind === "nota") return { title, body: detail };
  const heading = input.kind === "lesion" ? "Diagnóstico" : "Procedimientos realizados";
  return { title, body: [`${heading}\n- ${fdi}: ${done}.`, detail && `Observaciones\n${detail}`].filter(Boolean).join("\n\n") };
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
    case "corona": return `corona${input.provisional ? " provisoria" : ""} de ${crownText(input.material)}, fechada ${day}`;
    case "implante": return `${input.status.toLowerCase()}${input.crownMaterial ? ` con corona${input.provisional ? " provisoria" : ""} de ${crownText(input.crownMaterial)}` : ""}, fechado ${day}`;
    case "extraccion": return `extracción (pieza ausente), fechada ${day}`;
    case "endodoncia": return `${input.status.toLowerCase()}, fechada ${day}`;
    case "lesion": return `${input.status}, fechada ${day}`;
    case "nota": return `nota de evolución, fechada ${day}`;
  }
}

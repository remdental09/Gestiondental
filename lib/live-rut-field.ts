import { cleanRutValue, isValidChileanRut } from "./patient-document.ts";

export const rutCue = /\b(?:r\.?\s*u\.?\s*[tn]|root|rol\s+[uú]nico\s+(?:tributario|nacional))\b/iu;

// Solo la identificación del paciente. No redirigir "RUT del tutor", empresa, etc.
export function patientRutLabel(label: unknown): boolean {
  return typeof label === "string" && /^(?:(?:el|su)\s+)?(?:rol\s+[uú]nico\s+(?:tributario|nacional)|(?:rol\s+)?(?:root|r\.?\s*u\.?\s*[tn]\.?)(?:\s*\/\s*r\.?\s*u\.?\s*[tn]\.?)?)(?:\s+del\s+paciente)?$/iu.test(label.trim());
}

export function sameRut(expected: string, actual: unknown): boolean {
  return typeof actual === "string" && isValidChileanRut(expected) && cleanRutValue(actual) === cleanRutValue(expected);
}

export function intakeRutProblem(requested: number, selected: number | null | undefined, patient: {id:number;rut?:string|null} | undefined, rut: string) {
  if (!patient || requested !== selected || patient.id !== requested)
    return "No hay un ingreso activo para esta ficha. Abre la ficha correcta antes de ingresar el RUT.";
  if (!isValidChileanRut(rut)) return "Revisa el RUT y su dígito verificador.";
  if (patient.rut && !sameRut(rut, patient.rut))
    return "La ficha ya tiene otro documento. Verifica la identidad antes de cambiarlo.";
}

/**
 * ¿La caja acepta otra cosa además del RUT? «Buscar paciente por nombre o RUT», «Nombre o RUT», «Buscar paciente por
 * nombre, RUT, pasaporte o teléfono». Antes se exigía un RUT válido y Niza no podía buscar por nombre (registro del 21-dic-2026).
 */
export function mixedRutLabel(label: unknown): boolean {
  if (typeof label !== "string") return false;
  const plain = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return /\b(?:rut|run)\b/.test(plain) && /\b(?:busca\w*|nombre|pasaporte|telefono|correo|documento)\b/.test(plain);
}

import { normalizePatientName, storedNameMatchScore } from "../app/patient-identity.ts";
import { formatFdiTooth } from "./tooth-numbering.ts";
import { spokenTooth } from "./live-chart.ts";
import { clearMobileClinicalOffers } from "./live-voice-confirm.ts";

type Args = Record<string, unknown>;
type Patient = { id: number; name: string; scope: number; /** Se siguió hablando durante la búsqueda: vale solo si Niza repite este identificador exacto. */ explicit?: boolean; identityRut?: string; identityBirthDate?: string };
type Decision = { args: Args; problem?: { blocked: true; message: string }; directId?: number; recordSignal?: "record_identity" | "record_changed" };
const reads = new Set(["get_patient_record","get_evolution","list_patient_evolutions","get_dental_chart","read_patient_anamnesis"]);
const review = new Set(["structure_clinical_evolution","get_clinical_review_plan","amend_clinical_review","save_clinical_review",
  "get_clinical_review_status","get_current_evolution_draft","revise_current_draft","save_reviewed_evolution","append_clinical_evolution","revise_existing_evolution","remove_existing_evolution"]);
const chart = new Set(["mark_teeth","set_tooth_status","set_tooth_surface","save_periodontal_exam"]);

/** Las mismas reglas clínicas en cualquier teléfono. El audio se configura aparte.
 * Chat y escritorio conservan su control de ficha y sus propias confirmaciones. */
export function createMobileClinicalScope(mobile: boolean, floating: boolean, chat: boolean) {
  return mobile && floating && !chat ? new MobileClinicalScope() : undefined;
}

/** La navegación y el marcado comparten el mismo analizador. Los endpoints de bajo nivel ya reciben FDI compacto. */
export function mobileTooth(value: unknown, numbering?: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let token = String(value).trim().toLowerCase().replace(/^pieza\s+/,"");
  const tag = /^(fdi|chile|chilena|nacional|universal)\s+/.exec(token);
  if (tag) {
    const system = ["chilena","nacional"].includes(tag[1]) ? "chile" : tag[1];
    if (numbering != null && numbering !== system) return null;
    numbering = system;
    token = token.slice(tag[0].length);
  }
  const digits = ["","uno","dos","tres","cuatro","cinco","seis","siete","ocho"];
  token = token.replace(/\b(uno|dos|tres|cuatro|cinco|seis|siete|ocho)\b/g, word => String(digits.indexOf(word)));
  if (numbering === "universal") {
    const position = Number(token);
    if (!/^\d{1,2}$/.test(token) || position < 1 || position > 32) return null;
    // En Universal los dos cuadrantes inferiores están invertidos respecto de Chile.
    return spokenTooth(position <= 16 ? position : 49 - position,"chile");
  }
  if (numbering != null && numbering !== "fdi" && numbering !== "chile") return null;
  if (numbering === "chile" && /[.,]|punto/.test(token)) return null;
  if (numbering == null && /^\d{2}$/.test(token) && Number(token)>32) numbering="fdi";
  return spokenTooth(token,numbering);
}

/** Una instancia por canal de voz. Ningún dato de identidad se persiste. */
export class MobileClinicalScope {
  private selected?: Patient;
  private searched = false;
  /** Se bloqueó un trabajo clínico por falta de identidad: la próxima búsqueda se verifica, diga lo que diga la frase. */
  needsIdentity = false;
  constructor() { this.reset(); this.searched = false; }
  reset() {
    this.selected = undefined;
    this.searched = true;
    clearMobileClinicalOffers();
  }
  sameName(id:number, name?:string) {
    return !!name && this.selected?.id === id && normalizePatientName(this.selected.name) === normalizePatientName(name);
  }
  handles(name: string) {
    return name === "open_patient_record" || reads.has(name) || review.has(name) || chart.has(name);
  }
  found(data: unknown, scope: number, explicit = false) {
    this.reset();
    if (!data || typeof data !== "object") return;
    const result = data as Args;
    if (result.error || result.foundInApp===false || !["name","rut","birth"].includes(String(result.mobileIdentified)) || result.needsClarification || result.matchCount !== 1 ||
        !Array.isArray(result.matches) || result.matches.length !== 1) return;
    const row = result.matches[0] as Args;
    if (typeof row?.id !== "number" || !Number.isSafeInteger(row.id) || row.id <= 0 ||
        typeof row.name !== "string" || !row.name.trim()) return;
    this.needsIdentity = false;
    this.selected = {id: row.id, name: row.name, scope, ...(explicit ? {explicit} : {}),
      ...(result.mobileIdentified === "rut" && typeof row.rut === "string" ? {identityRut:row.rut} : {}),
      ...(result.mobileIdentified === "birth" && typeof row.birthDate === "string" ? {identityBirthDate:row.birthDate} : {})};
    return row.id;
  }
  // Solo se renueva el alcance después de verificar la navegación a la ficha solicitada.
  arrived(id: number, scope: number, name?: string) {
    if (this.selected?.id === id && (!name || normalizePatientName(this.selected.name) === normalizePatientName(name))) {
      this.selected.scope = scope;
      delete this.selected.explicit;
    } else if (!this.searched && name && normalizePatientName(name)) {
      this.selected = {id,name,scope};
    } else this.reset();
  }
  resolve(name: string, args: Args, scope: number, visibleId?: number): Decision {
    const block = (message: string, recordSignal?: Decision["recordSignal"]): Decision =>
      ({args,problem:{blocked:true,message},recordSignal});
    const identify = "Identifica la ficha con find_patient usando el nombre que dijo el profesional. No le pidas RUT ni fecha de nacimiento por tu cuenta: solo haz la pregunta que devuelva find_patient. Conserva el relato.";
    if (!this.handles(name)) return {args};
    if (this.selected && this.selected.scope !== scope) {
      this.reset();
      return block(identify, "record_changed");
    }
    const patient = this.selected;
    const open = name === "open_patient_record";
    if (!patient && (!open || this.searched)) {
      this.needsIdentity = true;
      return block(identify, "record_identity");
    }
    const missing = args.patientId == null || args.patientId === "";
    if (patient?.explicit && missing) {
      this.needsIdentity = true;
      return block(identify, "record_identity");
    }
    if (patient && !missing && patient.id !== args.patientId)
      return block("El identificador no corresponde al paciente consultado. Para cambiar de paciente usa find_patient.");
    if (open && args.tooth !== undefined) {
      const tooth = mobileTooth(args.tooth,args.numbering);
      if (!tooth) return block("Aclara la pieza y si la numeración es chilena o FDI.");
      args = {...args,tooth:formatFdiTooth(tooth),numbering:"fdi"};
    }
    if (!patient) return {args};
    if (missing && !reads.has(name) && !open && visibleId !== undefined && visibleId !== patient.id)
      return block("Hay otra ficha en edición. Usa el patientId explícito de la búsqueda verificada y conserva el formulario.");
    const resolved: Args = {...args,patientId:patient.id};
    if ((args.identityRut && patient.identityRut && String(args.identityRut).replace(/[^0-9k]/gi,"").toUpperCase() !== patient.identityRut) ||
        (args.identityBirthDate && patient.identityBirthDate && args.identityBirthDate !== patient.identityBirthDate))
      return block(identify);
    if (args.fullName && !storedNameMatchScore(args.fullName,patient.name)) return block(identify);
    if (reads.has(name) || open) return {args:resolved,directId:patient.id};
    if (chart.has(name) || name === "structure_clinical_evolution" || name === "append_clinical_evolution") {
      resolved.fullName = patient.name;
      if (patient.identityRut) resolved.identityRut = patient.identityRut;
      if (patient.identityBirthDate) resolved.identityBirthDate = patient.identityBirthDate;
    }
    return {args:resolved};
  }
}

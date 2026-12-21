import { fold } from "./dictation/spoken.ts";
import { spokenRut, spokenVerifier, type SpokenRut } from "./live-patient-intake.ts";

type Args = Record<string, unknown>;
type Evidence = { turn: number; scope: string; body?: string; rut?: string; awaiting?: boolean };
type RutQuestion = { needsRutClarification: true; nextQuestion: string; message: string };
type Result = { args: Args; question?: RutQuestion };

const cue = /\b(?:r\.?\s*u\.?\s*[tn]\.?|root)\b/iu;
const rutLabel = (label: unknown) => typeof label === "string" && cue.test(label);
const affirmative = (text: string) => /^(?:si|correcto|correcta|exacto|exactamente|asi es|esta bien|confirmo|ok)(?:[, ]+(?:es correcto|correcto|confirmo|adelante|guardalo|guardala|guarda))?[.!\s]*$/u.test(fold(text).trim());
export function looksLikeRut(value: unknown): boolean {
  return typeof value === "string" && !!value.trim() && (cue.test(value) || /^[\d. ,;\-–—k]+$/iu.test(value.trim()) || spokenRut(value).status !== "unclear");
}

/** Extrae solo lo realmente transcrito y nunca busca trozos válidos dentro de una serie inválida. */
function sourceRut(text: string): SpokenRut {
  const value = fold(text).trim();
  const matches = [...value.matchAll(/\b(?:r\.?\s*u\.?\s*[tn]\.?|root)\b/giu)];
  const raw = matches.length ? value.slice(matches[0].index!) : value.replace(/^(?:busca(?:me)?|encuentra|consulta|abre)\s+(?:(?:al|el|la|por)\s+)?/u, "");
  // Los otros campos empiezan por sus rótulos, no por el número que el modelo eligió.
  const part = raw.split(/\s*[,;]?\s+(?:y\s+)?(?:su\s+)?(?:telefono|celular|correo|email|fecha de nacimiento|nacimiento|direccion|profesion|ocupacion|motivo)\b/u, 1)[0]
    .replace(/\s*(?:,?\s+y\s+)?(?:guardalo|guardala|guardar|por favor)[.!\s]*$/u, "").trim();
  return spokenRut(part);
}
const ask = (nextQuestion: string): RutQuestion => ({ needsRutClarification: true, nextQuestion, message: nextQuestion + " No inventes cifras ni continúes con ese documento hasta aclararlo." });

/** Estado efímero por sesión. No guarda ni transmite transcripciones fuera del flujo actual. */
export class LiveRutGuard {
  private evidence?: Evidence;
  private intakeName?: string;
  clear() { this.evidence = undefined; this.intakeName = undefined; }

  check(name: string, args: Args, turn: number, transcript: string, final: boolean, screenPatient?: number, voice = false): Result {
    const direct = name === "fill_new_patient_form" || name === "update_patient_contact";
    const search = name === "find_patient" || name === "select_engine";
    const field = name === "fill_field" && rutLabel(args.label);
    const identity = !direct && !search && !field && typeof args.identityRut === "string" && cue.test(transcript);
    if (!direct && !search && !field && !identity) return { args };
    if (direct && !cue.test(transcript) && (args.documentType === "pasaporte" || args.documentType === "extranjero" || /\bpasaporte\b/iu.test(String(args.rut ?? "")))) return { args };
    const key = direct ? "rut" : field ? "text" : identity ? "identityRut" : name === "find_patient" ? "query" : "patient";
    const raw = args[key];
    const scope = name === "fill_new_patient_form" ? "intake" : search ? "search" : `${name}:${args.patientId ?? screenPatient ?? ""}`;
    let prior = this.evidence?.scope === scope && turn >= this.evidence.turn && turn - this.evidence.turn <= 1 ? this.evidence : undefined;
    if (name === "fill_new_patient_form" && typeof args.name === "string" && args.name.trim()) {
      const nextName = fold(args.name).trim();
      if (this.intakeName && this.intakeName !== nextName) { this.evidence = undefined; prior = undefined; }
      this.intakeName = nextName;
    }
    if (name === "select_engine" && typeof raw !== "string") return { args };
    if (name === "fill_new_patient_form" && (args.resume === true || Array.isArray(args.skip) && args.skip.includes("rut") || args.save === true && !raw && !cue.test(transcript) && !prior?.awaiting && !(prior?.body && spokenVerifier(transcript) !== null))) {
      if (args.resume !== true) this.clear();
      return { args };
    }
    const parsed = sourceRut(transcript);
    const targetsRut = direct ? typeof raw === "string" && !!raw.trim() || cue.test(transcript) && parsed.status !== "unclear" || !!prior?.body && spokenVerifier(transcript) !== null || !!prior?.awaiting && affirmative(transcript)
      : identity || field || looksLikeRut(raw) || cue.test(transcript) && parsed.status !== "unclear" || !!prior?.body && spokenVerifier(transcript) !== null || !!prior?.awaiting && affirmative(transcript);
    if (!targetsRut) return { args };
    if (!final) return { args, question: ask("No llegó el RUT completo. ¿Puedes repetirlo con guion y dígito verificador?") };

    const apply = (rut: string): Result => {
      this.evidence = { scope, turn, rut };
      return { args: { ...args, [key]: rut, ...(direct ? { documentType: "rut" } : {}) } };
    };
    if (prior?.awaiting && prior.rut && turn === prior.turn + 1 && affirmative(transcript)) return apply(prior.rut);
    // Confirmación de contacto: solo reutiliza el valor verificado en el turno anterior y el mismo destinatario.
    if (prior?.rut && !prior.awaiting && affirmative(transcript) && typeof raw === "string" && spokenRut(raw).status === "ok" && (spokenRut(raw) as {rut?:string}).rut === prior.rut) return apply(prior.rut);
    const dv = prior?.body && turn === prior.turn + 1 ? spokenVerifier(transcript) : null;
    const result = dv && prior?.body ? spokenRut(prior.body + "-" + dv) : parsed;
    if (result.status === "ok") {
      // El ingreso por voz puede guardar al avanzar. Una lectura breve evita aceptar
      // transcripciones válidas por casualidad, incluso si el modelo oyó lo mismo.
      if (voice && name === "fill_new_patient_form" && !(prior?.rut === result.rut && !prior.awaiting)) {
        this.evidence = { scope, turn, rut: result.rut, awaiting: true };
        return { args, question: ask(`Entendí ${result.rut}. ¿Es correcto?`) };
      }
      // Si el modelo y la transcripción discrepan, solo la confirmación del usuario resuelve la discrepancia.
      const proposal = typeof raw === "string" ? spokenRut(raw) : null;
      if (proposal?.status === "ok" && proposal.rut !== result.rut && !dv) {
        this.evidence = { scope, turn, rut: result.rut, awaiting: true };
        return { args, question: ask(`Entendí ${result.rut}. ¿Es correcto?`) };
      }
      return apply(result.rut);
    }
    if (result.status === "missing_dv") {
      this.evidence = { scope, turn, body: result.heard };
      return { args, question: ask(`Entendí ${result.heard}. ¿Qué dígito va después del guion?`) };
    }
    this.clear();
    if (result.status === "ambiguous") return { args, question: ask(`¿El RUT completo es ${result.candidate} o ${result.heard} es el cuerpo? Indícame dónde va el guion.`) };
    if (result.status === "invalid" || result.status === "confirm") return { args, question: ask(`El RUT ${result.status === "invalid" ? result.heard : result.candidate} no valida. ¿Puedes repetirlo cifra por cifra, con el guion?`) };
    return { args, question: ask("No pude comprobar el RUT con lo que dijiste. Repítelo cifra por cifra, con guion y dígito verificador.") };
  }
}

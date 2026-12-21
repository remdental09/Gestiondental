import { rutCue } from "./live-rut-field.ts";
import { fold, isNumberWord } from "./dictation/spoken.ts";
import { spokenPhone } from "./live-patient-intake.ts";
import { affirmative, negative } from "./live-rut-guard.ts";

// El teléfono dictado a Niza, con la misma técnica del RUT (Luis, 21-dic-2026): lo que Niza repite manda y se escribe en
// el acto; si lo dictó con pausas se unen las frases recientes; solo se pregunta si lo transcrito es claramente OTRO
// número. A diferencia del RUT no hay dígito verificador: solo se une si resulta exactamente un celular chileno.

type Args = Record<string, unknown>;
type PhoneQuestion = { needsPhoneClarification: true; nextQuestion: string; message: string };
type Result = { args: Args; question?: PhoneQuestion };

const PHONE_CUE = /\b(?:telefono|celular|fono|movil|whatsapp)\b/gu;
const NEXT_FIELD = /[\s,;.]+(?:y\s+)?(?:su\s+)?(?:r\.?u\.?[tn]|correo|email|mail|fecha|nacimiento|nacio|direccion|profesion|ocupacion|motivo|nombre)\b/u;
const LEAD = /^(?:[\s,.:;¡!¿?]+|(?:ya|si|no|es|el|su|ese|este|del|de|paciente|contacto|numero|anota|bueno|perdon|digo|seria|dale|ok)\b)+/u;
const TAIL = /[\s,.;:!?]*(?:(?:por favor|gracias|listo|guardalo|guardala|eso es|nada mas)[\s,.;:!?]*)*$/u;

/** La parte de la frase que es un teléfono, o null si trae otra cosa (un RUT, una fecha, un nombre). */
function phonePart(text: string): { part: string; cued: boolean } | null {
  const value = fold(text);
  const cue = [...value.matchAll(PHONE_CUE)].at(-1);
  if (!cue && rutCue.test(value)) return null;
  const part = (cue ? value.slice(cue.index + cue[0].length).split(NEXT_FIELD, 1)[0] : value).replace(LEAD, "").replace(TAIL, "");
  if (!part || /\d{2}\s*-\s*[\dk]$/u.test(part)) return null; // «…601-3» es un RUT
  const words = part.replace(/[+(),;:.\-]/gu, " ").split(/\s+/u).filter(Boolean);
  return words.length && words.every(word => /^\d+$/u.test(word) || isNumberWord(word) || /^(?:y|mas|doble|triple)$/u.test(word)) ? { part, cued: !!cue } : null;
}
const parsed = (text: string) => { const result = spokenPhone(text); return "phone" in result ? result.phone : null; };
const mobile = (text: string) => { const phone = parsed(text); return phone && /^\+569\d{8}$/u.test(phone) ? phone : null; };

function heardPhone(transcript: string): string | null {
  const own = phonePart(transcript);
  // Sin la palabra «teléfono» solo cuenta un celular: nueve cifras cualesquiera podrían ser un RUT sin guion.
  return own && (own.cued ? parsed(own.part) : mobile(own.part));
}
function joinedPhone(transcript: string, previous: string[]): string | null {
  const own = phonePart(transcript);
  if (!own) return null;
  let joined = own.part;
  for (const text of [...previous].reverse()) {
    const piece = phonePart(text);
    if (!piece) return null;
    joined = piece.part + ", " + joined;
    const phone = mobile(joined);
    if (phone) return phone;
  }
  return null;
}
const spoken = (phone: string) => phone.replace(/^\+56(\d)(\d{4})(\d{4})$/u, "$1 $2 $3");
const ask = (nextQuestion: string): PhoneQuestion => ({ needsPhoneClarification: true, nextQuestion, message: nextQuestion + " No inventes cifras; al aclararlo, repite la llamada con los mismos datos y el teléfono." });

/** Estado efímero por sesión: solo el número por el que se preguntó. */
export class LivePhoneGuard {
  private pending?: { scope: string; turn: number; phone: string };
  private rejected?: { scope: string; phone: string };
  clear() { this.pending = undefined; this.rejected = undefined; }

  check(name: string, args: Args, turn: number, transcript: string, screenPatient?: number, previous: string[] = []): Result {
    if (name !== "fill_new_patient_form" && name !== "update_patient_contact") return { args };
    const raw = typeof args.phone === "string" ? args.phone.trim() : "";
    const scope = name === "fill_new_patient_form" ? "intake" : `contact:${args.patientId ?? screenPatient ?? ""}`;
    const pending = this.pending?.scope === scope && turn > this.pending.turn && turn - this.pending.turn <= 1 ? this.pending : undefined;
    const apply = (phone: string): Result => { this.clear(); return { args: { ...args, phone } }; };
    const heard = heardPhone(transcript);
    if (pending) {
      if (affirmative(transcript)) return apply(pending.phone);
      if (heard) return apply(heard);
      if (negative(transcript)) {
        this.pending = undefined;
        this.rejected = { scope, phone: pending.phone };
        return { args, question: ask("Entendido. Dime el teléfono de nuevo.") };
      }
    }
    if (!raw) return { args };
    const proposed = parsed(raw);
    if (proposed) {
      if (!heard || heard === proposed || this.rejected?.scope === scope && this.rejected.phone === heard) return apply(proposed);
      this.pending = { scope, turn, phone: heard };
      return { args, question: ask(`Entendí ${spoken(heard)}. ¿Es correcto?`) };
    }
    const phone = heard ?? joinedPhone(transcript, previous);
    if (phone) return apply(phone);
    // En el ingreso, el formulario escribe los demás datos y pregunta por el teléfono; en una ficha existente se pregunta aquí.
    const result = spokenPhone(raw);
    return name === "update_patient_contact" && "problem" in result ? { args, question: ask(result.problem + " ¿Me lo repites completo?") } : { args };
  }
}

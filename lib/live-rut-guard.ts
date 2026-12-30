import { mixedRutLabel, rutCue as cue, sameRut } from "./live-rut-field.ts";
import type { AttachmentDecision } from "./niza-attachment-intake.ts";
import { fold, isNumberWord, numberRuns } from "./dictation/spoken.ts";
import { spokenRut, spokenVerifier, type SpokenRut } from "./live-patient-intake.ts";

type Args = Record<string, unknown>;
type Evidence = { turn: number; scope: string; body?: string; rut?: string; awaiting?: boolean };
type RutQuestion = { needsRutClarification: true; nextQuestion: string; message: string };
type Result = { args: Args; question?: RutQuestion };

const rutLabel = (label: unknown) => typeof label === "string" && cue.test(label) && !mixedRutLabel(label);
// «sí, está bien», «ya», «dale», «correcto, sí», «así es»: respuestas cortas a «¿Es correcto?». Cualquier cifra,
// «no», «pero» o «espera» deja de ser un sí (puede venir una corrección).
const YES_START = /^(?:si+p?|ya|yes|correct[oa]|exact[oa]|exactamente|asi(?:\s+es)?|esta\s+bien|bien|ok(?:ay|ey)?|oka|vale|dale|perfecto|eso(?:\s+es)?|ese(?:\s+es)?|es\s+ese|afirmativo|confirm(?:o|ado)|claro|listo|de\s+acuerdo)\b/u;
const NOT_YES = /\b(?:no|pero|espera|aguarda|cambia|corrige|mal|incorrect[oa]|equivocad[oa]|error|otro|otra|falta)\b/u;
export const affirmative = (text: string) => {
  const value = fold(text).replace(/[¡!¿?.,;:]+/gu, " ").replace(/\s+/g, " ").trim();
  return !!value && value.split(" ").length <= 8 && YES_START.test(value) && !NOT_YES.test(value) && !/\d/u.test(value) && !numberRuns(value).length;
};
export const negative = (text: string) => /^(?:no|nop|incorrect[oa]|equivocad[oa]|esta\s+mal|mal)\b/u.test(fold(text).replace(/[¡!¿?.,;:]+/gu, " ").trim());
export function looksLikeRut(value: unknown): boolean {
  return typeof value === "string" && !!value.trim() && (cue.test(value) || /^[\d. ,;\-–—k]+$/iu.test(value.trim()) || spokenRut(value).status !== "unclear");
}

// Palabras que pueden formar parte de un RUT dicho: cifras, números en palabras, separadores y el verificador.
const RUT_WORD = /^(?:[\d.,\-]*\d[\d.,\-]*(?:-?[\dk])?|k|ka|guion|raya|menos|digito|verificador|punto|puntos|millon|millones|mil|y|-)$/u;
const rutWord = (word: string) => RUT_WORD.test(word) || isNumberWord(word);
const EDGE = /^(?:y|guion|raya|menos|digito|verificador|punto|puntos|-)$/u;

/**
 * Tramos seguidos de palabras «de RUT» dentro de la frase, en orden («Es el 15.625.601-3», «Ya, quince millones…
 * guion tres», «Ingresa a Juan Pérez, 15, 625, 601-3»). Cada tramo se lee completo: nunca se recorta para que valide.
 */
function rutSpans(text: string): string[] {
  const words = [...text.matchAll(/\S+/gu)].map(m => ({ start: m.index!, end: m.index! + m[0].length, word: m[0].replace(/^[¡¿"'«(]+|[.,;:!?"'»)]+$/gu, "") }));
  const spans: string[] = [];
  for (let i = 0; i < words.length;) {
    if (!rutWord(words[i].word) || EDGE.test(words[i].word)) { i++; continue; }
    let j = i;
    while (j + 1 < words.length && rutWord(words[j + 1].word)) j++;
    // «ka» o «verificador» al final sí cuentan; un «y» o «guion» suelto al final no se recorta del tramo (missing_dv lo pregunta).
    while (j > i && words[j].word === "y") j--;
    spans.push(text.slice(words[i].start, words[j].end));
    i = j + 1;
  }
  return spans;
}

/** Extrae solo lo realmente transcrito y nunca busca trozos válidos dentro de una serie inválida. */
function sourceRut(text: string): SpokenRut {
  const value = fold(text).trim();
  const matches = [...value.matchAll(new RegExp(cue.source, "giu"))];
  const raw = matches.length ? value.slice(matches[0].index!) : value.replace(/^(?:busca(?:me)?|encuentra|consulta|abre)\s+(?:(?:al|el|la|por)\s+)?/u, "");
  // Los otros campos empiezan por sus rótulos, no por el número que el modelo eligió.
  const part = raw.split(/\s*[,;]?\s+(?:y\s+)?(?:su\s+)?(?:telefono|celular|correo|email|fecha de nacimiento|nacimiento|direccion|profesion|ocupacion|motivo)\b/u, 1)[0]
    .replace(/\s*(?:,?\s+y\s+)?(?:guardalo|guardala|guardar|por favor)[.!\s]*$/u, "").trim();
  const whole = spokenRut(part);
  if (whole.status !== "unclear") return whole;
  // La frase trae otras palabras («sí», «es el», el nombre del paciente…): se lee el primer tramo numérico que sea un RUT.
  for (const span of rutSpans(part)) {
    const result = spokenRut(span);
    if (result.status !== "unclear") return result;
  }
  return whole;
}
/**
 * El RUT dictado con pausas («quince millones…» · «…seiscientos uno» · «guion tres») llega como varias frases
 * cortas. Si la última no basta, se lee junto con las anteriores recientes; solo vale si la unión completa valida.
 */
function joinedRut(transcript: string, previous: string[]): SpokenRut {
  const own = sourceRut(transcript);
  if (own.status === "ok") return own;
  for (let count = 1; count <= previous.length; count++) {
    const joined = sourceRut([...previous.slice(-count), transcript].join(" "));
    if (joined.status === "ok") return joined;
  }
  return own;
}
const ask = (nextQuestion: string): RutQuestion => ({ needsRutClarification: true, nextQuestion, message: nextQuestion + " No inventes cifras ni continúes con ese documento hasta aclararlo." });

/** Estado efímero por sesión. No guarda ni transmite transcripciones fuera del flujo actual. */
export class LiveRutGuard {
  private evidence?: Evidence;
  private intakeName?: string;
  clear() { this.evidence = undefined; this.intakeName = undefined; }

  // Solo adelanta lecturas nominales. Reevaluar antes de salir por si llega un RUT parcial.
  transcriptWaitMs(name:string,args:Args,turn:number,heard:string):number {
    if(typeof args.identityRut==="string")return 6000;
    if(name==="select_engine" && args.patient==null)return 0;
    if(name!=="find_patient" && name!=="select_engine")return 6000;
    const raw=name==="find_patient"?args.query:args.patient;
    const pending=this.evidence;
    if(pending?.scope==="search" && turn-pending.turn>=0 && turn-pending.turn<=1 && (pending.awaiting || pending.body))return 6000;
    if(typeof raw!=="string" || !/^[\p{L}][\p{L} .’'-]{2,}$/u.test(raw.trim()) ||
       looksLikeRut(raw) || cue.test(heard) || /\d/u.test(heard) ||
       numberRuns(fold(raw)).length || numberRuns(fold(heard)).length)return 6000;
    return 200;
  }

  /** Lo dicho ya trae un RUT que valida, o contesta «¿es correcto?» o el dígito que faltaba. */
  heardEnough(turn:number,heard:string,previous:string[]=[]):boolean {
    const pending=this.evidence;
    if(pending && turn===pending.turn+1 && (pending.awaiting && (affirmative(heard)||negative(heard)) || pending.body && spokenVerifier(heard)!==null))return true;
    return joinedRut(heard,previous).status==="ok";
  }

  /** Búsqueda por nombre en la que las cifras oídas son del relato («pieza 36»), no de un RUT: basta que la frase se asiente. */
  namedWithNumbers(name:string,args:Args,turn:number,heard:string):boolean {
    return this.transcriptWaitMs(name,args,turn,heard)===6000 && this.transcriptWaitMs(name,args,turn,"")===200 &&
      !cue.test(heard) && sourceRut(heard).status==="unclear" && !/\d[\d.,\s-]{3,}\d/u.test(heard) && !/\bmill(?:on|ones)\b|\bmil\b/u.test(fold(heard));
  }

  // Una lectura independiente, no cifras atribuidas a la voz del profesional.
  checkAttachment(args: Args, transcript: string, attachment: AttachmentDecision): Result {
    this.clear();
    if ("problem" in attachment) return {args,question:ask(attachment.problem)};
    const {name:patient,rut}=attachment.identity;
    const heard=sourceRut(transcript);
    if (!attachment.current() || (heard.status!=="unclear" && (heard.status!=="ok" || !sameRut(rut,heard.rut))))
      return {args,question:ask("La identificación indicada y la del adjunto no coinciden. ¿Cuál corresponde al paciente?")};
    // El archivo solo aporta la identidad. Nunca se heredan instrucciones, permisos ni otros campos.
    return {args:{name:patient,rut:rut.slice(0,-1)+"-"+rut.slice(-1),documentType:"rut",quick:true,save:true,fromAttachment:true}};
  }

  check(name: string, args: Args, turn: number, transcript: string, final: boolean, screenPatient?: number, voice = false, previous: string[] = []): Result {
    if (name==="fill_new_patient_form" && args.fromAttachment===true)
      return {args,question:ask("Lee el adjunto actual antes de ingresar al paciente.")};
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
    // Mientras espera un «sí» o el dígito que faltaba, solo cuenta lo último que dijo (no se mezcla con el RUT ya leído).
    const parsed = prior?.awaiting || prior?.body ? sourceRut(transcript) : joinedRut(transcript, previous);
    const targetsRut = direct ? typeof raw === "string" && !!raw.trim() || cue.test(transcript) && parsed.status !== "unclear" || !!prior?.body && spokenVerifier(transcript) !== null || !!prior?.awaiting && affirmative(transcript)
      : identity || field || looksLikeRut(raw) || cue.test(transcript) && parsed.status !== "unclear" || !!prior?.body && spokenVerifier(transcript) !== null || !!prior?.awaiting && affirmative(transcript);
    if (!targetsRut) return { args };
    const apply = (rut: string): Result => {
      this.evidence = { scope, turn, rut };
      return { args: { ...args, [key]: rut, ...(direct ? { documentType: "rut" } : {}) } };
    };
    // Lo que Niza repitió manda (pedido de Luis, 21-dic-2026): si es un RUT válido (módulo 11) se escribe en el acto.
    // Solo se pregunta si lo transcrito es claramente OTRO RUT válido. Nunca se escribe un RUT que no valida.
    const proposal = typeof raw === "string" ? spokenRut(raw) : null;
    const proposed = proposal?.status === "ok" ? proposal.rut : null;
    const awaitingAnswer = !!prior?.awaiting && !!prior.rut && turn === prior.turn + 1;
    const bodyOf = (rut: string) => rut.replace(/[^\dK?]/giu, "").replace(/.$/u, "");
    const heardBody = parsed.status === "ok" ? bodyOf(parsed.rut) : parsed.status === "missing_dv" ? parsed.heard.replace(/\D/gu, "")
      : parsed.status === "invalid" ? bodyOf(parsed.heard) : parsed.status === "confirm" || parsed.status === "ambiguous" ? bodyOf(parsed.candidate) : null;
    // Una transcripción final sin ninguna cifra no respalda un RUT («no lo sé»); si no llegó a tiempo, sí vale lo repetido.
    const saidNumbers = /\d/u.test(transcript) || numberRuns(fold(transcript)).length > 0 || previous.some(text => /\d/u.test(text) || numberRuns(fold(text)).length > 0);
    if (proposed && !awaitingAnswer && !(prior?.body && turn === prior.turn + 1 && spokenVerifier(transcript) !== null)
      && (!final || saidNumbers) && (heardBody === null || heardBody === bodyOf(proposed) || (parsed.status === "missing_dv" || parsed.status === "ambiguous") && heardBody === proposed.replace(/[^\dK]/giu, "") || parsed.status === "ok")) {
      if (parsed.status === "ok" && parsed.rut !== proposed) {
        this.evidence = { scope, turn, rut: parsed.rut, awaiting: true };
        return { args, question: ask(`Entendí ${parsed.rut}. ¿Es correcto?`) };
      }
      return apply(proposed);
    }
    if (!final && !awaitingAnswer) return { args, question: ask("No llegó el RUT completo. ¿Puedes repetirlo con guion y dígito verificador?") };
    if (prior?.awaiting && prior.rut && turn === prior.turn + 1 && affirmative(transcript)) return apply(prior.rut);
    // Repetir el mismo RUT después de «¿Es correcto?» también lo confirma.
    if (prior?.awaiting && prior.rut && turn === prior.turn + 1 && parsed.status === "ok" && parsed.rut === prior.rut) return apply(prior.rut);
    // Confirmación de contacto: solo reutiliza el valor verificado en el turno anterior y el mismo destinatario.
    if (prior?.rut && !prior.awaiting && affirmative(transcript) && typeof raw === "string" && spokenRut(raw).status === "ok" && (spokenRut(raw) as {rut?:string}).rut === prior.rut) return apply(prior.rut);
    const dv = prior?.body && turn === prior.turn + 1 ? spokenVerifier(transcript) : null;
    const result = dv && prior?.body ? spokenRut(prior.body + "-" + dv) : parsed;
    if (result.status === "ok") {
      // Un RUT que valida (módulo 11) con lo realmente transcrito se escribe en el acto, sea cual sea la forma en que se
      // dictó (cifras, palabras, grupos, puntos). Solo si lo que Niza entendió es OTRO RUT válido se pregunta cuál es.
      if (proposed && proposed !== result.rut && !dv) {
        this.evidence = { scope, turn, rut: result.rut, awaiting: true };
        return { args, question: ask(`Entendí ${result.rut}. ¿Es correcto?`) };
      }
      return apply(result.rut);
    }
    if (result.status === "missing_dv") {
      this.evidence = { scope, turn, body: result.heard };
      return { args, question: ask(`Entendí ${result.heard}. ¿Qué dígito va después del guion?`) };
    }
    // Respuesta que no es sí, no es no y no trae otro RUT: se vuelve a preguntar por el mismo, sin perderlo.
    if (prior?.awaiting && prior.rut && turn === prior.turn + 1 && result.status === "unclear" && !negative(transcript)) {
      this.evidence = { scope, turn, rut: prior.rut, awaiting: true };
      return { args, question: ask(`¿El RUT es ${prior.rut}? Responde sí, o dímelo de nuevo.`) };
    }
    this.clear();
    if (prior?.awaiting && negative(transcript) && result.status === "unclear") return { args, question: ask("Entendido. Dime el RUT de nuevo, con guion y dígito verificador.") };
    if (result.status === "ambiguous") return { args, question: ask(`¿El RUT completo es ${result.candidate} o ${result.heard} es el cuerpo? Indícame dónde va el guion.`) };
    if (result.status === "invalid" || result.status === "confirm") return { args, question: ask(`El RUT ${result.status === "invalid" ? result.heard : result.candidate} no valida. ¿Puedes repetirlo cifra por cifra, con el guion?`) };
    return { args, question: ask("No pude comprobar el RUT con lo que dijiste. Repítelo cifra por cifra, con guion y dígito verificador.") };
  }
}

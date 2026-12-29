import { dentalSpeechText, estimateSpeechMs, pickLatinVoice } from "./dictation/speech.ts";

/** Piloto de escritorio sin terminar: no ofrecerlo ni reactivarlo al despertar hasta su validación. */
export const DESKTOP_QUIET_VOICE_AVAILABLE: boolean = false;

/** Las preguntas de una herramienta incluyen, en su caso, el resumen que autoriza el profesional. */
export function requiredQuestion(output: string): string {
  try {
    const result = JSON.parse(output);
    const confirmation = result?.needsVoiceConfirmation === true || result?.needsOverlapConfirmation === true;
    const q = confirmation ? result.question ?? result.nextQuestion : result?.nextQuestion ??
      (result?.saveOffer?.needsVoiceConfirmation ? result.saveOffer.question : undefined);
    return typeof q === "string" && q.length <= 900 ? q.trim() : "";
  } catch { return ""; }
}

/** El modelo a veces pide un dato antes de llamar a una herramienta. Nunca leer narración ni ofertas. */
export function clarification(text: unknown): string {
  if (typeof text !== "string") return "";
  const question = text.trim().match(/(?:^|¿)([^¿?]{2,360})\?$/u)?.[1]?.trim();
  if (!question || /algo más|ayudarte|qué necesitas hoy|cómo estás|qué hacemos|te ayudo|qué deseas hacer|en qué puedo|qué quieres hacer|qué te parece|qué tal|qué más|qué otra|qué sigue|qué puedo hacer/i.test(question)) return "";
  return /^(?:(?:a|de|en|con|para|por|desde|hasta) )?(?:qué|cuál(?:es)?|cuánto(?:s)?|cuándo|dónde|quién|cómo se llama|me indicas|me dices|puedes indicar|confirmas|autorizas|lo guardo|la guardo|lo envío|la envío)(?=\s|$|,)/iu.test(question)
    ? "¿" + question + "?" : "";
}

/** Una pregunta por turno. El audio continuo de Live nunca se conecta al altavoz en este modo. */
export class QuietQuestions {
  private asked = false;
  private playing?: SpeechSynthesisUtterance;
  private watchdog?: ReturnType<typeof setTimeout>;
  private buffer = "";
  private pending?: ReturnType<typeof setTimeout>;
  get speaking() { return !!this.playing; }
  private gate: () => void;
  private show: (text: string) => void;
  private listening = false;
  constructor(gate: () => void, show: (text: string) => void) {
    this.gate = gate;
    this.show = show;
  }

  newTurn() {
    this.listening = true;
    this.asked = false;
    this.buffer = "";
    clearTimeout(this.pending);
  }

  output(delta: unknown, final: boolean) {
    if (!this.listening || this.asked) return;
    if (typeof delta === "string" && delta.trim()) this.buffer = final ? delta : (this.buffer + delta).slice(-600);
    else if (!final && typeof delta === "string") this.buffer += delta;
    clearTimeout(this.pending);
    const q = clarification(this.buffer);
    if (q) this.pending = setTimeout(() => this.ask(q), final ? 120 : 700);
  }

  ask(question: string) {
    if (!question || this.asked || this.playing) return;
    this.asked = true;
    clearTimeout(this.pending);
    this.show(question);
    this.play(question, 0);
  }

  private play(question: string, attempts: number) {
    const fallback = () => this.show("No pude reproducir la pregunta. Responde por voz. " + question);
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices().filter(v => v.localService);
      const voice = pickLatinVoice(voices) ?? voices.find(v => /^es[-_]/i.test(v.lang));
      // Al abrir la página Chrome puede entregar las voces después del primer evento.
      if ((!voice || synth.speaking || synth.pending) && attempts < 5) {
        this.pending = setTimeout(() => this.play(question, attempts + 1), 160);
        return;
      }
      if (!voice || synth.speaking || synth.pending) { fallback(); return; }
      const utterance = new SpeechSynthesisUtterance(dentalSpeechText(question));
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 1.1;
      const finish = (failed: boolean) => {
        if (this.playing !== utterance) return;
        clearTimeout(this.watchdog);
        this.playing = undefined;
        this.gate();
        if (failed) fallback();
      };
      utterance.onend = () => finish(false);
      utterance.onerror = () => finish(true);
      this.playing = utterance;
      this.gate();
      this.watchdog = setTimeout(() => { this.stop(); fallback(); }, estimateSpeechMs(question, 1.1));
      synth.speak(utterance);
    } catch { this.stop(); fallback(); }
  }

  stop() {
    this.newTurn();
    this.listening = false;
    clearTimeout(this.watchdog);
    if (!this.playing) return;
    this.playing = undefined;
    try { window.speechSynthesis.cancel(); } catch { /* El navegador cerró el sintetizador. */ } finally { this.gate(); }
  }
}

"use client";

import { useEffect, useRef, useState } from "react";

type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  phrases?: unknown[];
  start(): void;
  abort(): void;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onsoundend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onaudioend: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
};
type Options = { langs: string[]; processLocally: true };
type Engine = {
  new(): Recognition;
  available(options: Options): Promise<string>;
  install(options: Options): Promise<boolean>;
};

const normalizeWake = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

// Solo «Niza, despierta» (Luis, 31-dic-2026: «exclusivamente con Niza despierta o los aplausos»). Estas son las
// formas en que el reconocimiento escribe ese mismo nombre en español de Chile (s/z, doble letra, m o l por n);
// no se aceptan palabras parecidas, otras órdenes ni el verbo solo.
const WAKE_NAMES = new Set([
  "niza", "nisa", "nissa", "nizza", "nisha", "neesa", "nesa", "neza", "nitza",
  "misa", "miza", "missa", "mizza", "mitza", "lisa", "liza", "lissa", "lizza",
  // La muletilla o la palabra de antes pegada al nombre («eh, Niza», «a Niza») o una consonante al final.
  "eniza", "enisa", "aniza", "anisa", "nizan", "nisan",
]);
const SPLIT_NAMES = new Set(["ni sa", "ni za", "mi sa", "mi za", "ni ssa", "li sa"]);
// Variantes del verbo; «despiertan», «despierto», «despertó» o «despertador» no cuentan.
const WAKE_VERBS = new Set(["despierta", "despiertate", "despierte", "despiertese", "despiertas", "dispierta", "espierta", "despiertame"]);
const SPLIT_VERBS = new Set(["des pierta", "de spierta", "despierta te", "despierte se", "des piertate"]);
// Muletilla que puede quedar entre el nombre y el verbo («Niza, eh, despierta»).
const FILLERS = new Set(["eh", "e", "a", "em", "mm", "ya", "oye", "po", "y"]);

// Nombre en la posición i; devuelve cuántas palabras ocupa (0 si no es el nombre).
function nameAt(words: string[], i: number): number {
  if (i + 1 < words.length && SPLIT_NAMES.has(words[i] + " " + words[i + 1])) return 2;
  return WAKE_NAMES.has(words[i]) ? 1 : 0;
}
// Verbo completo en la posición i; un comienzo («despi…») todavía puede ser otra palabra.
function verbAt(words: string[], i: number): number {
  if (i + 1 < words.length && SPLIT_VERBS.has(words[i] + " " + words[i + 1])) return 2;
  return WAKE_VERBS.has(words[i]) ? 1 : 0;
}
function wakeIn(words: string[]): boolean {
  for (let i = 0; i < words.length; i++) {
    const name = nameAt(words, i);
    if (name) {
      let next = i + name;
      if (FILLERS.has(words[next]) && next + 1 < words.length) next++;
      if (verbAt(words, next)) return true;
    }
    const verb = verbAt(words, i);
    if (verb && nameAt(words, i + verb)) return true;
  }
  return false;
}
const toWords = (text: string) => normalizeWake(text).split(" ").filter(Boolean);

export function matchesNizaWake(transcript: string): boolean {
  return wakeIn(toWords(transcript));
}

/**
 * Solo cuenta la primera alternativa: las demás son conjeturas del reconocedor y, con la pista del nombre,
 * podían contener «Niza, despierta» aunque se hubiera dicho otra cosa.
 * `previousName`: hubo un nombre suelto hace poco (el reconocimiento separó «Niza» y «despierta» en dos trozos).
 */
export function wakeAlternatives(result: ArrayLike<{ transcript: string }>, previousName: boolean): { match: boolean; name: boolean } {
  const words = toWords(result[0]?.transcript ?? "");
  const verb = verbAt(words, 0);
  return {
    match: wakeIn(words) || (previousName && verb > 0 && words.length === verb),
    name: words.length > 0 && (nameAt(words, words.length - 1) > 0 || (words.length > 1 && nameAt(words, words.length - 2) === 2)),
  };
}

/** Un texto provisorio cambia mientras se habla: la frase debe mantenerse este tiempo para valer. */
export const WAKE_STABLE_MS = 300;

// Espera antes de volver a escuchar tras un fallo: rápida al principio y más larga si se repite.
export function wakeRetryDelay(failures: number): number {
  // Sin fallos el hueco entre una escucha y la siguiente es mínimo: lo dicho en ese hueco se pierde.
  return failures <= 0 ? 60 : Math.min(200 * 2 ** failures, 4000);
}
// Solo estos errores necesitan que la persona haga algo; el resto se reintenta solo.
export function wakeErrorNeedsUser(error: string): boolean {
  return error === "not-allowed" || error === "service-not-allowed" || error === "language-not-supported";
}
export const WAKE_MAX_FAILURES = 6;

/** Pausa máxima entre «Niza» y «despierta» cuando llegan en dos trozos. */
export const WAKE_NAME_MS = 2000;
// Retain a name observed in an interim result for a short period: some engines
// revise a partial "Niza" to "despierta" rather than returning the two together.
export function nextWakeNameAt(previous: number, recognizedName: boolean, final: boolean, now: number): number {
  if (recognizedName) return now;
  if (final || now - previous > WAKE_NAME_MS) return 0;
  return previous;
}

// Lo aprendido de este navegador se recuerda mientras la página siga abierta (solo en memoria):
// si la escucha continua no entrega texto, o no admite sugerencias de frases, no se vuelve a
// probar tras cada conversación con Niza, porque esa prueba se comía el primer «Niza, despierta».
const learned = { singleUtterance: false, noHints: false, transcribed: false, empties: 0 };
export type WakeListeningMode = Pick<typeof learned, "singleUtterance" | "transcribed" | "empties">;
/** Llegó texto: el motor funciona así, y un ruido posterior no cambia el modo de escucha. */
export function noteWakeText(mode: WakeListeningMode) {
  mode.empties = 0;
  if (!mode.singleUtterance) mode.transcribed = true;
}
/**
 * Hubo sonido y no llegó texto. Una tos, un aplauso o el motor de aspiración no prueban que la escucha
 * continua falle: primero se reinicia igual, y solo si se repite sin haber entregado nunca texto se pasa
 * a escuchar frase por frase (ese modo deja huecos en que «Niza, despierta» se pierde).
 */
export function noteEmptyWakeSound(mode: WakeListeningMode): "restart" | "single" | "keep" {
  mode.empties++;
  if (mode.empties === 1 && !mode.singleUtterance) return "restart";
  if (!mode.singleUtterance && !mode.transcribed) { mode.singleUtterance = true; return "single"; }
  return "keep";
}
/** Un sonido más corto que esto (golpe, tos, aplauso) no alcanza a ser la frase. */
export const WAKE_SHORT_SOUND_MS = 500;
/** Si tras detectar la frase no se abrió la conversación, se vuelve a escuchar. */
const WAKE_REARM_MS = 3000;
// Edge (y otros) no traen el reconocimiento dentro del PC: se usa el del navegador, que envía el audio
// de escucha a su servicio mientras el interruptor esté activo. Solo si no hay modo local.
export function useNizaWake(ready: boolean, wake: () => void, releaseMicHold: () => void = () => undefined, allowCloud = false) {
  const [cloud, setCloud] = useState(false);
  const cloudRef = useRef(false);
  const [armed, setArmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [audioState, setAudioState] = useState<"off" | "starting" | "listening" | "sound">("off");
  // Diagnóstico explícito, temporal y exclusivamente local. Nunca almacenar dictados.
  const [diagnostic, setDiagnostic] = useState<{ phase: "waiting" | "result" | "empty"; alternatives: string[] } | null>(null);
  const diagnosticUntil = useRef(0);
  const diagnosticTimer = useRef(0);
  const diagnosticSample = useRef<string[]>([]);
  const watchdog = useRef(0);
  const speechWatchdog = useRef(0);
  const phraseWatch = useRef(0);
  const language = useRef("");
  const epoch = useRef(0);
  const active = useRef<Recognition | null>(null);
  const retry = useRef(0);
  const resumeAfterLive = useRef(false);
  const callback = useRef(wake);
  useEffect(() => { callback.current = wake; }, [wake]);

  function engine() {
    const w = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition;
  }
  function pause() {
    window.clearTimeout(retry.current);
    window.clearTimeout(watchdog.current);
    window.clearTimeout(speechWatchdog.current);
    window.clearTimeout(phraseWatch.current);
    setAudioState("off");
    const r = active.current;
    active.current = null;
    if (r) {
      r.onresult = r.onstart = r.onerror = r.onend = null;
      r.onaudiostart = r.onaudioend = r.onsoundstart = r.onsoundend = r.onspeechstart = r.onspeechend = null;
      try { r.abort(); } catch { /* El motor ya terminó. */ }
    }
  }
  function clearDiagnostic() {
    window.clearTimeout(diagnosticTimer.current);
    diagnosticUntil.current = 0;
    diagnosticSample.current = [];
    setDiagnostic(null);
  }
  function finishDiagnostic() {
    if (!diagnosticUntil.current) return;
    diagnosticUntil.current = 0;
    window.clearTimeout(diagnosticTimer.current);
    const alternatives = diagnosticSample.current;
    diagnosticSample.current = [];
    setDiagnostic({ phase: alternatives.length ? "result" : "empty", alternatives });
    diagnosticTimer.current = window.setTimeout(clearDiagnostic, 30000);
  }
  function testPhrase() {
    if (!armed || !ready || !active.current) return;
    clearDiagnostic();
    diagnosticUntil.current = Date.now() + 10000;
    setDiagnostic({ phase: "waiting", alternatives: [] });
    diagnosticTimer.current = window.setTimeout(finishDiagnostic, 10000);
  }
  function stop(message = "") {
    clearDiagnostic();
    epoch.current++;
    language.current = "";
    resumeAfterLive.current = false;
    pause();
    setArmed(false);
    setNotice(message);
  }
  async function enable() {
    const id = ++epoch.current;
    pause();
    setArmed(true);
    setNotice("Preparando escucha local…");
    try {
      const Engine = engine();
      if (!Engine) throw Error();
      cloudRef.current = false;
      setCloud(false);
      if (!Engine.available || !("processLocally" in new Engine())) throw Error();
      for (const lang of ["es-CL", "es-ES", "es-US", "es-MX", "es"]) {
        const options: Options = { langs: [lang], processLocally: true };
        let state: string;
        try { state = await Engine.available(options); } catch { continue; }
        if (id !== epoch.current) return;
        if (state !== "available") {
          if (!["downloadable", "downloading"].includes(state)) continue;
          setNotice("Instalando español para escuchar en este equipo…");
          try { if (!await Engine.install(options)) continue; } catch { continue; }
          if (id !== epoch.current) return;
        }
        if (id !== epoch.current) return;
        language.current = lang;
        setLanguage(lang);
        return;
      }
      throw Error();
    } catch {
      if (id !== epoch.current) return;
      if (allowCloud && engine()) {
        cloudRef.current = true;
        setCloud(true);
        language.current = "es-CL";
        setLanguage("es-CL");
        return;
      }
      stop("El navegador no pudo habilitar el reconocimiento local en español.");
    }
  }
  const [lang, setLanguage] = useState("");
  useEffect(() => {
    if (!armed) setLanguage("");
    if (!ready) {
      if (armed) resumeAfterLive.current = true;
      return;
    }
    if (!armed || !lang || lang !== language.current) return;
    const Engine = engine();
    if (!Engine) return;
    let failures = 0;
    let singleUtterance = learned.singleUtterance;
    let useHints = !learned.noHints;
    let previousNameAt = 0;
    let lastDiagnostic = "";
    // Un corte pasajero (micrófono recién soltado por la conversación, otra pestaña, motor que
    // se reinicia) no debe apagar la escucha: se vuelve a intentar solo, con esperas crecientes,
    // y solo tras varios fallos seguidos se pide a la persona que la reactive.
    function recover(message: string) {
      pause();
      failures++;
      if (failures >= WAKE_MAX_FAILURES) {
        stop(message);
        return;
      }
      setAudioState("starting");
      setNotice(lastDiagnostic || "Recuperando escucha local…");
      retry.current = window.setTimeout(listen, wakeRetryDelay(failures));
    }
    function listen() {
      if (!Engine) return;
      releaseMicHold();
      const r = new Engine();
      active.current = r;
      r.lang = lang;
      if (!cloudRef.current) r.processLocally = true;
      r.continuous = !singleUtterance;
      r.interimResults = true;
      r.maxAlternatives = 5;
      const Phrase = (window as unknown as { SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown }).SpeechRecognitionPhrase;
      if (useHints && Phrase && "phrases" in r) {
        try {
          // Una pista suave y solo del nombre. Pedir la frase entera con peso alto hacía que el
          // reconocimiento la «oyera» en cualquier conversación.
          r.phrases = [new Phrase("Niza", 2)];
        } catch { useHints = false; learned.noHints = true; }
      }
      const current = () => active.current === r;
      const beganAt = Date.now();
      let gotResult = false;
      let speechTimerActive = false;
      let speechTimerAt = 0;
      let lastResultIndex = -1;
      let phraseIndex = -1;
      const detected = () => {
        if (!current()) return;
        clearDiagnostic();
        pause();
        setNotice("Frase detectada · activando Niza…");
        // Si la conversación no llega a abrirse, la escucha no puede quedar apagada en silencio.
        // Al abrirse, pause() anula este rearme.
        retry.current = window.setTimeout(listen, WAKE_REARM_MS);
        callback.current();
      };
      setAudioState("starting");
      setNotice("Iniciando micrófono local…");
      const listening = () => {
        if (!current()) return;
        if (speechTimerActive && Date.now() - speechTimerAt < WAKE_SHORT_SOUND_MS) {
          window.clearTimeout(speechWatchdog.current);
          speechTimerActive = false;
        }
        window.clearTimeout(watchdog.current);
        setAudioState("listening");
        setNotice(lastDiagnostic || "Micrófono activo · Di «Niza, despierta»");
      };
      const sound = () => {
        if (!current()) return;
        window.clearTimeout(watchdog.current);
        setAudioState("sound");
        setNotice("Detectando sonido · Di «Niza, despierta»");
        if (!speechTimerActive) {
          speechTimerActive = true;
          speechTimerAt = Date.now();
          speechWatchdog.current = window.setTimeout(() => {
            speechTimerActive = false;
            if (!current()) return;
            const next = noteEmptyWakeSound(learned);
            if (next !== "keep") {
              singleUtterance = learned.singleUtterance;
              lastDiagnostic = next === "single" ? "Sin transcripción · probando escucha por frase. Repite «Niza, despierta»." : "";
              pause();
              setAudioState("starting");
              setNotice(lastDiagnostic || "Recuperando escucha local…");
              retry.current = window.setTimeout(listen, wakeRetryDelay(0));
            } else {
              lastDiagnostic = "Hay sonido, pero no texto reconocido. Revisa el micrófono y repite la frase.";
              setNotice(lastDiagnostic);
            }
          }, 5000);
        }
      };
      r.onstart = () => {
        if (current()) setNotice("Motor iniciado · comprobando micrófono…");
      };
      r.onaudiostart = listening;
      r.onsoundstart = r.onspeechstart = sound;
      r.onsoundend = r.onspeechend = listening;
      r.onaudioend = () => {
        if (!current()) return;
        setAudioState("starting");
        setNotice("Micrófono detenido · recuperando escucha…");
        window.clearTimeout(watchdog.current);
        watchdog.current = window.setTimeout(() => {
          if (current()) recover("El micrófono dejó de capturar audio. Vuelve a activar la escucha.");
        }, 10000);
      };
      r.onresult = event => {
        if (!current()) return;
        gotResult = true;
        failures = 0;
        window.clearTimeout(watchdog.current);
        setAudioState("sound");
        window.clearTimeout(speechWatchdog.current);
        speechTimerActive = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (diagnosticUntil.current > Date.now()) {
            diagnosticSample.current = Array.from(result, alternative => alternative.transcript.trim().slice(0, 100)).filter(Boolean).slice(0, 3);
            if (result.isFinal && diagnosticSample.current.length) finishDiagnostic();
          }
          const hasText = Array.from(result, alternative => alternative.transcript.trim()).some(Boolean);
          const recognized = wakeAlternatives(result, previousNameAt > 0 && Date.now() - previousNameAt <= WAKE_NAME_MS);
          if (hasText) noteWakeText(learned);
          if (recognized.match) {
            if (result.isFinal) { detected(); return; }
            // Provisorio: espera un instante por si el reconocimiento lo corrige.
            if (phraseIndex < 0) phraseWatch.current = window.setTimeout(detected, WAKE_STABLE_MS);
            phraseIndex = i;
            return;
          }
          if (i > lastResultIndex) {
            previousNameAt = nextWakeNameAt(previousNameAt, recognized.name, result.isFinal, Date.now());
            if (result.isFinal) lastResultIndex = i;
          }
        }
        // El trozo que parecía la frase cambió: no era.
        if (phraseIndex >= event.resultIndex) { window.clearTimeout(phraseWatch.current); phraseIndex = -1; }
        lastDiagnostic = "Voz reconocida · falta la frase «Niza, despierta».";
        setNotice(lastDiagnostic);
      };
      r.onerror = ({ error }) => {
        if (!current()) return;
        if (error === "phrases-not-supported" && useHints) {
          useHints = false;
          learned.noHints = true;
          pause();
          retry.current = window.setTimeout(listen, wakeRetryDelay(0));
          return;
        }
        // Silencio largo: el motor termina y onend vuelve a escuchar de inmediato.
        if (error === "no-speech") return;
        if (wakeErrorNeedsUser(error)) {
          stop(error === "language-not-supported" ? "El navegador no reconoce español en este equipo." : "Permite el micrófono y el reconocimiento local.");
          return;
        }
        recover(error === "audio-capture" ? "No hay audio del micrófono. Revisa el dispositivo de entrada." : "Se interrumpió la escucha local. Puedes volver a activarla.");
      };
      r.onend = () => {
        if (!current()) return;
        if (phraseIndex >= 0) { detected(); return; }
        if (speechTimerActive && !gotResult) {
          const next = noteEmptyWakeSound(learned);
          singleUtterance = learned.singleUtterance;
          if (next === "single") {
            lastDiagnostic = "Sin transcripción · probando escucha por frase. Repite «Niza, despierta».";
          } else if (next === "keep") {
            lastDiagnostic = "Hay sonido, pero no texto reconocido. Revisa el micrófono y repite la frase.";
          }
        }
        if (!gotResult && Date.now() - beganAt < 2000) {
          recover("La escucha local se detuvo varias veces. Revisa el micrófono y vuelve a activarla.");
          return;
        }
        // Fin normal del motor (silencio, frase terminada): volver a escuchar casi sin hueco,
        // para no perder un «Niza, despierta» dicho justo en ese momento.
        pause();
        if (Date.now() - beganAt >= 5000) failures = 0;
        setAudioState("starting");
        setNotice(lastDiagnostic || "Recuperando escucha local…");
        retry.current = window.setTimeout(listen, wakeRetryDelay(0));
      };
      watchdog.current = window.setTimeout(() => {
        if (current()) recover("El motor no confirmó la captura de audio. Revisa el micrófono y vuelve a activar la escucha.");
      }, 10000);
      try { r.start(); } catch { recover("No se pudo iniciar la escucha local."); }
    }
    if (resumeAfterLive.current) {
      resumeAfterLive.current = false;
      setNotice("Audio de conversación liberado · reactivando escucha local…");
      retry.current = window.setTimeout(listen, 350);
    } else listen();
    return pause;
  }, [armed, ready, lang]);
  useEffect(() => {
    if (!ready) clearDiagnostic();
  }, [ready]);
  useEffect(() => {
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => { epoch.current++; clearDiagnostic(); pause(); window.removeEventListener("pagehide", leave); };
  }, []);
  return { armed, notice, audioState, lang, cloud, diagnostic, testPhrase, clearDiagnostic, enable, stop, pause };
}

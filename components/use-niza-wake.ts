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
// Variantes que el reconocimiento local escribe para «Niza» (s/z, doble s, l por n, inglés)
// y formas del verbo que la gente dice de verdad («despiértate», «despierte», «actívate»).
const wakeName = "(?:niza|nisa|nissa|nizza|nisha|neesa|lisa|liza|nice|ni sa|ni za)";
const wakeVerb = "(?:despierta|despiertate|despierte|despiertese|activate|activa|activese)";
const wordStart = "(?:^| )";
const wordEnd = "(?: |$)";
// La frase puede venir después de una muletilla («eh», «bueno», «ya», «hola», «oye»):
// se busca en cualquier parte, pero el nombre y el verbo deben ir juntos.
const wakePattern = new RegExp(wordStart + "(?:" + wakeName + " " + wakeVerb + "|" + wakeVerb + " " + wakeName + ")" + wordEnd);
// El nombre al final de un trozo («bueno, Niza…») queda a la espera del verbo.
const nameAtEnd = new RegExp(wordStart + wakeName + "$");
const verbFirst = new RegExp("^" + wakeVerb + wordEnd);
export function matchesNizaWake(transcript: string): boolean {
  return wakePattern.test(normalizeWake(transcript));
}
export function wakeAlternatives(result: ArrayLike<{ transcript: string }>, previousName: boolean): { match: boolean; name: boolean } {
  const alternatives = Array.from(result, value => normalizeWake(value.transcript));
  return {
    match: alternatives.some(value => wakePattern.test(value) || (previousName && verbFirst.test(value))),
    name: alternatives.some(value => nameAtEnd.test(value)),
  };
}

// Espera antes de volver a escuchar tras un fallo: rápida al principio y más larga si se repite.
export function wakeRetryDelay(failures: number): number {
  return failures <= 0 ? 200 : Math.min(200 * 2 ** failures, 4000);
}
// Solo estos errores necesitan que la persona haga algo; el resto se reintenta solo.
export function wakeErrorNeedsUser(error: string): boolean {
  return error === "not-allowed" || error === "service-not-allowed" || error === "language-not-supported";
}
export const WAKE_MAX_FAILURES = 6;

// Retain a name observed in an interim result for a short period: some engines
// revise a partial "Niza" to "despierta" rather than returning the two together.
export function nextWakeNameAt(previous: number, recognizedName: boolean, final: boolean, now: number): number {
  if (recognizedName) return now;
  if (final || now - previous > 3000) return 0;
  return previous;
}

export function useNizaWake(ready: boolean, wake: () => void, releaseMicHold: () => void = () => undefined) {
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
      if (!Engine?.available || !("processLocally" in new Engine())) throw Error();
      for (const lang of ["es-CL", "es-ES", "es-US", "es-MX", "es"]) {
        const options: Options = { langs: [lang], processLocally: true };
        let state: string;
        try { state = await Engine.available(options); } catch { continue; }
        if (id !== epoch.current) return;
        if (state !== "available") {
          if (!["downloadable", "downloading"].includes(state)) continue;
          setNotice("Instalando español para escuchar en este PC…");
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
      if (id === epoch.current) stop("El navegador no pudo habilitar el reconocimiento local en español.");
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
    let singleUtterance = false;
    let useHints = true;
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
      r.processLocally = true;
      r.continuous = !singleUtterance;
      r.interimResults = true;
      r.maxAlternatives = 5;
      const Phrase = (window as unknown as { SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown }).SpeechRecognitionPhrase;
      if (useHints && Phrase && "phrases" in r) {
        try {
          r.phrases = [
            new Phrase("Niza", 5),
            new Phrase("Nisa", 5),
            new Phrase("Niza despierta", 7),
            new Phrase("Nisa despierta", 7),
            new Phrase("Niza actívate", 6),
            new Phrase("despierta Niza", 6),
          ];
        } catch { useHints = false; }
      }
      const current = () => active.current === r;
      const beganAt = Date.now();
      let gotResult = false;
      let speechTimerActive = false;
      let lastResultIndex = -1;
      setAudioState("starting");
      setNotice("Iniciando micrófono local…");
      const listening = () => {
        if (!current()) return;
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
          speechWatchdog.current = window.setTimeout(() => {
            speechTimerActive = false;
            if (!current()) return;
            if (!singleUtterance) {
              singleUtterance = true;
              lastDiagnostic = "Sin transcripción · probando escucha por frase. Repite «Niza, despierta».";
              pause();
              setNotice(lastDiagnostic);
              retry.current = window.setTimeout(listen, wakeRetryDelay(0));
            } else {
              lastDiagnostic = "Hay sonido, pero no texto reconocido. Revisa el micrófono y repite la frase.";
              setNotice(lastDiagnostic);
            }
          }, 7000);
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
          const recognized = wakeAlternatives(result, previousNameAt > 0 && Date.now() - previousNameAt <= 3000);
          if (recognized.match) {
            clearDiagnostic();
            pause();
            setNotice("Frase detectada · activando Niza…");
            callback.current();
            return;
          }
          if (i > lastResultIndex) {
            previousNameAt = nextWakeNameAt(previousNameAt, recognized.name, result.isFinal, Date.now());
            if (result.isFinal) lastResultIndex = i;
          }
        }
        lastDiagnostic = "Voz reconocida · falta la frase «Niza, despierta».";
        setNotice(lastDiagnostic);
      };
      r.onerror = ({ error }) => {
        if (!current()) return;
        if (error === "phrases-not-supported" && useHints) {
          useHints = false;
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
        if (speechTimerActive && !gotResult) {
          if (!singleUtterance) {
            singleUtterance = true;
            lastDiagnostic = "Sin transcripción · probando escucha por frase. Repite «Niza, despierta».";
          } else {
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
  return { armed, notice, audioState, lang, diagnostic, testPhrase, clearDiagnostic, enable, stop, pause };
}

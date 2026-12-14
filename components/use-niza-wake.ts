"use client";

import { useEffect, useRef, useState } from "react";

type Recognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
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
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
};
type Options = { langs: string[]; processLocally: true };
type Engine = {
  new(): Recognition;
  available(options: Options): Promise<string>;
  install(options: Options): Promise<boolean>;
};

export function matchesNizaWake(transcript: string): boolean {
  const phrase = transcript.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").trim();
  return /^(?:niza|nisa)\s+(?:despierta|activate)(?:\s|$)/.test(phrase);
}

export function useNizaWake(ready: boolean, wake: () => void) {
  const [armed, setArmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [audioState, setAudioState] = useState<"off" | "starting" | "listening" | "sound">("off");
  const watchdog = useRef(0);
  const language = useRef("");
  const epoch = useRef(0);
  const active = useRef<Recognition | null>(null);
  const retry = useRef(0);
  const callback = useRef(wake);
  useEffect(() => { callback.current = wake; }, [wake]);

  function engine() {
    const w = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition;
  }
  function pause() {
    window.clearTimeout(retry.current);
    window.clearTimeout(watchdog.current);
    setAudioState("off");
    const r = active.current;
    active.current = null;
    if (r) {
      r.onresult = r.onstart = r.onerror = r.onend = null;
      r.onaudiostart = r.onaudioend = r.onsoundstart = r.onsoundend = r.onspeechstart = r.onspeechend = null;
      try { r.abort(); } catch { /* El motor ya terminó. */ }
    }
  }
  function stop(message = "") {
    epoch.current++;
    language.current = "";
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
    if (!armed || !ready || !lang || lang !== language.current) return;
    const Engine = engine();
    if (!Engine) return;
    let shortEnds = 0;
    function listen() {
      if (!Engine) return;
      const r = new Engine();
      active.current = r;
      r.lang = lang;
      r.processLocally = true;
      r.continuous = true;
      r.interimResults = true;
      const current = () => active.current === r;
      const beganAt = Date.now();
      setAudioState("starting");
      setNotice("Iniciando micrófono local…");
      const listening = () => {
        if (!current()) return;
        window.clearTimeout(watchdog.current);
        setAudioState("listening");
        setNotice("Micrófono activo · Di «Niza, despierta»");
      };
      const sound = () => {
        if (!current()) return;
        window.clearTimeout(watchdog.current);
        setAudioState("sound");
        setNotice("Detectando sonido · Di «Niza, despierta»");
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
          if (current()) stop("El micrófono dejó de capturar audio. Vuelve a activar la escucha.");
        }, 10000);
      };
      r.onresult = event => {
        if (!current()) return;
        sound();
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (matchesNizaWake(result[0].transcript)) {
            pause();
            setNotice("Frase detectada · activando Niza…");
            callback.current();
            return;
          }
        }
      };
      r.onerror = ({ error }) => {
        if (!current()) return;
        if (error === "no-speech") {
          setAudioState("starting");
          setNotice("Sin voz detectada · recuperando escucha…");
          window.clearTimeout(watchdog.current);
          watchdog.current = window.setTimeout(() => {
            if (current()) stop("El detector no se recuperó. Vuelve a activar la escucha.");
          }, 10000);
          return;
        }
        stop(error === "not-allowed" || error === "service-not-allowed" ? "Permite el micrófono y el reconocimiento local." : error === "audio-capture" ? "No hay audio del micrófono. Revisa el dispositivo de entrada." : "Se interrumpió la escucha local. Puedes volver a activarla.");
      };
      r.onend = () => {
        if (!current()) return;
        pause();
        shortEnds = Date.now() - beganAt < 2000 ? shortEnds + 1 : 0;
        if (shortEnds >= 3) {
          stop("La escucha local se detuvo varias veces. Revisa el micrófono y vuelve a activarla.");
          return;
        }
        setAudioState("starting");
        setNotice("Recuperando escucha local…");
        retry.current = window.setTimeout(listen, 350);
      };
      watchdog.current = window.setTimeout(() => {
        if (current()) stop("El motor no confirmó la captura de audio. Revisa el micrófono y vuelve a activar la escucha.");
      }, 10000);
      try { r.start(); } catch { stop("No se pudo iniciar la escucha local."); }
    }
    listen();
    return pause;
  }, [armed, ready, lang]);
  useEffect(() => {
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => { epoch.current++; pause(); window.removeEventListener("pagehide", leave); };
  }, []);
  return { armed, notice, audioState, enable, stop, pause };
}

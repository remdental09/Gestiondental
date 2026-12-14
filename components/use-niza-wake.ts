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

export function useNizaWake(ready: boolean, wake: () => void) {
  const [armed, setArmed] = useState(false);
  const [notice, setNotice] = useState("");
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
    const r = active.current;
    active.current = null;
    if (r) {
      r.onresult = r.onstart = r.onerror = r.onend = null;
      r.abort();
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
    setArmed(true);
    setNotice("Preparando escucha local…");
    try {
      const Engine = engine();
      if (!Engine?.available || !("processLocally" in new Engine())) throw Error();
      for (const lang of ["es-CL", "es-ES", "es-US", "es-MX", "es"]) {
        const options: Options = { langs: [lang], processLocally: true };
        const state = await Engine.available(options);
        if (id !== epoch.current) return;
        if (state !== "available") {
          if (!["downloadable", "downloading"].includes(state)) continue;
          setNotice("Instalando español para escuchar en este PC…");
          if (!await Engine.install(options)) continue;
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
    function listen() {
      if (!Engine) return;
      const r = new Engine();
      active.current = r;
      r.lang = lang;
      r.processLocally = true;
      r.continuous = true;
      r.interimResults = false;
      r.onstart = () => setNotice("Esperando «Niza, despierta»");
      r.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const phrase = result[0].transcript.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").trim();
          if (result.isFinal && /^(?:niza|nisa)\s+(?:despierta|activate)$/.test(phrase)) {
            pause();
            callback.current();
            return;
          }
        }
      };
      r.onerror = ({ error }) => {
        if (error !== "no-speech") stop(error === "not-allowed" ? "Permite el micrófono para activar la escucha." : "Se interrumpió la escucha local. Puedes volver a activarla.");
      };
      r.onend = () => {
        if (active.current === r) retry.current = window.setTimeout(listen, 350);
      };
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
  return { armed, notice, enable, stop, pause };
}

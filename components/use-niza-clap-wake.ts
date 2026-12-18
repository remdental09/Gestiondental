"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DoubleClapDetector } from "@/lib/niza-clap-detector";
import { releaseMicHold } from "@/lib/mic-stream";

type Capture = {
  context: AudioContext;
  stream?: MediaStream;
  frame?: number;
  source?: MediaStreamAudioSourceNode;
};

/** Escucha de aplausos solo tras pulsar el botón. No transmite ni guarda audio. */
export function useNizaClapWake(ready: boolean, wake: () => void) {
  const [state, setState] = useState<"off" | "starting" | "listening">("off");
  const [count, setCount] = useState<0 | 1>(0);
  const [notice, setNotice] = useState("");
  const capture = useRef<Capture | null>(null);
  const callback = useRef(wake);
  useEffect(() => { callback.current = wake; }, [wake]);

  const dispose = useCallback(() => {
    const current = capture.current;
    capture.current = null;
    if (!current) return;
    if (current.frame !== undefined) cancelAnimationFrame(current.frame);
    if (current.stream) {
      current.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
    }
    try { current.source?.disconnect(); } catch { /* ya desconectado */ }
    void current.context.close().catch(() => undefined);
  }, []);

  const stop = useCallback((message = "") => {
    dispose();
    setState("off");
    setCount(0);
    setNotice(message);
  }, [dispose]);

  const enable = useCallback(() => {
    if (!ready || capture.current) return;
    setNotice("");
    if (!navigator.mediaDevices?.getUserMedia) {
      stop("Este navegador no permite acceder al micrófono.");
      return;
    }
    const AudioContextClass = window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) { stop("Este navegador no permite detectar aplausos."); return; }
    let context: AudioContext;
    try { context = new AudioContextClass(); }
    catch { stop("No se pudo iniciar el audio para detectar aplausos."); return; }
    const current: Capture = { context };
    capture.current = current;
    setState("starting");
    // Se solicita la salida del contexto durante el clic, antes de esperar el permiso.
    const resumed = context.resume().then(() => true, () => false);
    releaseMicHold();
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        if (capture.current !== current) { stream.getTracks().forEach(track => track.stop()); return; }
        current.stream = stream;
        let resumeTimer: number | undefined;
        const audioReady = await Promise.race([
          resumed,
          new Promise<boolean>(resolve => { resumeTimer = window.setTimeout(() => resolve(false), 5000); }),
        ]);
        window.clearTimeout(resumeTimer);
        if (capture.current !== current) return;
        if (!audioReady || context.state !== "running") throw new Error("audio-context");
        const source = context.createMediaStreamSource(stream);
        current.source = source;
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser); // Nunca se conecta a los parlantes.
        const samples = new Float32Array(analyser.fftSize);
        const detector = new DoubleClapDetector();
        stream.getAudioTracks().forEach(track => {
          track.onended = () => { if (capture.current === current) stop("El micrófono se interrumpió. Vuelve a despertar a Niza."); };
        });
        setState("listening");
        setNotice("Da dos aplausos para hablar con Niza.");
        let previous: 0 | 1 = 0;
        const sample = (now: number) => {
          if (capture.current !== current) return;
          analyser.getFloatTimeDomainData(samples);
          const found = detector.process(samples, now);
          if (found === 2) {
            stop();
            callback.current();
            return;
          }
          if (found !== previous) { previous = found; setCount(found); }
          current.frame = requestAnimationFrame(sample);
        };
        current.frame = requestAnimationFrame(sample);
      } catch (error) {
        if (capture.current !== current) return;
        const name = error instanceof Error ? error.name : "";
        stop(name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "Permite el micrófono para despertar a Niza con aplausos."
          : error instanceof Error && error.message === "audio-context"
            ? "El navegador no pudo iniciar el audio. Toca Despertar a Niza para reintentar."
            : "No se pudo activar la escucha de aplausos. Revisa el micrófono y vuelve a intentarlo.");
      }
    })();
  }, [ready, stop]);

  useEffect(() => { if (!ready && capture.current) stop(); }, [ready, stop]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === "hidden" && capture.current) stop("Escucha de aplausos desactivada al salir de la app."); };
    const leave = () => { if (capture.current) stop(); };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      dispose();
    };
  }, [dispose, stop]);

  return { state, count, notice, armed: state !== "off", enable, stop };
}

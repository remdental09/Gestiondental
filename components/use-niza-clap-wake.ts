"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NizaClapWake, type ClapWakeSnapshot } from "@/lib/niza-clap-wake";
import { releaseMicHold } from "@/lib/mic-stream";

const initial: ClapWakeSnapshot = { state: "off", count: 0, notice: "", armed: false };

/** Escucha local de aplausos. La elección se conserva mientras la app está abierta. */
export function useNizaClapWake(ready: boolean, wake: () => void, sessionState: string) {
  const [snapshot, setSnapshot] = useState(initial);
  const controller = useRef<NizaClapWake | null>(null);
  const readyRef = useRef(ready);
  const wakeRef = useRef(wake);

  useEffect(() => { wakeRef.current = wake; }, [wake]);
  useEffect(() => {
    const listener = new NizaClapWake({
      createContext: () => {
        if (!navigator.mediaDevices?.getUserMedia) return null;
        const AudioContextClass = window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        return AudioContextClass ? new AudioContextClass() : null;
      },
      getStream: () => navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
      releaseMic: releaseMicHold,
      requestFrame: callback => requestAnimationFrame(callback),
      cancelFrame: frame => cancelAnimationFrame(frame),
    }, setSnapshot, () => wakeRef.current());
    controller.current = listener;
    const leave = () => { listener.clearReturn(); listener.setAvailable(false); };
    const visibility = () => document.hidden ? leave() : listener.setAvailable(readyRef.current);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", visibility);
    visibility();
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", visibility);
      controller.current = null;
      listener.stop("", false);
    };
  }, []);
  useEffect(() => {
    readyRef.current = ready;
    controller.current?.setAvailable(ready && document.visibilityState !== "hidden");
  }, [ready, sessionState]);

  const enable = useCallback(() => controller.current?.enable(), []);
  const stop = useCallback(() => controller.current?.stop(), []);
  const pause = useCallback(() => controller.current?.pause(), []);
  const takeForVoice = useCallback(() => controller.current?.takeForVoice() ?? null, []);
  const returnAfterVoice = useCallback((stream: MediaStream) => controller.current?.returnAfterVoice(stream), []);
  return { ...snapshot, enable, stop, pause, takeForVoice, returnAfterVoice };
}

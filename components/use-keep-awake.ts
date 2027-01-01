"use client";

import { useEffect } from "react";
import { keepAwake } from "@/lib/keep-awake";

/** Mantiene la pantalla encendida mientras `active` (grabando o guiando). */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const wakeLock = (navigator as unknown as { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> } }).wakeLock;
    return keepAwake({
      request: wakeLock ? () => wakeLock.request("screen") : undefined,
      visible: () => document.visibilityState === "visible",
      onVisibility: listener => { document.addEventListener("visibilitychange", listener); return () => document.removeEventListener("visibilitychange", listener); },
      onRetry: listener => {
        const timer = window.setInterval(listener, 2000);
        window.addEventListener("focus", listener); window.addEventListener("pageshow", listener); document.addEventListener("pointerdown", listener);
        return () => { window.clearInterval(timer); window.removeEventListener("focus", listener); window.removeEventListener("pageshow", listener); document.removeEventListener("pointerdown", listener); };
      },
    });
  }, [active]);
}

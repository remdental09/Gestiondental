"use client";

import { useEffect } from "react";
import { keepAwake } from "@/lib/keep-awake";

/** Mantiene la pantalla encendida mientras `active` (grabando o guiando). */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const wakeLock = (navigator as unknown as { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    return keepAwake({
      request: wakeLock ? () => wakeLock.request("screen") : undefined,
      visible: () => document.visibilityState === "visible",
      onVisibility: listener => { document.addEventListener("visibilitychange", listener); return () => document.removeEventListener("visibilitychange", listener); },
    });
  }, [active]);
}

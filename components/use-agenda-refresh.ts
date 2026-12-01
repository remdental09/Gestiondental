"use client";

import { useEffect, useState } from "react";

/**
 * Cambia cuando conviene volver a leer la agenda: al volver a la app (p. ej. desde WhatsApp) y cada minuto mientras está
 * a la vista. Así las respuestas del paciente aparecen solas.
 */
export function useAgendaRefresh(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => { if (document.visibilityState === "visible") setTick(value => value + 1); };
    const timer = window.setInterval(bump, 60000);
    document.addEventListener("visibilitychange", bump);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", bump); };
  }, []);
  return tick;
}

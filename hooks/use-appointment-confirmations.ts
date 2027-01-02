"use client";

import { useEffect, useState } from "react";
import type { ConfirmationVia } from "@/lib/confirmation-channel";
import type { AgendaEvent, FichaAppointment } from "@/lib/appointment-events";

type Marks = {
  confirmed: Record<number, string>;
  declined: number[];
  sent: Record<number, string>;
  hints?: Record<number, string>;
  via?: Record<number, ConfirmationVia>;
};

/** Inicio y Agenda leen la misma respuesta. Las marcas nunca sobreviven
 * a un cambio de espacio y una lectura antigua no puede pisar a la nueva. */
export function useAppointmentConfirmations(
  scope: string, calendar: AgendaEvent[], appointments: FichaAppointment[],
  change: number, tick: number,
) {
  const [state, setState] = useState<{ scope: string; marks: Marks }>();
  useEffect(() => {
    if (!scope) return;
    const request = new AbortController();
    async function read() {
      const response = await fetch("/api/appointment-confirmations", { cache: "no-store", signal: request.signal });
      if (!response.ok) return;
      const data: Partial<Marks> = await response.json();
      if (request.signal.aborted) return;
      setState({ scope, marks: {
        confirmed: data.confirmed ?? {}, declined: data.declined ?? [], sent: data.sent ?? {},
        hints: data.hints ?? {}, via: data.via ?? {},
      } });
    }
    void read().catch(() => { /* Se conserva la última respuesta del mismo espacio hasta el siguiente refresco. */ });
    return () => request.abort();
  }, [scope, calendar, appointments, change, tick]);
  return state?.scope === scope ? state.marks : EMPTY;
}

const EMPTY: Marks = { confirmed: {}, declined: [], sent: {} };

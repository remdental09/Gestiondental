"use client";

import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";

/** La clave del padre separa la respuesta por bloqueo y fecha, también dentro de una serie. */
export function AgendaUnlockReason({ children, disabled }: { children: (reason: string) => ReactNode; disabled?: boolean }) {
  const [value, setValue] = useState("");
  return <>
    <label className="mt-2 block space-y-1 text-sm font-medium">Motivo del desbloqueo (opcional)
      <Input data-live-dirty={Boolean(value.trim())} className="bg-white" value={value} disabled={disabled} maxLength={120}
        onChange={event => setValue(event.target.value)} placeholder="Ej. Se canceló la reunión" />
    </label>
    {children(value.trim())}
  </>;
}

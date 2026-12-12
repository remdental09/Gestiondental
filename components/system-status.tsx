"use client";

import { useEffect, useState } from "react";

type Estado = {
  tareas: { ultima: string | null; fallando: { tarea: string; desde: string | null; detalle?: string | null }[] };
  ia: { llamadas: number; tokens: number; audioMinutos: number; limites: { llamadas: number; tokens: number; audioMinutos: number } };
};

const hora = (iso: string | null) => iso ? new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(iso)) : "—";

/** Línea de estado en Configuración: tareas automáticas y uso de IA de hoy. */
export function SystemStatus({ developer = false }: { developer?: boolean } = {}) {
  const [estado, setEstado] = useState<Estado | null>(null);
  useEffect(() => {
    let alive = true;
    setEstado(null);
    fetch(developer ? "/api/estado?view=developer" : "/api/estado", { cache: "no-store" }).then(async (response) => { if (alive && response.ok) setEstado(await response.json() as Estado); }).catch(() => {});
    return () => { alive = false; };
  }, [developer]);
  if (!estado) return null;
  const { tareas, ia } = estado;
  const fallando = tareas.fallando.length > 0;
  const pct = Math.min(100, Math.round(100 * Math.max(ia.llamadas / ia.limites.llamadas, ia.tokens / ia.limites.tokens)));
  return (
    <section className="surface space-y-1 text-sm" aria-label={developer ? "Estado técnico del sistema" : "Mi uso de IA"} data-testid="estado-sistema">
      {developer && <><p className={fallando ? "font-medium text-amber-800" : "text-[#4e4b5b]"}>
        {fallando
          ? <>Tareas automáticas con errores: {tareas.fallando.map((item) => `${item.tarea} (desde ${hora(item.desde)})`).join(", ")}. Revisar la sincronización y los servicios afectados.</>
          : tareas.ultima ? <>Tareas automáticas al día · última revisión {hora(tareas.ultima)}.</> : <>Tareas automáticas: aún sin registros (aparecen tras la próxima revisión, cada 15 minutos).</>}
      </p>
      {tareas.fallando.some((item) => item.detalle) && <p className="break-words text-xs text-[#6e6b7b]">{tareas.fallando.filter((item) => item.detalle).map((item) => `${item.tarea}: ${item.detalle}`).join(" · ")}</p>}
      </>}
      {!developer && <p className={pct >= 90 ? "text-amber-800" : "text-[#6e6b7b]"}>IA hoy: {ia.llamadas} de {ia.limites.llamadas} consultas{ia.audioMinutos ? ` · ${ia.audioMinutos} min de audio` : ""} ({pct}% del tope diario).</p>}
    </section>
  );
}

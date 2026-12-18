"use client";

import { LockKeyhole, TriangleAlert } from "lucide-react";
import { agendaBlockLabel, useAgendaBlocks } from "@/components/use-agenda-blocks";
import { addDays, isClock, isIsoDay, toMinutes } from "@/lib/agenda-box";
import { appointmentBlockNotices } from "@/lib/appointment-block-notice";

export function AppointmentBlockNotice({ day, time, minutes, box, professionalId }: {
  day: string; time: string; minutes: number; box: string; professionalId?: number | null;
}) {
  const validDay = isIsoDay(day);
  const lastDay = validDay && isClock(time) && toMinutes(time) + minutes > 1440 ? addDays(day, 1) : day;
  const data = useAgendaBlocks(validDay ? day : "", validDay ? lastDay : "", validDay);
  if (!validDay) return null;
  if (data.error) return (
    <div role="alert" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
      <p className="font-semibold">No se pudo verificar si la agenda está bloqueada.</p>
      <button type="button" className="mt-2 font-semibold underline" onClick={data.retry}>Reintentar</button>
    </div>
  );
  if (!data.loaded) return null;
  const boxId = data.boxes.find(item => item.name === box)?.id ?? null;
  const notices = appointmentBlockNotices(data.blocks, { day, time, minutes, boxId, professionalId });
  if (!notices.length) return null;
  const fullDayBlocked = notices.some(item => item.allDay && item.day === day);
  const conflict = fullDayBlocked || notices.some(item => item.overlaps);
  const Icon = conflict ? LockKeyhole : TriangleAlert;
  return (
    <section
      data-testid="appointment-block-notice"
      role={conflict ? "alert" : "status"}
      aria-label="Aviso de bloqueo de agenda"
      className={`rounded-xl border-2 p-4 shadow-sm ${conflict ? "border-red-500 bg-red-50 text-red-950" : "border-amber-400 bg-amber-50 text-amber-950"}`}
    >
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
        <div className="min-w-0 space-y-2">
          <h3 className="text-lg font-bold leading-tight">{conflict ? "Agenda bloqueada" : "Hay un bloqueo este día"}</h3>
          <p className="text-sm font-medium">{fullDayBlocked ? "El día seleccionado está bloqueado. Elige otra fecha." : conflict ? "El horario elegido se cruza con un bloqueo. Elige otra fecha u hora." : "Revisa las horas bloqueadas antes de agendar."}</p>
          <ul className="space-y-1.5 text-sm">
            {notices.map(({ block, day: occurrenceDay, allDay, overlaps }) => (
              <li key={`${block.id}-${occurrenceDay}`} className="break-words">
                <strong>{block.reason || "Sin motivo indicado"}</strong>
                {" · "}{allDay ? "Día completo" : `${block.start}–${block.end}`}
                {occurrenceDay !== day && ` · ${occurrenceDay}`}
                {" · "}{agendaBlockLabel(block, data.boxes, data.professionals)}
                {overlaps && " · Horario elegido"}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

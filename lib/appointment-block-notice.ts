import { addDays, appointmentBlockingBlock, blockOccursOn, isClock, isIsoDay, toMinutes, type AgendaBlock } from "./agenda-box.ts";

export type AppointmentBlockCandidate = {
  day: string;
  time: string;
  minutes: number;
  boxId: number | null;
  professionalId?: number | null;
};

/** Bloqueos pertinentes al día elegido, con el mismo criterio de conflicto que al guardar. */
export function appointmentBlockNotices(blocks: AgendaBlock[], candidate: AppointmentBlockCandidate) {
  if (!isIsoDay(candidate.day)) return [];
  const hasTime = isClock(candidate.time);
  const nextDay = addDays(candidate.day, 1);
  return blocks.flatMap(block => {
    if (block.boxId !== null && block.boxId !== candidate.boxId) return [];
    if (block.professionalId != null && candidate.professionalId != null && block.professionalId !== candidate.professionalId) return [];
    const overlaps = hasTime && Boolean(appointmentBlockingBlock([block], candidate));
    const occursToday = blockOccursOn(block, candidate.day);
    if (!occursToday && !overlaps) return [];
    const overlapsToday = hasTime && occursToday &&
      toMinutes(candidate.time) < toMinutes(block.end) &&
      toMinutes(block.start) < Math.min(1440, toMinutes(candidate.time) + candidate.minutes);
    return [{
      block,
      day: overlaps && !overlapsToday ? nextDay : candidate.day,
      overlaps,
      allDay: toMinutes(block.start) === 0 && toMinutes(block.end) === 1440,
    }];
  }).sort((a, b) => Number(b.overlaps) - Number(a.overlaps) || a.day.localeCompare(b.day) || a.block.start.localeCompare(b.block.start));
}

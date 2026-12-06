import type { ClinicalImage, ToothHistoryEvent } from "../app/clinical-data.ts";
import { chileDay } from "./chile-day.ts";

export type ToothFeedItem =
  | { kind: "event"; key: string; day: string; recordedAt: string; event: ToothHistoryEvent }
  | { kind: "image"; key: string; day: string; recordedAt: string; image: ClinicalImage };

export type ToothFeedSession = { key: string; day: string; items: ToothFeedItem[] };

/** Only explicit tooth assignments enter the clinical history; general images remain in Imágenes. */
export function toothHistoryFeed(tooth: number, history: ToothHistoryEvent[], images: ClinicalImage[] = [], through?: string): ToothFeedSession[] {
  const items: ToothFeedItem[] = [
    ...history.filter(event => event.tooth === tooth).map(event => ({
      kind: "event" as const, key: `event:${event.id}`, day: chileDay(event.clinicalDate || event.recordedAt), recordedAt: event.recordedAt, event,
    })),
    ...images.filter(image => image.tooth === tooth).map(image => ({
      kind: "image" as const, key: `image:${image.id}`, day: chileDay(image.addedOn || image.addedAt), recordedAt: image.addedAt, image,
    })),
  ].filter(item => !through || !item.day || item.day <= through);
  items.sort((a, b) => b.day.localeCompare(a.day) || b.recordedAt.localeCompare(a.recordedAt) || a.key.localeCompare(b.key));
  const sessions: ToothFeedSession[] = [];
  for (const item of items) {
    const key = item.day ? `day:${item.day}` : item.key;
    const last = sessions[sessions.length - 1];
    if (last?.key === key) last.items.push(item);
    else sessions.push({ key, day: item.day, items: [item] });
  }
  return sessions;
}

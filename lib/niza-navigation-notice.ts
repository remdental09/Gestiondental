import type { LiveScreen } from "./live-screen.ts";

type Destination = Pick<LiveScreen, "section" | "patientId" | "tab">;
type DestinationNotice = Destination & { epoch: number; message: string };

// Los avisos generales (preguntas, errores, etc.) no dependen de la vista.
export type NavigationNotice = string | DestinationNotice;

export function destinationNotice(message: string, { section, patientId, tab }: Destination, epoch: number): DestinationNotice {
  return { message, section, patientId, tab, epoch };
}

export function currentNavigationNotice(notice: NavigationNotice, screen: Destination | undefined, session: { isCurrent(epoch: number): boolean }): NavigationNotice {
  if (typeof notice === "string") return notice;
  return screen && screen.section === notice.section && screen.patientId === notice.patientId &&
    screen.tab === notice.tab && session.isCurrent(notice.epoch) ? notice : "";
}

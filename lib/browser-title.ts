export const SPEAKDENT_TITLE = "SpeakDent";

export function speakDentTabTitle(section: string, patientName: string | null | undefined, intakeCount: number): string {
  const title = section === "Ficha clínica" && patientName ? `${patientName} · ${SPEAKDENT_TITLE}` : SPEAKDENT_TITLE;
  return intakeCount > 0 ? `(${intakeCount}) Preingreso · ${title}` : title;
}

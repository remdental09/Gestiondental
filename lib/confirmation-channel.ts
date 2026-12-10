/**
 * Por dónde confirmó el paciente una cita de la agenda (ids de agenda: negativo = cita de la ficha, positivo = evento de Google).
 * La confirmación de la agenda junta tres caminos que antes se veían igual («✓ Confirmada»): el botón del correo, el enlace de
 * WhatsApp y la marca a mano del equipo. WhatsApp manda sobre el correo porque, al confirmar por WhatsApp, un «no asistiré»
 * anterior del correo se reescribe como confirmado.
 */
export type ConfirmationVia = "correo" | "whatsapp" | "manual";

export function confirmationVia(input: {
  confirmed: Record<number, string>;
  byMail: Record<number, string>;
  byWhatsApp: Record<number, string>;
  /** Estados del ciclo («cal:id» / «app:id»). */
  attendance: Record<string, string>;
}): Record<number, ConfirmationVia> {
  const statusOf = (id: number) => input.attendance[id > 0 ? `cal:${id}` : `app:${-id}`] ?? "";
  const out: Record<number, ConfirmationVia> = {};
  for (const key of Object.keys(input.confirmed)) {
    const id = Number(key);
    const status = statusOf(id);
    out[id] = input.byWhatsApp[id] || status === "confirmada_whatsapp" ? "whatsapp"
      : input.byMail[id] || status === "confirmada_email" ? "correo" : "manual";
  }
  return out;
}

export const VIA_LABEL: Record<ConfirmationVia, string> = { correo: "por correo", whatsapp: "por WhatsApp", manual: "marcada a mano" };

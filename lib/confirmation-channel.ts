/**
 * Por dónde confirmó el paciente una cita de la agenda (ids de agenda: negativo = cita de la ficha, positivo = evento de Google).
 * La confirmación de la agenda junta tres caminos que antes se veían igual («✓ Confirmada»): el botón del correo, el enlace de
 * WhatsApp y la marca a mano del equipo. Si hay respuesta por los dos canales, vale la más reciente.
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
    const mail = input.byMail[id], whatsapp = input.byWhatsApp[id];
    // Con las dos respuestas manda la más reciente; el estado del ciclo solo decide cuando no hay respuesta registrada.
    out[id] = mail && whatsapp ? (Date.parse(whatsapp) >= Date.parse(mail) || Number.isNaN(Date.parse(mail)) ? "whatsapp" : "correo")
      : whatsapp || (!mail && status === "confirmada_whatsapp") ? "whatsapp"
      : mail || status === "confirmada_email" ? "correo" : "manual";
  }
  return out;
}

export const VIA_LABEL: Record<ConfirmationVia, string> = { correo: "por correo", whatsapp: "por WhatsApp", manual: "marcada a mano" };

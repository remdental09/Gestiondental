/** Reglas puras de los correos autorizados para reenviar informes a la bandeja. */
export const SENDERS_MAX = 5;
export const SENDER_CODE_MINUTES = 15;
export const SENDER_CODE_ATTEMPTS = 5;
export const SENDER_CODE_RESEND_SECONDS = 60;

/** Correo del código de confirmación: dice qué cuenta lo pidió y para qué sirve. */
export function senderCodeEmail(code: string, accountEmail: string) {
  const subject = `Código ${code} para recibir informes en SpeakDent`;
  const text = `La cuenta ${accountEmail} pidió recibir informes y radiografías reenviados desde este correo.\n\nTu código es ${code}. Vale ${SENDER_CODE_MINUTES} minutos.\n\nSi no fuiste tú, ignora este mensaje: sin el código no se activa nada.`;
  const html = `<p>La cuenta <strong>${accountEmail.replace(/[<>&]/g, "")}</strong> pidió recibir informes y radiografías reenviados desde este correo.</p><p>Tu código es <strong style="font-size:1.4em;letter-spacing:.2em">${code}</strong>. Vale ${SENDER_CODE_MINUTES} minutos.</p><p>Si no fuiste tú, ignora este mensaje: sin el código no se activa nada.</p>`;
  return { subject, text, html };
}

export type SenderRow = { code_hash: string; code_expires_at: string; attempts: number };
/** ok | expirado | intentos | incorrecto (el hash ya viene calculado para el código escrito). */
export function judgeSenderCode(row: SenderRow, typedHash: string, now: Date): "ok" | "expirado" | "intentos" | "incorrecto" {
  if (!row.code_hash || !row.code_expires_at || row.code_expires_at < now.toISOString()) return "expirado";
  if (row.attempts >= SENDER_CODE_ATTEMPTS) return "intentos";
  return row.code_hash === typedHash ? "ok" : "incorrecto";
}

/** Listado de envíos de preingreso: estado de cada enlace según lo que ya se sabe de él. */
export type IntakeSendState = "esperando" | "recibido" | "ficha" | "vencido";
export type IntakeSendOrigin = "correo" | "enlace" | "qr";

export type IntakeSendRow = {
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  patientId: number | null;
  submittedName: string | null;
  sentTo: string | null;
  emailStatus: string | null;
};

/** esperando: el paciente aún no responde · recibido: respondió y falta crear la ficha · ficha: ya es paciente · vencido: pasaron 7 días sin respuesta. */
export function intakeSendState(row: Pick<IntakeSendRow, "expiresAt" | "usedAt" | "patientId" | "submittedName">, nowIso: string): IntakeSendState {
  if (row.patientId != null) return "ficha";
  if (row.usedAt && row.submittedName) return "recibido";
  return row.expiresAt <= nowIso ? "vencido" : "esperando";
}

/** Cómo salió el enlace: por correo, copiado o compartido, o respuesta llegada por el QR de sala de espera (se crea ya usada). */
export function intakeSendOrigin(row: Pick<IntakeSendRow, "createdAt" | "usedAt" | "sentTo">): IntakeSendOrigin {
  if (row.sentTo) return "correo";
  if (row.usedAt && row.usedAt === row.createdAt) return "qr";
  return "enlace";
}

export function describeIntakeSend(row: IntakeSendRow, id: number, nowIso: string) {
  return {
    id,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    receivedAt: row.usedAt,
    state: intakeSendState(row, nowIso),
    origin: intakeSendOrigin(row),
    sentTo: row.sentTo,
    emailStatus: row.emailStatus === "sent" || row.emailStatus === "failed" ? row.emailStatus : null,
    name: row.submittedName,
  };
}
export type IntakeSend = ReturnType<typeof describeIntakeSend>;

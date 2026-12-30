/** Datos inventados para una demostración sin red, sin usar pacientes ni correos de producción. */
import { scanReportMail, type PilotMessage, type PilotWorkspace } from "./gmail-report-pilot.ts";
const workspace: PilotWorkspace = {
  owner: "demo-a", patients: [{ id: 1, name: "Paciente Demostración Uno" }], knownSenders: ["centro@example.test"],
};
const file = (id: string, name: string) => ({ id, name, size: 1024 });
const base = { owner: workspace.owner, from: "centro@example.test" };
const mail: PilotMessage[] = [
  { ...base, id: "radiologia", subject: "Radiografía panorámica - Paciente Demostración Uno", attachments: [file("r", "radiografia.pdf")] },
  { ...base, id: "laboratorio", from: "medico@example.test", subject: "Pase médico - Paciente Demostración Uno", attachments: [file("p", "pase-medico.pdf")] },
  { ...base, id: "factura", subject: "Factura", attachments: [file("f", "factura.pdf")] },
  { ...base, id: "personal", from: "persona@example.test", subject: "Paciente Demostración Uno, contrato", attachments: [file("c", "contrato.pdf")] },
  { ...base, id: "portal", subject: "Tomografía disponible", attachments: [], hasPortalLink: true },
  { ...base, owner: "demo-b", id: "otra-cuenta", subject: "Radiografía", attachments: [file("x", "radiografia.pdf")] },
];
export function demoGmailReportDetection() {
  return scanReportMail(mail, workspace);
}

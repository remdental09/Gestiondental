import { POST as handleMcp } from "@/app/mcp/route";
import { liveNavigationFunctions } from "@/lib/live-navigation";
import { liveUiFunctions } from "@/lib/live-ui";

export const liveWrites = ["append_clinical_evolution", "set_tooth_status", "set_tooth_surface", "update_patient_contact", "create_appointment", "move_app_appointment", "cancel_app_appointment"];
const liveReads = ["list_agenda", "list_patient_evolutions", "get_evolution", "find_evolutions_by_date", "find_patient", "get_patient_record", "get_dental_chart", "get_drive_backup_snapshot", "list_received_imaging", "list_patient_images", "get_appointment_availability", "list_app_appointments"];
export const liveNames = new Set([...liveReads, ...liveWrites]);

export async function clinicalRpc(ownerId: string, method: string, params: unknown) {
  const response = await handleMcp(new Request("https://speakdent.cl/mcp", {
    method: "POST", headers: { "oai-authenticated-user-id": ownerId },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
  const payload = await response.json() as {error?: unknown; result: { tools: {name:string;description:string;inputSchema:{properties:Record<string,unknown>}}[]; structuredContent?:unknown; content:unknown }};
  if (payload.error) throw new Error("Falló la consulta clínica");
  return payload.result;
}

type LiveFunction = { type: "function"; name: string; strict: boolean; description: string; parameters: Record<string, unknown> };

export async function clinicalFunctions(ownerId: string): Promise<LiveFunction[]> {
  const catalog = await clinicalRpc(ownerId, "tools/list", {});
  return catalog.tools.filter((tool: {name:string}) => liveNames.has(tool.name))
    .map((tool: {name:string;description:string;inputSchema:{properties:Record<string,unknown>}}): LiveFunction => ({
      type: "function", name: tool.name, strict: false,
      description: tool.name === "get_drive_backup_snapshot" ? "Lee la ficha completa por páginas, incluido su historial. Usa offset para continuar." : tool.name === "append_clinical_evolution" ? "Prepara el borrador escrito de la entrevista para revisión y edición por el profesional. Identifica primero al paciente. El profesional lo acepta en pantalla." : tool.description,
      parameters: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, ...(liveReads.includes(tool.name) && tool.name !== "list_agenda" ? { offset: { type: "integer", minimum: 0, description: "Continuación de una respuesta extensa" } } : {}) } },
    })).concat([{
      type: "function",
      name: "save_reviewed_evolution",
      strict: false,
      description: "Guarda el borrador de evolución que ya está visible en SpeakDent cuando el profesional ordena explícitamente guardarlo por voz. Usa el texto y la fecha que estén actualmente en el editor. No pide pulsar un botón.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    }], liveNavigationFunctions, liveUiFunctions);
}

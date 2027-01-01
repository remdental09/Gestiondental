import type { OdontogramData, ToothHistoryEvent } from "../app/clinical-data.ts";
import type { EvolveStep } from "./tooth-evolve.ts";

/** Solo en memoria durante la confirmación. El texto clínico nunca entra al historial de fallos. */
export type Proof = {
  patientId: number; requestId: string; noteId: number; scope: string;
  date: string; title: string; body: string; steps: EvolveStep[];
};
type Readback = {
  odontogram?: OdontogramData;
  annulled?: boolean;
  note?: { id: number; patientId: number; requestId: string; clinicalDate: string; title: string; body: string; status: string };
  events?: ToothHistoryEvent[];
};
export function checkQuickEvolution(expected: Proof, read: Readback) {
  const n = read.note;
  const note = !!n && n.status === "vigente" && n.id === expected.noteId && n.patientId === expected.patientId &&
    n.requestId === expected.requestId && n.clinicalDate === expected.date &&
    n.title === expected.title.trim().slice(0, 180) && n.body === expected.body.trim().slice(0, 30000);
  const events = read.events;
  const chart = note && Array.isArray(events) && events.length === expected.steps.length && expected.steps.every((step, index) => {
    const matches = events.filter(event => event.source === "evolution" && event.sourceEvolutionId === expected.noteId &&
      event.sourceActionId === "evolve:" + index && event.tooth === step.tooth && event.clinicalDate === expected.date);
    if (matches.length !== 1) return false;
    const event = matches[0], after = event.after;
    if (step.historyTitle && step.historyTitle !== event.title) return false;
    switch (step.action) {
      case "setToothSurface": {
        if (event.eventType !== "surface" || !event.surface || event.surface !== step.surface) return false;
        const actual = after?.surfaces?.[event.surface], finding = step.finding as Record<string, unknown>;
        return !!actual && !!finding && Object.entries(finding).every(([field, value]) =>
          value == null ? actual[field as keyof typeof actual] == null : actual[field as keyof typeof actual] === value);
      }
      case "setToothStatus": return event.eventType === "status" && !!after &&
        (after.status === step.status || !!after.extras?.includes(String(step.status)));
      case "setCrownDetails": return event.eventType === "crown" && !!after?.crown &&
        after.crown.material === step.material && after.crown.foundation === step.foundation;
      case "setToothMissingReason": return event.eventType === "missing_reason" && after?.missingReason === step.reason;
      case "addToothNote": return event.eventType === "diagnosis" && event.detail === String(step.text).trim().slice(0, 400);
      default: return false;
    }
  });
  return { note, chart, verified: note && chart };
}

const pending = new Map<string, { proof?: Proof }>();
export function captureQuickSave(token: string) {
  const slot: { proof?: Proof } = {};
  pending.set(token, slot);
  return {
    result: () => slot.proof,
    close: () => { if (pending.get(token) === slot) pending.delete(token); },
  };
}
export function reportQuickSave(token: string, proof: Proof) {
  const slot = pending.get(token);
  if (slot && !slot.proof) slot.proof = proof;
}

/** Dos intentos exclusivamente de lectura. Nunca se repite el guardado. */
export async function readQuickSave(expected: Proof, get = fetch, resume = false): Promise<Readback | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await get("/api/clinical", {
        method: "POST", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(4000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "readQuickEvolution", patientId: expected.patientId,
          requestId: expected.requestId, expectedBudgetScope: expected.scope, ...(resume ? { resume: true } : {}) }),
      });
      if (response.ok) return await response.json() as Readback;
      if (resume && response.status === 409 && (await response.json().catch(() => null) as { code?: string } | null)?.code === "evolution_annulled")
        return { annulled: true };
      if (response.status < 500) break;
    } catch { /* solo se reintenta el transporte de la lectura */ }
  }
  return null;
}

export async function verifyQuickSave(expected: Proof, get = fetch) {
  const read = await readQuickSave(expected, get);
  return read ? checkQuickEvolution(expected, read) : null;
}

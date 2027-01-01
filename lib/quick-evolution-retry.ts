import type { OdontogramData } from "../app/clinical-data.ts";
import { evolveNote, evolveSteps, evolveZoneNote, type EvolveInput, type EvolveTarget } from "./tooth-evolve.ts";
import { checkQuickEvolution, readQuickSave, reportQuickSave, type Proof } from "./quick-evolution-proof.ts";

type Form = {
  scope: string; patientId: number; tooth: number; target: EvolveTarget;
  input: EvolveInput; date: string; note: string; status?: string;
};
type Attempt = Omit<Proof, "noteId"> & { noteId?: number; completed: number; busy: boolean };
type SavedNote = { id: number; patientId: number };
type Effects<N extends SavedNote> = {
  persist: (input: Record<string, unknown>) => Promise<{ note: N; odontogram: OdontogramData }>;
  current: () => boolean;
  onNote: (note: N) => void;
  onChart: (chart: OdontogramData) => void;
  get?: typeof fetch;
};

// El estado de la pieza cambia en el primer paso. No forma parte de la identidad del gesto.
function keyOf({ scope, patientId, target, input, date, note }: Form) {
  return JSON.stringify([scope, patientId, target, input, date, note]);
}

/** Una instancia por pantalla. Ningún dato clínico se escribe en el almacenamiento del navegador. */
export class QuickEvolutionRequests {
  private pending = new Map<string, Attempt>();

  hasNote(form: Form) {
    return this.pending.get(keyOf(form))?.noteId !== undefined;
  }

  async save<N extends SavedNote>(form: Form, operation: string, effects: Effects<N>) {
    const { scope, patientId, target, tooth, input, date, note, status } = form;
    const key = keyOf(form);
    const checkOrigin = () => {
      if (!effects.current()) throw new Error("Cambió la ficha o el espacio. Revisa la ficha original antes de continuar.");
    };
    checkOrigin();
    let attempt = this.pending.get(key);
    if (attempt?.busy) throw new Error("Este guardado sigue en curso.");
    if (!attempt) {
      const content = target.kind === "zone" ? evolveZoneNote(target.zone, input, note) : evolveNote(tooth, input, note, status);
      const steps = target.kind === "zone" ? [] : evolveSteps(tooth, input, date, note, status);
      attempt = { scope, patientId, date, requestId: crypto.randomUUID(), ...content, steps, completed: 0, busy: false };
      this.pending.set(key, attempt);
    }
    attempt.busy = true;
    const { requestId, title, body, steps } = attempt;
    try {
      const resuming = attempt.noteId !== undefined;
      if (!resuming) {
        // Si se perdió la respuesta de la nota, addNote recupera la misma solicitud y el mismo texto.
        const saved = await effects.persist({ action: "addNote", patientId, title, body, clinicalDate: date,
          requestId, chartHandled: true, expectedBudgetScope: scope }).catch((error: unknown) => {
          if (error instanceof Error && error.message.includes("fue anulada")) this.pending.delete(key);
          throw error;
        });
        if (saved.note?.patientId !== patientId || !Number.isSafeInteger(saved.note.id) || saved.note.id <= 0)
          throw new Error("No se pudo identificar la evolución guardada. Revisa la ficha.");
        attempt.noteId = saved.note.id;
        checkOrigin();
        effects.onNote(saved.note);
      }
      const noteId = attempt.noteId!;
      const proof = { scope, patientId, date, requestId, noteId, title, body, steps };
      reportQuickSave(operation, proof);
      if (resuming) {
        const read = await readQuickSave(proof, effects.get, true);
        checkOrigin();
        if (read?.annulled) {
          this.pending.delete(key);
          throw new Error("La evolución fue anulada. Revisa la ficha antes de registrar una nueva.");
        }
        // Los pasos se escriben en orden. Solo avanzamos sobre un prefijo exacto y sin duplicados.
        const count = read?.events?.length;
        if (!read?.odontogram || count === undefined || count < attempt.completed || count > steps.length ||
            !checkQuickEvolution({ ...proof, steps: steps.slice(0, count) }, read).verified)
          throw new Error("No pude verificar la evolución y sus pasos. Revisa la ficha antes de reintentar. No se repitió el guardado.");
        attempt.completed = count;
        effects.onChart(read.odontogram);
      }
      for (let index = attempt.completed; index < steps.length; index++) {
        checkOrigin();
        const data = await effects.persist({ ...steps[index], patientId, expectedBudgetScope: scope,
          sourceEvolutionId: noteId, sourceActionId: `evolve:${index}` }).catch((reason: unknown) => {
          const detail = reason instanceof Error ? reason.message : "Error al guardar.";
          throw new Error(`La evolución está guardada. Queda por comprobar el odontograma. ${detail} Pulsa «Revisar y guardar» sin cambiar los datos para completar lo pendiente.`);
        });
        attempt.completed = index + 1;
        checkOrigin();
        effects.onChart(data.odontogram);
      }
      this.pending.delete(key);
    } finally {
      attempt.busy = false;
    }
  }
}

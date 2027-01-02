import { waitForUiMatch,trackUiInterrupt } from "./live-ui-wait.ts";
import { patientTabLabel, resolvePatientTab, resolveSection } from "./speakdent-map.ts";
import { parseTaskRows, type TaskRow } from "./live-task-sequence.ts";
import type { LiveNavigation } from "./live-navigation.ts";

type Screen = { section?: string; tab?: string; patientId?: number };
export type ModuleAccess = {
  screen: () => Screen | undefined;
  navigate: (target: LiveNavigation) => { shown: boolean; message: string } | undefined;
  blocked: () => boolean;
};

export function destination(name: string, patientId?: number): LiveNavigation | null {
  if (!name.trim() || name.length > 60) return null;
  if (patientId) {
    const tab = resolvePatientTab(name);
    return tab ? { kind: "patient", patientId, tab } : null;
  }
  const section = resolveSection(name);
  // Configuración desmonta los controles flotantes.
  return section && section !== "Configuración" ? { kind: "section", section } : null;
}

/** Solo navegación, desplazamiento y lectura. Rechazar la orden completa si queda texto sin interpretar. */
export function desktopPlan(order: string, patientId?: number): TaskRow[] | string {
  const parts = order.trim().replace(/^niza[, ]+/i, "").replace(/[.]$/, "").split(/\s*(?:[;\n]|,\s*(?:y\s+)?(?:luego\s+|después\s+)?(?=abre |muestra |comprueba |ve a )|\s+(?:y\s+)?(?:luego|después|despues)\s+|\s+y\s+(?=abre |muestra |comprueba |ve a ))\s*/i);
  const rows = [];
  for (const part of parts) {
    const match = /^(abre|abrir|ve a|ir a|muestra|muéstrame|mostrar|busca en pantalla|comprueba|verifica|comprobar)\s+(.+)$/i.exec(part.trim());
    if (!match) return "Di abre, muestra o comprueba en cada paso. No ejecuté la secuencia.";
    const accion = /^(abre|abrir|ve a|ir a)$/i.test(match[1]) ? "abrir" : /^(comprueba|verifica|comprobar)$/i.test(match[1]) ? "comprobar" : "mostrar";
    const en = accion === "abrir" ? match[2].replace(/^(?:la pestaña de |la sección de |los |las |la |el )/i, "") : match[2];
    if (accion === "abrir" && !destination(en, patientId))
      return patientId ? "Usa una pestaña de la ficha actual. No cambié de paciente." : "Usa una sección del menú o abre primero la ficha.";
    rows.push({ accion, en });
  }
  return parseTaskRows(rows);
}

export async function openTaskModule(target: LiveNavigation, access: ModuleAccess, active: () => boolean,
  wait: (ms: number) => Promise<unknown>) {
  const reached = () => {
    const view = access.screen();
    return target.kind === "patient" ? view?.patientId === target.patientId && view.tab === patientTabLabel(target.tab)
      : target.kind === "section" && view?.section === target.section && !view.patientId;
  };
  const blocked = { done: false, pressed: false, message: "Hay una edición pendiente o cambió la pantalla." };
  if (!active() || access.blocked() || access.screen()?.patientId !== (target.kind === "patient" ? target.patientId : undefined)) return blocked;
  const interrupted=trackUiInterrupt();
  if (!reached()) {
    const result = access.navigate(target);
    if (!result?.shown) return { ...blocked, message: result?.message ?? "No se pudo abrir la sección." };
  }
  // Observar la transición sin enviar la navegación de nuevo.
  if(typeof MutationObserver!=="undefined" && typeof document!=="undefined"){
    const valid=()=>!interrupted()&&active()&&!access.blocked()&&
      access.screen()?.patientId===(target.kind==="patient"?target.patientId:undefined);
    const found=await waitForUiMatch(()=>!valid()?false:reached()?true:null,2220);
    return found&&valid()&&reached()?{done:true,verified:true,message:"Vista comprobada."}:blocked;
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    await wait(attempt < 3 ? 80 : 220);
    if (!active() || access.blocked()) return blocked;
    if (reached()) return { done: true, verified: true, message: "Vista comprobada." };
  }
  return { done: false, verified: false, message: "La vista solicitada aún no está disponible." };
}

/** Un solo punto de continuación, sin almacenamiento, autorizaciones ni datos fuera de esta instancia. */
export class TaskMemory {
  private pending?: { id: string; scope: string; patient?: number; place: string; next: number; rows: TaskRow[]; until: number };
  clear() { this.pending = undefined; }
  pause(scope: string, patient: number | undefined, place: string, next: number, rows: TaskRow[]) {
    this.clear();
    if (!scope || next >= rows.length || rows.slice(next).some(row => !["mostrar","comprobar","abrir"].includes(row.accion))) return;
    const id = crypto.randomUUID();
    this.pending = { id, scope, patient, place, next, rows, until: Date.now() + 10 * 60_000 };
    return id;
  }
  take(id: unknown, scope: string, patient: number | undefined, place: string) {
    const item = this.pending;
    this.clear();
    return item && item.id === id && item.scope === scope && item.patient === patient &&
      item.place === place && Date.now() < item.until ? item : undefined;
  }
}

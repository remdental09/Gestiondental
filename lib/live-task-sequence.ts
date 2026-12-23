import { MAX_TASK_STEPS, TASK_ACTIONS } from "./live-task-tools.ts";
import type { ComputerResult } from "./live-computer.ts";

export type TaskRow = { accion: string; en: string; valor: string; contexto: string; esperado: string };
type Run = (name: string, args: Record<string, unknown>, approved?: boolean) => Promise<ComputerResult>;

/** La orden entera se valida antes del primer clic. Nunca recortar una indicación o un texto clínico. */
export function parseTaskRows(raw: unknown): TaskRow[] | string {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return "La secuencia debe ser una lista de pasos.";
  if (raw.length > MAX_TASK_STEPS) return `La orden supera los ${MAX_TASK_STEPS} pasos. No ejecuté ninguno.`;
  const rows: TaskRow[] = [];
  for (const item of raw) {
    const invalid = `Revisa el paso ${rows.length + 1}. No ejecuté ninguno.`;
    if (!item || typeof item !== "object" || Array.isArray(item)) return invalid;
    const data = item as Record<string, unknown>;
    if (Object.keys(data).some(key => !["accion","en","valor","contexto","esperado"].includes(key) || typeof data[key] !== "string")) return invalid;
    const field = (name: string) => String(data[name] ?? "").trim();
    const accion = field("accion"), en = field("en"), valor = field("valor"), contexto = field("contexto"), esperado = field("esperado");
    if (!TASK_ACTIONS.includes(accion) || !en || en.length > 120 || contexto.length > 120 || esperado.length > 200 ||
        (["escribir","elegir"].includes(accion) && !valor) || valor.length > (accion === "elegir" ? 120 : 2000) ||
        (accion === "comprobar" && (contexto || esperado)) || (accion === "abrir" && (valor || contexto || esperado))) return invalid;
    rows.push({ accion, en, valor, contexto, esperado });
  }
  return rows;
}

export const rowText = (row: TaskRow) => row.accion.replace("_", " ") + " «" + row.en + "»" +
  (row.contexto ? " en «" + row.contexto + "»" : "") + (row.valor ? ": " + row.valor : "");

/** La acción se intenta una sola vez. Solo la observación de una transición lenta admite otra lectura. */
export async function executeTaskRow(row: TaskRow, approved: boolean, run: Run, active: () => boolean, settle: () => Promise<unknown>): Promise<ComputerResult> {
  const stopped = { done: false, cancelled: true, message: "Se interrumpió la secuencia." };
  if (!active()) return stopped;
  const context = row.contexto ? { context: row.contexto } : {};
  const target = { label: row.en, ...context };
  const check = async (expect: string): Promise<ComputerResult> => {
    const read = () => run("look_at_screen", { expect });
    const attempt = async (): Promise<ComputerResult> => {
      try { return await read(); }
      catch { return { done: false, verified: false, message: "No pude leer la pantalla." }; }
    };
    let result = await attempt();
    for (let retry = 0; retry < 2 && active() && !result.cancelled &&
      (result.verified === false || result.onScreen === false); retry++) {
      await settle();
      if (!active()) return stopped;
      result = await attempt();
    }
    if (!active()) return stopped;
    return result.verified === true && result.onScreen !== false ? result :
      { ...result, done: false, verified: false, message: `No pude comprobar «${expect}». ${result.message}` };
  };
  if (row.accion === "comprobar") return check(row.en);
  if (row.accion === "abrir") return { done: false, pressed: false, message: "Falta el navegador de módulos." };
  const result = row.accion === "mostrar" ? await run("scroll_to_element", { query: row.en, ...context })
    : row.accion === "elegir" ? await run("choose_option", { ...target, option: row.valor })
    : row.accion === "escribir" ? await run("type_text", { ...target, text: row.valor })
    : await run("click", { ...target, ...(row.accion === "doble_clic" ? { double: true } : {}) }, approved);
  if (!active() || result.cancelled) return stopped;
  if (result.needsVoiceConfirmation || result.done !== true || result.verified === false || result.inView === false) return result;
  if (!row.esperado) return result;
  const verified = await check(row.esperado);
  if (!verified.verified) return { ...verified, pressed: result.pressed, message: verified.message + " No repitas la acción." };
  return verified;
}

/** Detecta también ciclos A → B → A sin confundir un mismo control en formularios distintos. */
export class TaskProgress {
  private seen = new Set<string>();
  advance(screen: unknown, step: unknown) {
    const key = JSON.stringify([screen,step]);
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}

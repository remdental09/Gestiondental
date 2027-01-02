import { nizaToothLabel } from "./dental-numbering-preference.ts";
import { captureQuickSave, verifyQuickSave } from "./quick-evolution-proof.ts";
import { executeTaskRow, parseTaskRows, rowText, TaskProgress, type TaskRow } from "./live-task-sequence.ts";
import { desktopPlan, destination, openTaskModule, type ModuleAccess, type TaskMemory } from "./niza-desktop-task.ts";
import { actTurn } from "./live-showcase.ts";
import { readWhole, type LiveRead } from "./live-write-verify.ts";
import { activeDialog, dialogTitle, fieldValue, visible } from "./live-ui.ts";
import { runLiveComputer, snapshot, type ComputerResult } from "./live-computer.ts";
import { openPanel, panelTitle } from "./live-panel.ts";
import { refFor } from "./live-refs.ts";
import { settleScreen } from "./live-settle.ts";
import { faceName } from "./tooth-story.ts";
import { toothButton, toothOnScreen } from "./live-tooth-target.ts";
import { askVoiceConfirmation } from "./live-voice-confirm.ts";
import { COMPLETE_TASK, MAX_TASK_STEPS } from "./live-task-tools.ts";
import { answeredBy, facesFrom, facesInOrder, isCommitLabel, nextTaskStep, numberingInOrder, numberingOf, pickPreset, presetOf, teethFrom, teethInOrder, type Face, type TaskGoal, type TaskStep, type TaskView } from "./niza-task-plan.ts";

/**
 * Agente de varios pasos (22-dic-2026): observa la pantalla, decide un solo paso (lib/niza-task-plan.ts), lo ejecuta con las
 * mismas manos de siempre (runLiveComputer: puntero a la vista, comprobaciones, «Detener») y vuelve a observar. Nunca encadena
 * a ciegas: si un paso no deja la pantalla como debía, lo dice y para. Guardar exige el «sí» sobre lo que se leyó en voz alta.
 */
export type TaskResult = {
  done: boolean; message: string; resumeId?: string; completedSteps?: number; totalSteps?: number; steps?: string[]; nextQuestion?: string; missing?: string[]; options?: string[]; inProgress?: boolean;
  needsVoiceConfirmation?: true; confirmationId?: string; question?: string; saved?: boolean; verified?: boolean; uncertain?: boolean; stopped?: boolean;
  useInstead?: string; failedStep?: string; pendingSteps?: string[]; view?: string[]; candidates?: string[];
};
export type TaskContext = { computer?: typeof runLiveComputer; section?: string; tab?: string; patientId?: number; read?: LiveRead; scope?: string;
  memory?: TaskMemory; modules?: ModuleAccess; quiet?: boolean;
  current?: () => boolean; place?: () => string; progress?: (index: number, total: number, label: string) => void };

const taskActive = (context: TaskContext, turn: number) => actTurn() === turn && context.current?.() !== false;
const STOPPED = "Se detuvo la tarea o cambió la ficha. Revisa el último paso antes de continuar.";
const text = (value: unknown, max = 300) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const all = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));
const isOpen = (el: HTMLElement) => el.isConnected && el.getAttribute("data-state") !== "closed";
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const inside = <T = HTMLElement>(root: HTMLElement | null, selector: string) => Array.from(root?.querySelectorAll(selector) ?? []) as unknown as T[];
const input = (root: HTMLElement | null, id: string) => inside<HTMLInputElement>(root, `[data-testid="${id}"]`)[0] ?? null;

// ——— Observar ———
const formEl = () => all('[data-testid="evolve-dialog"]').find(isOpen) ?? null;
const reviewEl = () => all('[data-testid="clinical-review"]').find(isOpen) ?? null;
const evolveButton = () => { const top = activeDialog(); return all('[data-testid="evolve-open"]').filter(el => visible(el) && !el.matches(":disabled") && (!top || top.contains(el))).at(-1) ?? null; };
const chartTab = () => all('[role="tab"]').find(el => visible(el) && text(el.textContent) === "Odontograma") ?? null;
/** Las listas de la ventana con su título visible. */
const listsIn = (root: HTMLElement) => inside<HTMLSelectElement>(root, "label select").map(select => {
  const title = Array.from(select.closest("label")!.childNodes) as unknown as Node[];
  return { select, label: text(title.filter(node => node.nodeType === 3).map(node => node.textContent).join(" ")) };
});

function observe(): TaskView {
  const form = formEl(), review = reviewEl(), top = activeDialog();
  const chart = all("[data-live-tooth-chart]").find(visible);
  const ours = !top || top === form || !!chart?.contains(top) || !!top.querySelector('[data-testid="evolve-open"]') || !!review && top === review && review.dataset.reviewHeading === "Evolución rápida";
  const values: Record<string, string> = {};
  if (form) for (const { select, label } of listsIn(form)) values[label] = text(select.selectedOptions[0]?.textContent);
  return {
    chart: !!chart || !!form, chartTab: !!chartTab(), tooth: toothOnScreen(), canEvolve: !!evolveButton(), other: ours ? "" : dialogTitle(top!) || "otra ventana",
    form: form && {
      tooth: Number(form.dataset.evolveTooth), preset: form.dataset.evolvePreset ?? "",
      faces: inside<HTMLInputElement>(form, "[data-evolve-face]").filter(box => box.checked).map(box => box.dataset.evolveFace as Face),
      values, date: input(form, "evolve-date")?.value ?? "", note: input(form, "evolve-note")?.value.trim() ?? "", problem: text(input(form, "evolve-message")?.textContent),
    },
    review: review && ours ? { text: text(inside(review, "strong, li").map(el => el.textContent).join(" | "), 2000) } : null,
  };
}

// ——— Ejecutar ———
const press = (el: HTMLElement | null | undefined, double = false): Promise<ComputerResult> => el ? runLiveComputer("click", { ref: refFor(el), ...(double ? { double } : {}) }) : Promise.resolve({ done: false, message: "Ese control no está a la vista." });

async function act(step: TaskStep, active: () => boolean): Promise<ComputerResult> {
  const form = formEl();
  const stopped = { done: false, cancelled: true, message: STOPPED };
  if (!active()) return stopped;
  switch (step.do) {
    case "open_chart": return press(chartTab());
    case "pick_tooth": { const button = await toothButton(step.tooth); return active() ? press(button) : stopped; }
    case "open_form": return press(evolveButton());
    case "pick_preset": {
      const find = () => input(form, "evolve-quick-" + step.preset);
      if (form && !find()) {
        // Un filtro de especialidad o una búsqueda la escondía.
        const search = input(form, "evolve-search");
        if (search?.value) await runLiveComputer("type_text", { ref: refFor(search), mode: "clear", text: "" });
        if (!active()) return stopped;
        if (!find()) await press(inside(form, '[aria-label="Filtrar prestaciones por especialidad"] button').find(button => /^Todas/.test(button.textContent ?? "")));
      }
      return active() ? press(find()) : stopped;
    }
    case "faces": {
      let last: ComputerResult = { done: true, message: "" };
      for (const box of inside<HTMLInputElement>(form, "[data-evolve-face]")) {
        if (!active()) return stopped;
        if (box.checked === step.faces.includes(box.dataset.evolveFace as Face)) continue;
        last = await press(box);
        if (last.done === false) return last;
      }
      return last;
    }
    case "choose": {
      const list = form && listsIn(form).find(item => item.label === step.label)?.select;
      return list ? runLiveComputer("choose_option", { ref: refFor(list as unknown as HTMLElement), option: step.option }) : { done: false, message: `No veo la lista «${step.label}».` };
    }
    case "date": case "note": {
      const box = form && input(form, "evolve-" + step.do);
      return box ? runLiveComputer("type_text", { ref: refFor(box), text: step.text }) : { done: false, message: "No veo esa caja." };
    }
    case "back": case "confirm": {
      const label = step.do === "back" ? "Volver y corregir" : "Confirmar y guardar";
      return press(inside(reviewEl(), "button").find(button => text(button.textContent) === label));
    }
    case "review": return press(form && input(form, "evolve-save"));
    default: return { done: false, message: "" };
  }
}
function told(step: TaskStep, tooth = 11): string {
  switch (step.do) {
    case "open_chart": return "Abrí el odontograma";
    case "pick_tooth": return `Elegí la pieza ${nizaToothLabel(step.tooth)}`;
    case "open_form": return "Abrí las prestaciones de la pieza";
    case "pick_preset": return `Elegí «${presetOf(step.preset)?.label}»`;
    case "faces": return step.faces.length ? "Marqué " + step.faces.map(face => faceName(face, tooth).toLowerCase()).join(", ") : "Quité las caras que venían marcadas";
    case "choose": return `${step.label}: ${step.option}`;
    case "date": return "Fecha: " + step.text;
    case "note": return "Escribí la nota";
    default: return "";
  }
}

// ——— Memoria de la tarea: solo en esta pestaña y mientras siga la misma ventana ———
type Draft = { key: string; answered: Set<string>; asked: string; operation?: string };
let draft: Draft = { key: "", answered: new Set(), asked: "" };
let sequence: { key: string; next: number; id: string; turn: number; layer: Element | null; title: string;
  place: string; steps: string[] } | null = null;
export function resetTasks() { draft = { key: "", answered: new Set(), asked: "" }; sequence = null; }

/** La autorización corresponde a una operación concreta, aunque se vuelva a abrir un diálogo idéntico. */
async function confirmAndVerify(view: TaskView, steps: string[], context: TaskContext, turn: number): Promise<TaskResult> {
  const day = view.form?.date ?? "", token = draft.operation;
  if (context.read && context.patientId) {
    try { await readWhole(context.read, "list_patient_evolutions", { patientId: context.patientId, fromDate: day, toDate: day }); }
    catch { /* la lectura decisiva es la posterior por identificador */ }
  }
  if (!taskActive(context, turn)) return { done: false, stopped: true, steps, message: STOPPED };
  const dialog = reviewEl();
  if (!token || !context.patientId || dialog?.dataset.reviewOperation !== token ||
      Number(dialog.dataset.reviewPatient) !== context.patientId || observe().review?.text !== view.review?.text)
    return { done: false, saved: false, steps, message: "Cambió la ficha o la revisión. No pulsé nada. Vuelve a leerla y pide nueva confirmación." };
  const slot = captureQuickSave(token);
  try {
    const pressed = await act({ do: "confirm" }, () => taskActive(context, turn));
    if (pressed.done === false) return { done: false, saved: false, steps, message: pressed.message };
    let now = observe();
    for (let waited = 0; waited < 20_000 && taskActive(context, turn) && now.form && !now.form.problem; waited += 200) { await wait(200); now = observe(); }
    resetTasks();
    if (!taskActive(context, turn)) return { done: false, stopped: true, uncertain: true, steps, message: STOPPED };
    const proof = slot.result();
    if (proof && proof.patientId === context.patientId && proof.date === day && proof.steps.every(step => step.tooth === view.form?.tooth)) {
      const result = await verifyQuickSave(proof);
      if (!taskActive(context, turn)) return { done: false, stopped: true, uncertain: true, steps, message: STOPPED };
      if (result?.verified) return { done: true, saved: true, verified: true, steps: [...steps, "Guardé"],
        message: proof.steps.length ? "Comprobé la evolución y cada cambio del odontograma." : "Comprobé la evolución en la ficha." };
      if (result?.note) return { done: false, saved: true, uncertain: true, verified: false, steps,
        message: "La evolución está guardada. No pude verificar todos los cambios del odontograma. Revisa la pieza antes de continuar. No repitas la evolución." };
    }
    return { done: false, uncertain: true, verified: false, steps,
      message: "No pude comprobar esa evolución en la ficha. No la repitas ni afirmes que quedó guardada. Revisa list_patient_evolutions." };
  } finally { slot.close(); }
}

function goalFrom(args: Record<string, unknown>): { goal: TaskGoal } | { result: TaskResult } {
  const said = text(args.prestacion);
  const stop = (nextQuestion: string, more: Partial<TaskResult> = {}): { result: TaskResult } => ({ result: { done: false, inProgress: true, nextQuestion, message: nextQuestion, ...more } });
  const picked = said ? pickPreset(said.replace(/[1-8]\s*(?:\.|,|punto)\s*[1-8](?!\d)/g, " ")) : {};
  if (said && !picked.match) return picked.options?.length
    ? stop("¿Cuál: " + picked.options.map(item => item.label).join(" o ") + "?", { message: "Haz esa pregunta y repite complete_task con la prestación elegida y los demás datos ya dichos.", missing: ["prestacion"], options: picked.options.map(item => item.label) })
    : stop(`No encuentro «${said}» entre las prestaciones. ¿Con qué otro nombre la busco?`, { missing: ["prestacion"] });
  const numbering = numberingOf(args.pieza) ?? numberingInOrder(said);
  if (numbering === "unclear") return stop("¿Qué pieza es en numeración FDI, con punto, o en la chilena?", { missing: ["pieza"] });
  const teeth = args.pieza ? teethFrom(args.pieza, numbering) : teethInOrder(said);
  if ((args.pieza || numbering) && !teeth.length) return stop("No entendí la pieza. ¿Cuál es?", { missing: ["pieza"] });
  if (teeth.length > 1) return { result: { done: false, useInstead: "structure_clinical_evolution", message: "Son varias piezas: regístralas juntas con structure_clinical_evolution y el relato completo, para una sola evolución." } };
  const faces = args.caras ? facesFrom(args.caras) : facesInOrder(said);
  if (args.caras && !faces) return stop("No entendí las caras. ¿Cuáles son?", { missing: ["caras"] });
  const date = text(args.fecha) ? fieldValue({ type: "date" }, "Fecha en que se hizo", text(args.fecha)) : null;
  if (text(args.fecha) && !date) return stop("No entendí la fecha. ¿Qué día se hizo?", { missing: ["fecha"] });
  return { goal: { preset: picked.match ?? null, tooth: teeth[0] ?? null, faces, texts: [args.material, args.detalle, said].map(value => text(value)), date, note: text(args.nota) || null } };
}

async function runTreatment(args: Record<string, unknown>, approved: boolean, context: TaskContext): Promise<TaskResult> {
  if (!formEl() && [context.section, context.tab].includes("Presupuestos")) return { done: false, useInstead: "make_budget", message: "Está abierto Presupuestos: «agrega» es una prestación del presupuesto. Usa make_budget. Si quiso decir que ya la realizó, abre primero el odontograma." };
  const parsed = goalFrom(args);
  if ("result" in parsed) return parsed.result;
  const { goal } = parsed, turn = actTurn(), patient = context.patientId;
  const steps: string[] = [];
  const fail = (message: string, failedStep: string): TaskResult => ({ done: false, steps, failedStep, message: message + " No se guardó nada.", view: snapshot({ maxLines: 25 }).lines });
  const progress = new TaskProgress();
  for (let count = 0; count < MAX_TASK_STEPS; count++) {
    if (!taskActive(context, turn)) return { done: false, stopped: true, steps, message: STOPPED };
    const view = observe();
    if (view.form) {
      const preset = goal.preset?.id ?? view.form.preset, key = [context.scope ?? "", patient ?? "", view.form.tooth, preset].join(":");
      if (draft.key !== key) draft = { key, answered: new Set(), asked: "" };
      for (const item of answeredBy(presetOf(preset), goal)) draft.answered.add(item);
    }
    const step = nextTaskStep(view, goal, draft.answered, draft.asked, approved);
    if (step.do === "stop") return { done: false, steps, message: step.message };
    if (step.do === "ask") {
      // Se dijo un material o un tipo que no está en la lista (o que calza con varios): se dice, no se elige uno parecido.
      const unknown = step.options && [args.material, args.detalle].map(value => text(value)).filter(Boolean).join(" ");
      const question = unknown ? `«${unknown}» no calza con una sola opción de la lista: ${step.options!.join(", ")}. ¿Cuál es?` : step.question;
      return { done: false, inProgress: true, steps, missing: step.key.split(","), nextQuestion: question, ...(step.options ? { options: step.options } : {}), message: "Falta solo eso: haz esta pregunta y vuelve a llamar complete_task con la respuesta y lo ya dicho. Nada está guardado." };
    }
    if (step.do === "confirm") return confirmAndVerify(view, steps, context, turn);
    if (!progress.advance(view, step)) return fail("Volví al mismo paso con la misma pantalla. Me detuve para no repetirlo.", told(step, view.form?.tooth) || step.do);
    const result = await act(step, () => taskActive(context, turn));
    if (!taskActive(context, turn)) return { done: false, stopped: true, steps, message: STOPPED };
    // Tras abrir algo se espera a que esté; los demás pasos ya esperaron a la pantalla.
    await settleScreen({ minMs: 40 });
    if (!taskActive(context, turn)) return { done: false, stopped: true, steps, message: STOPPED };
    if (step.do === "review") {
      for (let waited = 0; waited < 3000 && taskActive(context, turn) && !observe().review && !observe().form?.problem; waited += 100) await wait(100);
      if (!taskActive(context, turn)) return { done: false, stopped: true, steps, message: STOPPED };
      const now = observe();
      if (!now.review) return { done: false, steps, message: (now.form?.problem || "La app no abrió la revisión.") + " No se guardó nada.", failedStep: "Revisar" };
      draft.asked = now.review.text;
      draft.operation = reviewEl()?.dataset.reviewOperation;
      const [name, ...details] = now.review.text.split(" | ");
      const question = `Para ${name}: ${details.join(" ")}`.slice(0, 380).replace(/[.\s]*$/, ". ") + "¿La guardo?";
      return { ...askVoiceConfirmation(COMPLETE_TASK, args, question), steps };
    }
    if (result.done === false && result.verified !== false) return fail(result.message, told(step, view.form?.tooth));
    if (told(step)) steps.push(told(step, view.form?.tooth));
  }
  return fail("No pude terminar en un número razonable de pasos.", "límite");
}

// ——— Secuencias en cualquier pantalla ———
const layerNow = () => openPanel() ?? activeDialog() ?? null;
const layerName = () => { const panel = openPanel(), dialog = activeDialog(); return panel ? panelTitle(panel) : dialog ? dialogTitle(dialog) : ""; };

async function runRows(rows: TaskRow[], args: Record<string, unknown>, approved: boolean, context: TaskContext, start = 0): Promise<TaskResult> {
  const key = JSON.stringify([context.scope, context.patientId, rows]), turn = actTurn();
  const active = () => taskActive(context, turn);
  const place = () => context.place?.() ?? JSON.stringify([context.section, context.tab]);
  for (const row of rows.slice(start)) {
    if (row.accion === "abrir" && (!context.modules || !destination(row.en, context.patientId)))
      return { done: false, message: "No reconocí el módulo en esta pantalla. No inicié la secuencia." };
  }
  const resumed = approved && sequence?.key === key ? sequence : null;
  sequence = null;
  if (approved && (!resumed || resumed.id !== args.confirmationId || resumed.turn !== turn ||
      resumed.layer !== layerNow() || resumed.title !== layerName() || resumed.place !== place())) {
    return { done: false, message: "Cambió la pantalla o la confirmación. No pulsé nada. Revisa lo pendiente." };
  }
  const steps = resumed?.steps.slice() ?? rows.slice(0, start).map(rowText);
  const checkpoint = () => {
    if (context.current?.() === false || layerNow()) return {};
    const resumeId = context.memory?.pause(context.scope ?? "", context.patientId, place(), steps.length, rows);
    return resumeId ? { resumeId } : {};
  };
  const interrupted = (): TaskResult => ({ done: false, stopped: true, ...checkpoint(), steps, completedSteps: steps.length, totalSteps: rows.length,
    message: "Secuencia interrumpida. Comprueba el último paso antes de continuar. No repitas lo hecho." });
  for (let index = resumed?.next ?? start; index < rows.length; index++) {
    if (!active()) return interrupted();
    const row = rows[index], authorized = index === resumed?.next;
    const progress = { steps, completedSteps: index, totalSteps: rows.length };
    const ask = (question: string): TaskResult => {
      const prompt = askVoiceConfirmation(COMPLETE_TASK, args, question);
      sequence = { key, next: index, id: prompt.confirmationId, turn, layer: layerNow(), title: layerName(),
        place: place(), steps: steps.slice() };
      return { ...prompt, ...progress, pendingSteps: rows.slice(index).map(rowText) };
    };
    const clicking = row.accion === "pulsar" || row.accion === "doble_clic";
    if (clicking && !authorized && isCommitLabel(row.en))
      return ask(`Falta «${row.en}»${row.contexto ? " en «" + row.contexto + "»" : ""}${layerName() ? " en «" + layerName() + "»" : ""}. ¿Lo hago?`);
    context.progress?.(index + 1, rows.length, row.accion.replace("_"," ") + " · " + row.en);
    if (context.quiet) {
      // Dejar pintar el progreso sin pagar una pausa fija por cada lectura.
      await settleScreen({minMs:32,quietMs:32,maxMs:520});
      if (!active()) return interrupted();
    }
    let result: ComputerResult;
    try {
      result = row.accion === "abrir"
        ? await openTaskModule(destination(row.en, context.patientId)!, context.modules!, active, wait)
        : await executeTaskRow(row, authorized, context.computer ?? runLiveComputer, active, () => settleScreen({ minMs: 180 }));
    } catch {
      result = { done: false, message: "Se interrumpió el paso. Revisa el resultado antes de continuar." };
    }
    if (!active() || result.cancelled) return interrupted();
    if (result.needsVoiceConfirmation) return ask(result.question ?? `Voy a pulsar «${row.en}». ¿Lo hago?`);
    if (result.done !== true || result.verified === false || result.inView === false) {
      // Un paso incierto queda separado de lo pendiente. Nunca sugerir repetir una escritura.
      const uncertain = row.accion !== "comprobar" && row.accion !== "mostrar" && row.accion !== "abrir" && result.pressed !== false;
      return { done: false, ...progress, ...checkpoint(), failedStep: rowText(row), pendingSteps: rows.slice(index + (uncertain ? 1 : 0)).map(rowText),
        ...(uncertain ? { uncertain: true, verified: false } : {}),
        message: `Me detuve en el paso ${index + 1} de ${rows.length}. ${result.message}` + (uncertain ? " Comprueba el resultado antes de continuar." : ""),
        ...(result.options ? { options: result.options } : {}), ...(result.candidates ? { candidates: result.candidates } : {}),
        view: context.quiet ? undefined : result.view ?? snapshot({ maxLines: 25 }).lines };
    }
    steps.push(rowText(row));
  }
  if (context.quiet) return { done: true, steps, completedSteps: steps.length, totalSteps: rows.length, message: "Recorrido completado." };
  return { done: true, steps, completedSteps: steps.length, totalSteps: rows.length,
    message: "Completé la secuencia en pantalla. Verifica los datos guardados en la ficha antes de confirmar un guardado.",
    view: snapshot({ maxLines: 25 }).lines };
}

/** approved=true solo con el «sí» vigente para esta misma llamada (confirmationId). */
export async function runLiveTask(args: Record<string, unknown>, approved = false, context: TaskContext = {}): Promise<TaskResult> {
  if (typeof document === "undefined") return { done: false, message: "No hay pantalla disponible." };
  if (context.current?.() === false) return { done: false, stopped: true, message: "La ficha o la sesión cambió. No inicié la orden." };
  if (args.reanudar !== undefined) {
    const point = context.memory?.take(args.reanudar, context.scope ?? "", context.patientId,
      context.place?.() ?? JSON.stringify([context.section, context.tab]));
    if (!point || approved || Object.keys(args).length !== 1 || layerNow())
      return { done: false, message: "Cambió la vista o venció la continuación. No repetí acciones." };
    return runRows(point.rows, { pasos: point.rows }, false, context, point.next);
  }
  context.memory?.clear();
  if (args.recorrido !== undefined) {
    if (!context.modules || approved || typeof args.recorrido !== "string" || Object.keys(args).length !== 1)
      return { done: false, message: "Usa solo una orden de recorrido en el escritorio." };
    const plan = desktopPlan(args.recorrido, context.patientId);
    if (typeof plan === "string") return { done: false, message: plan };
    return runRows(plan, args, false, { ...context, quiet: true });
  }
  const rows = parseTaskRows(args.pasos);
  if (typeof rows === "string") return { done: false, message: rows };
  if (!rows.length) {
    sequence = null;
    return runTreatment(args, approved, context);
  }
  // Una rectificación clínica puede traer la confirmación anterior: se vuelve a revisar sin aprobarla.
  // Una lista explícita con un identificador usado o vencido nunca se reinicia desde el primer clic.
  if (args.confirmationId && !approved) return { done: false, message: "La confirmación no está vigente. Revisa lo pendiente sin repetir acciones." };
  return runRows(rows, args, approved, context);
}

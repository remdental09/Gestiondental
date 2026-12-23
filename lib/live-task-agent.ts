import { captureQuickSave, verifyQuickSave } from "./quick-evolution-proof.ts";
import { actTurn } from "./live-showcase.ts";
import { readWhole, type LiveRead } from "./live-write-verify.ts";
import { activeDialog, dialogTitle, fieldValue, visible } from "./live-ui.ts";
import { runLiveComputer, snapshot, type ComputerResult } from "./live-computer.ts";
import { openPanel, panelTitle } from "./live-panel.ts";
import { refFor } from "./live-refs.ts";
import { settleScreen } from "./live-settle.ts";
import { formatFdiTooth } from "./tooth-numbering.ts";
import { faceName } from "./tooth-story.ts";
import { toothButton, toothOnScreen } from "./live-tooth-target.ts";
import { askVoiceConfirmation } from "./live-voice-confirm.ts";
import { COMPLETE_TASK } from "./live-task-tools.ts";
import { answeredBy, facesFrom, facesInOrder, isCommitLabel, nextTaskStep, numberingInOrder, numberingOf, pickPreset, presetOf, teethFrom, teethInOrder, type Face, type TaskGoal, type TaskStep, type TaskView } from "./niza-task-plan.ts";

/**
 * Agente de varios pasos (22-dic-2026): observa la pantalla, decide un solo paso (lib/niza-task-plan.ts), lo ejecuta con las
 * mismas manos de siempre (runLiveComputer: puntero a la vista, comprobaciones, «Detener») y vuelve a observar. Nunca encadena
 * a ciegas: si un paso no deja la pantalla como debía, lo dice y para. Guardar exige el «sí» sobre lo que se leyó en voz alta.
 */
export type TaskResult = {
  done: boolean; message: string; steps?: string[]; nextQuestion?: string; missing?: string[]; options?: string[]; inProgress?: boolean;
  needsVoiceConfirmation?: true; confirmationId?: string; question?: string; saved?: boolean; verified?: boolean; uncertain?: boolean; stopped?: boolean;
  useInstead?: string; failedStep?: string; pendingSteps?: string[]; view?: string[]; candidates?: string[];
};
export type TaskContext = { section?: string; tab?: string; patientId?: number; read?: LiveRead };

const MAX_STEPS = 24;
const STOPPED = "El profesional te detuvo. No seguí: lo hecho hasta aquí quedó en pantalla, sin guardar. Espera su próxima indicación.";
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

async function act(step: TaskStep): Promise<ComputerResult> {
  const form = formEl();
  switch (step.do) {
    case "open_chart": return press(chartTab());
    case "pick_tooth": return press(await toothButton(step.tooth));
    case "open_form": return press(evolveButton());
    case "pick_preset": {
      const find = () => input(form, "evolve-quick-" + step.preset);
      if (form && !find()) {
        // Un filtro de especialidad o una búsqueda la escondía.
        const search = input(form, "evolve-search");
        if (search?.value) await runLiveComputer("type_text", { ref: refFor(search), mode: "clear", text: "" });
        if (!find()) await press(inside(form, '[aria-label="Filtrar prestaciones por especialidad"] button').find(button => /^Todas/.test(button.textContent ?? "")));
      }
      return press(find());
    }
    case "faces": {
      let last: ComputerResult = { done: true, message: "" };
      for (const box of inside<HTMLInputElement>(form, "[data-evolve-face]")) {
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
    case "pick_tooth": return `Elegí la pieza ${formatFdiTooth(step.tooth)}`;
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
let sequence: { key: string; next: number; layer: string } | null = null;
export function resetTasks() { draft = { key: "", answered: new Set(), asked: "" }; sequence = null; }

/** La autorización corresponde a una operación concreta, aunque se vuelva a abrir un diálogo idéntico. */
async function confirmAndVerify(view: TaskView, steps: string[], context: TaskContext, turn: number): Promise<TaskResult> {
  const day = view.form?.date ?? "", token = draft.operation;
  if (context.read && context.patientId) {
    try { await readWhole(context.read, "list_patient_evolutions", { patientId: context.patientId, fromDate: day, toDate: day }); }
    catch { /* la lectura decisiva es la posterior por identificador */ }
  }
  if (actTurn() !== turn) return { done: false, stopped: true, steps, message: STOPPED };
  const dialog = reviewEl();
  if (!token || !context.patientId || dialog?.dataset.reviewOperation !== token ||
      Number(dialog.dataset.reviewPatient) !== context.patientId || observe().review?.text !== view.review?.text)
    return { done: false, saved: false, steps, message: "Cambió la ficha o la revisión. No pulsé nada. Vuelve a leerla y pide nueva confirmación." };
  const slot = captureQuickSave(token);
  try {
    const pressed = await act({ do: "confirm" });
    if (pressed.done === false) return { done: false, saved: false, steps, message: pressed.message };
    let now = observe();
    for (let waited = 0; waited < 20_000 && now.form && !now.form.problem; waited += 200) { await wait(200); now = observe(); }
    resetTasks();
    const proof = slot.result();
    if (proof && proof.patientId === context.patientId && proof.date === day && proof.steps.every(step => step.tooth === view.form?.tooth)) {
      const result = await verifyQuickSave(proof);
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
  let lastKey = "";
  for (let count = 0; count < MAX_STEPS; count++) {
    if (actTurn() !== turn) return { done: false, stopped: true, steps, message: STOPPED };
    const view = observe();
    if (view.form) {
      const preset = goal.preset?.id ?? view.form.preset, key = [patient ?? "", view.form.tooth, preset].join(":");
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
    // El mismo paso dos veces seguidas: la pantalla no quedó como debía.
    const key = JSON.stringify(step);
    if (key === lastKey) return fail(`Lo intenté y la pantalla no cambió (${told(step, view.form?.tooth) || "revisión"}).`, told(step, view.form?.tooth) || step.do);
    lastKey = key;
    const result = await act(step);
    if (actTurn() !== turn) return { done: false, stopped: true, steps, message: STOPPED };
    // Tras abrir algo se espera a que esté; los demás pasos ya esperaron a la pantalla.
    await settleScreen({ minMs: 40 });
    if (step.do === "review") {
      for (let waited = 0; waited < 3000 && !observe().review && !observe().form?.problem; waited += 100) await wait(100);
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
type Row = { accion: string; en: string; valor: string };
const layerNow = () => { const panel = openPanel(), dialog = activeDialog(); return panel ? panelTitle(panel) : dialog ? dialogTitle(dialog) : ""; };
const rowText = (row: Row) => row.accion.replace("_", " ") + " «" + row.en + "»" + (row.valor ? ": " + row.valor : "");

async function runRows(rows: Row[], args: Record<string, unknown>, approved: boolean, context: TaskContext): Promise<TaskResult> {
  const key = JSON.stringify([context.patientId, rows]), turn = actTurn(), steps: string[] = [];
  // Con el «sí» sigue desde el paso que lo esperaba; sin él, desde el comienzo.
  const resumed = approved && sequence?.key === key ? sequence : null;
  if (approved && (!resumed || resumed.layer !== layerNow())) { sequence = null; return { done: false, message: "La pantalla cambió desde que preguntaste: no pulsé nada. Mira la pantalla y propón de nuevo lo que falta." }; }
  sequence = null;
  for (let index = resumed?.next ?? 0; index < rows.length; index++) {
    if (actTurn() !== turn) return { done: false, stopped: true, steps, message: STOPPED };
    const row = rows[index], authorized = index === resumed?.next;
    const pending = rows.slice(index).map(rowText);
    const ask = (question: string): TaskResult => {
      sequence = { key, next: index, layer: layerNow() };
      return { ...askVoiceConfirmation(COMPLETE_TASK, args, question), steps, pendingSteps: pending };
    };
    const clicking = row.accion === "pulsar" || row.accion === "doble_clic";
    if (clicking && !authorized && isCommitLabel(row.en)) return ask(`${steps.length ? "Está todo listo. " : ""}Falta «${row.en}»${layerNow() ? ` en «${layerNow()}»` : ""}. ¿Lo hago?`);
    let result = clicking ? await runLiveComputer("click", { label: row.en, ...(row.accion === "doble_clic" ? { double: true } : {}) }, authorized)
      : row.accion === "elegir" ? await runLiveComputer("choose_option", { label: row.en, option: row.valor })
      : row.accion === "escribir" ? await runLiveComputer("type_text", { label: row.en, text: row.valor })
      : await runLiveComputer("look_at_screen", { expect: row.en });
    // Una transición lenta admite otra observación. Pulsar, escribir o elegir son acciones de un solo intento.
    if (row.accion === "comprobar" && result.verified === false) {
      await settleScreen({ minMs: 180 });
      if (actTurn() !== turn) return { done: false, stopped: true, steps, message: STOPPED };
      result = await runLiveComputer("look_at_screen", { expect: row.en });
    }
    if (result.needsVoiceConfirmation) return ask(result.question ?? `Voy a pulsar «${row.en}». ¿Lo hago?`);
    if (result.done === false || result.verified === false) return { done: false, steps, failedStep: rowText(row), pendingSteps: pending, message: `Me detuve en ${rowText(row)}. ${result.message}`, ...(result.options ? { options: result.options } : {}), ...(result.candidates ? { candidates: result.candidates } : {}), view: result.view ?? snapshot({ maxLines: 25 }).lines };
    steps.push(rowText(row));
  }
  return { done: true, steps, message: "Hice los pasos y la pantalla respondió a cada uno. Si alguno guardaba datos, comprueba el resultado antes de decir que quedó guardado.", view: snapshot({ maxLines: 25 }).lines };
}

/** approved=true solo con el «sí» vigente para esta misma llamada (confirmationId). */
export async function runLiveTask(args: Record<string, unknown>, approved = false, context: TaskContext = {}): Promise<TaskResult> {
  if (typeof document === "undefined") return { done: false, message: "No hay pantalla disponible." };
  if (Array.isArray(args.pasos) && args.pasos.length > 10) return { done: false, message: "Hay más de diez pasos. Divide la orden antes de empezar. No ejecuté ninguno." };
  const rows = (Array.isArray(args.pasos) ? args.pasos : []).map(item => { const row = (item ?? {}) as Record<string, unknown>; return { accion: text(row.accion), en: text(row.en, 120), valor: text(row.valor, 2000) }; });
  if (!rows.length) return runTreatment(args, approved, context);
  if (rows.some(row => !["pulsar", "doble_clic", "escribir", "elegir", "comprobar"].includes(row.accion) || !row.en || ["escribir", "elegir"].includes(row.accion) && !row.valor)) return { done: false, message: "Cada paso lleva accion y en; escribir y elegir llevan además valor." };
  return runRows(rows, args, approved, context);
}

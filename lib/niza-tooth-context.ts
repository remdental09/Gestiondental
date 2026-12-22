import { MIXED_ROWS } from "./dentition.ts";

export const CONTINUITY_MS = 8000;
export const relativeToothPhrases = [
  "ahora la de la derecha",
  "ahora la de la izquierda",
  "la siguiente",
  "la anterior",
  "vuelve a la anterior",
  "no vuelve a la anterior",
  "señala la siguiente",
  "señala la anterior",
  "señala esa pieza",
];

type Order = {
  direction: "left" | "right" | "previous" | "current";
  point: boolean;
};

// La única negación aceptada es una rectificación completa y explícita.
export function relativeToothOrder(command: string): Order | null {
  const text = command
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[,\s]+/g, " ")
    .replace(/[.!]$/, "")
    .trim();
  if (/^(?:no )?vuelve a la (?:pieza )?anterior$/.test(text))
    return { direction: "previous", point: false };
  if (/^(?:senala )?esa(?: pieza)?$/.test(text))
    return { direction: "current", point: true };
  const match = text.match(
    /^(?:ahora )?(?:(senala|selecciona|anda a|ve a|abre) )?la (?:pieza )?(?:(?:de la )?(derecha|izquierda)|siguiente|anterior)$/,
  );
  if (!match) return null;
  const direction = text.endsWith("anterior")
    ? "previous"
    : match[2] === "izquierda"
      ? "left"
      : "right";
  return { direction, point: match[1] === "senala" };
}

export type ToothCell = {
  tooth: number;
  el: HTMLElement;
  selected: boolean;
  x: number;
};

type Selection = {
  tooth: number;
  el: HTMLElement;
  previous?: number;
  view: string;
  expires: number;
};

// Solo una selección comprobada crea contexto. El valor inicial del odontograma
// o un resaltado de Niza no autorizan por sí solos una acción relativa.
export function toothContext() {
  let selection: Selection | undefined;
  function clear() {
    selection = undefined;
  }
  function current(view: string, cells: ToothCell[], now = performance.now()) {
    const pressed = cells.filter((c) => c.selected);
    if (
      !selection ||
      selection.view !== view ||
      now >= selection.expires ||
      pressed.length !== 1 ||
      pressed[0].el !== selection.el ||
      pressed[0].tooth !== selection.tooth
    )
      clear();
    return selection;
  }
  function remember(
    view: string,
    tooth: number,
    el: HTMLElement,
    prior?: Selection,
    now = performance.now(),
  ) {
    const same = prior?.view === view && prior.expires > now;
    selection = {
      view,
      tooth,
      el,
      previous: same
        ? prior.tooth === tooth
          ? prior.previous
          : prior.tooth
        : undefined,
      expires: now + CONTINUITY_MS,
    };
  }
  function target(
    order: Order,
    view: string,
    cells: ToothCell[],
    now = performance.now(),
  ) {
    const focus = current(view, cells, now);
    if (!focus) return;
    const row = MIXED_ROWS.find((r) => r.teeth.includes(focus.tooth));
    if (!row) return;
    const line = cells.filter((c) => row.teeth.includes(c.tooth));
    if (new Set(line.map((c) => c.tooth)).size !== line.length) return;
    if (order.direction === "previous")
      return line.find((c) => c.tooth === focus.previous);
    if (order.direction === "current") return line.find((c) => c.selected);

    // La derecha corresponde a la pantalla. Excluir celdas duplicadas, filas
    // superpuestas y huecos en la arcada, incluso al cambiar de cuadrante.
    if (
      !line.every((c) => Number.isFinite(c.x)) ||
      new Set(line.map((c) => c.x)).size !== line.length
    )
      return;
    line.sort((a, b) => a.x - b.x);
    const step = order.direction === "left" ? -1 : 1;
    const next = line[line.findIndex((c) => c.selected) + step];
    if (
      next &&
      Math.abs(
        row.teeth.indexOf(next.tooth) - row.teeth.indexOf(focus.tooth),
      ) === 1
    )
      return next;
  }
  return { clear, current, remember, target };
}

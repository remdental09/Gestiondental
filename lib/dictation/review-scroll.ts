/**
 * Al llegar la corrección del dictado (botón «Corregir texto», «Dictar» o Niza), la ventana baja
 * sola hasta el marco verde con la nota redactada. No mueve el foco y no interrumpe al usuario:
 * si está escribiendo en un campo o acaba de desplazarse por su cuenta, se queda donde está.
 */

/** Si el usuario se desplazó a mano hace menos que esto, no se le mueve la ventana. */
export const USER_SCROLL_GRACE_MS = 1_500;

export type ReviewScrollInput = {
  /** La propuesta trae nota redactada (el marco verde existe). */
  hasEvolution: boolean;
  /** El foco está en un campo editable (input, textarea, contenteditable) habilitado. */
  editing: boolean;
  /** Milisegundos desde el último desplazamiento manual (rueda, dedo, teclas); null si no hubo. */
  sinceUserScrollMs: number | null;
};

export function shouldScrollToReview({ hasEvolution, editing, sinceUserScrollMs }: ReviewScrollInput): boolean {
  if (!hasEvolution || editing) return false;
  return sinceUserScrollMs === null || sinceUserScrollMs >= USER_SCROLL_GRACE_MS;
}

type FocusLike = { tagName?: string; isContentEditable?: boolean; disabled?: boolean; readOnly?: boolean; type?: string } | null | undefined;

const NOT_TYPING = new Set(["button", "checkbox", "radio", "submit", "reset", "range", "color", "file", "image"]);

/** ¿El usuario está escribiendo en este elemento? Botones y casillas no cuentan. */
export function isEditingElement(element: FocusLike): boolean {
  if (!element) return false;
  if (element.isContentEditable) return true;
  const tag = (element.tagName ?? "").toLowerCase();
  if (tag === "textarea") return !element.disabled && !element.readOnly;
  if (tag === "input") return !element.disabled && !element.readOnly && !NOT_TYPING.has((element.type ?? "text").toLowerCase());
  if (tag === "select") return !element.disabled;
  return false;
}

/** Teclas con las que el usuario se desplaza por la ventana. */
export const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** Desplazamiento suave salvo que el sistema pida reducir el movimiento. */
export function reviewScrollOptions(reduceMotion: boolean): ScrollIntoViewOptions {
  return { behavior: reduceMotion ? "auto" : "smooth", block: "start", inline: "nearest" };
}

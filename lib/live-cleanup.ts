// Dejar la pantalla en orden cuando Niza termina (pedido de Luis, 11-dic-2026).
//
// En la app instalada la pantalla del micrófono tapa la aplicación, pero las ventanas de la app (Radix Dialog) se abren
// por encima de ella. Si Niza pulsa «Enviar correo de confirmación», la ventana queda abierta con «✓ Correo enviado» y
// «Cerrar» después de colgar: tapa el micrófono y obliga a tocar la pantalla. Aquí se cierran las ventanas que ya solo
// muestran un resultado. Las que tienen campos para escribir (una cita a medio llenar, un formulario) no se tocan:
// cerrarlas podría perder lo dictado.

export const DIALOG_CONTENT = '[data-slot="dialog-content"]';
export const DIALOG_CLOSE = '[data-slot="dialog-close"]';
const EDITABLE = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable="true"]';

type DialogLike = { getAttribute(name: string): string | null; querySelector(selector: string): unknown };

/** Ventana abierta que ya solo muestra un resultado (sin campos para escribir) y que tiene su botón «Cerrar». */
export function isFinishedDialog(dialog: DialogLike): boolean {
  if (dialog.getAttribute("data-state") === "closed" || dialog.getAttribute("data-mobile-voice-review") === "active") return false;
  if (dialog.querySelector(EDITABLE)) return false;
  return !!dialog.querySelector(DIALOG_CLOSE);
}

/** Hoja de la ficha de una pieza (odontograma en el celular): cubre la pantalla y se cierra con su fondo; no guarda nada pendiente. */
export const TOOTH_SHEET_CLOSE = 'button[aria-label="Cerrar ficha de la pieza"]';

/** Cierra (con su propio botón «Cerrar») las ventanas terminadas, de la de más arriba a la de más abajo. Devuelve cuántas cerró. */
export function closeFinishedDialogs(root: { querySelectorAll(selector: string): ArrayLike<DialogLike> } | null = typeof document === "undefined" ? null : document): number {
  if (!root) return 0;
  let closed = 0;
  const sheet = (root.querySelectorAll(TOOTH_SHEET_CLOSE) as ArrayLike<{ click?: () => void }>)[0];
  if (typeof sheet?.click === "function") { sheet.click(); closed += 1; }
  for (const dialog of Array.from(root.querySelectorAll(DIALOG_CONTENT)).reverse()) {
    if (!isFinishedDialog(dialog)) continue;
    const close = dialog.querySelector(DIALOG_CLOSE) as { click?: () => void } | null;
    if (typeof close?.click !== "function") continue;
    close.click();
    closed += 1;
  }
  return closed;
}

// «Cierra» por voz (Luis, 14-dic-2026: «Niza no sabe cerrar ventanas emergentes después de guardar»).
// Una ventana marcada data-live-saved="true" ya guardó lo suyo: cerrarla no pierde nada.
export const LIVE_SAVED_ATTR = "data-live-saved";
const TYPED = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]):not([type="search"]):not(:disabled):not([readonly]), textarea:not(:disabled):not([readonly]), [contenteditable="true"]';
type TypedField = { value?: string; textContent?: string | null; getAttribute?(name: string): string | null };
type TypedDialog = { getAttribute(name: string): string | null; querySelectorAll(selector: string): ArrayLike<TypedField> };

/** ¿La ventana tiene algo escrito que se perdería al cerrarla? Las ya guardadas (data-live-saved) nunca. */
export function hasUnsavedTyping(dialog: TypedDialog): boolean {
  if (dialog.getAttribute("data-mobile-voice-review") === "active") return true;
  // El formulario conoce sus valores iniciales y los del último guardado.
  const dirty = dialog.getAttribute("data-live-dirty");
  if (dirty === "true") return true;
  if (dirty === "false") return dialog.querySelectorAll('[data-live-dirty="true"]').length > 0;
  if (dialog.getAttribute(LIVE_SAVED_ATTR) === "true") return false;
  if (dialog.getAttribute("data-live-edited") === "true") return true;
  return Array.from(dialog.querySelectorAll(TYPED)).some(field => {
    // Los dos controles de opacidad 3D son visuales. No contienen mediciones del examen.
    if(field.getAttribute?.("type")==="range"&&(field.getAttribute("data-perio-opacity")===""||field.getAttribute("data-molar16-opacity")===""))return false;
    const text = field.getAttribute?.("contenteditable") === "true" ? field.textContent : field.value;
    return typeof text === "string" && text.trim() !== "";
  });
}

/** Botón que cierra una ventana sin guardar: «Cerrar», la X, «Cancelar» o «Volver» (nunca «Cancelar cita» ni similares). */
export const isCloseLabel = (label: string): boolean =>
  /^(cerrar|cerrar (la |el |las )?(ventana( de la pieza| del implante| periodontal)?|dialogo|ficha de la pieza|pieza|alertas|ayuda|aviso|menu|panel|imagen|lector|lienzo de imagenes|pantalla completa|resumen de anamnesis|sugerencias)|cancelar|volver|x|×|✕)$/.test(label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim());

// Al volver a manos libres no queda ninguna ventana emergente (Luis, 16-dic-2026: «cuando se inicie el manos libres en
// teléfonos, pase a SpeakDent y vuelva a manos libres, que no quede ninguna ventana emergente abierta»).
// Antes solo se cerraban las ventanas sin ningún campo y solo si el micrófono estaba retirado: un menú desplegado, una ventana
// ya guardada con campos, o una ventana abierta mientras ya se estaba en el micrófono quedaban tapando la pantalla.
// Nunca se cierra sola una confirmación (eliminar, anular, cobrar…) ni una ventana con campos sin marca de guardada, aunque estén
// vacías (puede haber trabajo pendiente fuera de las cajas): se le avisa a Niza para que lo pregunte en voz alta.

export const ALERT_CONTENT = '[data-slot="alert-dialog-content"]';
export const OPEN_POPPER = '[data-radix-popper-content-wrapper] [data-state="open"]';
const TITLE = '[data-slot="dialog-title"], [data-slot="alert-dialog-title"]';
const SELECT = "select:not(:disabled)";

export type LeftOpen = { kind: "confirmacion" | "sin-guardar" | "sigue-abierta"; title: string };
export type TidyResult = { closed: number; left: LeftOpen[] };
type PopupLike = DialogLike & { querySelectorAll?(selector: string): ArrayLike<TypedField>; textContent?: string | null };
type PopupRoot = { querySelectorAll(selector: string): ArrayLike<PopupLike>; querySelector?(selector: string): unknown };

const titleOf = (popup: PopupLike): string => {
  const node = popup.querySelector(TITLE) as { textContent?: string | null } | null;
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
};

/**
 * Ventana con campos que ya guardó lo suyo (data-live-saved): cerrarla no pierde nada. Una ventana con campos vacíos NO basta:
 * puede tener trabajo pendiente fuera de sus cajas (p. ej. el diagnóstico ya confirmado del dictado de una pieza, Codex PR 984).
 */
export function isEmptyFormDialog(dialog: PopupLike): boolean {
  if (dialog.getAttribute("data-state") === "closed" || dialog.getAttribute("data-mobile-voice-review") === "active") return false;
  if (dialog.getAttribute(LIVE_SAVED_ATTR) !== "true") return false;
  return !!dialog.querySelector(DIALOG_CLOSE);
}

/** Menús y listas desplegadas (Radix): se cierran con Escape, que solo afecta a la capa de más arriba. */
export function closeTransientPopups(root: PopupRoot | null = typeof document === "undefined" ? null : document, press: () => void = pressEscape): number {
  if (!root || typeof root.querySelector !== "function" || !root.querySelector(OPEN_POPPER)) return 0;
  press();
  return 1;
}
function pressEscape() {
  if (typeof document !== "undefined") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
}

/** Ventanas que siguen abiertas y por qué: una confirmación pendiente o algo escrito sin guardar. */
export function popupsLeftOpen(root: PopupRoot | null = typeof document === "undefined" ? null : document): LeftOpen[] {
  if (!root) return [];
  const left: LeftOpen[] = [];
  for (const alert of Array.from(root.querySelectorAll(ALERT_CONTENT))) {
    if (alert.getAttribute("data-state") !== "closed") left.push({ kind: "confirmacion", title: titleOf(alert) });
  }
  for (const dialog of Array.from(root.querySelectorAll(DIALOG_CONTENT))) {
    if (dialog.getAttribute("data-state") === "closed") continue;
    // Con campos puede haber trabajo pendiente aunque estén vacíos: se pregunta antes. Sin campos, solo no se logró cerrar.
    const hasFields = !!dialog.querySelector(EDITABLE) || (typeof dialog.querySelectorAll === "function" && dialog.querySelectorAll(SELECT).length > 0);
    left.push({ kind: (hasFields && dialog.getAttribute("data-live-dirty") !== "false") || (typeof dialog.querySelectorAll === "function" && hasUnsavedTyping(dialog as TypedDialog)) ? "sin-guardar" : "sigue-abierta", title: titleOf(dialog) });
  }
  return left;
}

/** Cierra con su botón las ventanas con campos que ya guardaron lo suyo; devuelve cuántas cerró. */
export function closeEmptyDialogs(root: PopupRoot | null = typeof document === "undefined" ? null : document): number {
  if (!root) return 0;
  let closed = 0;
  for (const dialog of Array.from(root.querySelectorAll(DIALOG_CONTENT)).reverse()) {
    if (!isEmptyFormDialog(dialog)) continue;
    const close = dialog.querySelector(DIALOG_CLOSE) as { click?: () => void } | null;
    if (typeof close?.click !== "function") continue;
    close.click();
    closed += 1;
  }
  return closed;
}

/**
 * Deja la pantalla despejada al volver al micrófono: ventanas terminadas, ventanas ya guardadas y menús. Si cerró algo espera a que
 * termine la animación y repasa una vez (la ventana de debajo, o un resultado que llegó tarde). Sin nada que cerrar vuelve al instante.
 */
export async function tidyPopups(root: (PopupRoot & { querySelectorAll(selector: string): ArrayLike<PopupLike> }) | null = typeof document === "undefined" ? null : document as unknown as PopupRoot, wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)), press: () => void = pressEscape): Promise<TidyResult> {
  if (!root) return { closed: 0, left: [] };
  const pass = () => closeTransientPopups(root, press) + closeFinishedDialogs(root as never) + closeEmptyDialogs(root);
  let closed = pass();
  if (closed) {
    await wait(280);
    closed += pass();
    await wait(280);
  }
  return { closed, left: popupsLeftOpen(root) };
}

/** Frase para Niza con lo que quedó abierto: que lo diga en voz alta y no lo cierre ella sola. */
export function leftOpenMessage(left: LeftOpen[]): string {
  if (!left.length) return "";
  const parts = left.map(item => {
    const name = item.title ? "«" + item.title + "»" : "una ventana";
    return item.kind === "confirmacion" ? "la confirmación " + name + " espera una respuesta (léela en voz alta y pregunta; no la aceptes ni la canceles sin su sí o no)"
      : item.kind === "sin-guardar" ? name + " puede tener trabajo sin guardar (pregunta si la cierras y, con su sí, usa close_window)"
      : name + " sigue abierta (ciérrala con close_window)";
  });
  return "Quedó pendiente en pantalla: " + parts.join("; ") + ".";
}

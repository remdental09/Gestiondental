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
  if (dialog.getAttribute("data-state") === "closed") return false;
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

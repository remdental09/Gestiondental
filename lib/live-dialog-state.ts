/** El formulario conserva la referencia al último borrador enviado con éxito.
 * Comparar valores también reconoce una edición que se deshizo. */
export function dialogChanged(initial: unknown, current: unknown, draft: string, busy: boolean) {
  return busy || !!draft.trim() || JSON.stringify(initial) !== JSON.stringify(current);
}

export function discardReply(text: string) {
  if (/[?¿]/.test(text)) return false;
  const words = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[.,!¡\s]+/g, " ").trim();
  return /^(?:si )?(?:cierra(?:la|lo)?|cierra la ventana) sin guardar(?: los cambios)?(?: por favor| gracias)?$/.test(words);
}

/** Al llegar al borde de un panel interior se continúa dentro de la ventana. */
export function roomToScroll(node: Element, direction: string) {
  if (direction === "left" || direction === "right") return true;
  return direction === "up" || direction === "top" ? node.scrollTop > 0 :
    node.scrollTop + node.clientHeight < node.scrollHeight - 1;
}

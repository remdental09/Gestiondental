// Comprobaciones locales de presentación. No guardan texto ni autorizan una acción.
// Una relectura del DOM no verifica una escritura en el servidor.
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function exposedControl(node: HTMLElement) {
  const doc = node.ownerDocument, win = doc?.defaultView;
  if (!win || doc.hidden || !node.isConnected || typeof doc.elementFromPoint !== "function" ||
      node.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"][role="dialog"]')) return false;
  for (let p: HTMLElement | null = node; p; p = p.parentElement) {
    const style = win.getComputedStyle(p);
    if (style.visibility !== "visible" || style.display === "none" || style.opacity === "0") return false;
  }
  const rect = node.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  return rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x < win.innerWidth && y < win.innerHeight &&
    node.contains(doc.elementFromPoint(x, y));
}

// Esperar dos lecturas consecutivas de la misma instancia y del valor pedido.
// Una máscara, una validación tardía o un cambio de formulario invalidan la prueba.
export async function controlProof(node: HTMLElement, problem: () => string | undefined, timeout = 360) {
  const end = Date.now() + timeout;
  let previous = false;
  for (;;) {
    const issue = problem();
    if (issue || !node.isConnected) return {
      done: false, visualVerified: false,
      message: (issue || "La pantalla cambió.") + " Revisa el control antes de continuar. No repitas la acción.",
    };
    const shown = exposedControl(node);
    if (shown && previous) return {visualVerified: true};
    if (Date.now() >= end || !node.ownerDocument?.defaultView || node.ownerDocument.hidden)
      return {visualVerified: false, message: "El control conserva el valor, pero no pude comprobar que esté a la vista. No repitas la acción."};
    previous = shown;
    await delay(50);
  }
}

// Evitar interpretar cambios de foco o de otras partes de la página como un efecto.
export function watchToggle(node: HTMLElement) {
  const attr = ["aria-expanded", "aria-checked", "aria-pressed", "aria-selected"].find(name =>
    ["true", "false"].includes(node.getAttribute(name) ?? ""));
  if (!attr) return;
  // Una opción de fecha o informe sigue seleccionada al pulsarla otra vez.
  // Un interruptor ordinario, en cambio, tiene que cambiar de estado.
  const select = attr === "aria-selected" || node.getAttribute("role") === "radio" ||
    (attr === "aria-pressed" && node.getAttribute("data-niza-selection") === "true");
  const target = select || node.getAttribute(attr) === "false" ? "true" : "false";
  return () => controlProof(node, () => node.getAttribute(attr) === target ? undefined : "No pude verificar el cambio solicitado.");
}

import { clinicalVoiceActive } from "./clinical-voice-owner.ts";
import { refFor } from "./live-refs.ts";
import { visualObstacle } from "./live-visual-rescue.ts";

// Solo vocabulario de interfaz. Ni HTML, ni texto libre, ni valores, ni imágenes.
const labels = new Set([
  "cerrar", "cerrar ventana", "cerrar dialogo", "cerrar periodontograma", "cerrar ventana periodontal", "cerrar ventana de la pieza", "cerrar pieza", "cerrar ficha de la pieza", "volver",
  "salir", "cancelar", "listo", "aceptar", "siguiente", "anterior", "continuar",
  "minimizar", "expandir", "mostrar", "ocultar", "editar", "guardar", "guardar cambios",
  "buscar", "limpiar", "agregar", "nuevo", "abrir", "menu", "mas opciones",
  "agenda", "ficha", "ficha clinica", "presupuesto", "presupuestos", "pagos",
  "periodontograma", "odontograma", "evoluciones", "imagenes", "imaginologia",
  "documentos", "dictar", "detener dictado", "iniciar dictado", "precio", "cantidad",
  "prestacion", "material", "descuento", "observaciones", "fecha", "hora"
]);
function key(s: string) {
  return s.slice(0, 128).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}
const selectable = 'button,[role="button"],a[href],[role="tab"],[role="menuitem"],input:not([type="hidden"]):not([type="file"]),textarea,select,[role="combobox"],[role="textbox"],summary';
const excluded = '[hidden],[inert],[aria-hidden="true"],[data-testid^="gpt-live"],[data-niza-private],[contenteditable="true"]';
const privateArea = '[data-niza-private],input[type="password"],input[autocomplete~="one-time-code"]';

function inspect(root: HTMLElement, target: string) {
  const controls: { control: string; matches: boolean; state: string; kind: string; zone: string; ref?: string }[] = [];
  const nodes = root.querySelectorAll<HTMLElement>(selectable);
  for (let i = 0; i < Math.min(nodes.length, 400); i++) {
    const el = nodes[i];
    if (!el.isConnected || el.closest(excluded) || el.closest('dialog:not([open])')) continue;
    const box = el.getBoundingClientRect();
    const left = Math.max(0, box.left), top = Math.max(0, box.top);
    const right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
    if (right <= left || bottom <= top || getComputedStyle(el).visibility !== "visible") continue;
    let transparent = false;
    for (let p: HTMLElement | null = el; p; p = p.parentElement) {
      if (getComputedStyle(p).opacity === "0") { transparent = true; break; }
    }
    if (transparent) continue;
    const field = el.matches('input,textarea,select,[role="combobox"],[role="textbox"]');
    const name = key(el.getAttribute("aria-label") || el.title ||
      (field ? el.getAttribute("placeholder") : el.textContent) || "");
    const label = labels.has(name) ? name : name === "×" || name === "✕" ? "×" : "";
    const matches = !!target && name === target;
    if (!label && !matches) continue;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const front = document.elementFromPoint(x, y);
    const state = el.matches(":disabled") || el.closest('[aria-disabled="true"]') ? "deshabilitado"
      : !front || !el.contains(front) ? "cubierto" : "visible";
    controls.push({
      control: label || "coincidencia exacta", matches, state,
      kind: field ? "campo" : el.matches('a[href]') ? "enlace" : "control",
      zone: ["arriba", "centro", "abajo"][Math.floor(3 * y / innerHeight)] + " " +
        ["izquierda", "centro", "derecha"][Math.floor(3 * x / innerWidth)],
      ...(state === "visible" ? { ref: refFor(el) } : {})
    });
  }
  const rank = (c: typeof controls[number]) => c.matches ? 2 : /^(cerrar|×|volver|cancelar)/.test(c.control) ? 1 : 0;
  return controls.sort((a,b) => rank(b) - rank(a)).slice(0, 12);
}

// Enriquecer únicamente el resultado de una búsqueda fallida. Sin reejecutar la acción.
export function withDomRescue<T extends Record<string, unknown>>(tool: string, args: Record<string, unknown>,
    result: T, dialog: () => HTMLElement | undefined): T {
  try {
    const search = ["find_ui_element", "look_at_screen", "list_buttons"].includes(tool);
    const query = args.query ?? args.label ?? args.name;
    const target = typeof query === "string" ? key(query) : "";
    if (clinicalVoiceActive() || args.expect || args.confirmationId || result.closed || (search && !target)) return result;
    const empty = tool === "list_buttons" && [result.buttons, result.fields, result.selects]
      .every(v => Array.isArray(v) && !v.length);
    if (!visualObstacle(tool, empty ? {...result, uiIssue:"ui_missing"} : result)) return result;
    if (typeof document === "undefined" || document.hidden || !document.hasFocus() || window.top !== window ||
        document.querySelector(privateArea)) return result;
    const modal = dialog() ?? Array.from(document.querySelectorAll<HTMLElement>("dialog[open]")).at(-1);
    const root = modal ?? document.body;
    const controls = inspect(root, target);
    if (!root.isConnected || !controls.length || document.hidden) return result;
    return {...result, domRescue: {
      scope: modal ? "ventana activa" : "vista actual", controls,
      hint: "Vista parcial. No se ejecutó otra acción. Verifica destino y referencia actual antes de actuar. No elijas por posición ni repitas escrituras. Para cerrar usa close_window y respeta la confirmación y el borrador."
    }};
  } catch { return result; }
}

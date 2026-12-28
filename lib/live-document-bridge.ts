// Puente entre Niza y el formulario de documentos que está en pantalla. El panel de documentación registra aquí su
// manejador mientras está montado; la herramienta fill_clinical_document lo usa para abrir, llenar y guardar sin tocar.
export type LiveDocumentHandler = { patientId: number; draft?:()=>{version:object;kind:string;revision:number;current:boolean}|undefined; run: (args: Record<string, unknown>, request?: typeof fetch) => Promise<Record<string, unknown>> };

let current: LiveDocumentHandler | null = null;
export const setLiveDocumentHandler = (handler: LiveDocumentHandler | null) => { current = handler; };
export const clearLiveDocumentHandler = (handler: LiveDocumentHandler) => { if (current === handler) current = null; };
export const getLiveDocumentHandler = () => current;

/** Espera a que el panel (carga diferida) registre su manejador para esa ficha. */
export async function waitLiveDocumentHandler(patientId: number | undefined, timeoutMs = 4000): Promise<LiveDocumentHandler | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (current && (patientId === undefined || current.patientId === patientId)) return current;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return current && (patientId === undefined || current.patientId === patientId) ? current : null;
}

/** Alertas médicas visibles en la barra de la ficha (chip rojo); su `title` trae la lista completa. */
export function visibleMedicalAlerts(): string[] {
  if (typeof document === "undefined") return [];
  const chip = document.querySelector<HTMLElement>('[data-testid="alert-chip-medica"]');
  const list = (chip?.getAttribute("title") || chip?.textContent || "").split(" · ").map(item => item.trim()).filter(Boolean);
  return [...new Set(list)].slice(0, 8);
}

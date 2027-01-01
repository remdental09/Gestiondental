// Banco de comparación GPT-Live 1.1 vs 1.2: frases ficticias en español odontológico, medida de
// transcripción y resumen. Lo usa scripts/test-live-model-compare.mjs (sesiones reales con audio sintético).

export const COMPARISON_PHRASES = [
  { id: "corona", text: "Agrega una corona de zirconio en la pieza uno punto dos." },
  { id: "agenda", text: "Agenda al paciente para el próximo lunes a las diez de la mañana." },
  { id: "resina", text: "Restauración de resina compuesta en la pieza cuatro punto seis, cara oclusal." },
  { id: "valor", text: "Cambia el valor de la segunda prestación a cincuenta mil pesos." },
  { id: "implante", text: "Implante en la pieza tres punto seis con regeneración ósea guiada." },
  { id: "vidrio", text: "Base de vidrio ionómero y anestesia con lidocaína al dos por ciento." },
] as const;

/**
 * Banco «escritorio» (fase 4 de la auditoría de Niza en PC, 20-dic-2026): 30 órdenes habladas de control de pantalla,
 * con números dichos como se dictan. Mide cuánto entiende cada modelo (transcripción) y cuánto tarda en responder; qué
 * herramienta elige Niza con cada orden se prueba a mano con docs/NIZA-PRUEBA-ESCRITORIO.md. Datos ficticios.
 */
export const DESKTOP_PHRASES = [
  { id: "d01", text: "Abre la sección Pacientes." },
  { id: "d02", text: "Abre la agenda de mañana." },
  { id: "d03", text: "Muéstrame la agenda de la semana del lunes veintiuno de diciembre." },
  { id: "d04", text: "Busca a Ana Prueba en el buscador de pacientes." },
  { id: "d05", text: "Abre la ficha de Ana Prueba." },
  { id: "d06", text: "Abre la pestaña odontograma de esa ficha." },
  { id: "d07", text: "Muéstrame las evoluciones de esta ficha." },
  { id: "d08", text: "Baja un poco." },
  { id: "d09", text: "Llévame al final de la pantalla." },
  { id: "d10", text: "Sube al inicio." },
  { id: "d11", text: "Llévame a los pagos pendientes." },
  { id: "d12", text: "Haz clic en el botón nuevo paciente." },
  { id: "d13", text: "Escribe doce en el buscador." },
  { id: "d14", text: "Elige zirconio en la lista de materiales." },
  { id: "d15", text: "Cierra esta ventana." },
  { id: "d16", text: "Detente, yo lo hago." },
  { id: "d17", text: "Pausa, espera un momento." },
  { id: "d18", text: "¿En qué pantalla estamos?" },
  { id: "d19", text: "Abre presupuestos." },
  { id: "d20", text: "Marca caries oclusal en la pieza uno punto seis." },
  { id: "d21", text: "Agéndale un control el martes a las diez y media." },
  { id: "d22", text: "Muéstrame los pagos de esta ficha, sin anular nada." },
  { id: "d23", text: "Prepara una receta de amoxicilina quinientos miligramos cada ocho horas por siete días." },
  { id: "d24", text: "Envía el presupuesto por correo, pero espera mi confirmación." },
  { id: "d25", text: "Recuérdame mañana a las nueve llamar al laboratorio." },
  { id: "d26", text: "Agranda la pantalla." },
  { id: "d27", text: "Vuelve al micrófono." },
  { id: "d28", text: "Abre la última radiografía de esta ficha." },
  { id: "d29", text: "Elimina el último borrador de presupuesto." },
  { id: "d30", text: "Abre la ficha de Pérez." },
] as const;

/** Banco de frases según LIVE_COMPARE_BANK: «escritorio» o, por defecto, el básico de seis frases. */
export function phraseBank(name?: string): readonly { id: string; text: string }[] {
  return name === "escritorio" ? DESKTOP_PHRASES : COMPARISON_PHRASES;
}

const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();

/** 1 − WER por palabras (Levenshtein), acotado a [0, 1]. Números escritos y dichos no se igualan: es una medida comparativa. */
export function transcriptAccuracy(reference: string, heard: string): number {
  const ref = normalize(reference).split(" ").filter(Boolean);
  const hyp = normalize(heard).split(" ").filter(Boolean);
  if (!ref.length) return hyp.length ? 0 : 1;
  let prev = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i++) {
    const cur = [i];
    for (let j = 1; j <= hyp.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.max(0, Math.round((1 - prev[hyp.length] / ref.length) * 1000) / 1000);
}

type PhraseRow = { accuracy: number; firstReplyMs: number | null; firstInputMs: number | null };
type ModelRow = { model: string; available: boolean; httpStatus: number | null; errorCode: string; createMs: number | null; startedMs: number | null; phrases: PhraseRow[]; errors: number; usage: { seconds: number; active_seconds: number; paused_seconds: number } | null };

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

export function summarizeComparison(rows: ModelRow[]) {
  return rows.map(row => {
    const replies = row.phrases.map(p => p.firstReplyMs).filter((v): v is number => typeof v === "number");
    return {
      model: row.model,
      available: row.available,
      httpStatus: row.httpStatus,
      errorCode: row.errorCode || null,
      createMs: row.createMs,
      startedMs: row.startedMs,
      phrases: row.phrases.length,
      answered: replies.length,
      meanAccuracy: row.phrases.length ? Math.round(row.phrases.reduce((s, p) => s + p.accuracy, 0) / row.phrases.length * 1000) / 1000 : null,
      medianFirstReplyMs: median(replies),
      errors: row.errors,
      billedSeconds: row.usage?.seconds ?? null,
      activeSeconds: row.usage?.active_seconds ?? null,
      standbySeconds: row.usage?.paused_seconds ?? null,
    };
  });
}

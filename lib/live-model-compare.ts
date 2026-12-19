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

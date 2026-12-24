/** Comparación efímera en el revisor. Las palabras nunca forman parte de la señal. */
export const styleLabels = {
  wording: "Conservar tus expresiones",
  order: "Respetar el orden del relato",
  paragraphs: "Separar las ideas en párrafos",
  continuous: "Mantener el relato en un párrafo",
} as const;
export type ExpressionHint = keyof typeof styleLabels;
export type ExpressionGuide = ExpressionHint | "fidelity";
export type ExpressionSignal = {
  revised: boolean; edited: boolean; sensitive: boolean; guided: boolean;
  hint: ExpressionHint | "none";
};
export type ExpressionReview = {
  source: string; initial: string; latest: string; proposed: string; reviewed: string; guided: boolean;
};
const words = (s: string) => s.normalize("NFC").toLowerCase().match(/\p{L}+|\d+(?:[.,]\d+)*/gu) ?? [];
const protectedWord = /^(?:\d.*|no|ni|sin|niega|negativo|positiv[oa]|ausente|presente|nunca|refiere|relata|dice|señala|observa|observado|evidencia|informa|sospecha|posible|probable|compatible|descarta|confirmad[oa]|pendiente|indica|planifica|realiz[aoó]|realizad[oa]|antes|después|hoy|ayer|mañana|izquierd[ao]|derech[ao]|superior|inferior|mg|ml|mm|cm|dosis|fdi)$/u;
// Incluye los vecinos para detectar cambios de alcance aunque se conserve el mismo número de negaciones.
function anchors(tokens: string[]) {
  return tokens.flatMap((w,i) => protectedWord.test(w) ? [tokens.slice(Math.max(0,i-2),i+3).join(" ")] : []).join("|");
}
const breaks = (s: string) => s.trim().split(/\r?\n+/).length;

// Una frase original recuperada debe sobrevivir en la versión aprobada.
// Se admite el resto del formato técnico de la evolución y se ignoran conectores aislados.
function restoredPhrase(source:string[], before:string[], after:string[], approved:string[]) {
  const phrases = (tokens:string[]) => new Set(tokens.slice(3).map((_,i)=>tokens.slice(i,i+4).join(" ")));
  const missing=phrases(before), restored=phrases(after), kept=phrases(approved);
  return [...phrases(source)].some(s=>!missing.has(s) && restored.has(s) && kept.has(s));
}

export function compareExpression(r: ExpressionReview, clinicalChange=false): ExpressionSignal | null {
  const values = [r.source, r.initial, r.latest, r.proposed, r.reviewed];
  if (values.some(s => !s.trim() || s.length > 30000)) return null;
  const [source, initial, latest, proposed, reviewed] = values.map(words);
  if (!source.length || !reviewed.length) return null;
  const revised = r.source.trim() !== r.latest.trim();
  const edited = r.proposed.trim() !== r.reviewed.trim();
  // Una nueva propuesta automática no equivale a una edición manual del cuerpo.
  const sensitive = ((revised || edited) && clinicalChange) || (revised && anchors(source) !== anchors(latest)) ||
    (edited && anchors(proposed) !== anchors(reviewed)) ||
    (revised && anchors(initial) !== anchors(reviewed));
  let hint: ExpressionSignal["hint"] = "none";
  if (edited && !sensitive && reviewed.length >= 4) {
    const final = reviewed.join(" ");
    if (proposed.join(" ") === final) {
      if (breaks(r.proposed) === 1 && breaks(r.reviewed) > 1) hint = "paragraphs";
      if (breaks(r.proposed) > 1 && breaks(r.reviewed) === 1) hint = "continuous";
    } else if (source.join(" ") === final && latest.join(" ") === final) {
      // Solo se aprende la preferencia general. Nunca se reutiliza una sustitución clínica.
      hint = [...proposed].sort().join(" ") === [...reviewed].sort().join(" ") ? "order" : "wording";
    } else if (restoredPhrase(source,proposed,reviewed,latest)) hint = "wording";
  } else if (revised && !sensitive && restoredPhrase(source,initial,latest,reviewed)) {
    // La aclaración por voz y el texto aprobado deben recuperar la misma expresión del dictado original.
    hint = "wording";
  }
  return { revised, edited, sensitive, guided: r.guided, hint };
}

export function validSignal(value: unknown): value is ExpressionSignal {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const s = value as ExpressionSignal;
  return Object.keys(value).length === 5 &&
    [s.edited,s.revised,s.sensitive,s.guided].every(v => typeof v === "boolean") &&
    (!s.sensitive || s.edited || s.revised) &&
    (s.hint === "none" || ((s.edited || (s.revised && s.hint==="wording")) && !s.sensitive && typeof s.hint === "string" && Object.hasOwn(styleLabels,s.hint)));
}

export function expressionProfile(rows: ExpressionSignal[]) {
  const recent = rows.filter(validSignal).slice(0,40);
  const corrections = recent.filter(x => (x.edited || x.revised) && !x.sensitive).slice(0,4);
  const hints = (Object.keys(styleLabels) as ExpressionHint[]).filter(h =>
    corrections.filter(x => x.hint === h).length >= 3 &&
    !(h === "paragraphs" && corrections[0]?.hint === "continuous") &&
    !(h === "continuous" && corrections[0]?.hint === "paragraphs"));
  const reinforceFidelity = recent.slice(0,10).filter(x=>x.sensitive).length>=3;
  return { reinforceFidelity, samples:recent.length, corrections:recent.filter(x=>x.edited || x.revised).length, hints };
}

const advice: Record<ExpressionGuide,string> = {
  fidelity:"Antes de responder, coteja cifras, piezas, atribución al paciente, negaciones y acciones pendientes con el dictado actual. Si hay ambigüedad, deja el dato sin completar y solicita aclaración.",
  wording:"Conserva las expresiones propias del profesional y evita sustituirlas por sinónimos.",
  order:"Sigue el orden del relato original dentro de cada sección.",
  paragraphs:"Separa en párrafos las ideas del relato.",
  continuous:"Redacta en un solo párrafo dentro de cada sección.",
};
export function expressionGuidance(hints?: readonly ExpressionGuide[]) {
  const lines = (Object.keys(advice) as ExpressionGuide[]).filter(k=>hints?.includes(k)).map(k=>advice[k]);
  return lines.length ? "\n\nRevisión de fidelidad y estilo para la narrativa de esta evolución. " +
    lines.join(" ") + " Solo afecta la forma. Conserva hechos, autoría, negación, incertidumbre, cronología y numeración del dictado. Respeta las secciones obligatorias y el esquema JSON." : "";
}

// Vincula la señal al contenido releído sin volver a enviar el texto al servidor.
export async function reviewDigest(title:string, body:string) {
  const input = new TextEncoder().encode(JSON.stringify([title,body]));
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",input));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}

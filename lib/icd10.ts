/**
 * Equivalente CIE-10 (aproximado) de los diagnósticos dentales más comunes del catálogo CIE-11.
 * El CIE-11 sigue siendo el código guardado; el CIE-10 se muestra al lado para quien aún lo pide.
 * Solo se listan equivalencias claras; si un código no está aquí, no se muestra CIE-10 (no se inventa).
 */
const CARIES_BY_PART: Record<string, string> = { XA5R09: "K02.0", XA6FX3: "K02.1", XA4KC7: "K02.2" };

const BY_STEM: Record<string, string> = {
  "DA08.0": "K02.9",
  "DA08.10": "K03.0", "DA08.11": "K03.1", "DA08.12": "K03.2", "DA08.14": "K03.3", "DA08.15": "K03.7", "DA08.3": "K03.8", "DA08.4": "K03.6",
  "DA09.0": "K04.0", "DA09.1": "K04.1", "DA09.2": "K04.0", "DA09.4": "K04.2", "DA09.5": "K04.3",
  "DA09.60": "K04.7", "DA09.61": "K04.6", "DA09.62": "K04.7", "DA09.6Y": "K04.7", "DA09.6Z": "K04.7",
  "DA09.70": "K04.4", "DA09.71": "K04.5", "DA09.8": "K04.8",
  "DA0A.0": "K08.0", "DA0A.1": "K08.1", "DA0A.2": "K08.2", "DA0A.3": "K08.3",
  "DA0B.1": "K05.1", "DA0B.6": "K05.2",
  "DA0C.0": "K05.2", "DA0C.4": "K05.2",
  "DA0D.0": "K06.0", "DA0D.1": "K06.1",
  "DA0E.3": "K07.3", "DA0E.8": "K07.6",
};

/** CIE-10 equivalente de un código CIE-11 guardable (con poscoordinación), o "" si no hay uno claro. */
export function icd10For(code: string): string {
  const [stem, ...extensions] = code.split("&");
  if (stem === "DA08.0") {
    for (const part of extensions) if (CARIES_BY_PART[part]) return CARIES_BY_PART[part];
  }
  return BY_STEM[stem] ?? "";
}

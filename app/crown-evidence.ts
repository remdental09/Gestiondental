// Only an explicitly cemented definitive single-tooth restoration is projected.
export type CrownEvidence = { tooth: number; material: string | null; shade: string | null; onImplant: boolean };

/** Corona o prótesis fija dicha sobre un implante. No incluye «corona en la pieza». */
export function isCrownOnImplantText(text: string): boolean {
  return /\b(?:corona|pr[oó]tesis\s+fija)\b/i.test(text)
    && /\b(?:sobre|encima\s+de|en)\s+(?:el\s+|la\s+|un\s+)?implante\b/i.test(text);
}

/** Alguna mención del patrón que no sea de algo que se retira. */
function saidNotRemoved(text: string, pattern: RegExp): boolean {
  return text.split(/[;:]|\.(?!\d)/).some((clause) => [...clause.matchAll(pattern)]
    .some((match) => !/(?<!\p{L})(?:retir|remo[cv]|remuev|reemplaz|cambi)\p{L}*/iu.test(clause.slice(0, match.index).split(/,|\sy\s/).pop() ?? "")));
}

const TEMPORARY = "(?:provisori[ao]|provisional|temporal|transitori[ao])";
const PMMA = "(?:pmma|polimetil\\s*metacrilato)";
const TOOTH = "(?:\\s+(?:en\\s+)?(?:la\\s+)?pieza\\s+(?:fdi\\s+)?\\d\\.?\\d)?";

/** La corona que se pone es provisoria. «Cemento provisional» o «dolor transitorio» no cuentan. */
export function isProvisionalCrown(text: string): boolean {
  return saidNotRemoved(text, new RegExp(`\\bcorona(?:\\s+(?:de|en)\\s+(?:${PMMA}|resina|acr[ií]lico))?${TOOTH}\\s+${TEMPORARY}\\b`, "gi"));
}

/** PMMA solo si se dice de la corona que se pone: el provisorio que se retira no define el material. */
export function isPmmaCrown(text: string): boolean {
  return saidNotRemoved(text, new RegExp(`\\bcorona(?:\\s+(?:definitiva|unitaria))?${TOOTH}\\s+(?:(?:de|en)\\s+)?${PMMA}\\b`, "gi"));
}

export function cementedCrownFromEvolution(body: string): CrownEvidence | null {
  const mentions = [...body.matchAll(/\bpieza\s+(?:(FDI|ISO|chilena|nacional)\s*)?(\d{1,2}(?:\.\d)?)(?!\d)/gi)];
  if (mentions.length !== 1) return null;
  const mention = mentions[0];
  const code = Number(mention[2].replace(".", ""));
  const explicitlyFdi = /^(?:FDI|ISO)$/i.test(mention[1] ?? "") || mention[2].includes(".");
  const quadrant = Math.floor(code / 10), position = code % 10;
  const tooth = explicitlyFdi ? (quadrant >= 1 && quadrant <= 4 && position >= 1 && position <= 8 ? code : null)
    : code >= 1 && code <= 8 ? 19 - code
    : code >= 9 && code <= 16 ? code + 12
    : code >= 17 && code <= 24 ? 49 - (code - 16)
    : code >= 25 && code <= 32 ? 30 + (code - 24) : null;
  if (!tooth) return null;
  const hasDefinitive = /\bcorona\b/i.test(body) || /\bpr[oó]tesis\s+fija\s+definitiva\b/i.test(body);
  // No aceptar «cemento» como si fuera el verbo «cementó»: suele nombrar el material
  // de una corona planificada («se instalará ... con cemento de ionómero»).
  const hasPlacement = /(?<!\p{L})(?:se\s+(?:cementa|cementó|instala|instaló|coloca|colocó)|(?:queda|quedó)\s+cementada)(?!\p{L})/iu.test(body);
  const negated = /\b(?:no\s+se\s+cement[aó]|no\s+se\s+instal[oó]|no\s+se\s+coloc[oó]|sin\s+cementar)/i.test(body);
  if (!hasDefinitive || !hasPlacement || negated || ((/\bprovisori[ao]\b/i.test(body) || isProvisionalCrown(body)) && !/\bdefinitiv[ao]\b/i.test(body))) return null;
  const material = /\b(?:zirconio|circonio)\b/i.test(body) ? "Zirconio"
    : /\bdisilicato\b/i.test(body) ? "Disilicato"
    : /\bmetal\s*-?\s*(?:cer[aá]mica|porcelana)\b/i.test(body) ? "Metal cerámica"
    : isPmmaCrown(body) ? "PMMA"
    : /\bresina\b/i.test(body) ? "Resina" : null;
  const shade = body.match(/\bcolor\s+([A-D][1-4](?:\.5)?)\b/i)?.[1]?.toUpperCase() ?? null;
  return { tooth, material, shade, onImplant: isCrownOnImplantText(body) };
}

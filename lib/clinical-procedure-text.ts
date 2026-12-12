/**
 * Lo que se hizo, en lenguaje clínico y sin códigos (pedido de Luis, dic-2026): la evolución no debe llevar códigos
 * del arancel («5001030 · …») ni de la CIE («CIE-11 DA08.0»). Los nombres administrativos del arancel
 * («COMPOSITE FOTOCURADO SIMPLE ANTERIOR») se dicen como los escribe un dentista («Restauración de resina compuesta
 * en pieza 2.1, cara M»). Los códigos siguen guardados aparte (etiquetas de diagnóstico, ítems del presupuesto).
 * Puro (sin red ni base de datos) para poder probarlo.
 */
import { prestacionLabel } from "./prestaciones-catalog.ts";
import { zoneLabel } from "./treatment-zones.ts";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const formatTooth = (tooth: number) => `${Math.floor(tooth / 10)}.${tooth % 10}`;

/** Caras en orden M O D V P; en inferiores la palatina es lingual y en anteriores la oclusal es incisal. */
function surfacesOf(tooth: number | null, surfaces: string[]): string {
  const lower = tooth !== null && [3, 4, 7, 8].includes(Math.floor(tooth / 10));
  const anterior = tooth !== null && tooth % 10 <= 3;
  return ["M", "O", "D", "V", "P"].filter((s) => surfaces.map((x) => x.toUpperCase()).includes(s))
    .map((s) => (s === "P" && lower ? "L" : s === "O" && anterior ? "I" : s)).join("");
}

/**
 * Traducciones exactas de nombres del arancel a lenguaje clínico. Van ancladas al nombre completo (o a su comienzo
 * cuando el resto solo precisa el tipo de diente) para no cambiar el sentido: «Control de la especialidad (endodoncia)»,
 * «Exodoncia de supernumerario incluido» o un «Retiro de resina» propio NO se traducen y quedan con su nombre.
 */
const TRANSLATIONS: Array<[RegExp, string | ((t: string) => string)]> = [
  [/^destartraje supragingival y limpieza coronaria(?:,\s*ambas arcadas)?$/, "Destartraje supragingival y pulido coronario"],
  [/^destartraje subgingival(?: y pulido radicular)?(?: por sextante)?$/, "Destartraje subgingival y pulido radicular"],
  [/^profilaxis \(higiene\) adultos(?:,\s*ambas arcadas)?$/, "Profilaxis"],
  [/^composite fotocurado (?:simple|compuesto|complejo) (?:anterior|posterior)(?: \(3 o mas caras\))?$/, "Restauración de resina compuesta"],
  [/^obturacion de amalgama (?:simple|compuesta)$/, "Obturación de amalgama"],
  [/^obturacion de vidrio-?\s?ionomero$/, "Obturación de vidrio ionómero"],
  [/^sellante por pieza (?:definitiva|temporal)$/, "Sellante de fosas y fisuras"],
  [/^tratamiento (?:de )?conductos (?:dientes anteriores|premolares|molares(?: superiores| inferiores)?) (?:vitales|con lesion apical)$/, (t) => /lesion apical/.test(t) ? "Tratamiento de conductos (pieza con lesión apical)" : "Tratamiento de conductos"],
  [/^exodoncia simple$/, "Exodoncia"],
  [/^exodoncia de terceros molares incluidos$/, "Exodoncia quirúrgica de tercer molar incluido"],
  [/^instalacion de implante endo oseo \(no incluye implante\)$/, "Instalación de implante"],
  [/^conexion de implante unitario$/, "Conexión de implante"],
  [/^protesis fija unitaria o insercion pfp metal ceramica$/, "Corona metal-cerámica"],
  [/^(?:informe de )?radiografia bitewing(?: unilateral| bilateral)?$/, "Radiografía bitewing"],
];

/** Nombre clínico de una prestación. Si no es un nombre conocido del arancel, se respeta el nombre tal cual. */
export function clinicalProcedureName(name: string): string {
  const t = fold(name).replace(/\s+/g, " ").trim();
  for (const [pattern, out] of TRANSLATIONS) if (pattern.test(t)) return typeof out === "string" ? out : out(t);
  return prestacionLabel(name).replace(/,\s*ambas arcadas$/iu, "").trim();
}

/** Dónde: «en pieza 2.1, cara M», «en piezas 1.6 (O), 2.6 (O)», «en sextante 2», «en ambas arcadas». */
export function clinicalWhere(input: { teeth?: number[]; tooth?: number | null; surfaces?: string[]; zone?: string; name?: string }): string {
  const teeth = [...new Set([...(input.teeth ?? []), ...(input.tooth ? [input.tooth] : [])])];
  const surfaces = input.surfaces ?? [];
  if (teeth.length === 1) {
    const faces = surfacesOf(teeth[0], surfaces);
    return ` en pieza ${formatTooth(teeth[0])}${faces ? `, ${faces.length > 1 ? "caras" : "cara"} ${faces}` : ""}`;
  }
  const zone = input.zone ? zoneLabel(input.zone) : "";
  // Con caras registradas se nombra cada pieza con las suyas (no se pierde el detalle aunque haya zona).
  if (teeth.length > 1 && (surfaces.length || !zone)) {
    return ` en piezas ${teeth.map((tooth) => { const faces = surfacesOf(tooth, surfaces); return `${formatTooth(tooth)}${faces ? ` (${faces})` : ""}`; }).join(", ")}`;
  }
  if (zone) return / boca/i.test(` ${zone}`) ? " en boca completa" : ` en ${zone.charAt(0).toLowerCase()}${zone.slice(1)}`;
  if (input.name && /ambas arcadas/i.test(fold(input.name))) return " en ambas arcadas";
  return "";
}

/** «Restauración de resina compuesta en pieza 2.1, cara M»: sin código ni «FDI». */
export function clinicalProcedureText(input: { name: string; teeth?: number[]; tooth?: number | null; surfaces?: string[]; zone?: string }): string {
  return `${clinicalProcedureName(input.name)}${clinicalWhere(input)}`;
}

/**
 * Etiqueta de diagnóstico sin código: «FDI 4.1: Caries dental (CIE-11 DA08.0)» → «Pieza 4.1: Caries dental».
 * Quita también los paréntesis de sugerencia («CIE-11 …, sugerido; confirma…», «sin código CIE-11»).
 */
export function clinicalDiagnosisText(label: string): string {
  return withoutIcdCodes(label).replace(/^FDI\s+(\d\.\d)/u, "Pieza $1");
}

/** Quita los códigos CIE de un texto y deja todo lo demás igual («caries dentina O (CIE-11 DA08.0&XA6FX3 Caries dental)» → «caries dentina O»). */
export function withoutIcdCodes(text: string): string {
  return text
    .replace(/\s*\((?:CIE-1[01]|sin c[oó]digo CIE)[^()]*(?:\([^()]*\)[^()]*)*\)/giu, "")
    .replace(/\s*\bCIE-1[01]\s+[A-Z0-9][A-Z0-9.&/]*/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

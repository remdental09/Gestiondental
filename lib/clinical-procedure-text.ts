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

/** Nombre clínico de una prestación (del arancel o escrita a mano en el presupuesto). */
export function clinicalProcedureName(name: string): string {
  const t = fold(name);
  if (/destartraje\s+subgingival|pulido\s+radicular|raspado/.test(t)) return "Destartraje subgingival y pulido radicular";
  if (/destartraje|tartrectom/.test(t)) return "Destartraje supragingival y pulido coronario";
  if (/profilaxis|higiene/.test(t)) return "Profilaxis";
  if (/composite|resina/.test(t)) return "Restauración de resina compuesta";
  if (/amalgama/.test(t)) return "Obturación de amalgama";
  if (/ionomero/.test(t)) return "Obturación de vidrio ionómero";
  if (/sellante/.test(t)) return "Sellante de fosas y fisuras";
  if (/retratamiento/.test(t)) return "Retratamiento endodóntico";
  if (/tratamiento\s+(?:de\s+)?conductos?|endodon/.test(t)) return /lesion apical|necro/.test(t) ? "Tratamiento de conductos (pieza con lesión apical)" : "Tratamiento de conductos";
  if (/exodoncia|extraccion/.test(t)) return /tercer\w*\s+molar\w*\s+incluid|incluid/.test(t) ? "Exodoncia quirúrgica de tercer molar incluido" : /quirurg/.test(t) ? "Exodoncia quirúrgica" : "Exodoncia";
  if (/instalacion\s+de\s+implante/.test(t)) return "Instalación de implante";
  if (/conexion\s+de\s+implante/.test(t)) return "Conexión de implante";
  if (/protesis fija unitaria|pfp metal ceramica|metal ceramica/.test(t) && !/puente|plural/.test(t)) return "Corona metal-cerámica";
  if (/bitewing|bite wing/.test(t)) return "Radiografía bitewing";
  return prestacionLabel(name)
    .replace(/\s*\((?:no incluye[^)]*|implante cobrado aparte)\)/giu, "")
    .replace(/,\s*ambas arcadas$/iu, "")
    .trim();
}

/** Dónde: «en pieza 2.1, caras MO», «en sextante 2», «en ambas arcadas». */
export function clinicalWhere(input: { teeth?: number[]; tooth?: number | null; surfaces?: string[]; zone?: string; name?: string }): string {
  const teeth = [...new Set([...(input.teeth ?? []), ...(input.tooth ? [input.tooth] : [])])];
  if (teeth.length === 1) {
    const faces = surfacesOf(teeth[0], input.surfaces ?? []);
    return ` en pieza ${formatTooth(teeth[0])}${faces ? `, ${faces.length > 1 ? "caras" : "cara"} ${faces}` : ""}`;
  }
  const zone = input.zone ? zoneLabel(input.zone) : "";
  if (teeth.length > 1 && !zone) return ` en piezas ${teeth.map(formatTooth).join(", ")}`;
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

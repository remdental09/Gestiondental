type Args = Record<string, unknown>;
const object = (value: unknown): value is Args => !!value && typeof value === "object" && !Array.isArray(value);
const only = (value: Args, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
/** Valida únicamente valores expresados: no calcula diagnóstico, estadio ni mediciones. */
export function validPeriodontalSnapshot(teeth: unknown, epb: unknown, classification: unknown): boolean {
  if (!object(teeth)) return false;
  let hasContent = false;
  for (const [key, raw] of Object.entries(teeth)) {
    if (!/^[1-4][1-8]$/.test(key) || !object(raw) || !only(raw, ["sites", "gingivalIndex", "mobility", "furcation"])) return false;
    let toothHasContent = false;
    if (raw.sites !== undefined) {
      if (!object(raw.sites)) return false;
      for (const [site, value] of Object.entries(raw.sites)) {
        if (!["MV", "V", "DV", "ML", "L", "DL"].includes(site) || !object(value) || !only(value, ["depth", "margin", "bleeding", "suppuration"])) return false;
        if (!(value.depth === null || (Number.isInteger(value.depth) && Number(value.depth) >= 0 && Number(value.depth) <= 20))) return false;
        if (!(value.margin === null || (Number.isInteger(value.margin) && Number(value.margin) >= -10 && Number(value.margin) <= 20))) return false;
        if (typeof value.bleeding !== "boolean" || typeof value.suppuration !== "boolean") return false;
        toothHasContent = true;
      }
    }
    if (raw.gingivalIndex !== undefined) {
      if (!object(raw.gingivalIndex)) return false;
      for (const [site, value] of Object.entries(raw.gingivalIndex)) {
        if (!["V", "L", "D", "M"].includes(site) || !Number.isInteger(value) || Number(value) < 0 || Number(value) > 3) return false;
        toothHasContent = true;
      }
    }
    if (raw.mobility !== undefined && (typeof raw.mobility !== "string" || !["", "0", "I", "II", "III"].includes(raw.mobility))) return false;
    if (raw.furcation !== undefined && (typeof raw.furcation !== "string" || !["", "I", "II", "III"].includes(raw.furcation))) return false;
    toothHasContent ||= Boolean(raw.mobility || raw.furcation);
    if (!toothHasContent) return false;
    hasContent = true;
  }
  if (epb !== undefined && (!object(epb) || Object.entries(epb).some(([key, value]) => !["1", "2", "3", "4", "5", "6"].includes(key) || typeof value !== "string" || !["0", "1", "2", "3", "4", "*"].includes(value)))) return false;
  if (classification !== undefined && (!object(classification) || !only(classification, ["system", "stage", "grade", "extent"]) || classification.system !== "AAP-EFP 2017" || (classification.stage !== undefined && !["I", "II", "III", "IV"].includes(String(classification.stage))) || (classification.grade !== undefined && !["A", "B", "C"].includes(String(classification.grade))) || (classification.extent !== undefined && !["localized", "generalized", "molar-incisor"].includes(String(classification.extent))))) return false;
  if (object(epb) && Object.keys(epb).length > 0) hasContent = true;
  if (object(classification) && (classification.stage !== undefined || classification.grade !== undefined || classification.extent !== undefined)) hasContent = true;
  return hasContent;
}

/** Resumen fiel de los datos dictados; no interpreta ni completa mediciones. */
export function periodontalVoicePlan(args: Args, activePatientId: number | undefined) {
  const patientId = Number(args.patientId);
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || patientId !== activePatientId || typeof args.fullName !== "string" || !args.fullName.trim()) return {ready:false as const,message:"Identifica al paciente y abre esa ficha antes de registrar un examen periodontal."};
  if (!validPeriodontalSnapshot(args.teeth,args.epb,args.classification)) return {ready:false as const,message:"Revisa las piezas FDI permanentes, los sitios y las mediciones. Si falta sangrado o supuración, pregunta; no conviertas lo desconocido en ausencia. Omite los sitios no medidos."};
  const teeth=args.teeth as Args;
  const siteCount=Object.values(teeth).reduce<number>((n,row)=>n+(object(row)&&object(row.sites)?Object.keys(row.sites).length:0),0);
  const toothCount=Object.keys(teeth).length;
  const sextantCount=object(args.epb)?Object.keys(args.epb).length:0;
  const summary={patientId,teeth, ...(args.epb!==undefined?{epb:args.epb}:{}), ...(args.classification!==undefined?{classification:args.classification}:{})};
  return {ready:true as const,summary,question:`¿Confirmas guardar un examen periodontal nuevo e independiente de ${args.fullName.trim().slice(0,160)}, con ${toothCount} piezas, ${siteCount} sitios y ${sextantCount} sextantes EPB, según los datos que acabamos de revisar?`};
}

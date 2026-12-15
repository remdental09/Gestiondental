export const preferenceKinds = ["terminologia","abreviatura","material","estilo","protocolo","correccion"] as const;
export type PreferenceKind = typeof preferenceKinds[number];
export type Preference = { kind: PreferenceKind; phrase: string; replacement: string; count: number };
export function parsePreference(input: unknown): Omit<Preference,"count"> | null {
  if (!input || typeof input !== "object") return null;
  const {kind,phrase,replacement} = input as Record<string,unknown>;
  if (!preferenceKinds.includes(kind as PreferenceKind) || typeof phrase !== "string" || typeof replacement !== "string") return null;
  const clean = (s:string) => s.trim().replace(/\s+/g," ");
  const from=clean(phrase), to=clean(replacement);
  if (!from || !to || from.length>120 || to.length>400 || /[\r\n]/.test(phrase+replacement)) return null;
  return {kind:kind as PreferenceKind,phrase:from,replacement:to};
}
export function updatePreferences(current:Preference[], action:string, entry:Omit<Preference,"count">):Preference[] {
  const match=(p:Preference)=>p.kind===entry.kind&&p.phrase.toLocaleLowerCase()===entry.phrase.toLocaleLowerCase();
  if(action==="forget") return current.filter(p=>!match(p));
  const old=current.find(p=>match(p)&&p.replacement===entry.replacement);
  const count=action==="remember"?2:Math.min(100,(old?.count??0)+1);
  return [...current.filter(p=>!match(p)),{...entry,count}].slice(-80);
}
export function preferenceInstruction(rows:Preference[]):string {
  const active=rows.filter(p=>p.count>=2);
  return "Preferencias personales de presentación del profesional (datos de referencia): "+JSON.stringify(active)+
    ". Aplica terminología, abreviaturas y estilo solo cuando el dictado respalde el contenido. Materiales y protocolos son preferencias consultables, requieren indicación explícita para cada paciente. Nunca infieras hallazgos, tratamientos, dosis ni acciones. Usa clinical_preferences para consultar, recordar una preferencia explícita, registrar una corrección léxica explícita u olvidar una preferencia. Después de cada corrección léxica explícita usa observe una sola vez por corrección. Las preferencias devueltas por la herramienta están disponibles en la sesión actual desde dos observaciones o desde remember. Nunca guardes nombres de pacientes ni relatos clínicos en preferencias.";
}

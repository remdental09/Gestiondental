/**
 * Envía al glosario personal solo los pares cortos que parecen errores de oído (ver personal-glossary.ts).
 * El texto completo nunca sale del equipo para esto; el nombre del paciente en pantalla se excluye.
 * Cada par cuenta una vez por dictado (`dictationId`): repetir la misma edición en ese dictado no suma, pero la
 * misma corrección en otro dictado sí cuenta, aunque sea al minuto siguiente.
 */
import { extractLearnablePairs, heardKey } from "./personal-glossary.ts";

const sent = new Map<string, Set<string>>();

export function teachPersonalGlossary(shown: string, final: string, patientName: string, dictationId: string): void {
  try {
    const exclude = patientName.split(/\s+/).filter(Boolean);
    if (!sent.has(dictationId)) { sent.set(dictationId, new Set()); if (sent.size > 50) sent.delete(sent.keys().next().value!); }
    const seen = sent.get(dictationId)!;
    const pairs = extractLearnablePairs(shown, final, exclude).filter((pair) => {
      const key = `${heardKey(pair.heard)}→${heardKey(pair.written)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!pairs.length) return;
    void fetch("/api/dictation/glosario", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pairs }) }).catch(() => {});
  } catch { /* aprender nunca interfiere con el dictado */ }
}

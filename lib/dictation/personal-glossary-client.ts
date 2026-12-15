/**
 * Envía al glosario personal solo los pares cortos que parecen errores de oído (ver personal-glossary.ts).
 * El texto completo nunca sale del equipo para esto; el nombre del paciente en pantalla se excluye.
 * Cada par se envía una vez por ventana abierta, para no contar dos veces la misma corrección.
 */
import { extractLearnablePairs, heardKey } from "./personal-glossary.ts";

const sent = new Set<string>();

export function teachPersonalGlossary(shown: string, final: string, patientName = ""): void {
  try {
    const exclude = patientName.split(/\s+/).filter(Boolean);
    const pairs = extractLearnablePairs(shown, final, exclude).filter((pair) => {
      const key = `${heardKey(pair.heard)}→${heardKey(pair.written)}`;
      if (sent.has(key)) return false;
      sent.add(key);
      return true;
    });
    if (!pairs.length) return;
    void fetch("/api/dictation/glosario", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pairs }) }).catch(() => {});
    // Que la misma corrección pueda volver a contar en otra atención (más tarde).
    setTimeout(() => { for (const pair of pairs) sent.delete(`${heardKey(pair.heard)}→${heardKey(pair.written)}`); }, 10 * 60_000);
  } catch { /* aprender nunca interfiere con el dictado */ }
}

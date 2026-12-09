// Búsqueda tolerante de pacientes por nombre, pensada para nombres dichos en voz alta:
// un solo nombre o apellido, nombres del medio omitidos, tildes y letras que suenan igual (b/v, s/z/c, ll/y, h).
import { normalizePatientName } from "../app/patient-identity.ts";

/** Clave fonética simple para el español de Chile. */
export function phoneticKey(token: string): string {
  return token
    .replace(/^h/, "").replace(/h/g, "")
    .replace(/ll/g, "y").replace(/qu/g, "k").replace(/c(?=[ei])/g, "s").replace(/c/g, "k")
    .replace(/z/g, "s").replace(/v/g, "b").replace(/w/g, "b").replace(/gu(?=[ei])/g, "g").replace(/j/g, "g").replace(/x/g, "ks")
    .replace(/(.)\1+/g, "$1");
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Puntaje de una palabra dicha frente a una palabra guardada: 0 si no se parecen. */
export function tokenScore(said: string, stored: string): number {
  if (said === stored) return 3;
  const a = phoneticKey(said), b = phoneticKey(stored);
  if (a === b) return 2.5;
  if (said.length >= 3 && stored.startsWith(said)) return 2;
  if (a.length >= 3 && b.startsWith(a)) return 1.8;
  if (a.length >= 5 && withinOneEdit(a, b)) return 1.5;
  return 0;
}

function scoreName(supplied: string[], stored: string[]) {
  const free = [...stored.keys()];
  let total = 0, matched = 0;
  for (const part of supplied) {
    let best = 0, bestAt = -1;
    for (const index of free) {
      const score = tokenScore(part, stored[index]);
      if (score > best) { best = score; bestAt = index; }
    }
    if (bestAt >= 0) { free.splice(free.indexOf(bestAt), 1); total += best; matched++; }
  }
  return { total, matched };
}

export type FuzzyResult<T> = { matches: T[]; partial: T[] };

/**
 * `matches`: candidatos donde TODAS las palabras dichas se parecen a una palabra guardada, del más al menos parecido.
 * `partial`: si no hay ninguno, los que comparten al menos una palabra (para sugerir «¿quisiste decir…?»).
 */
export function fuzzyPatientMatches<T extends { name: string }>(term: string, candidates: T[], limit = 10): FuzzyResult<T> {
  const supplied = normalizePatientName(term).split(/\s+/).filter(Boolean);
  if (!supplied.length) return { matches: [], partial: [] };
  const scored = candidates.map(candidate => {
    const stored = normalizePatientName(candidate.name).split(/\s+/).filter(Boolean);
    return { candidate, extra: stored.length - supplied.length, ...scoreName(supplied, stored) };
  });
  const order = (a: typeof scored[number], b: typeof scored[number]) => b.total - a.total || Math.abs(a.extra) - Math.abs(b.extra);
  const full = scored.filter(item => item.matched === supplied.length).sort(order);
  if (full.length) return { matches: full.slice(0, limit).map(item => item.candidate), partial: [] };
  const partial = scored.filter(item => item.matched > 0).sort((a, b) => b.matched - a.matched || order(a, b));
  return { matches: [], partial: partial.slice(0, 5).map(item => item.candidate) };
}

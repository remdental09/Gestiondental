const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function clinicalValueKey(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(clinicalValueKey).join(",") + "]";
  return object(v) ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + clinicalValueKey(v[k])).join(",") + "}" : JSON.stringify(v) ?? "undefined";
}
export const sameClinicalValue = (a: unknown, b: unknown) => clinicalValueKey(a) === clinicalValueKey(b);

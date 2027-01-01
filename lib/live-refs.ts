// Referencias cortas (e1, e2…) de los elementos que Niza ve en pantalla. Un elemento conserva la suya mientras
// exista: así un «sí» hablado nunca termina pulsando otro elemento que ocupó su lugar.
const refOf = new WeakMap<Element, string>();
const byRef = new Map<string, WeakRef<Element>>();
let nextRef = 1;

export function refFor(element: Element): string {
  let ref = refOf.get(element);
  if (!ref) {
    ref = "e" + nextRef++;
    refOf.set(element, ref);
    byRef.set(ref, new WeakRef(element));
    if (byRef.size > 1500) for (const [key, weak] of byRef) { const el = weak.deref(); if (!el || !el.isConnected) byRef.delete(key); }
  }
  return ref;
}

/** Qué era y dónde estaba cada referencia entregada: si la pantalla se redibujó, permite volver a encontrar el mismo control. */
export type RefNote = { label: string; context: string; kind: string; place: string };
const notes = new Map<string, RefNote>();
export function noteRef(ref: string, note: RefNote) {
  notes.delete(ref);
  notes.set(ref, note);
  if (notes.size > 2000) notes.delete(notes.keys().next().value!);
}
export const refNote = (ref: string): RefNote | undefined => notes.get(ref.trim().toLowerCase());

export function elementForRef(ref: string): HTMLElement | null {
  const element = byRef.get(ref.trim().toLowerCase())?.deref();
  return element && element.isConnected ? element as HTMLElement : null;
}

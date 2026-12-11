"use client";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";

export type PredictiveKind = "comuna" | "ciudad" | "ocupacion" | "nacionalidad" | "pais" | "region";
type Option = { value: string; hint?: string };

/** Las listas son datos estáticos grandes: se piden solo cuando alguien toca la caja, y se guardan en memoria. */
const cache: Partial<Record<PredictiveKind, Promise<Option[]>>> = {};
const unique = (items: Option[]) => { const seen = new Set<string>(); return items.filter(item => !seen.has(item.value) && seen.add(item.value)); };

export function loadOptions(kind: PredictiveKind): Promise<Option[]> {
  cache[kind] ??= (async () => {
    if (kind === "comuna") return (await import("@/lib/listas/comunas")).COMUNAS.map(c => ({ value: c.nombre, hint: c.region }));
    if (kind === "ciudad") {
      return (await import("@/lib/listas/ciudades")).CIUDADES_Y_COMUNAS.map(value => ({ value }));
    }
    if (kind === "region") return (await import("@/lib/listas/comunas")).REGIONES.map(value => ({ value }));
    if (kind === "ocupacion") return unique((await import("@/lib/listas/ocupaciones")).OCUPACIONES.map(value => ({ value })));
    const { PAISES } = await import("@/lib/listas/nacionalidades");
    return kind === "nacionalidad" ? PAISES.map(p => ({ value: p.gentilicio, hint: p.pais })) : PAISES.map(p => ({ value: p.pais }));
  })();
  return cache[kind]!;
}

/**
 * Caja de texto con sugerencias (datalist nativo: accesible, funciona con teclado y en celular).
 * Siempre acepta texto libre: si lo escrito no está en la lista, se guarda igual.
 */
export function PredictiveInput({ kind, ...props }: { kind: PredictiveKind } & Omit<React.ComponentProps<typeof Input>, "list">) {
  const id = useId();
  const [options, setOptions] = useState<Option[]>([]);
  const load = () => { if (!options.length) void loadOptions(kind).then(setOptions); };
  return <>
    <Input autoComplete="off" {...props} list={`${id}-${kind}`} onFocus={event => { load(); props.onFocus?.(event); }} />
    <datalist id={`${id}-${kind}`}>{options.map(option => <option key={option.value} value={option.value} label={option.hint} />)}</datalist>
  </>;
}

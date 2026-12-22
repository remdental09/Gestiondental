import { numberRuns } from "./dictation/spoken.ts";
import { parseLiveTooth } from "./live-navigation.ts";

// Solo para una petición explícita de pieza. Los números de la guía se
// resuelven por separado y nunca seleccionan un diente por coincidencia.
export function spokenTooth(value: string): number | null {
  const text = value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .replace(/^(?:numero |nº )/, "");
  const fdi = /^(?:fdi|efe de i) /.test(text);
  const token = text.replace(/^(?:fdi|efe de i|chile) /, "");
  const chile = text.startsWith("chile ");
  if (/^[1-8][.,][1-8]$/.test(token))
    return chile ? null : parseLiveTooth(token, "fdi");
  const runs = numberRuns(token);
  if (runs.length === 2 && !chile) {
    const [q, p] = runs;
    if (
      q.start !== 0 ||
      p.end !== token.length ||
      ![q, p].every((r) =>
        /^[1-8]$|^(uno|dos|tres|cuatro|cinco|seis|siete|ocho)$/.test(r.text),
      )
    )
      return null;
    const separator = token.slice(q.end, p.start);
    if (separator !== " punto " && !(fdi && separator === " ")) return null;
    return parseLiveTooth(q.value + "." + p.value, "fdi");
  }
  if (
    fdi ||
    runs.length !== 1 ||
    runs[0].text !== token ||
    !/^(?:[1-9]\d?|[a-z]+(?: y [a-z]+)?)$/.test(token)
  )
    return null;
  return parseLiveTooth(runs[0].value, "chile");
}

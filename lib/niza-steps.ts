import { resolvePatientTab, resolveSection } from "./speakdent-map.ts";
import { spokenTooth } from "./niza-tooth.ts";
import type { LiveScreen } from "./live-screen.ts";

export const MAX_NATIVE_STEPS = 4;
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

// No cortar «treinta y uno», «Finanzas y Auditoría» ni un rótulo compuesto.
// Los resultados de voz local a menudo omiten las comas entre dos órdenes.
const start =
  /(?:abre|anda|anada|ve|ir|entra|entrar|ingresa|ingresar|pasa|llevame|revisa|busca|selecciona|senala|enfoca|muestra|oculta|amplia|acerca|reduce|aleja|restablece|sube|baja|sigue|vuelve|pulsa|presiona|haz|arrastra|suelta|confirmo|confirma|guarda|elimina|borra|envia|cierra|cancela|detente|no)\b/
    .source;
const separator = new RegExp(
  "(?:[,;]\\s*(?:y )?| (?:y |y luego |y despues |luego |despues ))(?=" +
    start +
    ")",
);
export function splitNativeSteps(phrase: string): string[] {
  const text = plain(phrase)
    .replace(/^ni[sz]a\b[, ]*/, "")
    .replace(/[.!?]+$/, "")
    .replace(
      /^(abre|revisa) ((?:la )?ficha de (?:[a-z]+ ){2,})((?:entra|ingresa|anda|ve) (?:al? |en ))/,
      "$1 $2, $3",
    );
  if (/^no[, ]/.test(text)) return [text];
  return text.split(separator).map((part) =>
    part
      .trim()
      .replace(
        /^(?:anda|anada|ve|ir|revisa|busca|abre|ingresa|ingresar|entra|entrar|pasa|llevame)(?: (?:a|al|en))? /,
        "abre ",
      )
      .replace(/^selecciona (?=(?:(?:la |el )?(?:pieza|diente) ))/, "abre ")
      .replace(/^abre (?:la |el )(?=(?:pieza|diente) )/, "abre ")
      .replace(/^abre (principio|final)$/, "ve al $1")
      .replace(/^abre (?:el )?presupuesto$/, "abre presupuestos"),
  );
}

type Destination =
  | { kind: "patient"; name: string }
  | { kind: "section"; section: string }
  | { kind: "tab"; tab: string }
  | { kind: "tooth" }
  | { kind: "stay" };

// Lista cerrada para secuencias. Los clics, la edición, la confirmación y
// movimientos continuos pertenecen exclusivamente a órdenes por separado.
function destination(command: string): Destination | null {
  if (
    /\b(?:no|nunca|detente|cancela|olvida|espera|confirmo|niza|nisa)\b/.test(
      command,
    )
  )
    return null;
  if (
    /^(?:(?:muestra|oculta) los numeros|amplia|reduce|acerca|aleja|restablece el zoom|(?:sube|baja)(?: un poco)?|ve al (?:principio|final))$/.test(
      command,
    )
  )
    return { kind: "stay" };
  if (/^senala .+/.test(command)) {
    const tooth = command.match(/^senala (?:la |el )?(?:pieza|diente) (.+)$/);
    return tooth && !spokenTooth(tooth[1]) ? null : { kind: "stay" };
  }
  const name = command.match(/^abre (?:(?:las?|los|el) )?(.+)$/)?.[1];
  if (!name) return null;
  const person = name.match(/^(?:ficha de |paciente )([a-z]+(?: [a-z]+)+)$/);
  if (person) return { kind: "patient", name: person[1] };
  const piece = name.match(/^(?:pieza|diente) (.+)$/);
  if (piece) return spokenTooth(piece[1]) ? { kind: "tooth" } : null;
  const section = resolveSection(name);
  if (section) return { kind: "section", section };
  const tab = resolvePatientTab(name.replace(/^pestana (?:de )?/, ""));
  return tab ? { kind: "tab", tab } : null;
}

export function nativeSequence(parts: string[]): Destination[] | null {
  if (parts.length < 2 || parts.length > MAX_NATIVE_STEPS) return null;
  const steps: Destination[] = [];
  for (const part of parts) {
    const step = destination(part);
    if (!step || (step.kind === "patient" && steps.length)) return null;
    steps.push(step);
  }
  return steps;
}

// Vincular el recorrido completo a la ficha exacta antes de ejecutar el primer
// paso. Comprobar cada transición evita que la siguiente orden toque otra vista.
export function sequenceViews(
  steps: Destination[],
  initial: LiveScreen,
  people: { id: number; name: string }[],
) {
  const expected: LiveScreen[] = [];
  let current = initial;
  for (const step of steps) {
    switch (step.kind) {
      case "patient": {
        const matches = people.filter((p) => plain(p.name) === step.name);
        if (matches.length !== 1) return null;
        current = {
          section: "Ficha clínica",
          patientId: matches[0].id,
          tab: "evoluciones",
        };
        break;
      }
      case "section":
        current = { section: step.section };
        break;
      case "tooth":
      case "tab":
        if (!current.patientId) return null;
        current = {
          section: "Ficha clínica",
          patientId: current.patientId,
          tab:
            step.kind === "tab"
              ? step.tab
              : resolvePatientTab(current.tab) === "periodontograma"
                ? "periodontograma"
                : "odontograma",
        };
        break;
    }
    expected.push(current);
  }
  return expected;
}

export function sameView(expected: LiveScreen, seen: LiveScreen | undefined) {
  return (
    !!seen &&
    expected.section === seen.section &&
    expected.patientId === seen.patientId &&
    (expected.tab === seen.tab ||
      (!!resolvePatientTab(expected.tab) &&
        resolvePatientTab(expected.tab) === resolvePatientTab(seen.tab)))
  );
}

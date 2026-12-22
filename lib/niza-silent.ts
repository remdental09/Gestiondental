import { resolvePatientTab, resolveSection } from "./speakdent-map.ts";
import { spokenTooth } from "./niza-tooth.ts";
import { numberRuns } from "./dictation/spoken.ts";
import { formatFdiTooth } from "./tooth-numbering.ts";
import {
  MAX_NATIVE_STEPS,
  nativeSequence,
  splitNativeSteps,
} from "./niza-steps.ts";

export const SILENT_PATH = "/api/niza/native";
export const MAX_SAMPLES = 12 * 16000;
export const SILENT_ACTIONS = [
  "section",
  "tab",
  "patient",
  "tooth",
  "point_tooth",
  "point_field",
  "point_button",
  "focus_field",
  "point_number",
  "press_number",
  "press_button",
  "confirm",
  "show_numbers",
  "hide_numbers",
  "back",
  "up",
  "down",
  "zoom_in",
  "zoom_out",
  "reset_zoom",
  "cursor",
  "drag",
  "release",
  "visual",
  "none",
] as const;
export type SilentPlan = {
  action: (typeof SILENT_ACTIONS)[number];
  value: string;
};
export const SEQUENCE_ACTIONS = [
  "section",
  "tab",
  "patient",
  "tooth",
  "point_tooth",
  "point_field",
  "point_button",
  "point_number",
  "show_numbers",
  "hide_numbers",
  "up",
  "down",
  "zoom_in",
  "zoom_out",
  "reset_zoom",
] as const satisfies ReadonlyArray<SilentPlan["action"]>;
export type Box = [
  number,
  number,
  number,
  number,
  "campo" | "botón" | "pestaña",
];
export type SilentReply = {
  transcript: string;
  plan: SilentPlan;
  steps?: SilentPlan[];
  model: string;
};

export function validPlan(input: unknown): input is SilentPlan {
  const p = input as SilentPlan;
  return (
    !!p &&
    SILENT_ACTIONS.includes(p.action) &&
    typeof p.value === "string" &&
    p.value.length <= 110 &&
    !/[\x00-\x1f]/.test(p.value)
  );
}

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
export const spokenRequest = (s: string) =>
  clean(s)
    .replace(/^[¡¿\s]*/, "")
    .replace(/^(?:niza|nisa)\b[, .:]* /, "")
    .replace(/[.!?]+$/, "")
    .trim();

const simple = {
  show_numbers: "muestra los números",
  hide_numbers: "oculta los números",
  back: "vuelve atrás",
  up: "sube",
  down: "baja",
  zoom_in: "amplía",
  zoom_out: "reduce",
  reset_zoom: "restablece el zoom",
} as const;

function numberAgrees(text: string, value: string) {
  const numbers = numberRuns(text);
  return (
    /^[1-9]\d{0,4}$/.test(value) &&
    numbers.length === 1 &&
    numbers[0].value === Number(value)
  );
}

function namedDestination(
  text: string,
  destination: string,
  resolve: (label: string) => string | null,
) {
  // Aceptar los alias del mapa, nunca un destino que no figura en la orden.
  if (/\b(?:senala|resalta|boton|campo|o)\b/.test(text)) return false;
  const words = text.replace(/[, ]+por favor$/, "").split(" ");
  return words.some(
    (_, i) => resolve(words.slice(i).join(" ")) === destination,
  );
}

// Validar una sola operación contra su fragmento de la transcripción.
export function silentCommand(
  plan: SilentPlan,
  transcript: string,
): string | null {
  if (!validPlan(plan) || !transcript?.trim()) return null;
  const text = spokenRequest(transcript);
  const { action } = plan;
  const value = clean(plan.value);
  if (
    !text ||
    /\b(?:no|nunca|detente|cancela|olvida|espera)\b/.test(text) ||
    splitNativeSteps(value).length !== 1
  )
    return null;
  if (Object.hasOwn(simple, action))
    return simple[action as keyof typeof simple];
  if (action === "confirm") return text === "confirmo" ? "confirmo" : null;
  if (action === "release") return text === "suelta" ? "suelta" : null;
  if (action === "drag")
    return /^(arrastra|manten pulsado)$/.test(text) ? text : null;
  if (!value || !/^[a-z0-9 .,/-]+$/.test(value)) return null;
  switch (action) {
    case "section": {
      const section = resolveSection(value);
      return section && namedDestination(text, section, resolveSection)
        ? "abre " + section
        : null;
    }
    case "tab": {
      const tab = resolvePatientTab(value);
      return tab && namedDestination(text, tab, resolvePatientTab)
        ? "abre la pestaña de " + tab
        : null;
    }
    case "patient":
      return /^[a-z]+(?: [a-z]+)+$/.test(value) &&
        text.replace(/[, ]+por favor$/, "").endsWith(" " + value) &&
        /\b(?:ficha|paciente)\b/.test(text)
        ? "abre la ficha de " + value
        : null;
    case "tooth":
    case "point_tooth": {
      if (
        /\b(?:boton|campo|control)\b/.test(text) ||
        (action === "tooth" && /\b(?:senala|resalta|indica)\b/.test(text)) ||
        (/\bnumero\b/.test(text) && !/\b(?:pieza|diente)\b/.test(text))
      )
        return null;
      const fdi = spokenTooth(value);
      if (!fdi) return null;
      // Conservar el sistema de numeración dictado. Luna no puede cambiar 21 por 2.1.
      const runs = numberRuns(text);
      if (!runs.length || runs.length > 2) return null;
      const original = text.slice(runs[0].start, runs.at(-1)!.end);
      const prefix =
        text.slice(0, runs[0].start).match(/(?:fdi|efe de i|chile) $/)?.[0] ??
        "";
      if (spokenTooth(prefix + original) !== fdi) return null;
      return (
        (action === "tooth" ? "abre la pieza " : "señala la pieza ") +
        formatFdiTooth(fdi)
      );
    }
    case "point_number":
    case "press_number": {
      if (!numberAgrees(text, value) || /\b(pieza|diente|fdi)\b/.test(text))
        return null;
      const click = action === "press_number";
      if (
        click &&
        !/^(pulsa|presiona|haz clic en|selecciona) (?:el )?numero /.test(text)
      )
        return null;
      const type = text.match(/\b(campo|boton) numero\b/)?.[1];
      return (
        (click
          ? "pulsa el "
          : type
            ? "señala el " + type + " "
            : "señala el ") +
        "número " +
        value
      );
    }
    case "point_button":
      return !/\bcampo\b/.test(text) &&
        (" " + text + " ").includes(" " + value + " ")
        ? "señala el botón " + value
        : null;
    case "point_field":
      return !/\bboton\b/.test(text) &&
        (" " + text + " ").includes(" " + value + " ")
        ? "señala el campo " + value
        : null;
    case "focus_field":
      return /\b(?:enfoca|foco|cursor|posiciona)\b/.test(text) &&
        text.endsWith(" " + value)
        ? "enfoca el campo " + value
        : null;
    case "press_button":
      return /^(pulsa|presiona|haz clic en) /.test(text) &&
        text.endsWith(" " + value) &&
        !/ y /.test(value)
        ? "pulsa el boton " + value
        : null;
    case "cursor":
      return /^(arriba|abajo|izquierda|derecha)$/.test(value)
        ? "mueve el cursor hacia " + value
        : null;
    default:
      return null;
  }
}

// Tanto el Worker como el navegador vuelven a comprobar el plan completo.
// Así ni un campo con una conjunción ni una respuesta truncada pueden añadir
// u omitir pasos al pasar por el ejecutor de órdenes locales.
export function silentSequence(reply: SilentReply): string | null {
  const { transcript, plan, steps } = reply;
  if (!validPlan(plan) || typeof transcript !== "string") return null;
  const clauses = splitNativeSteps(spokenRequest(transcript));
  if (steps === undefined)
    return clauses.length === 1 ? silentCommand(plan, transcript) : null;
  if (
    !Array.isArray(steps) ||
    steps.length !== clauses.length ||
    steps.length < 2 ||
    steps.length > MAX_NATIVE_STEPS ||
    !steps.every(validPlan) ||
    steps[0].action !== plan.action ||
    steps[0].value !== plan.value
  )
    return null;
  const commands: string[] = [];
  for (const [i, step] of steps.entries()) {
    if (!SEQUENCE_ACTIONS.some((type) => type === step.action)) return null;
    const clause = clauses[i];
    if (
      /\b(?:pulsa|presiona|clic|guarda|elimina|borra|envia|confirma|confirmo|o)\b/.test(
        clause,
      )
    )
      return null;
    const command = silentCommand(step, clause);
    if (!command) return null;
    // Las acciones sin argumento necesitan igualmente un verbo explícito.
    if (Object.hasOwn(simple, step.action) && clean(command) !== clause)
      return null;
    commands.push(command);
  }
  const result = commands.join(" y luego ");
  const parts = splitNativeSteps(result);
  return parts.length === commands.length && nativeSequence(parts)
    ? result
    : null;
}

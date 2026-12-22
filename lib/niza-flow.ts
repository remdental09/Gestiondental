import { joinDentalTerms, type Host } from "./niza-native.ts";
import { splitNativeSteps } from "./niza-steps.ts";
import { CONTINUITY_MS, relativeToothOrder } from "./niza-tooth-context.ts";
import { activeDialog } from "./live-ui.ts";
import { navigationRevision } from "./live-context-route.ts";
import { resolvePatientTab, resolveSection } from "./speakdent-map.ts";

type Word = { conf: number; start?: number; end?: number; word?: string };
type VoiceStats = {
  localOrders: number;
  followUps: number;
  until: number;
  rejected: number;
  withoutWake: number;
  recent: string[];
  aiMs: number;
  executionMs: number;
  recognitionMs: number;
  totalMs: number;
  route: string;
};
const norm = (s: string) =>
  joinDentalTerms(s.toLowerCase())
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
const activation = /^ni[sz]a(?: |$)/;
const privateWords =
  /\b(ficha|paciente|rut|telefono|apellido|clave|contrasena|diagnostico|receta|correo|direccion)\b/;
const sensitive =
  /\b(confirmo|borra|elimina|guardar?|firma|envia|cobra|anula|descarta|paga|autoriza|prescribe|imprime|dicta|graba)\b/;
const movement =
  /^(?:sube|baja|sigue bajando|sigue subiendo|ve al principio|ve al final|(?:desplazate|haz scroll) hacia (?:la )?(?:arriba|abajo|izquierda|derecha))(?: un poco| lentamente| mas rapido)?$/;
const zoom =
  /^(amplia|reduce|acerca|aleja|restablece el zoom|amplia la radiografia|maximiza la imagen)$/;
const numbers = /^(muestra|oculta) los numeros$/;
const cursor =
  /^mueve el cursor (?:hacia )?(?:la )?(arriba|abajo|izquierda|derecha|un poco)$/;
const spatial =
  /^senala (?:el |la )?(?:boton|campo|pestana) (?:de )?(?:la |mas |del )?(?:arriba|abajo|derecha|izquierda|centro|superior|inferior)\b/;
const destination = (s: string) =>
  s.replace(
    /^(?:(?:abre|anda|anada|ve|ir|entra|entrar|ingresa|ingresar|pasa|llevame|revisa|selecciona|busca)(?: (?:a|al|en))? )?(?:las? |los |el )?(?:pestana (?:de )?)?/,
    "",
  );
function navigation(s: string) {
  const d = destination(s);
  return !!(
    resolveSection(d) ||
    resolvePatientTab(d) ||
    /^(?:pieza|diente) .+$/.test(d)
  );
}
// Después de una orden solo se admiten intenciones reversibles y explícitas.
// Nunca inferir «Niza» para un clic, un envío a la API o una confirmación.
function followable(s: string) {
  if (relativeToothOrder(s)) return true;
  if (
    sensitive.test(s) ||
    privateWords.test(s) ||
    spatial.test(s) ||
    s.includes("[unk]")
  )
    return false;
  if (
    numbers.test(s) ||
    movement.test(s) ||
    zoom.test(s) ||
    cursor.test(s) ||
    s === "vuelve atras"
  )
    return true;
  if (/^senala (?:el |la )?(?:boton|campo|numero|pieza|diente) .+$/.test(s))
    return true;
  return (
    /^(?:abre|entra|ve|anda|ingresa|selecciona|ir|llevame) /.test(s) &&
    navigation(s)
  );
}
function known(s: string) {
  return (
    followable(s) ||
    navigation(s) ||
    privateWords.test(s) ||
    sensitive.test(s) ||
    /^(?:senala|enfoca|pulsa|selecciona|haz clic|haz doble clic|arrastra|suelta|manten pulsado|necesito hablar contigo|mueve|sigue|abre la agenda|abre el menu|cierra la ventana|acepta|revisa|busca)(?: |$)/.test(
      s,
    )
  );
}
export function voiceRoute(
  command: string,
  continuing: boolean,
  assisted: boolean,
) {
  const phrase = norm(command);
  if (!phrase || phrase.length > 260) return "reject";
  if (relativeToothOrder(phrase)) return "local";
  if (/\b(no|nunca|cancel[ao]|espera|olvida|tampoco|detente)\b/.test(phrase))
    return "reject";
  if (phrase.includes("[unk]")) {
    if (
      continuing ||
      !assisted ||
      privateWords.test(phrase) ||
      sensitive.test(phrase) ||
      !/[a-z]{2,}/.test(phrase.replaceAll("[unk]", ""))
    )
      return "reject";
    return "api";
  }
  const parts = splitNativeSteps(phrase);
  if (!parts.length || parts.length > 4) return "reject";
  if (continuing) return parts.every(followable) ? "local" : "reject";
  if (!assisted || privateWords.test(phrase) || sensitive.test(phrase))
    return "local";
  if (parts.every((p) => !spatial.test(p) && known(p))) return "local";
  return "api";
}
export function voiceFlow(
  host: Host,
  stats: VoiceStats,
  execute: (s: string, confidence: number) => Promise<boolean>,
  remote?: {
    heard: (
      text: string,
      words: Word[],
      base: number,
    ) => Promise<boolean | void>;
    cancel: () => void;
    audio: { clear: () => void };
  },
  now: () => number = () => performance.now(),
) {
  let version = 0,
    busy = false,
    view = "",
    dialog: ReturnType<typeof activeDialog> = undefined,
    preview = "",
    wakeOnly = false;
  const identity = () => {
    const s = host.screen();
    return [s?.patientId, s?.section, s?.tab, navigationRevision()].join("|");
  };
  const invalidate = () => {
    stats.until = 0;
    view = "";
    dialog = undefined;
    wakeOnly = false;
    preview = "";
  };
  function cancel() {
    version++;
    busy = false;
    invalidate();
    remote?.cancel();
  }
  function arm(pause = false) {
    stats.until = now() + (pause ? 4500 : CONTINUITY_MS);
    view = identity();
    dialog = activeDialog();
    wakeOnly = pause;
  }
  function valid() {
    return (
      now() < stats.until &&
      identity() === view &&
      activeDialog() === dialog &&
      !document.hidden
    );
  }
  function partial(s: string) {
    if (busy || document.hidden || !s) return;
    const words = norm(s);
    if (!activation.test(words) && !valid()) return;
    const d = destination(words.replace(activation, ""));
    const dest =
      resolvePatientTab(d) ??
      resolveSection(d) ??
      (/^(pieza|diente) .+/.test(d) ? "pieza" : "");
    if (!dest || preview === dest) return;
    preview = dest;
    host.notice("Preparando · " + dest);
  }
  function reject(reason: string) {
    stats.rejected++;
    stats.recent = [reason, ...stats.recent].slice(0, 12);
    host.notice(reason);
  }
  async function heard(text: string, words: Word[], base: number) {
    const started = now();
    const original = norm(text),
      wake = activation.test(original),
      continuing = !wake && valid();
    const command = original.replace(activation, "");
    const confidence = words.length ? Math.min(...words.map((w) => w.conf)) : 0;
    const clear = () => remote?.audio.clear();
    const announced = !!preview;
    const afterWake = continuing && wakeOnly;
    if (document.hidden || (!wake && !continuing)) {
      clear();
      invalidate();
      stats.withoutWake++;
      if (announced) host.notice("Di «Niza» para comenzar");
      return;
    }
    if (busy) {
      clear();
      return reject("La orden anterior sigue en curso");
    }
    invalidate();
    if (wake && !(words[0]?.conf >= 0.8)) {
      clear();
      return reject("Activación poco clara · repite Niza");
    }
    if (wake && !command) {
      clear();
      arm(true);
      host.notice("Te escucho · di la orden");
      return;
    }
    // Una pausa después de «Niza» permite buscar una ficha por nombre completo.
    // Toda otra continuación se valida con el catálogo corto y nunca usa la API.
    const lookup =
      afterWake &&
      /^(?:abre|revisa|busca) (?:la ficha de |(?:el |la |al )?paciente )[a-z]+(?: [a-z]+){1,4}$/.test(
        command,
      ) &&
      !sensitive.test(command);
    const route = voiceRoute(command, continuing && !lookup, !!remote);
    if (route === "reject" || (!wake && route === "api")) {
      clear();
      return reject("Repite «Niza» y una orden clara");
    }
    if (route === "local" && !(confidence >= 0.8)) {
      clear();
      return reject("Confianza baja · repite más despacio");
    }
    const ticket = ++version;
    busy = true;
    stats.aiMs = stats.executionMs = 0;
    stats.route = route === "api" ? "IA" : "PC";
    const recognition = stats.recognitionMs;
    try {
      let ok: boolean | void = false;
      if (route === "local") {
        clear();
        stats.localOrders++;
        ok = await execute(
          "niza " + joinDentalTerms(text.toLowerCase()).replace(activation, ""),
          confidence,
        );
      } else if (remote) ok = await remote.heard(text, words, base);
      if (version !== ticket || document.hidden) return;
      if (continuing && ok) stats.followUps++;
      if (
        ok &&
        !sensitive.test(command) &&
        !/\b(pulsa|clic|arrastra|suelta|confirma)\b/.test(command)
      )
        arm();
    } finally {
      if (ticket === version) {
        busy = false;
        stats.totalMs = recognition + Math.round(now() - started);
      }
    }
  }
  return { cancel, partial, heard };
}

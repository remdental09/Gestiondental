import {
  runLiveUi,
  SELECTOR,
  pointAt,
  activeDialog,
  visible,
  own,
  needsSpokenYes,
} from "./live-ui.ts";
import {
  canFocus,
  pointOnly,
  markNumber,
  shownNumber,
  describeTarget,
  matchTargets,
  namedTargets,
  sameTarget,
  targetList,
  type Target,
} from "./niza-targets.ts";
import { spokenTooth } from "./niza-tooth.ts";
import {
  nativeSequence,
  sameView,
  sequenceViews,
  splitNativeSteps,
} from "./niza-steps.ts";
import {
  relativeToothOrder,
  relativeToothPhrases,
  toothContext,
  type ToothCell,
} from "./niza-tooth-context.ts";
import { formatFdiTooth, isFdiTooth } from "./tooth-numbering.ts";
import { numberRuns } from "./dictation/spoken.ts";
import {
  runLiveComputer,
  screenControls,
  elementLabel,
} from "./live-computer.ts";
import { navigationRevision } from "./live-context-route.ts";
import { refFor } from "./live-refs.ts";
import {
  stopUiActions,
  revealUiElement,
  isStopUiOrder,
} from "./live-scroll-control.ts";
import { resolveSection, resolvePatientTab } from "./speakdent-map.ts";
import { parseLiveNavigation, type LiveNavigation } from "./live-navigation.ts";
import type { LiveScreen } from "./live-screen.ts";

import { SPEAKDENT_SECTIONS, SPEAKDENT_PATIENT_TABS } from "./speakdent-map.ts";

import { isSaveButton } from "./live-save-outcome.ts";
import {
  askVoiceConfirmation,
  takeVoiceConfirmation,
} from "./live-voice-confirm.ts";
// Sólo el servidor de ensayo define esta constante al compilar.
declare const __NIZA_TRIAL__: boolean;
export const trialOnly =
  typeof __NIZA_TRIAL__ !== "undefined" && __NIZA_TRIAL__;
declare const __NIZA_ASSISTED__: boolean;
export const assistedTrial =
  trialOnly && typeof __NIZA_ASSISTED__ !== "undefined" && __NIZA_ASSISTED__;
export const orders = [
  "baja",
  "sube",
  "sigue bajando",
  "detente",
  "amplía",
  "reduce",
  "mueve el cursor hacia la derecha",
  "haz clic",
  "abre la agenda",
  "vuelve atrás",
];
const numbers =
  "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos mil".split(
    " ",
  );
const labels: Record<string, string> = {
  "abre el menu": "menú",
  acepta: "aceptar",
  "pantalla completa": "ver a pantalla completa",
  "imagen anterior": "imagen anterior",
  "siguiente imagen": "imagen siguiente",
};
// Sólo variantes clínicas que aún no figuran en el mapa compartido.
const variants: Record<string, string> = {
  "fichas clinicas": "Pacientes",
  auditoria: "Finanzas y Auditoría",
  imaginologia: "Imagenología recibida",
  "sala de espera": "Agenda",
};
const more = [
  "abre las fichas clínicas",
  "abre la auditoría",
  "abre imaginología",
  "abre la sala de espera",
  "abre los documentos",
  "abre las recetas",
  "abre los certificados",
  "abre finanzas",
  "necesito hablar contigo",
  "confirmo",
  "muestra los números",
  "oculta los números",
  "haz doble clic",
  "sigue moviéndote",
  "mueve el cursor un poco",
  "acerca",
  "aleja",
  "restablece el zoom",
  "amplía la radiografía",
  "maximiza la imagen",
  "cierra la ventana",
  "selecciona la segunda opción",
  "abre esa pestaña",
  "selecciona esa casilla",
  "marca esa opción",
  "desmarca esa opción",
  "mantén pulsado",
  "arrastra",
  "suelta",
  "ve al principio",
  "ve al final",
  "sigue subiendo",
  "baja lentamente",
  "baja más rápido",
  "sube un poco",
  "baja un poco",
  "haz scroll hacia abajo",
  "y luego",
  "abre el menú",
  ...Object.keys(labels),
  ...["derecha", "izquierda", "arriba", "abajo"].flatMap((d) => [
    "mueve el cursor hacia " +
      (["derecha", "izquierda"].includes(d) ? "la " : "") +
      d,
    "desplázate hacia " +
      (["derecha", "izquierda"].includes(d) ? "la " : "") +
      d,
    "mueve la imagen hacia la " + d,
  ]),
  ...["guardar", "continuar", "cancelar"].map((x) => "pulsa " + x),
  "señala el campo",
  "señala el botón",
  "enfoca el campo",
  "señala el número treinta y uno",
  ...numbers.map((n) => "señala el número " + n),
  ...numbers.flatMap((n) => [
    "pulsa el número " + n,
    "selecciona el número " + n,
  ]),
  ...[...SPEAKDENT_SECTIONS, ...SPEAKDENT_PATIENT_TABS].flatMap((t) =>
    [t.label, ...t.aliases].map((n) => "abre " + n.toLowerCase()),
  ),
];
type Person = { name: string; id: number };
declare const __NIZA_PROFESSIONALS__: string[];
// El léxico de Vosk es-0.42 no contiene estos compuestos. Usar secuencias de
// palabras que sí tienen pronunciación, solo en las órdenes del motor local.
const dentalWords = [
  ["periodontograma", "peri o don to grama"],
  ["periodontograma", "pe río don to grama"],
  ["odontograma", "o don to grama"],
  ["implantología", "im planta logia"],
  ["imagenología", "imagen o logia"],
] as const;
export function joinDentalTerms(text: string) {
  for (const [name, pronunciation] of dentalWords)
    text = text.replace(new RegExp("\\b" + pronunciation + "\\b", "gi"), name);
  return text;
}
const entrances = [
  "ingresa al",
  "ingresa a",
  "ingresar a",
  "ir a",
  "entra a",
  "anda al",
  "abre el",
  "abre la",
  "abre la pestaña de",
  "entra al",
  "entra en el",
  "pasa a",
  "llévame a",
  "revisa el",
];
const toothOrders = [
  ...relativeToothPhrases,
  "anda a la pieza",
  "anda al diente",
  "ve a la pieza",
  "abre la pieza",
  "ingresa a la pieza",
  "señala la pieza",
  "señala el diente",
  "pieza número",
  "señala el botón número",
  "señala el campo número",
  ...numbers
    .slice(1, 9)
    .flatMap((q, i) =>
      numbers
        .slice(1, 9)
        .flatMap((p, j) =>
          isFdiTooth((i + 1) * 10 + j + 1)
            ? ["pieza " + q + " punto " + p]
            : [],
        ),
    ),
];
const tabOrders = [
  ...entrances.map((verb) => verb + " o don to grama"),
  ...dentalWords.flatMap(([, pronunciation]) => [
    "abre el " + pronunciation,
    "ingresa al " + pronunciation,
    "señala el botón " + pronunciation,
  ]),
  "abre el o don to grama de",
  "ingresa al historial",
  "ingresa a imágenes",
  "abre la pestaña de pagos",
  "señala el campo fecha",
  "señala el botón hoy",
];
const travel = [
  ...(trialOnly
    ? __NIZA_PROFESSIONALS__.map(
        (name) => "abre la agenda de " + name.toLowerCase(),
      )
    : []),
  "anda inicio",
  "anda a inicio",
  "anda al inicio",
  "anda presupuesto",
  "anda a presupuesto",
  "anda a la agenda",
  "abre la agenda de hoy",
  "abre la agenda de mañana",
  "abre la agenda del doctor",
  "abre la agenda de la doctora",
  "revisa la ficha de",
  "revisa el paciente",
  "revisa la paciente",
  "revisa al paciente",
  "busca paciente",
  "ve a la agenda",
  "anda a las fichas",
  "ir a inicio",
  "abre la ficha del paciente",
];
export const grammar = (people: Person[] = [], names: string[] = []) =>
  JSON.stringify([
    ...new Set(
      [...orders, ...more, ...tabOrders, ...toothOrders].map(
        (s) => "niza " + s,
      ),
    ),
    ...new Set(
      names.map(
        (name) =>
          "niza señala " +
          name
            .toLowerCase()
            .replace(/[^a-záéíóúüñ ]/g, " ")
            .trim(),
      ),
    ),
    ...travel.flatMap((order) => ["niza " + order, order]),
    ...relativeToothPhrases,
    ...people.slice(0, 500).map(
      (person) =>
        "revisa la ficha de " +
        person.name
          .toLowerCase()
          .replace(/[^a-záéíóúüñ ]/g, " ")
          .trim(),
    ),
    "detente",
    "[unk]",
  ]);
export type Host = {
  assisted?: boolean;
  vocabulary?: (names: string[]) => void;
  patients?: () => Person[];
  screen: () => LiveScreen | undefined;
  blocked: () => boolean;
  navigate: (n: LiveNavigation) => boolean;
  notice: (s: string) => void;
  live: () => void;
};
const clean = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Se construye solo con etiquetas de la vista, sin leer lo escrito en los campos.
export function pointVocabulary(
  items: Target[] = targetList().map(describeTarget),
) {
  return namedTargets(items)
    .filter((t) => t.phrase)
    .map((t) => (t.item.field ? "el campo " : "el botón ") + t.phrase);
}
// Buscar solo la pieza visible, sin disparar los botones de las caras dentales.
function toothControl(tooth: number, perio: boolean, selected: boolean) {
  const selector = perio
    ? `[data-perio-tooth="${tooth}"]`
    : `:is([data-tooth-cell="${tooth}"],[data-tooth-mobile="${tooth}"]) > button[aria-pressed]`;
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
    (el) =>
      visible(el) && (!selected || el.getAttribute("aria-pressed") === "true"),
  );
}
const toothHint =
  "Di «pieza dos punto uno» para FDI o «pieza nueve» para numeración chilena";
function visibleTeeth(perio: boolean): ToothCell[] {
  const selector = perio
    ? "button[data-perio-tooth][aria-pressed]"
    : ":is([data-tooth-cell],[data-tooth-mobile]) > button[aria-pressed]";
  return Array.from(document.querySelectorAll<HTMLElement>(selector))
    .filter(
      (el) => visible(el) && !el.closest("[aria-disabled=true],:disabled"),
    )
    .map((el) => {
      const cell = el.parentElement?.dataset;
      const tooth = Number(
        perio ? el.dataset.perioTooth : (cell?.toothCell ?? cell?.toothMobile),
      );
      const rect = el.getBoundingClientRect();
      return {
        tooth,
        el,
        selected: el.getAttribute("aria-pressed") === "true",
        x: rect.left + rect.width / 2,
      };
    });
}
export function nativeEngine(host: Host) {
  const teeth = toothContext();
  let epoch = 0,
    busy = false,
    closed = false,
    last = "",
    at = -Infinity,
    timer = 0;
  let x = innerWidth / 2,
    y = innerHeight / 2;
  const cursor = document.createElement("div");
  cursor.style.cssText =
    "position:fixed;pointer-events:none;z-index:2147483647;border:3px solid white;box-shadow:0 0 0 2px #6332bf;background:#8441ed88;border-radius:50%;width:18px;height:18px;transform:translate(-50%,-50%)";
  function show() {
    const zoom = Number(document.documentElement.style.zoom) || 1;
    cursor.style.left = x / zoom + "px";
    cursor.style.top = y / zoom + "px";
    document.body.appendChild(cursor);
  }
  let pending:
    | {
        el: HTMLElement;
        label: string;
        args: Record<string, unknown>;
        screen: string;
      }
    | undefined;
  let held: HTMLElement | null = null,
    dx = 1,
    dy = 0;
  const screenKey = () => {
    const s = host.screen();
    return [s?.section, s?.tab, s?.patientId, navigationRevision()].join("|");
  };
  const labelOf = (el: HTMLElement) => clean(elementLabel(el));
  function eligible(el: HTMLElement) {
    if (
      !visible(el) ||
      own(el) ||
      el.closest("[aria-disabled=true],:disabled") ||
      !el.checkVisibility({ opacityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return el.contains(
      document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
    );
  }
  const controls = () => screenControls().filter(eligible);
  const numbered = new Map<number, Target>();
  let nextNumber = 1,
    numberedView = "",
    poll = 0,
    layout = "";
  const overlay = document.createElement("div");
  overlay.setAttribute("aria-hidden", "true");
  overlay.dataset.nizaNumbers = "";
  function hide() {
    clearInterval(poll);
    overlay.remove();
    for (const item of numbered.values()) markNumber(item.el);
    numbered.clear();
    nextNumber = 1;
    numberedView = "";
    layout = "";
    host.vocabulary?.([]);
  }
  function draw() {
    const view = screenKey();
    const zoom = Number(document.documentElement.style.zoom) || 1;
    // El desplazamiento mueve las etiquetas, nunca reasigna un número a otro control.
    const points: number[][] = [];
    const current = targetList();
    const used = new Set<HTMLElement>();
    for (const [n, item] of numbered) {
      if (view === numberedView && sameTarget(item, current)) used.add(item.el);
      else {
        markNumber(item.el);
        numbered.delete(n);
      }
    }
    numberedView = view;
    for (const [index, el] of current.entries()) {
      if (used.has(el)) continue;
      const item = describeTarget(el, index);
      markNumber(el, nextNumber);
      numbered.set(nextNumber++, item);
    }
    for (const [n, item] of numbered) {
      const { el } = item;
      const r = el.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        r.top >= innerHeight ||
        r.bottom <= 0 ||
        r.left >= innerWidth ||
        r.right <= 0
      )
        continue;

      const x = (Math.max(r.left, 0) + Math.min(innerWidth, r.right)) / 2;
      const y = (Math.max(r.top, 0) + Math.min(innerHeight, r.bottom)) / 2;
      if (!el.contains(document.elementFromPoint(x, y))) continue;
      let left = Math.max(0, Math.round(r.left / zoom) - 6);
      let top = Math.max(0, Math.round(r.top / zoom) - 7);
      const width = String(n).length * 8 + 8;
      // Una celda dental puede contener otro botón con el mismo origen.
      while (
        points.some(
          ([, a, b, w]) =>
            Math.abs(top - b) < 18 && left < a + w && a < left + width,
        )
      ) {
        left += width;
        if (left + width > innerWidth / zoom) {
          left = 0;
          top += 19;
        }
      }
      points.push([n, left, top, width]);
    }
    const next = JSON.stringify(points);
    if (next === layout) return;
    layout = next;
    overlay.replaceChildren(
      ...points.map(([n, left, top]) => {
        const restricted = numbered.get(n)?.reserved;
        const tag = document.createElement(restricted ? "span" : "b");
        tag.textContent = String(n);
        tag.style.cssText =
          "position:fixed;pointer-events:none;z-index:2147483646;background:" +
          (restricted ? "#52616d" : "#49346e") +
          ";color:white;font:bold 13px sans-serif;padding:2px 4px;border-radius:5px;left:" +
          left +
          "px;top:" +
          top +
          "px";
        return tag;
      }),
    );
  }
  function showNumbers() {
    clearInterval(poll);
    for (const t of numbered.values()) markNumber(t.el);
    numbered.clear();
    nextNumber = 1;
    layout = "";
    document.body.appendChild(overlay);
    draw();
    host.vocabulary?.(pointVocabulary(Array.from(numbered.values())));
    poll = window.setInterval(draw, 350);
  }
  function release(cancel: boolean) {
    held?.dispatchEvent(
      new PointerEvent(cancel ? "pointercancel" : "pointerup", {
        bubbles: true,
        clientX: x,
        clientY: y,
        pointerId: 1,
      }),
    );
    held = null;
  }
  let wakeUntil = 0,
    problem = "";
  function stop() {
    wakeUntil = 0;
    teeth.clear();
    pending = undefined;
    release(true);
    hide();
    epoch++;
    clearTimeout(timer);
    stopUiActions();
    host.notice("Detenido");
  }
  const history: LiveNavigation[] = [];
  async function action(
    cmd: string,
    id: number,
    finalStep = true,
  ): Promise<boolean> {
    const relative = relativeToothOrder(cmd);
    if (relative) {
      const screen = host.screen();
      const tab = resolvePatientTab(screen?.tab);
      if (
        !screen?.patientId ||
        (tab !== "odontograma" && tab !== "periodontograma") ||
        host.blocked() ||
        activeDialog() ||
        document.hidden
      ) {
        teeth.clear();
        problem = "Revisa la ficha y selecciona una pieza por número";
        return false;
      }
      const cell = teeth.target(
        relative,
        screenKey(),
        visibleTeeth(tab === "periodontograma"),
      );
      if (!cell) {
        problem = "No hay una pieza inequívoca · " + toothHint;
        return false;
      }
      if (relative.point) {
        pointAt(cell.el);
        return true;
      }
      // Reutilizar la navegación comprobada sin pulsar una cara ni editar.
      cmd = "abre la pieza " + formatFdiTooth(cell.tooth);
    } else if (
      /^(?:senala|enfoca|pulsa|haz|selecciona|arrastra|confirmo)\b/.test(cmd)
    ) {
      // Una referencia posterior como «esa» ya podría aludir al nuevo control.
      teeth.clear();
    }
    if (cmd === "muestra los numeros") {
      showNumbers();
      return true;
    }
    if (cmd === "oculta los numeros") {
      hide();
      return true;
    }
    if (
      ["amplia", "reduce", "acerca", "aleja", "restablece el zoom"].includes(
        cmd,
      )
    ) {
      const ok = await runLiveUi("zoom_screen", {
        action: cmd.startsWith("restablece")
          ? "reset"
          : ["amplia", "acerca"].includes(cmd)
            ? "in"
            : "out",
      });
      if (cursor.isConnected) show();
      return !!ok.done;
    }
    if (["amplia la radiografia", "maximiza la imagen"].includes(cmd))
      return !!(
        await runLiveUi(
          "adjust_image",
          cmd.startsWith("max")
            ? { action: "set", percent: 400 }
            : { action: "in" },
        )
      ).done;
    if (/^mueve la imagen hacia la (derecha|izquierda)$/.test(cmd)) {
      const frame = document.querySelector<HTMLElement>(
        '[data-testid="image-frame"]',
      );
      if (!frame) return false;
      const before = frame.scrollLeft;
      frame.scrollLeft += cmd.endsWith("derecha") ? -100 : 100;
      return before !== frame.scrollLeft;
    }
    const move = cmd.match(
      /^mueve el cursor (?:hacia )?(?:la )?(arriba|abajo|derecha|izquierda|un poco)$/,
    );
    if (move || cmd === "sigue moviendote") {
      const dir = move?.[1];
      if (dir && dir !== "un poco") {
        dx = dir === "derecha" ? 1 : dir === "izquierda" ? -1 : 0;
        dy = dir === "arriba" ? -1 : dir === "abajo" ? 1 : 0;
      }
      const distance = !move ? 8 : dir === "un poco" ? 15 : 80;
      function tick() {
        if (epoch !== id) return;
        const a = x,
          b = y;
        x = Math.max(0, Math.min(innerWidth - 1, x + dx * distance));
        y = Math.max(0, Math.min(innerHeight - 1, y + dy * distance));
        show();
        held?.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            clientX: x,
            clientY: y,
            pointerId: 1,
            buttons: 1,
          }),
        );
        if (!move && (x !== a || y !== b)) timer = window.setTimeout(tick, 35);
      }
      tick();
      return true;
    }
    const hit = cursor.isConnected ? document.elementFromPoint(x, y) : null;
    if (cmd === "suelta") {
      release(false);
      return true;
    }
    if (cmd === "manten pulsado" || cmd === "arrastra") {
      held =
        hit?.closest<HTMLElement>(
          'canvas,[data-testid="image-frame"],[data-native-drag]',
        ) ?? null;
      if (!held || own(held)) return false;
      held.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          clientX: x,
          clientY: y,
          buttons: 1,
        }),
      );
      return true;
    }
    if (cmd === "cierra la ventana")
      return !!(await runLiveUi("close_window", {})).done;
    const typedNumber = cmd.match(
      /^(?:senala|enfoca) (?:el )?(campo|boton) numero (.+)$/,
    );
    const numberedType = typedNumber?.[1];
    if (typedNumber) {
      // «Número de teléfono» y «Número de ficha» son rótulos completos.
      const runs = numberRuns(typedNumber[2]);
      if (runs.length === 1 && runs[0].text === typedNumber[2])
        cmd = cmd.replace(numberedType + " numero ", "numero ");
    }
    const number = cmd.match(
      /^(?:pulsa|selecciona|senala|enfoca) (?:el )?numero (.+)$/,
    )?.[1];
    let target: HTMLElement | undefined;
    if (number) {
      const runs = numberRuns(number);
      if (
        runs.length !== 1 ||
        runs[0].text !== number ||
        !Number.isInteger(runs[0].value)
      )
        return false;
      const item = numbered.get(runs[0].value);
      if (
        !item ||
        numberedView !== screenKey() ||
        !sameTarget(item, targetList()) ||
        (numberedType && item.field !== (numberedType === "campo")) ||
        (item.reserved && !cmd.startsWith("senala "))
      ) {
        problem = numbered.size
          ? "Revisa los números de la vista actual"
          : "Primero di «Niza, muestra los números»";
        return false;
      }
      target = item.el;
    }
    const point = cmd.match(
      /^(senala|enfoca) (?:(?:el |la )?(campo|boton) )?(.+)$/,
    );
    if (point) {
      const matches = target
        ? [target]
        : matchTargets(
            targetList().map(describeTarget),
            point[3],
            point[2],
          ).map((t) => t.el);
      const pointTooth = cmd.match(
        /^senala (?:(?:el )?boton )?(?:(?:la )?pieza|(?:el )?diente) (.+)$/,
      );
      if (!matches.length && pointTooth && !activeDialog()) {
        const tooth = spokenTooth(pointTooth[1]);
        if (tooth !== null) {
          const perio =
            resolvePatientTab(host.screen()?.tab) === "periodontograma";
          let el = toothControl(tooth, perio, false);
          if (!perio && !el && !host.blocked()) {
            const arch = document.querySelector<HTMLElement>(
              '[data-testid="odontogram-mobile"]',
            );
            if (
              arch &&
              visible(arch) &&
              document.querySelector(`[data-tooth-cell="${tooth}"]`)
            ) {
              const view = screenKey();
              arch.dispatchEvent(
                new CustomEvent("niza:mostrar-cuadrante", { detail: tooth }),
              );
              for (let i = 0; i < 15 && !el; i++) {
                await wait(30);
                if (id !== epoch || screenKey() !== view || activeDialog())
                  return false;
                el = toothControl(tooth, false, false);
              }
            }
          }
          if (!el) {
            problem = "Esa pieza no está visible en esta vista";
            return false;
          }
          pointAt(el);
          return true;
        }
      }
      if (matches.length > 1) {
        showNumbers();
        problem =
          "Hay " +
          matches.length +
          " coincidencias · " +
          matches
            .slice(0, 6)
            .map((el) => shownNumber(el))
            .join(", ") +
          ". Di «Niza, señala el número…»";
        return false;
      }
      const el = matches[0];
      if (!el) {
        problem = pointTooth
          ? toothHint
          : "No encontré ese nombre en esta vista · consulta la guía";
        return false;
      }
      if (point[1] === "enfoca") {
        if (!canFocus(el)) return false;
        el.focus({ preventScroll: true });
        if (document.activeElement !== el) return false;
      }
      pointAt(el);
      return true;
    }
    const namedButton = host.assisted
      ? cmd.match(/^pulsa el boton (.+)$/)?.[1]
      : undefined;
    const wanted =
      namedButton ??
      (Object.hasOwn(labels, cmd)
        ? clean(labels[cmd])
        : cmd.match(/^pulsa (guardar|cancelar|continuar)$/)?.[1]);
    const confirm = cmd === "confirmo";
    if (
      number ||
      wanted ||
      confirm ||
      /^(haz (doble )?clic|abre esa pestana|selecciona esa casilla|(?:des)?marca esa opcion|selecciona la segunda opcion)$/.test(
        cmd,
      )
    ) {
      const matches = wanted
        ? controls().filter((e) => labelOf(e) === wanted)
        : [];
      const el = confirm
        ? pending?.el
        : number
          ? target
          : wanted
            ? matches.length === 1
              ? matches[0]
              : null
            : cmd.includes("segunda")
              ? controls().filter((e) =>
                  e.matches("[role=option],[role=radio],input[type=radio]"),
                )[1]
              : hit?.closest<HTMLElement>(SELECTOR);
      if (
        !el ||
        pointOnly(el) ||
        !screenControls().includes(el) ||
        !eligible(el) ||
        el.closest("[role=alertdialog]")
      )
        return false;
      if (cmd.includes("pestana") && !el.matches("[role=tab]")) return false;
      if (/casilla|esa opcion/.test(cmd)) {
        if (!el.matches("input[type=checkbox],[role=checkbox]")) return false;
        if (
          el.matches(":checked,[aria-checked=true]") ===
          !cmd.startsWith("desmarca")
        )
          return true;
      }
      const label = labelOf(el);
      if (/\b(niza|ia|gpt|transcribir|dictar|microfono)\b/.test(label))
        return false;
      if (!label && !el.matches("input[type=checkbox],[role=checkbox]"))
        return false;
      const args = { ref: refFor(el), double: cmd === "haz doble clic" };
      if (confirm) {
        const prior = pending;
        pending = undefined;
        if (
          !prior ||
          prior.screen !== screenKey() ||
          prior.label !== label ||
          !takeVoiceConfirmation("click", prior.args)
        )
          return false;
        return !!(await runLiveComputer("click", prior.args, true)).done;
      }
      if (
        host.assisted ||
        needsSpokenYes(el, label) ||
        isSaveButton(label) ||
        el.matches(
          "button[type=submit],input[type=submit],button:not([type])[form]",
        ) ||
        el.closest("form") ||
        /aceptar|confirmar|enviar|registrar|quitar|archivar/.test(label)
      ) {
        if (args.double) return false;
        const ask = askVoiceConfirmation("click", args, "¿Confirmas?");
        pending = {
          el,
          label,
          args: { ...args, confirmationId: ask.confirmationId },
          screen: screenKey(),
        };
        return false;
      }
      return !!(await runLiveComputer("click", args)).done;
    }
    const scroll = cmd.match(
      /^(baja|sube|sigue bajando|sigue subiendo|ve al principio|ve al final|(?:desplazate|haz scroll) hacia (?:la )?(?:arriba|abajo|izquierda|derecha))(?: un poco| lentamente| mas rapido)?$/,
    );
    if (scroll) {
      const repeat = /sigue|lentamente|rapido/.test(cmd);
      const direction = /sub|arriba/.test(cmd)
        ? "up"
        : cmd.endsWith("principio")
          ? "top"
          : cmd.endsWith("final")
            ? "bottom"
            : cmd.endsWith("izquierda")
              ? "left"
              : cmd.endsWith("derecha")
                ? "right"
                : "down";
      const step = async (): Promise<boolean> => {
        if (id !== epoch) return false;
        const res = await runLiveUi("scroll_screen", {
          direction,
          instant: !repeat,
          amount:
            (repeat && !cmd.endsWith("rapido")) || cmd.endsWith("poco")
              ? "little"
              : "page",
        });
        if (id === epoch && repeat && res.done)
          timer = window.setTimeout(
            () => void step().catch(stop),
            cmd.endsWith("lentamente") ? 450 : 100,
          );
        return !!res.done;
      };
      return step();
    }
    const screen = host.screen();
    if (!screen || host.blocked() || activeDialog()) {
      problem = "Hay una ventana o edición pendiente";
      return false;
    }
    const back = cmd === "vuelve atras";
    const request = cmd.match(/^abre (?:(?:las?|los|el) )?(.+)$/)?.[1];
    const toothRequest = request?.match(/^(?:pieza|diente)(?: (.+))?$/);
    const tooth = toothRequest ? spokenTooth(toothRequest[1] ?? "") : null;
    const patientId = screen.patientId;
    if (toothRequest && (tooth === null || !patientId)) {
      problem = !patientId
        ? "Abre una ficha antes de ir a una pieza"
        : toothHint;
      return false;
    }
    const forceTab = request?.startsWith("pestana ");
    const requested = request?.replace(
      /^pestana (?:(?:de |del )?(?:la |el )?)?/,
      "",
    );
    const namedTab =
      !resolvePatientTab(requested) &&
      requested?.match(/^(.+?) (?:de|del) (?:(?:la |el )?paciente )?(.+)$/);
    const patientTab = namedTab && resolvePatientTab(namedTab[1]);
    if (cmd === "abre") {
      problem = "Di qué ficha o sección quieres revisar";
      return false;
    }
    const person =
      patientTab && namedTab
        ? namedTab[2]
        : requested?.match(
            /^(?:ficha (?:de |del )?(?:(?:la |el )?paciente )?|paciente )(.+)$/,
          )?.[1];
    const agenda = requested?.match(/^agenda (?:de |del |para )(.+)$/)?.[1];
    const date =
      agenda &&
      /^(?:hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)$/.test(
        agenda,
      )
        ? parseLiveNavigation("open_agenda_date", {
            day: agenda.replace("manana", "mañana"),
          })
        : null;
    const professional =
      agenda && !date
        ? agenda.replace(/^(?:(?:la |el )?(?:doctor|doctora) )/, "")
        : "";
    const matches = person
      ? (host.patients?.() ?? []).filter((p) => clean(p.name) === person)
      : [];
    if (person && (matches.length !== 1 || !person.includes(" "))) {
      problem =
        matches.length > 1
          ? "Hay fichas con el mismo nombre. Usa el buscador."
          : "Di nombre y apellido de una ficha disponible";
      return false;
    }
    const name =
      requested && Object.hasOwn(variants, requested)
        ? variants[requested]
        : requested;
    const tab = patientTab || resolvePatientTab(name);
    const section = forceTab ? null : agenda ? "Agenda" : resolveSection(name);
    if (forceTab && !tab) {
      problem = "No reconozco esa pestaña de la ficha";
      return false;
    }
    if (tab && !section && !person && !screen.patientId) {
      problem =
        "Di el nombre y apellido del paciente después de «" + name + " de»";
      return false;
    }
    const dest: LiveNavigation | undefined =
      tooth !== null && patientId
        ? {
            kind: "patient",
            patientId,
            tab:
              resolvePatientTab(screen.tab) === "periodontograma"
                ? "periodontograma"
                : "odontograma",
            tooth,
          }
        : back
          ? history.at(-1)
          : person
            ? {
                kind: "patient",
                patientId: matches[0].id,
                tab: patientTab || "evoluciones",
              }
            : (date ??
              (section
                ? { kind: "section", section }
                : tab && screen.patientId
                  ? { kind: "patient", patientId: screen.patientId, tab }
                  : undefined));
    if (!dest) {
      problem = back
        ? "No hay una pantalla anterior en esta escucha"
        : "Destino no reconocido o falta abrir una ficha";
      return false;
    }
    const prior =
      tooth !== null && dest.kind === "patient"
        ? teeth.current(
            screenKey(),
            visibleTeeth(dest.tab === "periodontograma"),
          )
        : undefined;
    teeth.clear();
    if (!host.navigate(dest)) {
      problem = "No se pudo abrir ese destino";
      return false;
    }
    for (let i = 0; i < (tooth === null ? 30 : 80) && epoch === id; i++) {
      await wait(30);
      const now = host.screen();
      if (
        dest.kind === "agenda"
          ? now?.section === "Agenda"
          : dest.kind === "section"
            ? now?.section === dest.section
            : dest.kind === "patient" &&
              now?.patientId === dest.patientId &&
              resolvePatientTab(now?.tab) === dest.tab
      ) {
        if (epoch !== id) return false;
        if (tooth !== null && dest.kind === "patient") {
          const el = toothControl(tooth, dest.tab === "periodontograma", true);
          if (!el) continue;
          if (host.blocked() || activeDialog() || document.hidden) return false;
          teeth.remember(screenKey(), tooth, el, prior);
          pointAt(el);
        }
        // La orden entera ya fue reconocida. No reconstruir Vosk entre pasos
        // ni al desplazarse por piezas de la misma vista. El observador se
        // ocupa de los controles que aparezcan después del montaje.
        if (
          finalStep &&
          !(
            tooth !== null &&
            dest.kind === "patient" &&
            dest.tab === resolvePatientTab(screen.tab)
          )
        )
          host.vocabulary?.(pointVocabulary());
        if (back) history.pop();
        else if (
          tooth === null ||
          dest.kind !== "patient" ||
          dest.tab !== resolvePatientTab(screen.tab)
        )
          history.push(
            screen.patientId && screen.tab
              ? {
                  kind: "patient",
                  patientId: screen.patientId,
                  tab: resolvePatientTab(screen.tab) ?? screen.tab,
                }
              : { kind: "section", section: screen.section },
          );
        if (professional) {
          for (let i = 0; i < 50 && id === epoch; i++) {
            const filter = document.querySelector(
              'select[aria-label="Filtrar por profesional"]',
            );
            if (
              filter instanceof HTMLSelectElement &&
              filter.checkVisibility() &&
              !filter.disabled
            ) {
              const choices = Array.from(filter.options).filter(
                (o) =>
                  o.value &&
                  clean(o.text).replace(/^(?:dra?|doctor|doctora)\.? /, "") ===
                    professional,
              );
              if (choices.length !== 1) break;
              const result = await runLiveUi("select_option", {
                label: "Filtrar por profesional",
                option: choices[0].text,
              });
              return !!result.done && filter.value === choices[0].value;
            }
            await wait(40);
          }
          problem =
            "Agenda general abierta. No pude seleccionar ese profesional.";
          return false;
        }
        if (requested === "sala de espera") {
          for (let i = 0; i < 35 && id === epoch; i++) {
            const room = document.querySelector('[data-testid="waiting-room"]');
            if (room) return (await revealUiElement(room)).done;
            await wait(50);
          }
          return false;
        }
        return true;
      }
    }
    if (tooth !== null)
      problem =
        "No pude confirmar la selección de la pieza FDI " +
        formatFdiTooth(tooth);
    return false;
  }
  const stats = {
    executed: 0,
    rejected: 0,
    executionMs: 0,
    withoutWake: 0,
    recent: [] as string[],
    heard: "",
    confidence: 0,
  };
  async function hear(text: string, confidence: number, partial = false) {
    if (closed) return false;
    text = joinDentalTerms(text);
    let s = clean(text)
      .replace(/^ni[sz]a\b,?\s*/, "niza ")
      .trim();
    if (trialOnly && !partial) {
      stats.heard = text.slice(0, 95);
      stats.confidence = Math.round(confidence * 100);
    }
    if (isStopUiOrder(s) || /\bdetente\b/.test(s)) {
      stop();
      return true;
    }
    if (partial) return false;
    const start = performance.now();
    const armed = start < wakeUntil;
    const addressed = armed || /^niza(?: |$)/.test(s);
    // En el ensayo mostrar solo órdenes dirigidas al motor. Para fragmentos
    // de fondo o búsquedas de pacientes conservar únicamente el motivo.
    const trace = (outcome: string) => {
      if (!trialOnly) return;
      const safe =
        addressed &&
        (/^(?:niza )?(?:senala|enfoca|muestra los numeros|oculta los numeros)(?: |$)/.test(
          s,
        ) ||
          /\b(?:pieza|diente|odontograma|periodontograma)\b/.test(s)) &&
        !/\b(?:paciente|ficha|de|del)\b/.test(s);
      if (!safe && outcome === "Correcto") return;
      const label = safe
        ? text.slice(0, 75)
        : addressed
          ? "Orden local"
          : "Sin activación";
      stats.recent = [
        label +
          (host.assisted
            ? " · "
            : " · " + Math.round(confidence * 100) + "% · ") +
          outcome,
        ...stats.recent,
      ].slice(0, 12);
    };
    const reject = (reason: string) => {
      stats.rejected++;
      if (trialOnly) {
        if (!addressed) stats.withoutWake++;
        trace(reason);
        host.notice(reason);
      }
      return false;
    };
    wakeUntil = 0;
    if (busy) return reject("La orden anterior sigue en curso");
    if (s.includes("[unk]")) return reject("No distinguí todas las palabras");
    if (!(confidence >= 0.8))
      return reject("Confianza baja · repite más despacio");
    if (s === "niza") {
      wakeUntil = start + 4500;
      host.notice("Te escucho · di la orden");
      return false;
    }
    // La pieza requiere una activación, incluso en el ensayo. Nunca usar un número
    // dental como referencia de un botón ni adivinar la ficha.
    const toothOrder = s.match(
      /^(?:niza )?(?:(?:anda|anada|ve|ir|entra|entrar|ingresa|ingresar|pasa|llevame|abre|revisa|busca)(?: (?:a|al|en))? )?(?:la |el )?((?:pieza|diente)(?: .+)?)$/,
    );
    if (addressed && toothOrder) s = "niza abre " + toothOrder[1];
    // Limitar las formas abreviadas a destinos del mapa de la ficha.
    const bare = s.replace(/^niza /, "");
    const tabName = bare.replace(
      /^(?:(?:anda|ve|ir|entra|entrar|ingresa|ingresar|pasa|llevame|abre|revisa) )?(?:(?:a|al|en) )?(?:las? |el |los )?(?:pestana (?:de )?)?/,
      "",
    );
    if ((armed || s.startsWith("niza ")) && resolvePatientTab(tabName))
      s =
        "niza abre " + (bare.includes("pestana ") ? "pestana " : "") + tabName;
    // Una sola continuación tras «Niza». Nunca habilita pulsar, confirmar ni hacer cambios.
    if (
      armed &&
      (/^senala .+/.test(s) || /^(muestra|oculta) los numeros$/.test(s))
    )
      s = "niza " + s;
    if (!s.startsWith("niza ")) {
      if (
        (trialOnly || armed) &&
        !s.includes(" y ") &&
        /^(?:abre|anda|ve|ir|revisa|busca) (?:a |al )?(?:las? |el |los )?(?:inicio|presupuestos?|agenda|paciente|ficha)(?: |$)/.test(
          s,
        )
      )
        s = "niza " + s;
      else return reject("No oí «Niza» al comienzo");
    }
    s = s
      .replace(
        /^niza (?:anda|ve|ir|revisa|busca|abre|ingresa|ingresar|entra|entrar|pasa|llevame)(?: (?:a|al|en))?(?= |$)/,
        "niza abre",
      )
      .replace(/^niza abre (?:el )?presupuesto$/, "niza abre presupuestos");
    if (last === s && start - at < 1100) return reject("Orden repetida");
    problem = "";
    last = s;
    at = start;
    const id = ++epoch;
    clearTimeout(timer);
    busy = true;
    host.notice("Ejecutando");
    try {
      if (s === "niza necesito hablar contigo" && confidence >= 0.93) {
        if (trialOnly || host.assisted) {
          return reject("GPT Live bloqueado en esta prueba");
        }
        host.live();
        return true;
      }
      const phrase = s.slice(5);
      const parts = splitNativeSteps(phrase);
      if (s !== "niza confirmo") pending = undefined;
      let ok = false;
      if (parts.length === 1) {
        ok = await action(parts[0], id);
      } else {
        const steps = nativeSequence(parts);
        const initial = host.screen();
        const expected =
          steps &&
          initial &&
          sequenceViews(steps, initial, host.patients?.() ?? []);
        if (!initial || !expected) {
          problem = steps
            ? "Verifica la ficha y el nombre del paciente antes de continuar"
            : "Usa hasta cuatro pasos de navegación o señalamiento";
        } else {
          const revision = navigationRevision();
          const unchanged = (view: LiveScreen) =>
            id === epoch &&
            !document.hidden &&
            !activeDialog() &&
            navigationRevision() === revision &&
            sameView(view, host.screen());
          for (const [i, part] of parts.entries()) {
            if (!unchanged(i ? expected[i - 1] : initial) || host.blocked()) {
              ok = false;
              problem = "La vista cambió o hay una edición pendiente";
            } else {
              ok =
                (await action(part, id, i === parts.length - 1)) &&
                !pending &&
                unchanged(expected[i]);
            }
            if (id !== epoch) return false;
            if (!ok) {
              problem =
                "Pasos verificados " +
                i +
                "/" +
                parts.length +
                " · " +
                (problem || "No pude confirmar la vista esperada");
              break;
            }
          }
        }
      }
      if (id !== epoch) return false;
      if (!pending) trace(ok ? "Correcto" : problem || "Sin acción");
      if (ok) stats.executed++;
      else if (!pending) stats.rejected++;
      host.notice(
        pending
          ? "Di «Niza confirmo» para " + pending.label.slice(0, 32)
          : ok
            ? host.assisted
              ? "Escucha silenciosa"
              : "Escucha local"
            : problem || "Sin acción · revisa la vista",
      );
      return ok;
    } catch {
      stats.rejected++;
      trace("Error local");
      host.notice("Error local");
      return false;
    } finally {
      stats.executionMs = Math.round(performance.now() - start);
      busy = false;
    }
  }
  return {
    hear,
    stats,
    stop,
    dispose() {
      closed = true;
      stop();
      cursor.remove();
    },
  };
}

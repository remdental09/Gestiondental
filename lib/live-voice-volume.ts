// Volumen de la voz de Niza por voz o con botones (13-dic-2026, reporte de Alejandro en Android).
// Con el micrófono abierto, Chrome en Android pasa el teléfono a «modo llamada»: los botones físicos muestran el
// volumen de llamada y no siempre cambian la voz de Niza. Una página web no puede elegir qué volumen mueven esos
// botones, así que Niza trae su propio volumen: «más fuerte», «más bajo», «volumen normal», o los botones − +.
// Al 100 % la voz suena como siempre (<audio> directo). Con otro valor pasa por Web Audio con una ganancia
// (hasta 300 % de la señal original, sujeto a límites del dispositivo) y el <audio> queda en silencio para no sonar doble.
// Solo se procesa la pista remota de Niza: nunca el volumen del sistema ni la entrada del micrófono.
// Se reinicia al recargar o abrir la app.
import { stepZoom } from "./live-zoom.ts";

export const VOICE_VOLUME_STEPS = [50, 75, 100, 150, 200, 250, 300] as const;
export const VOICE_VOLUME_NORMAL = 100;
/** Evento con el porcentaje vigente, para que los botones sigan los cambios hechos por voz. */
export const VOICE_VOLUME_EVENT = "gd-niza-volumen";

export const LIVE_VOICE_VOLUME_INSTRUCTION = "Volumen de tu voz: si el profesional dice «más fuerte», «sube el volumen», «no te escucho», «más bajo» o «volumen normal», usa voice_volume con action up, down, reset o set con percent (50 a 300). Es tu propio volumen, aparte de los botones del teléfono (que en Android con el micrófono abierto mueven el volumen de llamada). Responde corto con el volumen que quedó; si devuelve atEdge, ya está en el límite.";

export const VOICE_VOLUME_TOOL = {
  type: "function" as const, name: "voice_volume", strict: false,
  description: "Sube o baja el volumen de la voz de Niza (no el del teléfono). action: up = un paso más fuerte (50, 75, 100, 150, 200, 250, 300 %), down = un paso más bajo, reset = volumen normal (100 %), set = porcentaje exacto en percent. Se reinicia al abrir la app.",
  parameters: { type: "object", properties: { action: { type: "string", enum: ["up", "down", "reset", "set"] }, percent: { type: "integer", minimum: 50, maximum: 300 } }, required: ["action"], additionalProperties: false },
};

/**
 * Barra vertical: el 100 % queda en la mitad (volumen normal), el 50 % abajo y el 300 % arriba.
 * Posición de 0 (abajo) a 1 (arriba).
 */
export function volumeToPosition(value: number): number {
  const v = Math.min(300, Math.max(50, Number.isFinite(value) ? value : VOICE_VOLUME_NORMAL));
  return v <= VOICE_VOLUME_NORMAL ? (v - 50) / 100 : 0.5 + (v - VOICE_VOLUME_NORMAL) / 400;
}
/** Inversa de volumeToPosition; se junta con el 100 % cerca de la mitad para encontrar fácil el volumen normal. */
export function positionToVolume(position: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(position) ? position : 0.5));
  if (Math.abs(p - 0.5) < 0.03) return VOICE_VOLUME_NORMAL;
  return Math.round(p <= 0.5 ? 50 + p * 100 : VOICE_VOLUME_NORMAL + (p - 0.5) * 400);
}

type GainLike = { gain: { value: number }; connect: (node: unknown) => unknown; disconnect: () => void };
type SourceLike = { connect: (node: unknown) => unknown; disconnect: () => void };
export type VoiceAudioContext = {
  state: string;
  destination: unknown;
  resume: () => Promise<void>;
  addEventListener?: (type: "statechange", listener: () => void) => void;
  removeEventListener?: (type: "statechange", listener: () => void) => void;
  close: () => Promise<void>;
  createGain: () => GainLike;
  createMediaStreamSource: (stream: MediaStream) => SourceLike;
};
type AudioLike = { muted: boolean; srcObject: unknown };

type Graph = { ctx: VoiceAudioContext; source: SourceLike; gain: GainLike; stream: MediaStream; stateChanged?:()=>void };
let percent: number = VOICE_VOLUME_NORMAL;
let confirmedPercent: number = VOICE_VOLUME_NORMAL;
let graph: Graph | null = null;
let graphEpoch = 0;
let creating: Promise<boolean> | null = null;
let volumeRevision = 0;
let audio: AudioLike | null = null;
let stream: MediaStream | null = null;
let makeContext: () => VoiceAudioContext | null = () => {
  const Ctor = typeof window === "undefined" ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  return Ctor ? new Ctor() as unknown as VoiceAudioContext : null;
};

export const voiceVolume = () => percent;
// El <audio> directo se silencia siempre que la cadena de Web Audio esté sonando (también al 100 % mientras se arrastra la barra).
export const voiceOutputAmplified = () => graph?.ctx.state === "running";
const boosted = voiceOutputAmplified;

function teardown() {
  graphEpoch++;
  creating = null;
  const old = graph;
  graph = null;
  if (!old) return;
  if(old.stateChanged)old.ctx.removeEventListener?.("statechange",old.stateChanged);
  try { old.source.disconnect(); old.gain.disconnect(); } catch { /* ya desconectado */ }
  void old.ctx.close().catch(() => undefined);
}

/** Arma (o reutiliza) la cadena voz → ganancia → parlante. Devuelve false si el navegador no la deja sonar. */
async function ensureGraph(): Promise<boolean> {
  if (!stream) return false;
  if (graph && graph.stream === stream && graph.ctx.state === "running") return true;
  if (creating) return creating;
  teardown();
  const target = stream, epoch = graphEpoch;
  const build = async () => {
  let ctx: VoiceAudioContext | null = null;
  try {
    ctx = makeContext();
    if (!ctx) return false;
    const source = ctx.createMediaStreamSource(target);
    const gain = ctx.createGain();
    gain.gain.value = percent / 100;
    source.connect(gain);
    gain.connect(ctx.destination);
    if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
    if (ctx.state !== "running" || epoch !== graphEpoch || target !== stream) { void ctx.close().catch(() => undefined); return false; }
    const stateChanged=()=>{
      if(graph?.ctx!==ctx)return;
      // Si el navegador suspende Web Audio, conservar inmediatamente la salida directa.
      if(ctx.state!=="running"){
        ++volumeRevision;
        percent=confirmedPercent=VOICE_VOLUME_NORMAL;
        teardown();syncElement();announce();
      }else syncElement();
    };
    graph = { ctx, source, gain, stream: target, stateChanged };
    ctx.addEventListener?.("statechange",stateChanged);
    return true;
  } catch {
    if (ctx) void ctx.close().catch(() => undefined);
    return false;
  }
  };
  const job = build();
  creating = job;
  try { return await job; } finally { if (creating === job) creating = null; }
}

export function syncVoiceOutput() {
  if(graph&&graph.ctx.state!=="running"){
    ++volumeRevision;percent=confirmedPercent=VOICE_VOLUME_NORMAL;teardown();announce();
  }
  syncElement();
}

function syncElement() {
  // Chrome necesita el <audio> conectado para que la voz remota llegue a Web Audio; se silencia para no sonar doble.
  if (audio) audio.muted = boosted();
}

async function apply(keepGraph = false): Promise<boolean> {
  // Al arrastrar la barra se cruza el 100 % muchas veces: no se desarma la cadena de audio a cada cruce.
  if (keepGraph && percent === VOICE_VOLUME_NORMAL && graph && stream) { graph.gain.gain.value = 1; syncElement(); return true; }
  if (percent === VOICE_VOLUME_NORMAL || !stream) { teardown(); syncElement(); return percent === VOICE_VOLUME_NORMAL || !stream; }
  const ok = await ensureGraph();
  if (graph) graph.gain.gain.value = percent / 100;
  syncElement();
  return ok;
}

function announce() {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") window.dispatchEvent(new CustomEvent(VOICE_VOLUME_EVENT, { detail: percent }));
}

/** El panel avisa qué <audio> y qué voz están en uso (cambian con la pantalla y con cada conversación). */
export function bindVoiceOutput(element: AudioLike | null, voice: MediaStream | null) {
  audio = element;
  if (voice !== stream) {
    teardown();
    stream = voice;
    if (voice && percent !== VOICE_VOLUME_NORMAL) {
      syncElement();
      const revision = volumeRevision;
      void apply().then(ok => {
        if (ok || voice !== stream || revision !== volumeRevision) return;
        // A new route may reject amplification. Return to audible, unmodified Niza output.
        percent = confirmedPercent = VOICE_VOLUME_NORMAL;
        teardown(); syncElement(); announce();
      });
      return;
    }
  }
  syncElement();
}

export type VoiceVolumeResult = { done: boolean; percent: number; atEdge?: "min" | "max"; message: string };

export async function changeVoiceVolume(action: unknown, wanted?: unknown, options: { dragging?: boolean } = {}): Promise<VoiceVolumeResult> {
  const mapped = action === "up" ? "in" : action === "down" ? "out" : action;
  // «Volumen normal» es 100 %, no el mínimo de la escala.
  const next = mapped === "reset" ? { percent: VOICE_VOLUME_NORMAL } : stepZoom(VOICE_VOLUME_STEPS, percent, mapped, wanted);
  if ("error" in next) return { done: false, percent, message: next.error.replace("in, out", "up, down") };
  const before = confirmedPercent;
  const revision = ++volumeRevision;
  percent = next.percent;
  const ok = await apply(options.dragging === true);
  if (revision !== volumeRevision) return { done: true, percent, message: "Volumen de Niza al " + percent + " %." };
  if (!ok) {
    percent = before;
    const restored = await apply();
    if (revision !== volumeRevision) return { done: true, percent, message: "Volumen de Niza al " + percent + " %." };
    if (!restored) { percent = confirmedPercent = VOICE_VOLUME_NORMAL; teardown(); syncElement(); }
    announce();
    return { done: false, percent, message: "No se pudo ajustar la voz de Niza en esta salida de audio. Se conservó una salida audible sin cambiar el volumen del teléfono ni el micrófono." };
  }
  confirmedPercent = percent;
  announce();
  const edge = next.atEdge ? (next.atEdge === "max" ? " Es el máximo." : " Es el mínimo.") : "";
  return { done: true, percent, ...(next.atEdge ? { atEdge: next.atEdge } : {}), message: "Volumen de Niza al " + percent + " %." + edge };
}

/** Solo para pruebas. */
export function resetVoiceVolumeForTests(factory?: () => VoiceAudioContext | null) {
  teardown();
  volumeRevision++;
  percent = confirmedPercent = VOICE_VOLUME_NORMAL;
  audio = null;
  stream = null;
  if (factory) makeContext = factory;
}


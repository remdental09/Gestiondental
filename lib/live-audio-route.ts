/**
 * Niza en el auto (manos libres por Bluetooth o cable, pedido de Luis, 13-dic-2026).
 *
 * Al conectar o desconectar el teléfono del auto, al entrar una llamada o al volver de otra app, el sistema
 * cambia la ruta de audio: la pista del micrófono puede terminar («ended») y el <audio> con la voz de Niza puede
 * quedar en pausa. Antes la conversación seguía abierta pero sorda o muda. Este vigilante:
 * - vuelve a pedir el micrófono (ya concedido, sin aviso) y reemplaza la pista en la llamada WebRTC
 *   sin cortar la sesión, cuando la pista termina o cambian los dispositivos de audio (el auto se conecta);
 * - reanuda la voz de Niza si el sistema la pausó;
 * - revisa ambas cosas al volver a la app.
 * Toda la lógica recibe sus dependencias para poder probarla sin navegador.
 */

export type RouteTrack = {
  readyState: string;
  muted?: boolean;
  addEventListener: (type: "ended" | "mute" | "unmute", listener: () => void) => void;
  removeEventListener: (type: "ended" | "mute" | "unmute", listener: () => void) => void;
};
export type RouteStream = { getAudioTracks: () => RouteTrack[] };
export type RouteAudio = {
  paused: boolean;
  srcObject: unknown;
  play: () => Promise<void>;
  addEventListener: (type: "pause", listener: () => void) => void;
  removeEventListener: (type: "pause", listener: () => void) => void;
};

export type AudioRouteEnv = {
  /** Micrófono actual de la conversación. */
  stream: () => RouteStream | null;
  /** <audio> con la voz de Niza (puede cambiar de pantalla). */
  audio: () => RouteAudio | null;
  /** Pide un micrófono nuevo (por la ruta vigente: auto, audífonos o teléfono) y lo pone en la llamada. */
  replaceMic: () => Promise<boolean>;
  /** Hay conversación abierta. */
  open: () => boolean;
  visible: () => boolean;
  onVisibility: (listener: () => void) => () => void;
  /** Cambio de dispositivos de audio (navigator.mediaDevices «devicechange»). */
  onDeviceChange: (listener: () => void) => () => void;
  onRecovered?: (what: "mic" | "voice") => void;
  onAudioInterrupted?: () => void;
  onAudioResumed?: () => void;
  onFailed?: (what: "mic" | "voice") => void;
  /**
   * Solo teléfonos: al volver a la app, una pista «muted» (el sistema tomó el audio durante una llamada) se
   * reemplaza. En el computador no: Chrome marca «muted» la pista cuando el micrófono no entrega audio un
   * momento y reemplazarla en cada render dejaba a Niza sin oír (14-dic-2026).
   */
  refreshMutedMic?: boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

/** Tras un cambio de dispositivos el sistema tarda un poco en dejar lista la ruta nueva. */
export const ROUTE_SETTLE_MS = 700;
/** Reintentos para reanudar la voz si el sistema la pausó (llamada, aviso del GPS, Siri). */
export const VOICE_RESUME_DELAYS_MS = [250, 1_000, 3_000] as const;

export const micEnded = (stream: RouteStream | null) => !stream || stream.getAudioTracks().length === 0 || stream.getAudioTracks().every(track => track.readyState === "ended");

/** Hay micrófono en la conversación y ya no capta (sin micrófono todavía, al conectar, no cuenta). */
const hasEndedMic = (stream: RouteStream | null) => !!stream && micEnded(stream);
const hasMutedMic = (stream: RouteStream | null) => !!stream && stream.getAudioTracks().some(track => track.muted === true);

export type AudioRouteWatch = {
  stop: () => void;
  /** Vuelve a enganchar los vigilantes cuando cambian el micrófono o el <audio> (al conectar, al cambiar de pantalla). */
  sync: () => void;
};

export function watchAudioRoute(env: AudioRouteEnv): AudioRouteWatch {
  const setTimer = env.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = env.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let stopped = false, replacing = false, again = false;
  let settleTimer: unknown = null;
  const voiceTimers = new Set<unknown>();
  let watchedTracks: RouteTrack[] = [];
  let watchedAudio: RouteAudio | null = null;

  const onTrackEnded = () => { env.onAudioInterrupted?.(); if (env.visible()) void refreshMic(); };
  const onTrackMute = () => { env.onAudioInterrupted?.(); };
  const onTrackUnmute = () => { env.onAudioResumed?.(); };
  const watchTracks = () => {
    for (const track of watchedTracks) {
      track.removeEventListener("ended", onTrackEnded);
      track.removeEventListener("mute", onTrackMute);
      track.removeEventListener("unmute", onTrackUnmute);
    }
    watchedTracks = env.stream()?.getAudioTracks() ?? [];
    for (const track of watchedTracks) {
      track.addEventListener("ended", onTrackEnded);
      track.addEventListener("mute", onTrackMute);
      track.addEventListener("unmute", onTrackUnmute);
    }
  };

  async function refreshMic(): Promise<void> {
    if (stopped || !env.open()) return;
    if (replacing) { again = true; return; }
    replacing = true;
    let ok = false;
    try { ok = await env.replaceMic(); } catch { ok = false; }
    replacing = false;
    if (stopped) return;
    watchTracks();
    if (ok) { env.onRecovered?.("mic"); env.onAudioResumed?.(); }
    else if (hasEndedMic(env.stream())) env.onFailed?.("mic");
    if (again) { again = false; void refreshMic(); }
  }

  const resumeVoice = (attempt = 0) => {
    if (stopped || !env.open()) return;
    const audio = env.audio();
    if (!audio || !audio.srcObject || !audio.paused) return;
    audio.play().then(() => { if (attempt > 0) env.onRecovered?.("voice"); }, () => {
      const delay = VOICE_RESUME_DELAYS_MS[attempt];
      if (delay === undefined) { env.onFailed?.("voice"); return; }
      const id = setTimer(() => { voiceTimers.delete(id); resumeVoice(attempt + 1); }, delay);
      voiceTimers.add(id);
    });
  };
  const onPause = () => {
    if (stopped || !env.open()) return;
    const id = setTimer(() => { voiceTimers.delete(id); resumeVoice(0); }, VOICE_RESUME_DELAYS_MS[0]);
    voiceTimers.add(id);
  };
  const watchAudio = () => {
    const audio = env.audio();
    if (audio === watchedAudio) return;
    watchedAudio?.removeEventListener("pause", onPause);
    watchedAudio = audio;
    watchedAudio?.addEventListener("pause", onPause);
  };

  /** Revisión completa: micrófono vivo y voz sonando. `returning`: la app vuelve a primer plano. */
  const check = (returning = false) => {
    if (stopped || !env.open()) return;
    watchAudio();
    if (hasEndedMic(env.stream()) || (returning && env.refreshMutedMic === true && hasMutedMic(env.stream()))) void refreshMic();
    else watchTracks();
    resumeVoice(0);
  };

  // Se llama en cada render del panel: solo una pista terminada pide micrófono nuevo, nunca una «muted».
  const sync = () => {
    if (stopped || !env.open()) return;
    watchAudio();
    const tracks = env.stream()?.getAudioTracks() ?? [];
    if (hasEndedMic(env.stream())) void refreshMic();
    else if (tracks.length !== watchedTracks.length || tracks.some((track, i) => track !== watchedTracks[i])) watchTracks();
  };

  const offVisibility = env.onVisibility(() => { if (env.visible()) check(true); });
  const offDevices = env.onDeviceChange(() => {
    if (stopped || !env.open()) return;
    if (settleTimer !== null) clearTimer(settleTimer);
    // El auto se conectó o se desconectó: micrófono nuevo por la ruta vigente aunque el anterior siga «vivo».
    settleTimer = setTimer(() => { settleTimer = null; void refreshMic(); resumeVoice(0); }, ROUTE_SETTLE_MS);
  });
  check();

  const stop = () => {
    stopped = true;
    offVisibility(); offDevices();
    if (settleTimer !== null) clearTimer(settleTimer);
    for (const id of voiceTimers) clearTimer(id);
    voiceTimers.clear();
    for (const track of watchedTracks) {
      track.removeEventListener("ended", onTrackEnded);
      track.removeEventListener("mute", onTrackMute);
      track.removeEventListener("unmute", onTrackUnmute);
    }
    watchedAudio?.removeEventListener("pause", onPause);
  };
  return { stop, sync };
}

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

/**
 * Safari (iOS 16.4+): declara la conversación como «hablar y escuchar», igual que una llamada, para que el
 * sistema use el micrófono y los parlantes del auto o de los audífonos Bluetooth. Sin soporte no hace nada.
 */
export function setCallAudioSession(active: boolean, nav: AudioSessionNavigator | undefined = typeof navigator === "undefined" ? undefined : navigator as AudioSessionNavigator) {
  const session = nav?.audioSession;
  if (!session) return;
  try {
    const type = active ? "play-and-record" : "auto";
    if (session.type !== type) session.type = type;
  } catch { /* navegador sin el tipo */ }
}

type MediaSessionLike = { metadata: unknown; playbackState?: string };
/** Nombre que muestra la pantalla del auto o la pantalla bloqueada mientras Niza conversa. */
export function showNizaInMediaSession(active: boolean, session: MediaSessionLike | undefined = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { mediaSession?: MediaSessionLike }).mediaSession, Metadata: (new (init: { title: string; artist: string; album?: string }) => unknown) | undefined = typeof MediaMetadata === "undefined" ? undefined : MediaMetadata) {
  if (!session) return;
  try {
    session.metadata = active && Metadata ? new Metadata({ title: "Niza", artist: "SpeakDent", album: "Asistente de voz" }) : null;
    session.playbackState = active ? "playing" : "none";
  } catch { /* sin Media Session */ }
}

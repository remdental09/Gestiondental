/**
 * Micrófono compartido de SpeakDent.
 *
 * Cada `getUserMedia` nuevo después de detener todas las pistas puede volver a mostrar el aviso de permiso
 * (sobre todo en iPhone, en navegación privada o en la app instalada). Aquí se pide el micrófono una sola vez
 * y se reutiliza: Niza, el dictado y los formularios reciben una copia (`clone`) de la misma captura. Al soltar
 * la última copia, la captura original queda en reserva, silenciada (`enabled = false`), por un rato corto
 * (`MIC_KEEP_WARM_MS`) para que la siguiente orden no vuelva a preguntar; luego se apaga sola.
 *
 * El reconocimiento de voz del navegador (SpeechRecognition) abre su propio micrófono: antes de iniciarlo se
 * llama a `releaseMicHold()` para no disputarle el micrófono en iPhone/Android.
 */

export const MIC_KEEP_WARM_MS = 120_000;
/** Dictado guiado: el micrófono se vuelve a abrir solo entre pregunta y respuesta; basta una reserva corta. */
export const MIC_GUIDED_WARM_MS = 30_000;
const audioConstraints = (echoCancellation: boolean): MediaTrackConstraints => ({ echoCancellation, noiseSuppression: true, autoGainControl: true });
/**
 * Un solo micrófono: el predeterminado del equipo (15-dic-2026, pedido de Luis). No se lista ni se elige otro, ni se
 * cambia solo a «otro» cuando el actual parece mudo (durante una llamada lo está). Si el equipo cambia su predeterminado
 * (auto, audífonos), la próxima captura toma el nuevo. Se borra la elección guardada por la versión anterior.
 */
const LEGACY_MIC_DEVICE_KEY = "speakdent-mic-device";
const forgetLegacyMicChoice = () => { try { if (typeof localStorage !== "undefined") localStorage.removeItem(LEGACY_MIC_DEVICE_KEY); } catch { /* sin almacenamiento */ } };
// Android: con la cancelación de eco activa, Chrome pone el teléfono en modo llamada y los botones físicos de volumen
// dejan de mover la voz de Niza. Sin ella los botones vuelven al volumen multimedia, pero con parlantes puede haber eco.
let echoCancellation = true;
let masterEcho = true;

/**
 * Chrome y Edge aceptan `applyConstraints` sin error, pero no cambian el eco ni el filtro de ruido de una pista ya
 * abierta (comprobado en Chromium, 31-dic-2026); Safari sí. Devuelve `false` solo si la pista declara lo contrario.
 */
export async function applyMicProcessing(track: MediaStreamTrack, wanted: MediaTrackConstraints, required: readonly ("echoCancellation" | "noiseSuppression")[] = ["echoCancellation", "noiseSuppression"]): Promise<boolean> {
  const applied = Promise.resolve(track.applyConstraints?.(wanted)).catch(() => undefined);
  await Promise.race([applied, new Promise(resolve => setTimeout(resolve, 400))]);
  const settings = track.getSettings?.() as Record<string, unknown> | undefined;
  return required.every(key =>
    settings?.[key] === undefined || wanted[key] === undefined || Boolean(settings[key]) === wanted[key]);
}

export type MicPermission = "granted" | "denied" | "prompt" | "unknown";

let master: MediaStream | null = null;
let opening: Promise<MediaStream> | null = null;
let leases = 0;
let warmTimer: ReturnType<typeof setTimeout> | null = null;
let listening = false;
const copies = new WeakSet<MediaStream>();

const managed = (stream: MediaStream) => typeof stream?.clone === "function" && typeof stream?.getAudioTracks === "function";
const live = (stream: MediaStream | null): stream is MediaStream => !!stream && managed(stream) && stream.getAudioTracks().some(track => track.readyState === "live");
const stopTracks = (stream: MediaStream | null | undefined) => { try { stream?.getTracks().forEach(track => track.stop()); } catch { /* ya detenido */ } };

function clearWarmTimer() {
  if (warmTimer !== null) clearTimeout(warmTimer);
  warmTimer = null;
}

function watchPage() {
  if (listening || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  listening = true;
  // Si la app pasa a segundo plano sin nadie usando el micrófono, se apaga la reserva (privacidad y batería).
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && leases <= 0) releaseMicHold(); });
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("pagehide", () => releaseMicHold());
}

/** Elige si el micrófono lleva cancelación de eco; el cambio rige desde la próxima captura (se suelta la reserva). */
export function setMicEchoCancellation(on: boolean) {
  if (echoCancellation === on) return;
  echoCancellation = on;
  if (leases <= 0 && masterEcho !== on) releaseMicHold();
}
export const micEchoCancellation = () => echoCancellation;

/** Entrega una copia del micrófono compartido (siempre el predeterminado del equipo); pide permiso solo si todavía no hay una captura viva. */
export async function acquireMicStream(existing?: MediaStream | null): Promise<MediaStream> {
  if (existing) {
    const track = existing.getAudioTracks()[0];
    if (existing.active && track?.readyState === "live" && track.enabled && !track.muted) {
      // El micrófono de los aplausos llega sin cancelación de eco: si no se puede activar, Niza se
      // oiría a sí misma por los parlantes. En ese caso se abre uno nuevo. El filtro de ruido solo no
      // justifica esa demora: con el eco resuelto se conserva la pista.
      if (await applyMicProcessing(track, audioConstraints(echoCancellation), ["echoCancellation"]) && track.readyState === "live") return existing;
    }
    stopTracks(existing);
  }
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no permite acceder al micrófono.");
  clearWarmTimer();
  forgetLegacyMicChoice();
  if (live(master) && masterEcho !== echoCancellation && leases <= 0) releaseMicHold();
  // Una reserva «muted» (iPhone/Android la dejan muda al volver de segundo plano o de una llamada) no se reutiliza: se abre de nuevo.
  if (live(master) && leases <= 0 && master.getAudioTracks().some(track => track.muted)) releaseMicHold();
  if (!live(master)) {
    stopTracks(master);
    master = null;
    opening ??= navigator.mediaDevices.getUserMedia({ audio: audioConstraints(echoCancellation) }).finally(() => { opening = null; });
    const stream = await opening;
    // Navegadores o entornos sin clone(): se usa la captura directa, como antes.
    if (!managed(stream)) return stream;
    if (!live(master)) { master = stream; masterEcho = echoCancellation; }
    watchPage();
  }
  const shared = master as MediaStream;
  const copy = shared.clone();
  copy.getTracks().forEach(track => { track.enabled = true; });
  shared.getTracks().forEach(track => { track.enabled = false; });
  copies.add(copy);
  leases += 1;
  return copy;
}

/**
 * Suelta una copia; la captura compartida queda en reserva silenciada y se apaga sola después de `keepWarmMs`.
 * Con 0 se apaga ya: el teléfono muestra el micrófono encendido mientras exista la reserva, aunque esté silenciada.
 */
export function releaseMicStream(stream: MediaStream | null | undefined, keepWarmMs = MIC_KEEP_WARM_MS) {
  if (!stream) return;
  stopTracks(stream);
  if (!copies.has(stream)) return;
  copies.delete(stream);
  leases = Math.max(0, leases - 1);
  if (leases > 0 || !master) return;
  if (keepWarmMs <= 0) { releaseMicHold(); return; }
  clearWarmTimer();
  warmTimer = setTimeout(() => { warmTimer = null; if (leases <= 0) releaseMicHold(); }, keepWarmMs);
}

/** Apaga la reserva ya mismo (las copias en uso siguen funcionando). Usar antes de SpeechRecognition. */
export function releaseMicHold() {
  clearWarmTimer();
  const shared = master;
  master = null;
  stopTracks(shared);
}

/** Estado del permiso sin abrir el micrófono (Permissions API); «unknown» si el navegador no lo informa. */
export async function micPermissionState(): Promise<MicPermission> {
  if (live(master)) return "granted";
  try {
    const permissions = typeof navigator !== "undefined" ? (navigator as Navigator & { permissions?: Permissions }).permissions : undefined;
    if (!permissions?.query) return "unknown";
    const status = await permissions.query({ name: "microphone" as PermissionName });
    return status.state === "granted" || status.state === "denied" || status.state === "prompt" ? status.state : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Comprueba el permiso antes de una entrevista o dictado con SpeechRecognition. Si ya está concedido no toca el
 * micrófono; si no, lo pide una vez y lo suelta enseguida para dejárselo libre al reconocimiento de voz.
 */
export async function ensureMicPermission(): Promise<boolean> {
  const state = await micPermissionState();
  if (state === "granted") return true;
  if (state === "denied") return false;
  try {
    const stream = await acquireMicStream();
    releaseMicStream(stream);
    releaseMicHold();
    return true;
  } catch {
    return false;
  }
}

/** Solo para pruebas. */
export function resetMicStreamForTests() {
  releaseMicHold();
  opening = null;
  leases = 0;
  echoCancellation = true;
  masterEcho = true;
}

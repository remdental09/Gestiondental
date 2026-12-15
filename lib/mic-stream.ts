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
const audioConstraints = (echoCancellation: boolean, deviceId?: string): MediaTrackConstraints => ({ echoCancellation, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) });
/** Micrófono elegido a mano en el panel de Niza (se recuerda en este equipo). */
export const MIC_DEVICE_KEY = "speakdent-mic-device";
export function preferredMicId(): string {
  try { return typeof localStorage === "undefined" ? "" : localStorage.getItem(MIC_DEVICE_KEY) ?? ""; } catch { return ""; }
}
export function setPreferredMicId(id: string) {
  try { if (id) localStorage.setItem(MIC_DEVICE_KEY, id); else localStorage.removeItem(MIC_DEVICE_KEY); } catch { /* sin almacenamiento */ }
}
export type MicDevice = { id: string; label: string; groupId: string };
/** Micrófonos del equipo (los nombres solo aparecen cuando el permiso ya está concedido). */
export async function listMicDevices(): Promise<MicDevice[]> {
  try {
    const all = await navigator.mediaDevices?.enumerateDevices?.();
    return (all ?? []).filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications")
      .filter((d, i, list) => d.deviceId !== "default" || !list.some(o => o !== d && o.groupId && o.groupId === d.groupId))
      .map((d, i) => ({ id: d.deviceId, label: d.label || `Micrófono ${i + 1}`, groupId: d.groupId }));
  } catch { return []; }
}
const trackDeviceId = (stream: MediaStream | null) => { try { return stream?.getAudioTracks()[0]?.getSettings?.().deviceId ?? ""; } catch { return ""; } };
/** Otro micrófono distinto del que está mudo: el primero de la lista que no sea el actual (ni su duplicado «predeterminado»). */
export function nextMicDevice(devices: MicDevice[], current: { id: string; groupId?: string }, tried: string[] = []): MicDevice | null {
  return devices.find(d => d.id !== current.id && !tried.includes(d.id) && !(d.groupId && d.groupId === current.groupId)) ?? null;
}
// Android: con la cancelación de eco activa, Chrome pone el teléfono en modo llamada y los botones físicos de volumen
// dejan de mover la voz de Niza. Sin ella los botones vuelven al volumen multimedia, pero con parlantes puede haber eco.
let echoCancellation = true;
let masterEcho = true;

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

/** Entrega una copia del micrófono compartido; pide permiso solo si todavía no hay una captura viva. */
export async function acquireMicStream(deviceId?: string): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no permite acceder al micrófono.");
  clearWarmTimer();
  const wanted = deviceId ?? preferredMicId();
  if (live(master) && masterEcho !== echoCancellation && leases <= 0) releaseMicHold();
  // Otro micrófono elegido, o una reserva «muted» (iPhone/Android la dejan muda al volver de segundo plano o de una llamada): se abre de nuevo.
  if (live(master) && leases <= 0 && ((wanted && trackDeviceId(master) !== wanted) || master.getAudioTracks().some(track => track.muted))) releaseMicHold();
  if (!live(master)) {
    stopTracks(master);
    master = null;
    const open = () => navigator.mediaDevices.getUserMedia({ audio: audioConstraints(echoCancellation, wanted) }).catch(error => {
      // El micrófono elegido ya no está (se desconectó): se usa el predeterminado en vez de dejar a Niza sorda.
      if (wanted && ["OverconstrainedError", "NotFoundError"].includes((error as Error)?.name)) { if (!deviceId) setPreferredMicId(""); return navigator.mediaDevices.getUserMedia({ audio: audioConstraints(echoCancellation) }); }
      throw error;
    });
    opening ??= open().finally(() => { opening = null; });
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

/** Suelta una copia; la captura compartida queda en reserva silenciada y se apaga sola después de `MIC_KEEP_WARM_MS`. */
export function releaseMicStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  stopTracks(stream);
  if (!copies.has(stream)) return;
  copies.delete(stream);
  leases = Math.max(0, leases - 1);
  if (leases > 0 || !master) return;
  clearWarmTimer();
  warmTimer = setTimeout(() => { warmTimer = null; if (leases <= 0) releaseMicHold(); }, MIC_KEEP_WARM_MS);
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

import { createLiveVoiceTransport, type LiveStartupTiming } from "./live-startup.ts";

type VoiceTransport = ReturnType<typeof createLiveVoiceTransport>;
type Prepared = { transport: VoiceTransport; local: Promise<Error | null> };

/** Sólo prepara la oferta local al apoyar el dedo. Sin micrófono, SDP remoto ni solicitudes HTTP. */
export class LocalVoiceOffer {
  private pending: Prepared | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  prepare(create = createLiveVoiceTransport, lifetime = 1400) {
    this.cancel();
    try {
      const transport = create();
      const peer = transport.peer;
      const local = (async () => {
        try {
          const offer = await peer.createOffer();
          if (peer.signalingState !== "closed") await peer.setLocalDescription(offer);
          return null;
        } catch (cause) {
          peer.close();
          return cause instanceof Error ? cause : Error("No se pudo preparar WebRTC.");
        }
      })();
      this.pending = { transport, local };
      this.timer = setTimeout(() => this.cancel(), lifetime);
    } catch { /* El clic conserva la creación habitual. */ }
  }

  take() {
    clearTimeout(this.timer);
    const item = this.pending;
    this.pending = null;
    return item && item.transport.peer.signalingState !== "closed" ? item : null;
  }

  cancel() { this.take()?.transport.peer.close(); }
}

type Query = () => Promise<PermissionStatus>;
const browserQuery: Query = () => navigator.permissions.query({name:"microphone" as PermissionName});

/** Cada intento observa su propio permiso. No inferir autorizaciones por dispositivo, usos previos ni tiempo. */
export function liveMicAccess(trace: LiveStartupTiming, query: Query = browserQuery) {
  let status: PermissionStatus | undefined;
  let ended = false, granted = false, reading = false, acquired = false;
  let resolve!: (state: string) => void;
  const permission = new Promise<string>(done => { resolve = done; });
  const timers: ReturnType<typeof setTimeout>[] = [];
  trace.access("Consultando permiso");
  function changed() {
    if (ended || !status) return;
    const state = status.state;
    if (state === "granted") {
      if (!granted) {
        trace.mark("permission");
        trace.access("Permiso concedido");
        granted = true;
        resolve("granted");
      }
    } else if (state === "denied") trace.access("Permiso denegado");
    else trace.access("Permiso pendiente");
  }
  function stop() {
    if (ended) return;
    ended = true;
    for (const timer of timers) clearTimeout(timer);
    status?.removeEventListener?.("change", changed);
    resolve("unknown");
  }
  async function refresh() {
    if (ended || acquired || granted || reading || status?.state === "denied") return;
    reading = true;
    try {
      const next = await query();
      if (ended || granted) return;
      status?.removeEventListener?.("change", changed);
      status = next;
      status.addEventListener?.("change", changed);
      changed();
    } catch {
      if (!ended && !status) trace.access("Permiso no consultable");
    } finally { reading = false; }
  }
  void refresh();
  // Algunos navegadores actualizan el estado sin notificar el cambio. Sólo releer mientras abre.
  for (const ms of [220, 600, 1100]) timers.push(setTimeout(refresh, ms));
  return {
    permission,
    // Una pista de la captura actual también habilita el POST mientras replaceTrack continúa.
    capture() {
      if (ended) return;
      acquired = true;
      trace.mark("capture");
      resolve("granted");
    },
    allowed: () => !ended && (acquired || status?.state === "granted"),
    stop,
  };
}

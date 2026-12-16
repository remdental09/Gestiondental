/** Native capsule bridge; absent in Chrome/PWA and old APKs. */
export type MediaVolumeBridge = { postMessage: (message: string) => void; onmessage: ((event: {data: string}) => void) | null };
export const nativeMediaVolumeBridge = (): MediaVolumeBridge | null => {
  if (typeof window === "undefined") return null;
  const value = (window as unknown as {SpeakDentMediaVolume?: MediaVolumeBridge}).SpeakDentMediaVolume;
  return value && typeof value.postMessage === "function" ? value : null;
};
let sequence = 0;
export class MediaVolumeController {
  private pending: {id: number; action: "get" | "set"} | null = null;
  private queued: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private bridge: MediaVolumeBridge;
  private update: (percent: number) => void;
  private failed: () => void;
  private timeoutMs: number;
  constructor(bridge: MediaVolumeBridge, update: (percent: number) => void, failed: () => void, timeoutMs = 1500) {
    this.bridge = bridge;
    this.update = update;
    this.failed = failed;
    this.timeoutMs = timeoutMs;
    bridge.onmessage = event => {
      let value: {id?: number; percent?: number; ok?: boolean};
      try { value = JSON.parse(event.data); } catch { return; }
      if (this.closed || !this.pending || value?.id !== this.pending.id) return;
      const action = this.pending.action;
      this.finish();
      if (value.ok === true && typeof value.percent === "number" && Number.isFinite(value.percent) && value.percent >= 0 && value.percent <= 100) this.update(value.percent);
      else if (action === "set") this.failed();
      this.flush();
    };
  }
  private finish() { clearTimeout(this.timer); this.pending = null; }
  private send(action: "get" | "set", percent?: number) {
    if (this.closed || this.pending) return;
    const id = ++sequence;
    this.pending = {id, action};
    this.timer = setTimeout(() => {
      if (this.pending?.id !== id) return;
      this.finish();
      if (action === "set") this.failed();
      this.flush();
    }, this.timeoutMs);
    try { this.bridge.postMessage(JSON.stringify({id, action, percent})); }
    catch { this.finish(); if (action === "set") this.failed(); }
  }
  private flush() { if (this.queued !== null && !this.pending && !this.closed) { const next = this.queued; this.queued = null; this.send("set", next); } }
  refresh() { if (!this.pending && this.queued === null) this.send("get"); }
  set(percent: number) {
    if (this.closed || !Number.isFinite(percent)) return;
    this.queued = Math.round(Math.max(0, Math.min(100, percent)));
    this.flush();
  }
  close() { this.closed = true; this.queued = null; this.finish(); this.bridge.onmessage = null; }
}

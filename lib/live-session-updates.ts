/** Coordinates session.update for one WebRTC data channel. Never replays unconfirmed
 * changes: if an already-sent update times out, its remote outcome is unknown and
 * no further updates are sent on this session. A new session starts clean.
 */
export type UpdateOutcome = "confirmed" | "rejected" | "unknown" | "not_sent";
type UpdateEvent = { type: "session.update"; event_id: string };
type Job = { event: UpdateEvent; verify: (message: Record<string, unknown>) => boolean; resolve: (outcome: UpdateOutcome) => void; timer: ReturnType<typeof setTimeout>; timeout: number };
export class LiveSessionUpdates {
  private queue: Job[] = [];
  private pending: Job | null = null;
  private stopped = false;
  private readonly send: (event: UpdateEvent) => boolean;
  private readonly idle: () => boolean;
  private readonly changed: () => void;
  constructor(send: (event: UpdateEvent) => boolean, idle: () => boolean, changed: () => void = () => {}) {
    this.send = send; this.idle = idle; this.changed = changed;
  }
  get busy(): boolean { return this.pending !== null || this.queue.length > 0; }
  get uncertain(): boolean { return this.stopped; }
  request(event: UpdateEvent, verify: Job["verify"], timeout = 1500): Promise<UpdateOutcome> {
    if (this.stopped) return Promise.resolve("not_sent");
    return new Promise(resolve => {
      const job: Job = { event, verify, resolve, timeout, timer: setTimeout(() => {
        const index = this.queue.indexOf(job);
        if (index < 0) return;
        this.queue.splice(index, 1); resolve("not_sent"); this.notify();
      }, 5000) };
      this.queue.push(job); this.pump();
    });
  }
  private notify(): void { queueMicrotask(() => { this.pump(); this.changed(); }); }
  pump(): void {
    if (this.stopped || this.pending || !this.queue.length || !this.idle()) return;
    const job = this.queue.shift()!;
    clearTimeout(job.timer);
    this.pending = job;
    job.timer = setTimeout(() => this.finish("unknown"), job.timeout);
    let sent = false;
    try { sent = this.send(job.event); } catch { /* closed channel */ }
    if (!sent) this.finish("not_sent");
  }
  private finish(outcome: UpdateOutcome): void {
    const job = this.pending;
    if (!job) return;
    this.pending = null; clearTimeout(job.timer);
    if (outcome === "unknown") {
      this.stopped = true;
      for (const queued of this.queue.splice(0)) { clearTimeout(queued.timer); queued.resolve("not_sent"); }
    }
    job.resolve(outcome);
    this.notify();
  }
  handle(message: Record<string, unknown>): void {
    const job = this.pending;
    if (!job) return;
    const id = job.event.event_id;
    if (message.type === "session.updated" && message.client_event_id === id) {
      this.finish(job.verify(message) ? "confirmed" : "unknown"); return;
    }
    const error = message.error as { event_id?: unknown } | undefined;
    if (message.type === "error" && (message.client_event_id === id || message.event_id === id || error?.event_id === id)) this.finish("rejected");
  }
  close(): void {
    this.stopped = true;
    if (this.pending) this.finish("unknown");
    for (const job of this.queue.splice(0)) { clearTimeout(job.timer); job.resolve("not_sent"); }
  }
}

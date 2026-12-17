// Chat de Niza: Responses por HTTPS, sin SDP, micrófono, audio ni sesión Live.
export interface NizaChannel {
  readonly readyState: RTCDataChannelState;
  send(data: string): void;
  close(): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "open" | "close", listener: () => void): void;
}
type Item = Record<string, unknown>;
type TextMode = "manos" | "pantalla";
type Reply = { output?: Item[]; error?: string };
type RequestText = (input: Item[], mode: TextMode, signal: AbortSignal) => Promise<Reply>;
const requestText: RequestText = async (input, mode, signal) => {
  const response = await fetch("/api/niza/chat", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input, mode }), signal,
  });
  const body = await response.json() as Reply;
  if (!response.ok || !Array.isArray(body.output)) throw new Error(body.error || "No se pudo obtener la respuesta escrita.");
  return body;
};

/** Adaptador del protocolo interno de herramientas: comparte el ejecutor clínico, nunca el transporte de voz.
 * Una respuesta por turno; no reintenta mensajes ni llamadas clínicas. El historial solo existe en memoria.
 */
export class NizaTextChannel implements NizaChannel {
  private state: RTCDataChannelState = "connecting";
  private history: Item[] = [];
  private active: AbortController | null = null;
  private listeners: ((event: MessageEvent) => void)[] = [];
  private onOpen: (() => void)[] = [];
  private pending = new Set<string>();
  private turns = 0;
  private mode: TextMode;
  private readonly request: RequestText;
  constructor(mode: TextMode, request: RequestText = requestText) { this.mode = mode; this.request = request; }
  get readyState() { return this.state; }
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "open" | "close", listener: () => void): void;
  addEventListener(type: "message" | "open" | "close", listener: ((event: MessageEvent) => void) | (() => void)) {
    if (type === "message") this.listeners.push(listener as (event: MessageEvent) => void);
    if (type === "open") this.onOpen.push(listener as () => void);
  }
  private emit(message: Item) {
    if (this.state !== "open") return;
    for (const listener of this.listeners) listener(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
  private event(event: Item) { this.emit({ type: "response.event", event }); }
  start() {
    if (this.state !== "connecting") return;
    this.state = "open";
    this.onOpen.forEach(fn => fn());
    this.emit({ type: "session.started" });
  }
  close() {
    this.state = "closed";
    this.active?.abort(); this.active = null;
    this.history = []; this.pending.clear(); this.listeners = []; this.onOpen = [];
  }
  send(raw: string) {
    if (this.state !== "open") throw new Error("Chat cerrado");
    const event = JSON.parse(raw) as Item;
    if (event.type === "session.close") { this.close(); return; }
    if (event.type === "response.item.create") {
      const item = event.item as Item;
      if (item?.type === "message" && item.role === "user") { this.history.push(item); this.turns = 0; }
      else if (item?.type === "function_call_output" && typeof item.call_id === "string" && this.pending.delete(item.call_id)) this.history.push(item);
      return;
    }
    // Los cambios de audio/instrucciones de Live no se envían a Responses.
    if (event.type !== "response.create") return;
    const id = typeof event.event_id === "string" ? event.event_id : "niza_text";
    queueMicrotask(() => { if (this.state === "open") void this.respond(id); });
  }
  private async respond(id: string) {
    if (this.state !== "open" || this.active || this.pending.size) return;
    const controller = new AbortController();
    this.active = controller;
    this.event({ type: "response.created", response: { id } });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (++this.turns > 24 || JSON.stringify(this.history).length > 450_000) throw new Error("La conversación alcanzó su límite. Cierra el chat y abre uno nuevo tras revisar las acciones.");
      timer = setTimeout(() => controller.abort(), 95_000);
      const reply = await this.request(this.history.slice(), this.mode, controller.signal);
      if (this.state !== "open" || this.active !== controller) return;
      if (controller.signal.aborted || !Array.isArray(reply.output)) throw new Error("La respuesta no terminó.");
      const calls = reply.output.filter(item => item.type === "function_call");
      const ids = new Set<string>();
      for (const call of calls) {
        if (typeof call.call_id !== "string" || ids.has(call.call_id) || typeof call.name !== "string" || typeof call.arguments !== "string") throw new Error("Llamada incompleta");
        ids.add(call.call_id);
      }
      this.history.push(...reply.output);
      this.pending = ids;
      // Completar todas las llamadas antes de que el gate pida la continuación.
      for (const item of calls) this.event({ type: "response.output_item.done", item });
      if (!calls.length) {
        const parts = reply.output.flatMap(item => item.type === "message" && Array.isArray(item.content)
          ? item.content.flatMap((part: Item) => part.type === "output_text" && typeof part.text === "string" ? [part.text] : part.type === "refusal" && typeof part.refusal === "string" ? [part.refusal] : [])
          : []);
        this.event({ type: "response.output_text.done", text: parts.join("\n") });
      }
      this.active = null;
      this.event({ type: "response.completed", response: { id } });
    } catch {
      if (this.state !== "open" || this.active !== controller) return;
      // No repetir una operación potencialmente ejecutada. Exigir una sesión nueva para no continuar una cadena incompleta.
      this.active = null;
      this.event({ type: "response.output_text.done", text: "No se pudo completar la respuesta escrita. Si pediste una modificación, verifica su estado antes de repetirla. Cierra este chat y abre otro para continuar." });
      this.event({ type: "response.failed", response: { id } });
      this.close();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

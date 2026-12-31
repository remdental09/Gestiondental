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
type ChatPosition = { conversationId: string; turnId: string; step: number; continuity?: Item[] };
type RequestText = (input: Item[], mode: TextMode, signal: AbortSignal, position?: ChatPosition) => Promise<Reply>;
const requestText: RequestText = async (input, mode, signal, position) => {
  const response = await fetch("/api/niza/chat", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input, mode, ...position }), signal,
  });
  const body = await response.json() as Reply;
  if (!response.ok || !Array.isArray(body.output)) throw new Error(body.error || "No se pudo obtener la respuesta escrita.");
  return body;
};

async function beginWrittenTurn(conversationId: string, turnId: string, text: string, signal: AbortSignal) {
  const response = await fetch("/api/niza/chat/history", {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "begin", id: conversationId, turnId, text }),
  });
  if (!response.ok) throw new Error("No se pudo guardar el mensaje.");
}
const RECOVERY_WAITS=[0,1500,3000,5000,8000,10000];
/** Conexión cortada mientras Niza respondía: lee la respuesta que el servidor alcanzó a guardar. Solo lectura, no repite el pedido. */
async function savedAnswer(conversationId: string, turnId: string, waiting: () => boolean): Promise<string | null> {
  for (const wait of RECOVERY_WAITS) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    if (!waiting()) return null;
    try {
      const response = await fetch("/api/niza/chat/history?id=" + encodeURIComponent(conversationId), { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (response.status >= 400 && response.status < 500) return null;
      if (!response.ok) continue;
      const page = await response.json() as { rows?: { turn_id: string; status: string; assistant_text: string | null }[] };
      const turn = page.rows?.find(row => row.turn_id === turnId);
      if (turn?.status === "complete" && turn.assistant_text) return turn.assistant_text;
      if (turn?.status !== "pending") return null;
    } catch { /* sigue sin conexión: se vuelve a mirar */ }
  }
  return null;
}
/** Adaptador del protocolo interno de herramientas: comparte el ejecutor clínico, nunca el transporte de voz.
 * Una respuesta por turno; no reintenta mensajes ni llamadas clínicas.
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
  private conversationId?: string;
  private turnId = "";
  private turnText = "";
  private step = 0;
  private begun = false;
  private completedHistory: Item[] = [];
  private continuity: Item[] = [];
  /** El mensaje ya quedó en el historial: recién entonces se le puede adjuntar su audio. */
  onTurnSaved?: (turn: { conversationId: string; turnId: string; text: string }) => void;
  constructor(mode: TextMode, request: RequestText = requestText, conversationId?: string) {
    this.mode = mode; this.request = request; this.conversationId = conversationId;
  }
  attachConversation(id: string) {
    if (this.state !== "connecting") throw new Error("El chat ya está abierto.");
    this.conversationId = id;
  }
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
    this.history = []; this.completedHistory = []; this.continuity = []; this.pending.clear(); this.listeners = []; this.onOpen = [];
  }
  send(raw: string) {
    if (this.state !== "open") throw new Error("Chat cerrado");
    const event = JSON.parse(raw) as Item;
    if (event.type === "session.close") { this.close(); return; }
    if (event.type === "response.item.create") {
      const item = event.item as Item;
      if (item?.type === "message" && item.role === "user") {
        if (this.conversationId) {
          this.continuity = JSON.stringify(this.completedHistory).length <= 32000 ? this.completedHistory : [];
          this.history = [item]; this.turnId = crypto.randomUUID(); this.step = 0; this.begun = false;
          this.turnText = Array.isArray(item.content) ? item.content.flatMap((part: Item) =>
            part.type === "input_text" && typeof part.text === "string" ? [part.text] : []).join("\n") : "";
        } else this.history.push(item);
        this.turns = 0;
      }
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
    let recovered = false;
    try {
      if (++this.turns > 24 || JSON.stringify(this.history).length > 450_000) throw new Error("La conversación alcanzó su límite. Cierra el chat y abre uno nuevo tras revisar las acciones.");
      timer = setTimeout(() => controller.abort(), 95_000);
      if (this.conversationId && !this.begun) {
        await beginWrittenTurn(this.conversationId, this.turnId, this.turnText, controller.signal);
        this.begun = true;
        this.onTurnSaved?.({ conversationId: this.conversationId, turnId: this.turnId, text: this.turnText });
      }
      const position = this.conversationId ? { conversationId: this.conversationId, turnId: this.turnId, step: this.step, continuity: this.continuity } : undefined;
      let reply: Reply;
      try { reply = await this.request(this.history.slice(), this.mode, controller.signal, position); }
      catch (cause) {
        const text = position && await savedAnswer(position.conversationId, position.turnId, () => this.state === "open" && this.active === controller);
        if (!text) throw cause;
        reply = { output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] };
        if (timer !== undefined) clearTimeout(timer);
        recovered = true;
      }
      this.step++;
      if (this.state !== "open" || this.active !== controller) return;
      if (controller.signal.aborted && !recovered || !Array.isArray(reply.output)) throw new Error("La respuesta no terminó.");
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
        this.completedHistory = this.history.slice();
        const parts = reply.output.flatMap(item => item.type === "message" && Array.isArray(item.content)
          ? item.content.flatMap((part: Item) => part.type === "output_text" && typeof part.text === "string" ? [part.text] : part.type === "refusal" && typeof part.refusal === "string" ? [part.refusal] : [])
          : []);
        this.event({ type: "response.output_text.done", text: parts.join("\n") });
      }
      this.active = null;
      this.event({ type: "response.completed", response: { id } });
    } catch {
      if (this.state !== "open" || this.active !== controller) return;
      // No repetir una operación potencialmente ejecutada. El próximo mensaje abre una sesión nueva: no se continúa una cadena incompleta.
      this.active = null;
      this.event({ type: "response.output_text.done", text: "No se pudo completar la respuesta escrita. Si pediste una modificación, verifica su estado antes de repetirla. Para seguir, escribe o graba tu próximo mensaje en esta misma conversación." });
      this.event({ type: "response.failed", response: { id } });
      this.close();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

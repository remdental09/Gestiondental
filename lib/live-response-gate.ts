import { liveCommandMatches } from "./live-startup.ts";

/** One continuation per completed tool batch, scoped to one WebRTC data channel.
 * Never repeats a clinical operation. Only a correlated, explicit active-response rejection
 * may requeue the response creation once, after the active response has finished.
 */
type Send = (event: { type: "response.create"; event_id: string }) => boolean;
export class LiveResponseGate {
  private queued = false;
  private inFlight: string | null = null;
  private retried = false;
  private seq = 0;
  private readonly send: Send;
  constructor(send: Send) { this.send = send; }
  get waiting() { return this.queued || this.inFlight !== null; }
  request(): void { this.queued = true; }
  flush(active: number, pendingTools: number): boolean {
    if (!this.queued || this.inFlight || active > 0 || pendingTools > 0) return false;
    const id = "speakdent_continue_" + (++this.seq);
    this.queued = false;
    this.inFlight = id;
    let sent = false;
    try { sent = this.send({ type: "response.create", event_id: id }); } catch { /* channel closed */ }
    if (!sent) this.inFlight = null;
    return sent;
  }
  started(): void { this.inFlight = null; this.retried = false; }
  reject(message: Record<string, unknown>, active: number): boolean {
    const error = message.error as { code?: unknown } | undefined;
    if (!this.inFlight || !liveCommandMatches(message, this.inFlight)) return false;
    this.inFlight = null;
    if (error?.code === "conversation_already_has_active_response" && active > 0 && !this.retried) {
      this.retried = true;
      this.queued = true;
      return true;
    }
    this.retried = false;
    return false;
  }
}
const knownCodes = new Set(["conversation_already_has_active_response", "invalid_request_error", "unsupported_parameter", "unsupported_value", "invalid_value", "invalid_parameter", "model_not_found", "context_length_exceeded", "responses_validation_failed", "string_above_max_length", "array_above_max_length", "immutable_field_update", "internal_error", "invalid_type", "rate_limit_exceeded", "insufficient_quota", "token_invalidated", "invalid_api_key", "server_error", "model_not_available"]);
export function liveProviderErrorCode(value: unknown): string {
  return typeof value === "string" && knownCodes.has(value) ? value : "";
}
export function liveProviderErrorField(value: unknown): string {
  if (typeof value !== "string") return "";
  // Only known paths; never emit arbitrary error text, tool arguments or identifiers.
  const normalized = value.replace(/\[\d+\]/g, "[]");
  return /^(?:session\.)?delegation\.responses\.(?:model|reasoning(?:\.effort)?|tools(?:\[\])?|instructions|parallel_tool_calls)$/.test(normalized)
    || /^(?:session\.)?(?:model|audio|audio\.output\.voice|speech_eagerness|wake_policy|store|safety_identifier)$/.test(normalized)
    || /^(?:session\.)?input(?:\[\]\.(?:role|content(?:\[\]\.(?:type|text))?))?$/.test(normalized)
    || /^transport(?:\.sdp|\.type|\.dcid)?$/.test(normalized) ? normalized : "";
}

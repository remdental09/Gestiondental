// Server-side only. Never log provider messages, prompts, audio, credentials or patient identifiers.
const codes = new Set(["invalid_request_error", "unsupported_parameter", "unsupported_value", "invalid_value", "invalid_parameter", "invalid_type", "invalid_json", "context_length_exceeded", "model_not_found", "invalid_api_key", "insufficient_quota", "rate_limit_exceeded", "invalid_audio", "invalid_audio_format", "string_above_max_length", "array_above_max_length", "missing_required_parameter"]);
const params = new Set(["reasoning_effort", "model", "messages", "response_format", "tools", "tool_choice", "parallel_tool_calls", "max_completion_tokens", "max_tokens", "temperature", "keywords", "prompt", "file", "language", "languages"]);
export type ProviderFailure = { status: number; code: string; param: string; requestId: string };

export async function readProviderFailure(response: Response): Promise<ProviderFailure> {
  const raw = await response.json().catch(() => null) as { error?: { code?: unknown; type?: unknown; param?: unknown } } | null;
  const error = raw?.error;
  const code = typeof error?.code === "string" && codes.has(error.code) ? error.code : typeof error?.type === "string" && codes.has(error.type) ? error.type : "";
  const root = typeof error?.param === "string" ? error.param.split(/[.\[]/, 1)[0] : "";
  const requestId = response.headers.get("x-request-id") ?? "";
  return { status: response.status, code, param: params.has(root) ? root : "", requestId: /^req_[a-zA-Z0-9]{1,100}$/.test(requestId) ? requestId : "" };
}

export function logProviderFailure(engine: string, failure: ProviderFailure, retry: boolean): void {
  // Engine names are constants supplied by the server, never user input.
  console.warn("[openai-request]", JSON.stringify({ engine, ...failure, retry }));
}

export const failureSuffix = (failure: ProviderFailure) => failure.code ? ` (${failure.code})` : "";
export const rejectsReasoningParameter = (failure: ProviderFailure) =>
  failure.status === 400 && failure.param === "reasoning_effort" && failure.code === "unsupported_parameter";

// Remember confirmed incompatibility temporarily, only for the same credential and model.
// The fingerprint is not logged or persisted; a successful retry is required before caching.
const incompatible = new Map<string, number>();
const TTL_MS = 10 * 60_000;
async function capabilityKey(apiKey: string, model: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(apiKey));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") + ":" + String(model);
}

export async function sendChatWithPolicy(
  engine: string,
  apiKey: string,
  request: Record<string, unknown>,
  send: (body: Record<string, unknown>) => Promise<Response>,
): Promise<Response> {
  const body = { ...request };
  const key = "reasoning_effort" in body ? await capabilityKey(apiKey, body.model) : "";
  if (key && (incompatible.get(key) ?? 0) > Date.now()) delete body.reasoning_effort;
  let response = await send(body);
  if (response.ok) return response;
  let failure = await readProviderFailure(response);
  const retry = "reasoning_effort" in body && rejectsReasoningParameter(failure);
  logProviderFailure(engine, failure, retry);
  if (retry) {
    const corrected = { ...body };
    delete corrected.reasoning_effort;
    response = await send(corrected);
    if (response.ok) {
      if (incompatible.size >= 128) incompatible.delete(incompatible.keys().next().value!);
      incompatible.set(key, Date.now() + TTL_MS);
      return response;
    }
    failure = await readProviderFailure(response);
    logProviderFailure(engine, failure, false);
  }
  throw new Error(`OpenAI${engine === "agent" ? " (agente)" : ""} respondió HTTP ${failure.status}${failureSuffix(failure)}`);
}

export function validTranscriptionKeywords(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  return terms.filter(term => {
    const key = term.trim().toLowerCase();
    if (!key || /[<>\r\n]/.test(term) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(term => term.trim());
}

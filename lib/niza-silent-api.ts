import {
  MAX_SAMPLES,
  SEQUENCE_ACTIONS,
  SILENT_ACTIONS,
  silentSequence,
  validPlan,
  type Box,
} from "./niza-silent.ts";
import { MAX_NATIVE_STEPS, splitNativeSteps } from "./niza-steps.ts";
import { resolvePatientTab, resolveSection } from "./speakdent-map.ts";

import {
  silentInstructions,
  positionInstructions,
} from "./niza-instructions.ts";
import { LIVE_DELEGATION_MODEL } from "./live-intelligence.ts";
import { AUDIO_TRANSCRIPTION_MODEL } from "./dictation/openai-transcription.ts";
export const SPEECH_MODEL = AUDIO_TRANSCRIPTION_MODEL;
export const ACTION_MODEL = LIVE_DELEGATION_MODEL;
export const VISUAL_MODEL = "gpt-6.1-terra";
type Usage = {
  calls: number;
  audioSeconds?: number;
  inputTokens?: number;
  outputTokens?: number;
};
export type SilentOptions = {
  key: string;
  fetcher?: typeof fetch;
  allowed?: (kind: "audio" | "text") => Promise<boolean>;
  track?: (usage: Usage) => Promise<void>;
};
export const silentJson = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const failure = (status: number, error: string) =>
  silentJson({ error }, status);

async function readLimited(req: Request, limit: number) {
  const reader = req.body?.getReader();
  if (!reader || Number(req.headers.get("content-length")) > limit) return null;
  const buffer = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > limit) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, size);
    size += value.length;
  }
  return buffer.slice(0, size);
}
function isBox(v: unknown): v is Box {
  return (
    Array.isArray(v) &&
    v.length === 5 &&
    v.slice(0, 4).every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) &&
    ["botón", "campo", "pestaña"].includes(v[4])
  );
}
function isWav(data: Uint8Array) {
  if (data.length < 44 + 3200 || data.length % 2) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return (
    view.getUint32(0) === 0x52494646 &&
    view.getUint32(4, true) === data.length - 8 &&
    view.getUint32(8) === 0x57415645 &&
    view.getUint32(12) === 0x666d7420 &&
    view.getUint32(16, true) === 16 &&
    view.getUint16(20, true) === 1 &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === 16000 &&
    view.getUint16(34, true) === 16 &&
    view.getUint32(36) === 0x64617461 &&
    view.getUint32(40, true) === data.length - 44
  );
}

export async function silentResponse(
  request: Request,
  options: SilentOptions,
): Promise<Response> {
  if (
    request.method !== "POST" ||
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("x-niza-mode") !== "silent"
  )
    return failure(403, "Origen no permitido");
  if (!options.key) return failure(503, "Falta la clave de la sesión");
  const type = request.headers.get("content-type")?.split(";")[0];
  if (type !== "audio/wav" && type !== "application/json")
    return failure(415, "Formato no admitido");
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
  const call = async (path: string, body: FormData | string) => {
    signal.throwIfAborted();
    const response = await (options.fetcher ?? fetch)(
      "https://api.openai.com/v1/" + path,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + options.key,
          ...(typeof body === "string"
            ? { "Content-Type": "application/json" }
            : {}),
        },
        body,
        signal,
        redirect: "error",
      },
    );
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as {
      text?: string;
      status?: string;
      output?: { type: string; content?: { type: string; text?: string }[] }[];
      usage?: { input_tokens: number; output_tokens: number };
    };
  };
  const allowed = async (kind: "audio" | "text") =>
    !options.allowed || (await options.allowed(kind));
  try {
    const visual = type === "application/json";
    const bytes = await readLimited(
      request,
      visual ? 16000 : MAX_SAMPLES * 2 + 44,
    );
    if (!bytes) return failure(413, "Orden demasiado larga");
    let transcript = "",
      boxes: Box[] = [];
    const raw = decodeURIComponent(request.headers.get("x-niza-view") ?? "");
    const view = resolvePatientTab(raw) ?? resolveSection(raw) ?? "";
    if (visual) {
      let input;
      try {
        input = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return failure(400, "Vista no válida");
      }
      if (
        typeof input?.transcript !== "string" ||
        input.transcript.length > 260 ||
        !Array.isArray(input.boxes) ||
        !input.boxes.length ||
        input.boxes.length > 180 ||
        !input.boxes.every(isBox)
      )
        return failure(400, "Controles no válidos");
      transcript = input.transcript;
      boxes = input.boxes;
    } else {
      if (!isWav(bytes)) return failure(400, "Audio no válido");
      if (!(await allowed("audio")) || !(await allowed("text")))
        return failure(429, "Límite de IA alcanzado");
      const form = new FormData();
      form.append(
        "file",
        new Blob([bytes], { type: "audio/wav" }),
        "orden.wav",
      );
      form.append("model", SPEECH_MODEL);
      form.append("languages[]", "es");
      form.append("response_format", "json");
      form.append(
        "prompt",
        "Transcribe literalmente esta orden en español de Chile. Conserva negaciones, números, el punto FDI y la palabra de activación. No completes frases.",
      );
      for (const term of [
        "Niza",
        "SpeakDent",
        "odontograma",
        "periodontograma",
        "implantología",
        "endodoncia",
        "FDI",
        "pieza",
        "señala",
        "presupuesto",
      ])
        form.append("keywords[]", term);
      await options.track?.({
        calls: 1,
        audioSeconds: (bytes.length - 44) / 32000,
      });
      const heard = await call("audio/transcriptions", form);
      transcript = heard.text?.trim() ?? "";
      if (!transcript || transcript.length > 260)
        return failure(422, "Repite una orden breve");
      if (
        !/^[¡¿\s]*(?:niza|nisa)\b/i.test(transcript) &&
        request.headers.get("x-niza-armed") !== "yes"
      )
        return failure(422, "No pude confirmar «Niza»");
    }
    if (!(await allowed("text"))) return failure(429, "Límite de IA alcanzado");
    const model = visual ? VISUAL_MODEL : ACTION_MODEL;
    const count = visual ? 1 : splitNativeSteps(transcript).length;
    if (count > MAX_NATIVE_STEPS)
      return failure(422, "Usa hasta cuatro pasos por orden");
    const item = {
      type: "object",
      additionalProperties: false,
      required: ["action", "value"],
      properties: {
        action: {
          type: "string",
          enum: visual
            ? ["visual", "none"]
            : count > 1
              ? [...SEQUENCE_ACTIONS, "none"]
              : SILENT_ACTIONS,
        },
        value: { type: "string" },
      },
    };
    const schema =
      count === 1
        ? item
        : {
            type: "object",
            additionalProperties: false,
            required: ["steps"],
            properties: {
              steps: {
                type: "array",
                minItems: count,
                maxItems: count,
                items: item,
              },
            },
          };
    await options.track?.({ calls: 1 });
    const response = await call(
      "responses",
      JSON.stringify({
        model,
        store: false,
        reasoning: { effort: "none" },
        max_output_tokens: count === 1 ? 128 : 256,
        instructions: visual ? positionInstructions : silentInstructions,
        input: JSON.stringify(
          visual ? { transcript, boxes } : { transcript, view },
        ),
        text: {
          format: {
            type: "json_schema",
            name: "niza_silent",
            strict: true,
            schema,
          },
        },
      }),
    );
    if (response.usage)
      await options.track?.({
        calls: 0,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      });
    const messages = response.output?.filter((o) => o.type === "message");
    const content = messages?.[0]?.content;
    if (
      response.status !== "completed" ||
      messages?.length !== 1 ||
      content?.length !== 1 ||
      content[0].type !== "output_text"
    )
      return failure(422, "Sin acción segura");
    const result = JSON.parse(content[0].text ?? "null");
    if (count > 1) {
      const steps: unknown = result?.steps;
      if (
        !Array.isArray(steps) ||
        steps.length !== count ||
        !steps.every(validPlan)
      )
        return failure(422, "Secuencia incompleta");
      const reply = { transcript, plan: steps[0], steps, model };
      if (!silentSequence(reply))
        return failure(422, "Secuencia ambigua o no permitida");
      return silentJson(reply);
    }
    const plan = result;
    if (
      !validPlan(plan) ||
      "steps" in plan ||
      (visual &&
        !(
          plan.action === "none" ||
          (plan.action === "visual" &&
            /^\d{1,3}$/.test(plan.value) &&
            Number(plan.value) < boxes.length)
        ))
    )
      return failure(422, "Destino no válido");
    return silentJson({ transcript, plan, model });
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (signal.aborted) return failure(504, "Tiempo de espera agotado");
    if (code === "401") return failure(401, "Revisa la clave de la API");
    if (code === "429")
      return failure(429, "Revisa el límite o saldo de la API");
    if (code === "404" || code === "403")
      return failure(502, "El proyecto no tiene acceso al modelo solicitado");
    return failure(502, "Error de la API. No se ejecutó la orden");
  }
}

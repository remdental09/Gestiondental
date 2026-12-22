import { type Host } from "./niza-native.ts";
import {
  silentSequence,
  validPlan,
  SILENT_PATH,
  MAX_SAMPLES,
  type Box,
  type SilentReply,
} from "./niza-silent.ts";
import { navigationRevision } from "./live-context-route.ts";
import { activeDialog, own, pointAt } from "./live-ui.ts";
import {
  targetList,
  isField,
  sameTarget,
  describeTarget,
} from "./niza-targets.ts";
import { resolvePatientTab, resolveSection } from "./speakdent-map.ts";

type Chunk = { samples: Float32Array; end: number };
type Word = { word?: string; start?: number; end?: number; conf: number };
export function wav(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const dv = new DataView(buffer);
  dv.setUint32(0, 0x52494646);
  dv.setUint32(4, buffer.byteLength - 8, true);
  dv.setUint32(8, 0x57415645);
  dv.setUint32(12, 0x666d7420);
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 16000, true);
  dv.setUint32(28, 32000, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  dv.setUint32(36, 0x64617461);
  dv.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    dv.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767),
      true,
    );
  return buffer;
}
// PCM reciente en RAM. El primer instante enviado es el inicio de la palabra de activación.
export class VoiceWindow {
  chunks: Chunk[] = [];
  clear() {
    this.chunks = [];
  }
  add(chunk: Chunk) {
    this.chunks.push(chunk);
    while (this.chunks.length > 340) this.chunks.shift();
  }
  slice(start: number, end: number) {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      !this.chunks.length
    )
      return null;
    const first = this.chunks[0];
    if (start < first.end - first.samples.length / 16000 - 0.02) return null;
    const out = new Float32Array(MAX_SAMPLES);
    let offset = 0;
    for (const c of this.chunks) {
      const base = c.end - c.samples.length / 16000;
      const a = Math.max(0, Math.ceil((start - base) * 16000));
      const b = Math.min(c.samples.length, Math.ceil((end - base) * 16000));
      if (b <= a) continue;
      if (offset + b - a > MAX_SAMPLES) return null;
      out.set(c.samples.subarray(a, b), offset);
      offset += b - a;
    }
    return offset >= 1600 ? wav(out.subarray(0, offset)) : null;
  }
}
function visualTargets() {
  const all = targetList({ includeResults: false });
  const items = all.map(describeTarget).filter((t) => {
    if (own(t.el) || t.el.matches("input[type=password],input[type=file]"))
      return false;
    const r = t.el.getBoundingClientRect();
    const x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    return (
      x >= 0 &&
      x < innerWidth &&
      y >= 0 &&
      y < innerHeight &&
      t.el.contains(document.elementFromPoint(x, y))
    );
  });
  const norm = (v: number, max: number) =>
    Math.round(Math.max(0, Math.min(1, v / max)) * 1000);
  const boxes: Box[] = items.map((t) => {
    const r = t.el.getBoundingClientRect();
    return [
      norm(r.left, innerWidth),
      norm(r.top, innerHeight),
      norm(r.width, innerWidth),
      norm(r.height, innerHeight),
      isField(t.el)
        ? "campo"
        : t.el.matches("[role=tab]")
          ? "pestaña"
          : "botón",
    ];
  });
  return { items, boxes };
}
type Counters = {
  aiOrders: number;
  visualOrders: number;
  aiMs: number;
  rejected: number;
  executed: number;
  recent: string[];
  heard: string;
  confidence: number;
};
export function silentListener(
  host: Host,
  stats: Counters,
  execute: (s: string) => Promise<boolean>,
) {
  const audio = new VoiceWindow();
  let active: AbortController | undefined,
    armedUntil = 0;
  function cancel() {
    armedUntil = 0;
    audio.clear();
    active?.abort();
    active = undefined;
  }
  const identity = () => {
    const screen = host.screen();
    return [
      screen?.section,
      screen?.tab,
      screen?.patientId,
      navigationRevision(),
    ].join("|");
  };
  const refuse = (reason: string) => {
    stats.rejected++;
    stats.recent = [reason, ...stats.recent].slice(0, 12);
    host.notice(reason);
  };
  async function heard(text: string, words: Word[], base: number) {
    const start = performance.now();
    const armed = start < armedUntil;
    armedUntil = 0;
    const wake = /^ni[sz]a(?: |$)/i.test(text);
    if (!wake && !armed) {
      audio.clear();
      return;
    }
    if (wake && !(words[0]?.conf >= 0.8)) {
      audio.clear();
      return refuse("Activación poco clara · repite Niza");
    }
    if (active) {
      audio.clear();
      return refuse("La orden anterior sigue en curso");
    }
    if (/^ni[sz]a$/i.test(text)) {
      armedUntil = start + 4500;
      audio.clear();
      host.notice("Te escucho · di la orden");
      return;
    }
    const clip = audio.slice(
      base + (words[0]?.start ?? NaN),
      base + (words.at(-1)?.end ?? NaN) + 0.12,
    );
    audio.clear();
    if (!clip) return refuse("Audio incompleto · repite una orden breve");
    const request = (active = new AbortController());
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(16000),
    ]);
    const key = identity(),
      dialog = activeDialog();
    const screen = host.screen();
    const view =
      resolvePatientTab(screen?.tab) ?? resolveSection(screen?.section) ?? "";
    const check = () => {
      signal.throwIfAborted();
      if (key !== identity() || activeDialog() !== dialog || document.hidden)
        throw new Error("Cambió la vista · repite la orden");
    };
    async function send(body: ArrayBuffer | string) {
      const visual = typeof body === "string";
      const response = await fetch(SILENT_PATH, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": visual ? "application/json" : "audio/wav",
          "X-Niza-Mode": "silent",
          "X-Niza-View": encodeURIComponent(view),
          "X-Niza-Armed": armed && !wake ? "yes" : "no",
        },
        signal,
        body,
      });
      check();
      const data = (await response.json()) as SilentReply & { error?: string };
      check();
      if (
        !response.ok ||
        typeof data.transcript !== "string" ||
        !validPlan(data.plan)
      )
        throw new Error(
          data.error?.slice(0, 95) || "No se recibió una orden válida",
        );
      return data;
    }
    try {
      check();
      stats.aiOrders++;
      host.notice("Transcribiendo e interpretando…");
      const reply = await send(clip);
      const { transcript, plan } = reply;
      check();
      stats.aiMs = Math.round(performance.now() - start);
      stats.heard = transcript.slice(0, 95);
      if (plan.action === "visual") {
        const { items, boxes } = visualTargets();
        if (!boxes.length || boxes.length > 180)
          return refuse("Indica el nombre o número del control");
        stats.visualOrders++;
        host.notice("Buscando el control por posición…");
        const result = await send(JSON.stringify({ transcript, boxes }));
        check();
        const index = Number(result.plan.value);
        const item = items[index];
        if (
          result.plan.action !== "visual" ||
          !/^\d+$/.test(result.plan.value) ||
          !item ||
          !sameTarget(item, targetList({ includeResults: false })) ||
          JSON.stringify(visualTargets().boxes) !== JSON.stringify(boxes)
        )
          return refuse("Posición ambigua o vista modificada");
        pointAt(item.el);
        stats.executed++;
        stats.aiMs = Math.round(performance.now() - start);
        host.notice("Escucha silenciosa");
        return true;
      }
      const command = silentSequence(reply);
      if (!command) return refuse("Orden ambigua · revisa el destino");
      check();
      return await execute("Niza " + command);
    } catch (error) {
      if (request.signal.aborted) return;
      refuse(
        signal.aborted
          ? "Tiempo agotado · orden descartada"
          : error instanceof Error && error.name === "Error"
            ? error.message
            : "Error de conexión · sin acción",
      );
    } finally {
      if (active === request) active = undefined;
    }
  }
  return { audio, cancel, heard };
}

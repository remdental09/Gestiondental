"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { estimateLiveCostMicros, GPT_LIVE_MODEL, liveUsdFromMicros, normalizeLiveUsage, type LiveUsageSeconds } from "@/lib/live-usage";

type CostSummary = {
  model: string;
  month: string;
  appEstimate: { sessions: number; finalized: number; seconds: number; activeSeconds: number; standbySeconds: number; amountUsd: number };
  officialOrganizationCost: { amountUsd: number; currency: string } | null;
  officialCostConfigured: boolean;
};
type VoiceStatus = "idle" | "starting" | "connected" | "closing" | "closed" | "unconfirmed" | "error";

const money = (amount: number, currency = "USD") => new Intl.NumberFormat("es-CL", {
  style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 6,
}).format(amount);
const duration = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
};

export function GptLivePanel() {
  const [summary, setSummary] = useState<CostSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [usage, setUsage] = useState<LiveUsageSeconds | null>(null);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef("");
  const usageRef = useRef<LiveUsageSeconds | null>(null);
  const lastReportedRef = useRef("");
  const finalizedRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const refreshSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const response = await fetch("/api/live/usage", { cache: "no-store", credentials: "same-origin" });
      const data = await response.json() as CostSummary & { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer el gasto.");
      setSummary(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el gasto.");
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  const persistUsage = useCallback(async (sessionId: string, value: LiveUsageSeconds, final: boolean, incomplete = false, reason = "") => {
    const response = await fetch("/api/live/usage", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, usage: value, final, incomplete, reason }),
    });
    if (!response.ok) throw new Error("No se pudo registrar el consumo de la sesión.");
  }, []);

  const releaseMedia = useCallback(() => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    channelRef.current?.close();
    channelRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
  }, []);

  useEffect(() => { void refreshSummary(); }, [refreshSummary]);

  useEffect(() => () => {
    const sessionId = sessionIdRef.current;
    const latest = usageRef.current;
    const channel = channelRef.current;
    if (channel?.readyState === "open") {
      try { channel.send(JSON.stringify({ type: "session.close", event_id: "speakdent_close_on_leave" })); } catch { /* transport is already closing */ }
    }
    if (sessionId && latest && !finalizedRef.current) {
      void fetch("/api/live/usage", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, usage: latest, final: false, incomplete: true, reason: "connection_lost" }),
      }).catch(() => undefined);
    }
    releaseMedia();
  }, [releaseMedia]);

  const finishSession = () => {
    const channel = channelRef.current;
    const sessionId = sessionIdRef.current;
    if (!channel || channel.readyState !== "open" || !sessionId) {
      releaseMedia();
      setVoiceStatus("unconfirmed");
      return;
    }
    setVoiceStatus("closing");
    try {
      channel.send(JSON.stringify({ type: "session.close", event_id: "speakdent_close" }));
    } catch {
      setVoiceStatus("unconfirmed");
      releaseMedia();
      return;
    }
    closeTimerRef.current = window.setTimeout(() => {
      const latest = usageRef.current;
      if (latest && sessionIdRef.current && !finalizedRef.current) {
        void persistUsage(sessionIdRef.current, latest, false, true, "connection_lost").catch(() => undefined);
      }
      releaseMedia();
      setVoiceStatus("unconfirmed");
    }, 7000);
  };

  const startSession = async () => {
    setError("");
    setUsage(null);
    usageRef.current = null;
    lastReportedRef.current = "";
    finalizedRef.current = false;
    sessionIdRef.current = "";
    setVoiceStatus("starting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no permite acceder al micrófono.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      stream.getTracks().forEach(track => peer.addTrack(track, stream));
      peer.ontrack = event => {
        if (!audioRef.current) return;
        audioRef.current.srcObject = event.streams[0];
        void audioRef.current.play().catch(() => setError("Pulsa reproducir en el audio del navegador para escuchar GPT-Live."));
      };

      const handledCalls = new Set<string>();
      const channel = peer.createDataChannel("oai-events");
      channelRef.current = channel;
      channel.addEventListener("message", event => {
        let message: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(String(event.data));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
          message = parsed as Record<string, unknown>;
        } catch { return; }

        if (message.type === "response.event") {
          const inner = message.event as {type?:string;item?:{type:string;call_id:string;name:string;arguments:string}} | undefined;
          const item = inner?.item;
          if (inner?.type === "response.output_item.done" && item?.type === "function_call" && !handledCalls.has(item.call_id)) {
            handledCalls.add(item.call_id);
            void (async () => {
              let output = "No se pudo verificar el resultado. Comprueba la ficha antes de volver a intentar.";
              try {
                const args = JSON.parse(item.arguments);
                const writeLabels: Record<string,string> = {append_clinical_evolution:"Guardar evolución",set_tooth_status:"Cambiar estado de pieza",set_tooth_surface:"Actualizar superficie dental",update_patient_contact:"Actualizar contacto",create_appointment:"Agendar cita",move_app_appointment:"Mover cita",cancel_app_appointment:"Cancelar cita"};
                const label = writeLabels[item.name];
                const approved = !!label && window.confirm(label + "\n\n" + JSON.stringify(args,null,2));
                if (label && !approved) output = "El profesional canceló el cambio.";
                else {
                  const response = await fetch("/api/live/action",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:item.name,args,approved})});
                  if (response.ok) output = JSON.stringify(await response.json());
                }
              } catch { /* report unconfirmed result */ }
              if (channel.readyState === "open") {
                channel.send(JSON.stringify({type:"response.item.create",item:{type:"function_call_output",call_id:item.call_id,output}}));
                channel.send(JSON.stringify({type:"response.create"}));
              }
            })().catch(() => setError("Se interrumpió la respuesta clínica."));
          }
        }
        if (message.type === "session.started") setVoiceStatus("connected");
        if (message.type === "error") {
          const detail = message.error && typeof message.error === "object" ? (message.error as Record<string, unknown>).message : null;
          setError(typeof detail === "string" ? detail : "GPT-Live informó un error.");
        }
        if (message.type === "session.usage.updated" || message.type === "session.closed") {
          const normalized = normalizeLiveUsage(message.usage);
          if (normalized) {
            usageRef.current = normalized;
            setUsage(normalized);
            const sessionId = sessionIdRef.current;
            const signature = [normalized.seconds, normalized.active_seconds, normalized.paused_seconds].join(":");
            const isFinal = message.type === "session.closed";
            const reason = typeof message.reason === "string" ? message.reason : "";
            if (sessionId && (signature !== lastReportedRef.current || isFinal)) {
              lastReportedRef.current = signature;
              if (isFinal) finalizedRef.current = true;
              void persistUsage(sessionId, normalized, isFinal, false, reason)
                .then(() => { if (isFinal) { releaseMedia(); setVoiceStatus("closed"); void refreshSummary(); } })
                .catch(() => {
                  if (isFinal) {
                    releaseMedia();
                    setVoiceStatus("unconfirmed");
                    setError("La sesión cerró, pero no se pudo guardar su consumo. Revisa el gasto en OpenAI Platform.");
                  }
                });
            }
          }
        }
      });
      channel.addEventListener("open", () => setVoiceStatus("starting"));
      peer.addEventListener("connectionstatechange", () => {
        if (peer.connectionState === "failed" && !finalizedRef.current) {
          const current = usageRef.current;
          const sessionId = sessionIdRef.current;
          if (current && sessionId) void persistUsage(sessionId, current, false, true, "connection_lost").catch(() => undefined);
          releaseMedia();
          setVoiceStatus("unconfirmed");
          setError("Se perdió la conexión antes de confirmar el uso final.");
        }
      });

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (peer.iceGatheringState !== "complete") {
        await new Promise<void>(resolve => {
          function finish() {
            window.clearTimeout(timer);
            peer.removeEventListener("icegatheringstatechange", checkGathering);
            resolve();
          }
          function checkGathering() {
            if (peer.iceGatheringState === "complete") finish();
          }
          const timer = window.setTimeout(finish, 8000);
          peer.addEventListener("icegatheringstatechange", checkGathering);
          checkGathering();
        });
      }
      const response = await fetch("/api/live/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sdp: peer.localDescription?.sdp }),
      });
      const data = await response.json() as { sessionId?: string; sdp?: string; error?: string };
      if (!response.ok || !data.sessionId || !data.sdp) throw new Error(data.error || "No se pudo iniciar GPT-Live.");
      sessionIdRef.current = data.sessionId;
      await peer.setRemoteDescription({ type: "answer", sdp: data.sdp });
    } catch (cause) {
      releaseMedia();
      setVoiceStatus("error");
      setError(cause instanceof Error ? cause.message : "No se pudo iniciar GPT-Live.");
    }
  };

  const activeSeconds = usage?.active_seconds ?? usage?.seconds ?? 0;
  const standbySeconds = usage?.paused_seconds ?? 0;
  const liveEstimate = liveUsdFromMicros(estimateLiveCostMicros(activeSeconds, standbySeconds));
  const statusLabel: Record<VoiceStatus, string> = {
    idle: "Listo para probar",
    starting: "Conectando con GPT-Live…",
    connected: "GPT-Live está escuchando",
    closing: "Cerrando y confirmando el consumo…",
    closed: "Sesión cerrada y consumo registrado",
    unconfirmed: "Cierre sin confirmación final",
    error: "No se pudo iniciar la sesión",
  };

  return (
    <section className="space-y-4 rounded-xl border border-[#e2dfea] bg-white p-5" aria-labelledby="gpt-live-title" data-testid="gpt-live-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="gpt-live-title" className="text-lg font-semibold text-[#2b2540]">GPT-Live 1.1 · consumo</h2>
          <p className="mt-1 text-sm text-[#6b6a7c]">Consulta fichas, historial clínico y agenda por voz. Revisa y confirma en pantalla antes de guardar cambios.</p>
        </div>
        <button type="button" onClick={() => void refreshSummary()} disabled={loadingSummary} className="rounded-lg border border-[#d9d5e4] px-3 py-2 text-sm font-medium text-[#473a6d] disabled:opacity-50">
          {loadingSummary ? "Actualizando…" : "Actualizar gasto"}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-[#f7f6fa] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6a7c]">Estimación de SpeakDent · {summary?.month ?? "mes en curso"}</p>
          <p className="mt-1 text-2xl font-semibold text-[#2b2540]">{money(summary?.appEstimate.amountUsd ?? 0)}</p>
          <p className="mt-1 text-xs text-[#6b6a7c]">{summary?.appEstimate.sessions ?? 0} sesiones · {duration(summary?.appEstimate.seconds ?? 0)} facturables</p>
        </div>
        <div className="rounded-lg border border-[#e2dfea] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6a7c]">Gasto oficial de la organización</p>
          <p className="mt-1 text-2xl font-semibold text-[#2b2540]">
            {summary?.officialOrganizationCost ? money(summary.officialOrganizationCost.amountUsd, summary.officialOrganizationCost.currency.toUpperCase()) : "Pendiente de conectar"}
          </p>
          <p className="mt-1 text-xs text-[#6b6a7c]">
            {summary?.officialOrganizationCost
              ? "OpenAI Platform · " + GPT_LIVE_MODEL + " · costo reportado para el mes"
              : summary?.officialCostConfigured
                ? "No se pudo consultar el costo oficial; revisa la clave Admin API."
                : "Configura OPENAI_ADMIN_KEY como secreto del Worker para consultar Usage & Costs."}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {voiceStatus === "connected" || voiceStatus === "closing"
          ? <button type="button" onClick={finishSession} disabled={voiceStatus === "closing"} className="rounded-lg bg-[#b42332] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">Finalizar conversación</button>
          : <button type="button" onClick={() => void startSession()} disabled={voiceStatus === "starting"} className="rounded-lg bg-[#473a6d] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">Iniciar asistente de voz</button>}
        <span className="text-sm text-[#4f4e62]" role="status" aria-live="polite">{statusLabel[voiceStatus]}</span>
        {usage && <span className="text-sm font-medium text-[#473a6d]">{duration(usage.seconds)} · estimado {money(liveEstimate)}</span>}
      </div>

      {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
      {summary && <p className="text-xs leading-5 text-[#6b6a7c]">Tarifa publicada: US$0,05/min activa y US$0,02/min en espera. La estimación de SpeakDent usa el evento de uso final de la sesión; el costo oficial puede tardar en aparecer. El uso de herramientas o de un modelo backend se factura aparte.</p>}
      <audio ref={audioRef} autoPlay playsInline className="sr-only" aria-label="Audio de GPT-Live" />
    </section>
  );
}

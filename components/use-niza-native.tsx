import { NizaControlGuide } from "./niza-control-guide";
import { useState, useEffect, useRef } from "react";
import { listenLocal } from "../lib/niza-audio";
import { assistedTrial, trialOnly, type Host } from "../lib/niza-native";

export function useNizaNative(
  desktop: boolean,
  ready: boolean,
  live: boolean,
  host: Omit<Host, "notice">,
) {
  const [enabled, setEnabled] = useState(false);
  const [, refresh] = useState(0);
  const [assisted, setAssisted] = useState(assistedTrial);
  const [wanted, setWanted] = useState(false);
  const [notice, setNotice] = useState("");
  const current = useRef(host);
  current.current = host;
  const session = useRef<ReturnType<typeof listenLocal> | null>(null);
  const totals = useRef({
    liveRequests: 0,
    aiOrders: 0,
    visualOrders: 0,
    aiMs: 0,
    unintended: 0,
    executed: 0,
    rejected: 0,
    withoutWake: 0,
    recent: [] as string[],
    maxQueueMs: 0,
    overloads: 0,
    recognitionMs: 0,
    executionMs: 0,
    errors: 0,
  });
  useEffect(() => {
    try {
      setEnabled(
        desktop && (trialOnly || localStorage.getItem("niza.native") === "1"),
      );
    } catch {
      setEnabled(false);
    }
  }, [desktop]);
  const active = enabled && wanted && ready;
  function pause() {
    const s = session.current;
    if (!s) return;
    session.current = null;
    s.close();
    if (trialOnly)
      totals.current.recent = [
        ...s.stats.recent,
        ...totals.current.recent,
      ].slice(0, 12);
    totals.current.aiOrders += s.stats.aiOrders;
    totals.current.visualOrders += s.stats.visualOrders;
    totals.current.aiMs = s.stats.aiMs;
    totals.current.recognitionMs = s.stats.recognitionMs;
    totals.current.executionMs = s.stats.executionMs;
    totals.current.maxQueueMs = Math.max(
      totals.current.maxQueueMs,
      s.stats.maxQueueMs,
    );
    totals.current.overloads += s.stats.overloads;
    for (const key of [
      "executed",
      "rejected",
      "withoutWake",
      "errors",
    ] as const)
      totals.current[key] += s.stats[key];
  }
  useEffect(() => {
    if (!active) return;
    session.current = listenLocal(
      {
        assisted,
        patients: () => current.current.patients?.() ?? [],
        notice: (message) => {
          setNotice(message);
          refresh((n) => n + 1);
        },
        screen: () => current.current.screen(),
        blocked: () => current.current.blocked(),
        navigate: (n) => current.current.navigate(n),
        live: () => {
          totals.current.liveRequests++;
          pause();
          current.current.live();
        },
      },
      () => {
        setWanted(false);
        setNotice("Error local · revisa modelo y micrófono");
      },
    );
    return pause;
  }, [active, assisted]);
  const meter = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    if (!trialOnly || !active) return;
    const update = window.setInterval(() => {
      if (meter.current)
        meter.current.value = Math.sqrt(session.current?.stats.peak ?? 0);
    }, 150);
    return () => clearInterval(update);
  }, [active]);
  const stats = session.current?.stats;
  const recent = [...(stats?.recent ?? []), ...totals.current.recent].slice(
    0,
    12,
  );
  const control = enabled && (
    <div
      data-testid="gpt-live-native"
      className="flex flex-wrap items-center gap-1 rounded-xl bg-white p-1 text-xs text-[#473a6d] shadow"
    >
      {(!trialOnly || assistedTrial) && (
        <div className="w-full">
          <label>
            <input
              type="checkbox"
              checked={assisted}
              disabled={wanted || live}
              onChange={(e) => setAssisted(e.target.checked)}
            />{" "}
            IA silenciosa
          </label>
          {assisted && (
            <p>
              Al decir «Niza», la orden se envía a OpenAI. Transcribe + Luna ·
              Terra para posición. API de pago, sin voz de respuesta.
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        disabled={!ready && !wanted}
        aria-pressed={wanted}
        onClick={() => {
          pause();
          setNotice("");
          setWanted(!wanted);
        }}
        className="px-2 py-1"
      >
        {live
          ? "GPT Live · minutos"
          : active
            ? assisted
              ? "IA · apagar"
              : "Local · apagar"
            : wanted
              ? "Local en pausa"
              : assisted
                ? "Activar micrófono con IA"
                : trialOnly
                  ? "Activar micrófono local"
                  : "Local · micrófono apagado"}
      </button>
      {active && (
        <button
          type="button"
          className="rounded-lg bg-red-700 px-2 py-1 text-white"
          onClick={() => session.current?.stop()}
        >
          Detener
        </button>
      )}
      <span role="status">{ready && notice}</span>
      {trialOnly && active && stats?.microphone && (
        <div className="w-full min-w-0 break-words">
          {stats.microphone}
          <meter
            ref={meter}
            className="w-full"
            aria-label="Nivel de micrófono"
            min="0"
            max="1"
          />
        </div>
      )}
      {trialOnly && active && stats?.heard && (
        <p className="w-full text-xs">
          {assisted ? "Acción" : "Oí"} «{stats.heard}»{" "}
          {!assisted && <>· confianza mínima {stats.confidence}%</>}
        </p>
      )}
      <details>
        <summary>Uso</summary>
        {(assisted || totals.current.aiOrders > 0) && (
          <p>
            Órdenes a la API {totals.current.aiOrders + (stats?.aiOrders ?? 0)}{" "}
            · Terra {totals.current.visualOrders + (stats?.visualOrders ?? 0)} ·
            última espera {stats?.aiMs ?? totals.current.aiMs} ms
          </p>
        )}
        <p>
          {assisted ? "Ejecutadas" : "Locales"}{" "}
          {totals.current.executed + (stats?.executed ?? 0)} · rechazadas{" "}
          {totals.current.rejected + (stats?.rejected ?? 0)} · errores{" "}
          {totals.current.errors + (stats?.errors ?? 0)} · solicitudes Live{" "}
          {totals.current.liveRequests}
        </p>
        {trialOnly && (
          <p>
            Rechazos sin «Niza» inicial ni activación previa ·{" "}
            {totals.current.withoutWake + (stats?.withoutWake ?? 0)}
          </p>
        )}
        {trialOnly && !!recent.length && (
          <div
            className="break-words"
            style={{ maxHeight: "22vh", overflowY: "auto" }}
          >
            <strong>Últimas órdenes y rechazos de esta página</strong>
            <ol>
              {recent.map((entry, i) => (
                <li key={i}>{entry}</li>
              ))}
            </ol>
          </div>
        )}
        <p>
          Fin de voz → resultado ≈{" "}
          {stats?.recognitionMs ?? totals.current.recognitionMs} ms · ejecución{" "}
          {stats?.executionMs ?? totals.current.executionMs} ms
        </p>
        <p>
          Demora máxima de audio{" "}
          {Math.max(stats?.maxQueueMs ?? 0, totals.current.maxQueueMs)} ms ·
          descartes por sobrecarga{" "}
          {(stats?.overloads ?? 0) + totals.current.overloads}
        </p>
        <button
          type="button"
          onClick={() => {
            totals.current.unintended++;
            session.current?.stop();
            setNotice(
              "Activaciones involuntarias reportadas " +
                totals.current.unintended,
            );
          }}
        >
          Reportar activación involuntaria
        </button>
      </details>
      <NizaControlGuide />
    </div>
  );
  return { active, control, pause };
}

"use client";

import { useEffect, useState } from "react";
import { chileTime, CLIENT_REFRESH_MS, formatBtc, formatDolar, formatUf, INDICADORES_EVENT, INDICADORES_KEY, indicadoresVisible, isItemStale, mergeIndicadores, readAt, type Indicador, type Indicadores } from "@/lib/indicadores";

const LAST_KEY = "indicadores.ultimo";

const readVisible = () => { try { return indicadoresVisible(window.localStorage.getItem(INDICADORES_KEY)); } catch { return true; } };

/** Muestra u oculta el indicador en este navegador y avisa al encabezado sin recargar. */
export function setIndicadoresVisible(visible: boolean) {
  try { window.localStorage.setItem(INDICADORES_KEY, visible ? "si" : "no"); } catch { /* sin almacenamiento: vale por esta vez */ }
  window.dispatchEvent(new CustomEvent(INDICADORES_EVENT, { detail: visible }));
}

export function useIndicadoresVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(readVisible());
    const onChange = (event: Event) => setVisible(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(INDICADORES_EVENT, onChange);
    return () => window.removeEventListener(INDICADORES_EVENT, onChange);
  }, []);
  return visible;
}

/** UF, dólar y bitcoin en pequeño, en la esquina del encabezado. Se refresca solo cada 5 minutos y al volver a la pestaña. */
export function IndicadoresTicker({ portada = false }: { portada?: boolean } = {}) {
  const configured = useIndicadoresVisible();
  // En la pantalla del micrófono se muestran siempre; en el encabezado, según el interruptor de Configuración.
  const visible = portada || configured;
  const [data, setData] = useState<Indicadores | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Por qué no hay valores (se muestra al pasar el mouse), para que el indicador nunca desaparezca sin explicación.
  const [problem, setProblem] = useState("");
  const [showProblem, setShowProblem] = useState(false);

  useEffect(() => {
    if (!visible) return;
    try { const saved = JSON.parse(window.localStorage.getItem(LAST_KEY) || "null") as Indicadores | null; if (saved?.consultado) setData(saved); } catch { /* sin copia previa */ }
    let alive = true;
    const load = async () => {
      setNow(Date.now());
      try {
        const response = await fetch("/api/indicadores", { cache: "no-store" });
        const body = await response.json().catch(() => null) as (Indicadores & { error?: string }) | null;
        if (!alive) return;
        if (!response.ok || !body?.consultado) { setProblem(response.status === 401 ? "" : `${body?.error ?? `Error ${response.status}`}${body?.errores?.length ? ` (${body.errores.join("; ")})` : ""}`); return; }
        setProblem("");
        const next = body;
        if (!alive || !next?.consultado) return;
        // Si el servidor trae solo algunos valores, se conservan los anteriores de este navegador (con su propia hora).
        setData(previous => {
          const merged = mergeIndicadores(previous, next);
          try { window.localStorage.setItem(LAST_KEY, JSON.stringify(merged)); } catch { /* sin almacenamiento */ }
          return merged;
        });
      } catch { if (alive) setProblem("Sin conexión."); /* queda el último valor, atenuado */ }
    };
    void load();
    const timer = window.setInterval(load, CLIENT_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [visible]);

  if (!visible) return null;
  if (!data) return problem ? (
    <p data-testid="indicadores" data-estado="sin-datos" title={`UF, dólar y bitcoin no disponibles por ahora: ${problem} Se reintenta solo.`} onClick={() => setShowProblem(open => !open)}
      className="order-last flex w-full cursor-help flex-wrap justify-end gap-x-2 text-[11px] leading-tight text-[#6e6b7b] opacity-60 md:order-none md:w-auto md:shrink-0 md:flex-col md:items-end md:gap-0 min-[1700px]:flex-row min-[1700px]:gap-x-2 print:hidden">
      <span className="whitespace-nowrap"><span className="font-semibold uppercase tracking-wide">UF</span> —</span>
      <span className="whitespace-nowrap"><span className="font-semibold uppercase tracking-wide">Dólar</span> —</span>
      <span className="whitespace-nowrap"><span className="font-semibold uppercase tracking-wide">BTC</span> —</span>
      {showProblem && <span className="basis-full text-right" data-testid="indicadores-problema">No disponibles: {problem}</span>}
    </p>
  ) : null;
  const entries: Array<[string, Indicador | null, (valor: number) => string]> = [["UF", data.uf, formatUf], ["Dólar", data.dolar, formatDolar], ["BTC", data.btc, formatBtc]];
  const items = entries.filter((entry): entry is [string, Indicador, (valor: number) => string] => Boolean(entry[1]))
    .map(([label, item, format]) => ({ label, value: format(item.valor), stale: isItemStale(item, data, now), at: readAt(item, data) }));
  if (!items.length) return null;
  const oldest = items.filter(item => item.stale).map(item => item.at).sort()[0];
  const time = chileTime(oldest ?? data.consultado);
  const title = `UF y dólar del día; bitcoin en dólares. Actualizado ${time} (hora de Chile). Fuentes: ${data.fuentes.join(", ") || "—"}.${problem ? ` Último intento: ${problem}` : ""} Se puede ocultar en Configuración.`;
  return (
    <p data-testid="indicadores" title={title} aria-label={`Indicadores: ${items.map(item => `${item.label} ${item.value}`).join(", ")}. Actualizado ${time}.`}
      className={portada ? "flex w-full flex-wrap justify-center gap-x-3 text-sm leading-tight tabular-nums text-[#5d5a6e] print:hidden" : `order-last flex w-full flex-wrap justify-end gap-x-2 text-[11px] leading-tight tabular-nums text-[#6e6b7b] md:order-none md:w-auto md:shrink-0 md:flex-col md:items-end md:gap-0 min-[1700px]:flex-row min-[1700px]:items-center min-[1700px]:gap-x-2 print:hidden`}>
      {items.map(item => <span key={item.label} className={`whitespace-nowrap ${item.stale ? "opacity-60" : ""}`}><span className="font-semibold uppercase tracking-wide">{item.label}</span> {item.value}</span>)}
      {oldest && <span className="whitespace-nowrap italic opacity-60" data-testid="indicadores-desactualizado">act. {time}</span>}
    </p>
  );
}

/** Temperatura actual de la ciudad de la clínica, para la pantalla del micrófono. Se refresca cada 10 minutos. */
export function ClimaChip() {
  const [clima, setClima] = useState<{ city: string; text: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/clima", { cache: "no-store" });
        const body = await response.json().catch(() => null) as { city?: string; text?: string } | null;
        if (alive && response.ok && body?.city && body.text) setClima({ city: body.city, text: body.text });
      } catch { /* sin conexión: queda lo último */ }
    };
    void load();
    const timer = window.setInterval(load, 10 * 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  if (!clima) return null;
  return <p className="text-sm text-[#5d5a6e]" data-testid="niza-clima" title="Temperatura actual de la ciudad de la clínica (Configuración → Clínica)"><span className="font-semibold">{clima.city}</span> {clima.text}</p>;
}

/** Configuración: interruptor para mostrar u ocultar los indicadores en este navegador. */
export function IndicadoresSetting() {
  const visible = useIndicadoresVisible();
  return (
    <section className="rounded-xl bg-white p-5" data-testid="indicadores-config">
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-semibold text-[#37353e]">Mostrar UF, dólar y bitcoin</span>
          <span className="block text-xs text-[#6e6b7b]">En pequeño, arriba a la derecha. Se actualiza solo cada 5 minutos. Solo en este navegador.</span>
        </span>
        <input type="checkbox" className="size-5 shrink-0 accent-[#594775]" checked={visible} onChange={event => setIndicadoresVisible(event.target.checked)} data-testid="indicadores-toggle"/>
      </label>
    </section>
  );
}

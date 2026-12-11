"use client";

import { useEffect, useState } from "react";
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CLIMA_EVENT, CLIMA_KEY, climaVisible, describeCode, formatTemperature, shortTemperature, uvLabel, type Cielo, type Tiempo } from "@/lib/clima";
import { chileTime } from "@/lib/indicadores";

type Clima = Tiempo & { city: string; consultado?: string };

const LAST_KEY = "clima.ultimo";
const REFRESH_MS = 10 * 60_000;

const readVisible = () => { try { return climaVisible(window.localStorage.getItem(CLIMA_KEY)); } catch { return true; } };

/** Muestra u oculta el clima del encabezado en este navegador, sin recargar. */
export function setClimaVisible(visible: boolean) {
  try { window.localStorage.setItem(CLIMA_KEY, visible ? "si" : "no"); } catch { /* sin almacenamiento: vale por esta vez */ }
  window.dispatchEvent(new CustomEvent(CLIMA_EVENT, { detail: visible }));
}

export function useClimaVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(readVisible());
    const onChange = (event: Event) => setVisible(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(CLIMA_EVENT, onChange);
    return () => window.removeEventListener(CLIMA_EVENT, onChange);
  }, []);
  return visible;
}

const ICONS: Record<Cielo, LucideIcon> = {
  despejado: Sun, parcial: CloudSun, nublado: Cloud, niebla: CloudFog, llovizna: CloudDrizzle, lluvia: CloudRain, nieve: CloudSnow, tormenta: CloudLightning,
};
const iconFor = (cielo: Cielo, isDay: boolean): LucideIcon => !isDay && cielo === "despejado" ? Moon : !isDay && cielo === "parcial" ? CloudMoon : ICONS[cielo];

/**
 * Clima en el encabezado, para quien trabaja sin ventana: ícono del cielo y temperatura.
 * Al tocarlo se abre el detalle del día. Se refresca cada 10 minutos y al volver a la pestaña.
 */
export function ClimaEncabezado({ footnote }: { footnote?: string }) {
  const visible = useClimaVisible();
  const [clima, setClima] = useState<Clima | null>(null);

  useEffect(() => {
    if (!visible) return;
    try { const saved = JSON.parse(window.localStorage.getItem(LAST_KEY) || "null") as Clima | null; if (saved?.city && typeof saved.temperature === "number") setClima(saved); } catch { /* sin copia previa */ }
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/clima", { cache: "no-store" });
        const body = await response.json().catch(() => null) as Clima | null;
        if (!alive || !response.ok || !body?.city || typeof body.temperature !== "number") return;
        setClima(body);
        try { window.localStorage.setItem(LAST_KEY, JSON.stringify(body)); } catch { /* sin almacenamiento */ }
      } catch { /* sin conexión: queda lo último */ }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [visible]);

  if (!visible || !clima) return null;
  const { cielo, texto } = describeCode(clima.code ?? null);
  const Icon = iconFor(cielo, clima.isDay !== false);
  const rows: Array<[string, string]> = [
    ...(clima.apparent != null ? [["Sensación térmica", formatTemperature(clima.apparent)] as [string, string]] : []),
    ...(clima.max != null && clima.min != null ? [["Hoy", `máx. ${formatTemperature(clima.max)} · mín. ${formatTemperature(clima.min)}`] as [string, string]] : []),
    ...(clima.rainChance != null ? [["Probabilidad de lluvia", `${Math.round(clima.rainChance)} %`] as [string, string]] : []),
    ...(clima.humidity != null ? [["Humedad", `${Math.round(clima.humidity)} %`] as [string, string]] : []),
    ...(clima.wind != null ? [["Viento", `${Math.round(clima.wind)} km/h`] as [string, string]] : []),
    ...(clima.uv != null ? [["Índice UV máximo", `${Math.round(clima.uv)} (${uvLabel(clima.uv)})`] as [string, string]] : []),
    ...(clima.sunset ? [["Puesta de sol", clima.sunset] as [string, string]] : []),
  ];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="clima-encabezado" aria-label={`Clima en ${clima.city}: ${texto}, ${formatTemperature(clima.temperature)}. Ver detalle`} title={`${clima.city}: ${texto}, ${formatTemperature(clima.temperature)}`}
          className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-1.5 text-sm font-semibold tabular-nums text-[#594775] hover:bg-[#efe9e3] print:hidden">
          <Icon className="size-5 shrink-0" aria-hidden="true"/>{shortTemperature(clima.temperature)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4" data-testid="clima-detalle">
        <div className="flex items-center gap-3">
          <Icon className="size-9 shrink-0 text-[#594775]" aria-hidden="true"/>
          <div className="min-w-0">
            <p className="text-2xl font-semibold leading-none tabular-nums text-[#37353e]">{formatTemperature(clima.temperature)}</p>
            <p className="mt-1 text-sm leading-snug text-[#5d5a6e]">{texto}</p>
            <p className="break-words text-sm font-semibold leading-snug text-[#37353e]">{clima.city}</p>
          </div>
        </div>
        {rows.length > 0 && <dl className="mt-3 space-y-1 border-t border-[#efe9e3] pt-3 text-sm">
          {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-[#6e6b7b]">{label}</dt><dd className="text-right font-medium tabular-nums text-[#37353e]">{value}</dd></div>)}
        </dl>}
        <p className="mt-3 text-[11px] leading-snug text-[#6e6b7b]">
          {clima.consultado ? `Consultado a las ${chileTime(clima.consultado)} · ` : ""}Open-Meteo. La ciudad es la de Configuración → Clínica. Se puede ocultar en Configuración.
        </p>
        {footnote && <p className="mt-1 text-[11px] text-[#6e6b7b]" data-testid="clima-version">{footnote}</p>}
      </PopoverContent>
    </Popover>
  );
}

/** Configuración: interruptor para mostrar u ocultar el clima en este navegador. */
export function ClimaSetting() {
  const visible = useClimaVisible();
  return (
    <section className="rounded-xl bg-white p-5" data-testid="clima-config">
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-semibold text-[#37353e]">Mostrar el clima</span>
          <span className="block text-xs text-[#6e6b7b]">Ícono y temperatura arriba a la derecha; al tocarlo, el detalle del día. Solo en este navegador.</span>
        </span>
        <input type="checkbox" className="size-5 shrink-0 accent-[#594775]" checked={visible} onChange={event => setClimaVisible(event.target.checked)} data-testid="clima-toggle"/>
      </label>
    </section>
  );
}

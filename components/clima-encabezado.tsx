"use client";

import { useEffect, useState } from "react";
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudOff, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cargarClima, CLIMA_EVENT, CLIMA_KEY, CLIMA_RECARGAR_EVENT, climaVisible, copiaVigente, describeCode, formatTemperature, shortTemperature, uvLabel, type Cielo, type ClimaCiudad } from "@/lib/clima";
import { chileTime } from "@/lib/indicadores";

const LAST_KEY = "clima.ultimo";
const REFRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;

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
 * Clima en el encabezado, para quien trabaja sin ventana: ícono del cielo, temperatura y, desde tablet, la ciudad.
 * Al tocarlo se abre el detalle del día. Se refresca cada 10 minutos y al volver a la pestaña.
 */
export function ClimaEncabezado({ footnote, onEditCity }: { footnote?: string; onEditCity?: () => void }) {
  const visible = useClimaVisible();
  const [clima, setClima] = useState<ClimaCiudad | null>(null);
  // Por qué no hay temperatura: el clima nunca desaparece del encabezado sin explicación.
  const [problem, setProblem] = useState<{ texto: string; ciudad: boolean } | null>(null);

  useEffect(() => {
    if (!visible) return;
    try { const saved = JSON.parse(window.localStorage.getItem(LAST_KEY) || "null") as ClimaCiudad | null; if (saved?.city && typeof saved.temperature === "number" && copiaVigente(saved.consultado)) setClima(saved); } catch { /* sin copia previa */ }
    let alive = true;
    let timer = 0;
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      window.clearTimeout(timer);
      const result = await cargarClima();
      if (!alive || mine !== turn) return;
      if ("clima" in result) {
        setClima(result.clima);
        setProblem(null);
        try { window.localStorage.setItem(LAST_KEY, JSON.stringify(result.clima)); } catch { /* sin almacenamiento */ }
      } else {
        // Un corte conserva la última lectura vigente; una ciudad que no existe no puede mostrar la anterior.
        setClima(previous => !result.ciudadNoEncontrada && copiaVigente(previous?.consultado) ? previous : null);
        setProblem({ texto: result.problema, ciudad: Boolean(result.ciudadNoEncontrada) });
      }
      timer = window.setTimeout(load, "clima" in result || result.ciudadNoEncontrada ? REFRESH_MS : RETRY_MS);
    };
    void load();
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    const onReload = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CLIMA_RECARGAR_EVENT, onReload);
    return () => { alive = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(CLIMA_RECARGAR_EVENT, onReload); };
  }, [visible]);

  if (!visible) return null;
  if (!clima) return problem ? (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="clima-encabezado" data-estado="sin-datos" aria-label={`Clima no disponible: ${problem.texto} Ver detalle`} title={`Clima no disponible: ${problem.texto}`}
          className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-1.5 text-sm font-semibold text-[#6e6b7b] hover:bg-[#efe9e3] print:hidden">
          <CloudOff className="size-5 shrink-0" aria-hidden="true"/>—
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4 text-sm" data-testid="clima-detalle">
        <p className="font-semibold text-[#37353e]">Clima no disponible</p>
        <p className="mt-1 break-words text-[#5d5a6e]">{problem.texto} {problem.ciudad ? "Revisa cómo está escrita en los datos de la clínica." : "Se reintenta solo."}</p>
        {problem.ciudad && onEditCity && <button type="button" onClick={onEditCity} data-testid="clima-corregir-ciudad" className="mt-3 min-h-10 rounded-lg border border-[#e9e0d8] px-3 font-semibold text-[#594775] hover:bg-[#efe9e3]">Corregir la ciudad</button>}
        {footnote && <p className="mt-3 text-[11px] text-[#6e6b7b]" data-testid="clima-version">{footnote}</p>}
      </PopoverContent>
    </Popover>
  ) : null;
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
          className="flex min-h-10 shrink-0 flex-col items-center justify-center rounded-lg px-1.5 text-sm font-semibold leading-tight tabular-nums text-[#594775] hover:bg-[#efe9e3] print:hidden">
          <span className="flex items-center gap-1"><Icon className="size-5 shrink-0" aria-hidden="true"/>{shortTemperature(clima.temperature)}</span>
          <span className="hidden max-w-[4.5rem] truncate text-[11px] font-medium leading-tight text-[#6e6b7b] md:block min-[1360px]:max-w-[7rem]" data-testid="clima-ciudad">{clima.city}</span>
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
          <span className="block text-xs text-[#6e6b7b]">Temperatura y ciudad arriba a la derecha; al tocarlo, el detalle del día. Solo en este navegador.</span>
        </span>
        <input type="checkbox" className="size-5 shrink-0 accent-[#594775]" checked={visible} onChange={event => setClimaVisible(event.target.checked)} data-testid="clima-toggle"/>
      </label>
    </section>
  );
}

/**
 * Indicadores económicos para la esquina de la app: UF, dólar observado y bitcoin.
 * Solo se consultan fuentes públicas sin clave; nunca se envía nada del espacio ni de pacientes.
 * UF y dólar: mindicador.cl (respaldo findic.cl). Bitcoin: CoinGecko (respaldo Binance, solo en dólares).
 */

/** `leido`: cuándo se obtuvo este valor de su fuente (cada indicador lleva la suya, para atenuar solo el que quedó viejo). */
export type Indicador = { valor: number; fecha: string | null; leido?: string };
export type Indicadores = { uf: Indicador | null; dolar: Indicador | null; btc: Indicador | null; consultado: string; fuentes: string[] };

export const MINDICADOR_URL = "https://mindicador.cl/api";
export const FINDIC_UF_URL = "https://findic.cl/api/uf";
export const FINDIC_DOLAR_URL = "https://findic.cl/api/dolar";
export const COINGECKO_URL = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_last_updated_at=true";
export const BINANCE_URL = "https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT";

/** Cuánto vale la copia en el servidor y cada cuánto la pide el navegador. */
export const SERVER_TTL_MS = 5 * 60_000;
export const CLIENT_REFRESH_MS = 5 * 60_000;
/** Si la última lectura buena tiene más de esto, se muestra atenuada con su hora. */
export const STALE_AFTER_MS = 20 * 60_000;

const positive = (value: unknown) => { const n = typeof value === "string" ? Number(value) : value; return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null; };
const isoDay = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);

/** mindicador.cl/api → { uf: { valor, fecha }, dolar: { valor, fecha }, … } */
export function parseMindicador(data: unknown): { uf: Indicador | null; dolar: Indicador | null } {
  const root = record(data);
  const pick = (key: string): Indicador | null => {
    const item = record(root?.[key]);
    const valor = positive(item?.valor);
    return valor ? { valor, fecha: isoDay(item?.fecha) } : null;
  };
  return { uf: pick("uf"), dolar: pick("dolar") };
}

/** findic.cl/api/uf (o /dolar) → { serie: [{ fecha, valor }, …] }, el más reciente primero. */
export function parseFindic(data: unknown): Indicador | null {
  const serie = record(data)?.serie;
  if (!Array.isArray(serie)) return null;
  const latest = serie.map(record).filter(Boolean).map(item => ({ valor: positive(item!.valor), fecha: isoDay(item!.fecha) })).filter((item): item is { valor: number; fecha: string | null } => item.valor !== null)
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))[0];
  return latest ?? null;
}

/** CoinGecko → { bitcoin: { usd, last_updated_at } } */
export function parseCoinGecko(data: unknown): Indicador | null {
  const btc = record(record(data)?.bitcoin);
  const valor = positive(btc?.usd);
  const seconds = positive(btc?.last_updated_at);
  return valor ? { valor, fecha: seconds ? new Date(seconds * 1000).toISOString() : null } : null;
}

/** Binance → { symbol: "BTCUSDT", price: "97000.12" } */
export function parseBinance(data: unknown): Indicador | null {
  const root = record(data);
  const valor = root?.symbol === "BTCUSDT" ? positive(root.price) : null;
  return valor ? { valor, fecha: null } : null;
}

type Fetcher = (url: string) => Promise<unknown>;

/** Pide cada fuente con su respaldo; una fuente caída no tumba a las demás. */
export async function fetchIndicadores(get: Fetcher, now = new Date()): Promise<Indicadores> {
  const safe = (url: string) => get(url).catch(() => null);
  const fuentes: string[] = [];
  const [mindicador, gecko] = await Promise.all([safe(MINDICADOR_URL), safe(COINGECKO_URL)]);
  let { uf, dolar } = parseMindicador(mindicador);
  if (uf || dolar) fuentes.push("mindicador.cl");
  if (!uf || !dolar) {
    const [findicUf, findicDolar] = await Promise.all([uf ? null : safe(FINDIC_UF_URL), dolar ? null : safe(FINDIC_DOLAR_URL)]);
    const backupUf = uf ? null : parseFindic(findicUf), backupDolar = dolar ? null : parseFindic(findicDolar);
    if (backupUf || backupDolar) fuentes.push("findic.cl");
    uf = uf ?? backupUf; dolar = dolar ?? backupDolar;
  }
  let btc = parseCoinGecko(gecko);
  if (btc) fuentes.push("CoinGecko");
  else { btc = parseBinance(await safe(BINANCE_URL)); if (btc) fuentes.push("Binance"); }
  const leido = now.toISOString();
  const stamp = (item: Indicador | null) => (item ? { ...item, leido } : null);
  return { uf: stamp(uf), dolar: stamp(dolar), btc: stamp(btc), consultado: leido, fuentes };
}

/** Une una lectura nueva con la anterior: si una fuente falla, se conserva su último valor bueno. */
export function mergeIndicadores(previous: Indicadores | null, next: Indicadores): Indicadores {
  if (!previous) return next;
  // Si no llegó nada nuevo, la hora de consulta sigue siendo la de la última lectura buena (así se ve atenuado).
  if (!next.uf && !next.dolar && !next.btc) return previous;
  return { ...next, uf: next.uf ?? previous.uf, dolar: next.dolar ?? previous.dolar, btc: next.btc ?? previous.btc, fuentes: [...new Set([...next.fuentes, ...previous.fuentes])] };
}

const clp = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
const clpDecimals = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** «$39.643» (UF con pesos enteros), «$948» (dólar), «US$97.215» (bitcoin). */
export const formatUf = (valor: number) => `$${clp.format(valor)}`;
export const formatDolar = (valor: number) => (valor < 100 ? `$${clpDecimals.format(valor)}` : `$${clp.format(valor)}`);
export const formatBtc = (valor: number) => `US$${clp.format(valor)}`;

/** Hora de Chile «14:05». */
export const chileTime = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export const isStale = (data: Pick<Indicadores, "consultado"> | null, now = Date.now()) => !data || now - Date.parse(data.consultado) > STALE_AFTER_MS;
/** Hora en que se leyó este valor (las copias antiguas sin `leido` usan la hora de la consulta completa). */
export const readAt = (item: Indicador, data: Pick<Indicadores, "consultado">) => item.leido ?? data.consultado;
export const isItemStale = (item: Indicador, data: Pick<Indicadores, "consultado">, now = Date.now()) => now - Date.parse(readAt(item, data)) > STALE_AFTER_MS;

/** Preferencia por navegador: mostrar (por defecto) u ocultar el indicador. */
export const INDICADORES_KEY = "indicadores.visible";
export const INDICADORES_EVENT = "indicadores:visible";
export const indicadoresVisible = (stored: string | null) => stored !== "no";

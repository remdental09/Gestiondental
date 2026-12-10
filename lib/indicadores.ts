/**
 * Indicadores económicos para la esquina de la app: UF, dólar observado y bitcoin.
 * Solo se consultan fuentes públicas sin clave; nunca se envía nada del espacio ni de pacientes.
 * UF: mindicador.cl → findic.cl → SII. Dólar: mindicador.cl → findic.cl → open.er-api.com → Coinbase.
 * Bitcoin (US$): Coinbase → CoinGecko → Kraken → Binance.
 */

/** `leido`: cuándo se obtuvo este valor de su fuente (cada indicador lleva la suya, para atenuar solo el que quedó viejo). */
export type Indicador = { valor: number; fecha: string | null; leido?: string };
export type Indicadores = { uf: Indicador | null; dolar: Indicador | null; btc: Indicador | null; consultado: string; fuentes: string[]; errores?: string[] };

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

/** Valor del día en la tabla anual de UF del SII (respaldo si las API no responden). */
export const siiUfUrl = (now: Date) => `https://www.sii.cl/valores_y_fechas/uf/uf${chileParts(now).year}.htm`;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function chileParts(now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map(part => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}
/** Busca en el HTML del SII la sección del mes (id="mes_diciembre" o su título) y, dentro, el día de hoy: «<strong>9</strong></th><td>41.500,12</td>». */
export function parseSiiUf(html: unknown, now: Date): Indicador | null {
  if (typeof html !== "string") return null;
  const { year, month, day } = chileParts(now);
  const name = MONTHS[month - 1];
  const lower = html.toLowerCase();
  let from = lower.indexOf(`id="mes_${name}"`);
  if (from < 0) from = lower.search(new RegExp(`>\\s*${name}\\s*<`));
  if (from < 0) return null;
  const nextMonth = MONTHS.slice(month).map(other => lower.indexOf(`id="mes_${other}"`, from + 1)).find(index => index > 0);
  const section = html.slice(from, nextMonth ?? from + 20000);
  const match = new RegExp(`<strong>\\s*${day}\\s*</strong>\\s*</th>\\s*<td[^>]*>\\s*([\\d.]+,\\d{1,2})\\s*<`, "i").exec(section);
  const valor = match ? positive(match[1].replace(/\./g, "").replace(",", ".")) : null;
  return valor ? { valor, fecha: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T12:00:00.000Z` } : null;
}

/** Coinbase (exchange-rates?currency=BTC) → { data: { rates: { USD, CLP } } }: bitcoin en US$ y, de paso, el dólar de mercado (CLP por USD). */
export const COINBASE_URL = "https://api.coinbase.com/v2/exchange-rates?currency=BTC";
export function parseCoinbase(data: unknown): { btc: Indicador | null; dolar: Indicador | null } {
  const rates = record(record(record(data)?.data)?.rates);
  const usd = positive(rates?.USD), clpPerBtc = positive(rates?.CLP);
  return { btc: usd ? { valor: usd, fecha: null } : null, dolar: usd && clpPerBtc ? { valor: clpPerBtc / usd, fecha: null } : null };
}
/** open.er-api.com (tipo de cambio diario, sin clave) → { result: "success", rates: { CLP } } */
export const ER_API_URL = "https://open.er-api.com/v6/latest/USD";
export function parseErApi(data: unknown): Indicador | null {
  const root = record(data);
  const valor = root?.result === "success" ? positive(record(root.rates)?.CLP) : null;
  const seconds = positive(root?.time_last_update_unix);
  return valor ? { valor, fecha: seconds ? new Date(seconds * 1000).toISOString() : null } : null;
}
/** Kraken → { error: [], result: { XXBTZUSD: { c: ["97000.1", "0.01"] } } } */
export const KRAKEN_URL = "https://api.kraken.com/0/public/Ticker?pair=XBTUSD";
export function parseKraken(data: unknown): Indicador | null {
  const result = record(record(data)?.result);
  const pair = result ? record(Object.values(result)[0]) : null;
  const last = Array.isArray(pair?.c) ? positive(pair!.c[0]) : null;
  return last ? { valor: last, fecha: null } : null;
}

type Fetcher = (url: string, as?: "json" | "text") => Promise<unknown>;

/**
 * Pide todas las fuentes a la vez y toma, para cada indicador, la primera que responda bien (en orden de preferencia).
 * Una fuente caída no tumba a las demás; `errores` dice cuál falló y por qué (sin datos del espacio).
 */
export async function fetchIndicadores(get: Fetcher, now = new Date()): Promise<Indicadores> {
  const errores: string[] = [];
  const safe = (name: string, url: string, as: "json" | "text" = "json") => get(url, as).catch((error: unknown) => { errores.push(`${name}: ${error instanceof Error ? error.message : "error"}`); return null; });
  const [mindicador, findicUf, findicDolar, sii, coinbase, gecko, kraken, binance, erApi] = await Promise.all([
    safe("mindicador.cl", MINDICADOR_URL), safe("findic.cl UF", FINDIC_UF_URL), safe("findic.cl dólar", FINDIC_DOLAR_URL), safe("SII", siiUfUrl(now), "text"),
    safe("Coinbase", COINBASE_URL), safe("CoinGecko", COINGECKO_URL), safe("Kraken", KRAKEN_URL), safe("Binance", BINANCE_URL), safe("open.er-api.com", ER_API_URL),
  ]);
  const fuentes: string[] = [];
  const first = (options: Array<[string, Indicador | null]>) => { const hit = options.find(([, value]) => value); if (hit) fuentes.push(hit[0]); return hit?.[1] ?? null; };
  const fromMindicador = parseMindicador(mindicador), fromCoinbase = parseCoinbase(coinbase);
  const uf = first([["mindicador.cl", fromMindicador.uf], ["findic.cl", parseFindic(findicUf)], ["SII", parseSiiUf(sii, now)]]);
  const dolar = first([["mindicador.cl", fromMindicador.dolar], ["findic.cl", parseFindic(findicDolar)], ["open.er-api.com", parseErApi(erApi)], ["Coinbase", fromCoinbase.dolar]]);
  const btc = first([["Coinbase", fromCoinbase.btc], ["CoinGecko", parseCoinGecko(gecko)], ["Kraken", parseKraken(kraken)], ["Binance", parseBinance(binance)]]);
  const leido = now.toISOString();
  const stamp = (item: Indicador | null) => (item ? { ...item, leido } : null);
  return { uf: stamp(uf), dolar: stamp(dolar), btc: stamp(btc), consultado: leido, fuentes: [...new Set(fuentes)], errores };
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

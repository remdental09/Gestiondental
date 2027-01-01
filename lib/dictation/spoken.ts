import { dentalProtectedWords } from "./dental-lexicon.ts";

// Utilidades puras para el dictado en español de Chile: números hablados, montos,
// fechas y horas relativas en America/Santiago, y la verificación de la corrección
// del texto mal oído. Sin dependencias: lo importan el servidor, el cliente y los tests.

export type CorrectionOrigin = "diccionario" | "ia" | "aprendido";
export type TranscriptCorrection = {
  original: string;
  corrected: string;
  origin: CorrectionOrigin;
  applied: boolean;
  reason?: string;
};

export const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const UNITS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
};
const TENS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const HUNDREDS: Record<string, number> = {
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400,
  quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700,
  ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
};
export const isNumberWord = (word: string) => {
  const w = fold(word);
  return w in UNITS || w in TENS || w in HUNDREDS || w === "mil" || w === "millon" || w === "millones";
};

export type NumberRun = { start: number; end: number; value: number; text: string; spoken: boolean };

const WORD = /[0-9A-Za-zÀ-ÿ$]+(?:[.,][0-9]+)*/g;

/** Números escritos con cifras o con palabras, en orden. «dos cuatro» son dos números (2 y 4); «veinticuatro» es uno. */
export function numberRuns(text: string): NumberRun[] {
  const tokens = [...text.matchAll(WORD)].map(m => ({ raw: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const runs: NumberRun[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    const raw = token.raw.replace(/^\$/, "");
    const w = fold(raw);
    if (/^\d/.test(raw)) {
      let value: number;
      if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) value = Number(raw.replace(/\./g, ""));
      else if (/^\d+,\d+$/.test(raw)) value = Number(raw.replace(",", "."));
      else if (/^\d+(?:\.\d+)?$/.test(raw)) value = Number(raw);
      else value = Number(raw.match(/^\d+/)?.[0]);
      let end = token.end;
      const next = tokens[i + 1];
      if (next && fold(next.raw) === "mil" && Number.isFinite(value)) { value *= 1000; end = next.end; i++; }
      else if (next && /^millon(es)?$/.test(fold(next.raw))) { value *= 1_000_000; end = next.end; i++; }
      runs.push({ start: token.start, end, value, text: text.slice(token.start, end), spoken: false });
      i++;
      continue;
    }
    if (!isNumberWord(w)) { i++; continue; }
    // Agrupa palabras numéricas en un solo número solo cuando la gramática lo permite.
    let total = 0, current = 0, last: "unit" | "tens" | "hundred" | "mil" | "and" | null = null, j = i, end = token.end, consumed = false;
    while (j < tokens.length) {
      const t = fold(tokens[j].raw);
      if (t === "y" && last === "tens" && j + 1 < tokens.length && (UNITS[fold(tokens[j + 1].raw)] ?? 0) >= 1 && (UNITS[fold(tokens[j + 1].raw)] ?? 0) <= 9) { last = "and"; j++; continue; }
      if (t in UNITS) {
        const v = UNITS[t];
        if (last === "unit" || last === "tens") break;
        if (last === "and" && v > 9) break;
        current += v; last = "unit";
      } else if (t in TENS) {
        if (last === "unit" || last === "tens" || last === "and") break;
        current += TENS[t]; last = "tens";
      } else if (t in HUNDREDS) {
        if (last === "unit" || last === "tens" || last === "hundred" || last === "and") break;
        current += HUNDREDS[t]; last = "hundred";
      } else if (t === "mil") {
        if (last === "mil" || last === "and") break;
        total += (current || 1) * 1000; current = 0; last = "mil";
      } else if (t === "millon" || t === "millones") {
        if (last === "and") break;
        total = (total + (current || 1)) * 1_000_000; current = 0; last = "mil";
      } else break;
      end = tokens[j].end; consumed = true; j++;
    }
    if (!consumed) { i++; continue; }
    runs.push({ start: token.start, end, value: total + current, text: text.slice(token.start, end), spoken: true });
    i = j;
  }
  return runs;
}

/** Firma numérica de un fragmento: «2.4» y «dos cuatro» → [2,4]; «50.000» y «cincuenta mil» → [50000]. */
export function numberSignature(text: string): number[] {
  const out: number[] = [];
  for (const run of numberRuns(text)) {
    if (run.spoken && /^(?:un|una)$/i.test(run.text)) continue; // artículo, no cifra
    const raw = run.text.replace(/^\$/, "");
    if (!run.spoken && /^\d\.\d$/.test(raw)) out.push(Number(raw[0]), Number(raw[2]));
    else out.push(run.value);
  }
  return out;
}

/** Montos en pesos (≥ 1.000) dichos con cifras o palabras. */
export function spokenAmounts(text: string): Array<{ value: number; text: string }> {
  return numberRuns(text)
    .map(run => {
      // «ochenta lucas» (jerga chilena): una luca son mil pesos.
      const luca = /^\s*(?:lucas?|lukas?)(?![\p{L}])/iu.exec(text.slice(run.end));
      return luca && run.value >= 1 && run.value <= 999 ? { ...run, value: run.value * 1000, end: run.end + luca[0].length } : run;
    })
    .filter(run => run.value >= 1000 && run.value <= 1_000_000_000 && Number.isSafeInteger(run.value))
    .map(run => ({ value: run.value, text: run.text }));
}

const SPOKEN_SMALL = (word: string): number | null => {
  const w = fold(word);
  if (/^\d{1,2}$/.test(w)) return Number(w);
  if (w in UNITS && UNITS[w] <= 20) return UNITS[w];
  return null;
};

/** Profundidad de sondaje en mm, con cifras o palabras («cuatro milímetros», «4 mm», «de 5»). */
export function depthFrom(text: string): number | null {
  const n = fold(text);
  const unit = n.match(/\b(\d{1,2}|[a-z]+)\s*(?:mm|milimetros?)\b/);
  if (unit) { const v = SPOKEN_SMALL(unit[1]); if (v !== null && v <= 20) return v; }
  const after = n.match(/\b(?:sondaje|sondeo|profundidad|bolsa)\s+(?:de\s+)?(\d{1,2}|[a-z]+)\b/);
  if (after) { const v = SPOKEN_SMALL(after[1]); if (v !== null && v <= 20) return v; }
  return null;
}

export type PaymentMethod = "efectivo" | "debito" | "credito" | "transferencia" | "mercadopago" | "transbank" | "otro";
export const PAYMENT_METHODS: PaymentMethod[] = ["efectivo", "debito", "credito", "transferencia", "mercadopago", "transbank", "otro"];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = { efectivo: "Efectivo", debito: "Débito", credito: "Crédito", transferencia: "Transferencia", mercadopago: "Mercado Pago", transbank: "Transbank · Webpay", otro: "Otro" };
export function paymentMethodFrom(text: string): PaymentMethod | null {
  const n = fold(text);
  if (/\befectivo\b/.test(n)) return "efectivo";
  if (/\b(?:debito|redcompra)\b/.test(n)) return "debito";
  if (/\bcredito\b/.test(n)) return "credito";
  if (/\btransfer(?:encia|io|ido)\b/.test(n)) return "transferencia";
  if (/\bmercado\s*pago\b/.test(n)) return "mercadopago";
  if (/\b(?:transbank|webpay)\b/.test(n)) return "transbank";
  if (/\b(?:cheque|vale vista)\b/.test(n)) return "otro";
  return null;
}
// Se aplican sobre fold(texto): sin tildes, para que \b funcione.
const PAYMENT_CUE_FOLDED = /\b(?:abon[oa]|pag[oa]|pagado|cancel[oa]|deja(?:n|\s+(?:(?:un\s+)?abono|(?:la\s+)?mitad|(?:el\s+)?50(?:\s*%|\s+por\s+ciento)|cincuenta\s+por\s+ciento))|dejo\s+(?:(?:la\s+)?mitad|(?:el\s+)?50(?:\s*%|\s+por\s+ciento)|cincuenta\s+por\s+ciento)|pago\s+de)(?=\b|[^a-z0-9])/;
const FUTURE_PAYMENT_FOLDED = /\b(?:debera|dejara|dejaran|tiene\s+que|va\s+a|van\s+a\s+(?:dejar|pagar|abonar)|pagara|abonara|cancelara|pagar|abonar|dejar|queda\s+pendiente|cobrar|cobra|(?:forma|medio|modalidad|plan)\s+de\s+pago|pago\s+en\s+cuotas)\b/;
export const isPaymentText = (text: string) => PAYMENT_CUE_FOLDED.test(fold(text));

const HALF_PAYMENT_FOLDED = /(?:\b(?:la\s+mitad|mitad|cincuenta\s+por\s+ciento)\b|\b50\s*(?:%|por\s+ciento)(?=\s|$|[.,;]))/;
export type PaymentAmountDetails = { amount: number; baseAmount?: number; percentage?: number };

/**
 * Interpreta un abono proporcional solo si la base es inequívoca. Para «la mitad de $1.490.000»
 * calcula 745.000; si se dice «la mitad» sin monto, acepta una única base presupuestaria contextual.
 */
export function paymentAmountDetails(text: string, referenceAmounts: number[] = []): PaymentAmountDetails | null {
  const nfc = text.normalize("NFC");
  const folded = fold(nfc);
  const half = HALF_PAYMENT_FOLDED.exec(folded);
  if (half) {
    const phraseEnd = (half.index ?? 0) + half[0].length;
    const runs = numberRuns(nfc).filter((run) => run.value >= 1000 && run.value <= 1_000_000_000);
    const linkedBase = runs.find((run) => {
      if (run.start < phraseEnd) return false;
      const between = fold(nfc.slice(phraseEnd, run.start)).replace(/[$]/g, " ").replace(/[,;:]/g, " ").replace(/\s+/g, " ").trim();
      return /^(?:(?:de|del|sobre)\s+)*(?:(?:el|la|los|las|un|una|total|monto|presupuesto|valor|precio|costo|importe|es|son|equivale|corresponde)\s+)*(?:de\s+)?$/.test(between);
    });
    const candidates = linkedBase
      ? [linkedBase.value]
      : [...new Set(referenceAmounts.filter((amount) => Number.isSafeInteger(amount) && amount >= 1000 && amount <= 1_000_000_000))];
    if (candidates.length !== 1) return null;
    const baseAmount = candidates[0];
    return { amount: Math.round(baseAmount / 2), baseAmount, percentage: 50 };
  }

  const at = folded.search(PAYMENT_CUE_FOLDED);
  const tail = at >= 0 ? nfc.slice(at) : nfc;
  const amount = spokenAmounts(tail)[0]?.value ?? spokenAmounts(nfc)[0]?.value ?? null;
  return amount === null ? null : { amount };
}

/** Monto del abono; cuando se dicta una fracción devuelve el cálculo solo con una base clara. */
export function paymentAmount(text: string, referenceAmounts: number[] = []): number | null {
  return paymentAmountDetails(text, referenceAmounts)?.amount ?? null;
}
export const isFuturePayment = (text: string) => FUTURE_PAYMENT_FOLDED.test(fold(text));

// ---------- Fechas y horas (America/Santiago) ----------

export function santiagoToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
const toUtc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromUtc = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => { const d = toUtc(iso); d.setUTCDate(d.getUTCDate() + days); return fromUtc(d); };
const validIso = (y: number, m: number, d: number) => { const date = new Date(Date.UTC(y, m - 1, d)); return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d; };
const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const WEEKDAY_LABEL = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const describeDate = (iso: string) => { const d = toUtc(iso); return `${WEEKDAY_LABEL[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; };

export type SpokenDate = { date: string | null; said: string; doubt?: string; note?: string };

const smallNumber = (token: string): number | null => {
  const w = fold(token);
  if (/^\d{1,2}$/.test(w)) return Number(w);
  if (w === "primero") return 1;
  if (w in UNITS) return UNITS[w];
  return null;
};

/** Fecha dicha en relación con hoy (fecha de Chile). Devuelve null y una duda cuando no alcanza para fijarla. */
const original = (text: string, folded: string, match: RegExpMatchArray) => {
  const nfc = text.normalize("NFC");
  return nfc.length === folded.length && match.index !== undefined ? nfc.slice(match.index, match.index + match[0].length).trim() : match[0].trim();
};

export function resolveSpokenDate(text: string, today: string): SpokenDate | null {
  const n = fold(text.normalize("NFC"));
  const said = (match: RegExpMatchArray) => original(text, n, match);
  let m = n.match(/\b(\d{1,2}|[a-z]+)\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de(?:l)?\s+)?(\d{4}))?\b/);
  if (m) {
    const day = smallNumber(m[1]);
    const month = m[2] === "setiembre" ? 9 : MONTHS.indexOf(m[2]) + 1;
    if (day && day <= 31) {
      let year = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
      if (!validIso(year, month, day)) return { date: null, said: said(m), doubt: `La fecha «${said(m)}» no existe.` };
      let iso = `${year}-${pad(month)}-${pad(day)}`;
      if (!m[3] && iso < today) { year += 1; iso = `${year}-${pad(month)}-${pad(day)}`; }
      return { date: iso, said: said(m) };
    }
  }
  m = n.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const day = Number(m[1]), month = Number(m[2]);
    let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
    if (validIso(year, month, day)) {
      let iso = `${year}-${pad(month)}-${pad(day)}`;
      if (!m[3] && iso < today) { year += 1; iso = `${year}-${pad(month)}-${pad(day)}`; }
      return { date: iso, said: said(m) };
    }
  }
  if (/\bpasado\s+manana\b/.test(n)) return { date: addDays(today, 2), said: "pasado mañana" };
  m = n.match(/\ben\s+(\d{1,2}|[a-z]+)\s+(dias|semanas|meses)\b/);
  if (m) {
    const count = smallNumber(m[1]);
    if (count && count <= 60) {
      if (m[2] === "dias") return { date: addDays(today, count), said: said(m) };
      if (m[2] === "semanas") return { date: addDays(today, count * 7), said: said(m), note: "Mismo día de la semana que hoy; ajústalo si la cita es otro día." };
      const d = toUtc(today); d.setUTCMonth(d.getUTCMonth() + count);
      return { date: fromUtc(d), said: said(m), note: "Fecha aproximada a un mes calendario; ajústala si corresponde." };
    }
  }
  // Singular con «un/una» («en una semana», «en un mes»), después del plural para no ganarle a «en tres semanas».
  // «y medio/a» suma la mitad; el mes se ajusta al último día si el mes siguiente es más corto.
  const single = n.match(/\ben\s+(una?|1)\s+(dia|semana|mes)(\s+y\s+medi[oa])?\b/);
  if (single) {
    const half = Boolean(single[3]);
    if (single[2] === "dia") return { date: addDays(today, 1), said: said(single) };
    if (single[2] === "semana") return { date: addDays(today, half ? 10 : 7), said: said(single), note: half ? "Semana y media ≈ 10 días; ajústalo si corresponde." : "Mismo día de la semana que hoy; ajústalo si la cita es otro día." };
    const d = toUtc(today); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last));
    return { date: half ? addDays(fromUtc(d), 15) : fromUtc(d), said: said(single), note: "Fecha aproximada a un mes calendario; ajústala si corresponde." };
  }
  // «Control en un año», «al año»: meses calendario (12 por año); la fecha exacta la confirma el profesional.
  const years = n.match(/\b(?:en|dentro\s+de)\s+(un|una|uno|1|dos|2|tres|3)\s+anos?\b/) ?? n.match(/\b(al)\s+ano\b/);
  if (years) {
    const count = years[1] === "dos" || years[1] === "2" ? 2 : years[1] === "tres" || years[1] === "3" ? 3 : 1;
    const d = toUtc(today); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCFullYear(d.getUTCFullYear() + count);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last));
    return { date: fromUtc(d), said: said(years), note: "Fecha aproximada a un año calendario; ajústala si corresponde." };
  }
  m = n.match(/\b(?:(proximo|este|siguiente)\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+(\d{1,2}))?(?:\s+(proximo|siguiente|que\s+viene|de\s+la\s+(?:proxima\s+semana|semana\s+que\s+viene)))?\b/);
  if (m) {
    const target = WEEKDAYS.indexOf(m[2]);
    const current = toUtc(today).getUTCDay();
    let delta = (target - current + 7) % 7;
    if (delta === 0) delta = 7;
    let note: string | undefined;
    if (m[4] && /semana/.test(m[4])) {
      // Día de la semana calendario siguiente (semana de lunes a domingo).
      const mondayNext = addDays(today, ((8 - current) % 7) || 7);
      const offset = (target + 6) % 7;
      return { date: addDays(mondayNext, offset), said: said(m) };
    }
    if (m[1] === "este" && delta === 7) delta = 0;
    const iso = addDays(today, delta);
    if (m[3]) {
      const day = Number(m[3]);
      if (Number(iso.slice(8)) !== day) return { date: null, said: said(m), doubt: `«${said(m)}» no calza con el calendario: ¿qué fecha es la cita?` };
    }
    if (delta === 0) note = "Es hoy.";
    return { date: iso, said: said(m), note };
  }
  if (/\b(?:la\s+)?(?:proxima\s+semana|semana\s+que\s+viene|semana\s+siguiente)\b/.test(n)) return { date: null, said: "la próxima semana", doubt: "Dijiste la próxima semana sin el día: ¿qué día y a qué hora?" };
  if (/(?<!\b(?:la|de la|en la|por la|esta|a la|las)\s)\bmanana\b/.test(n)) return { date: addDays(today, 1), said: "mañana" };
  if (/\bhoy\b/.test(n)) return { date: today, said: "hoy" };
  m = n.match(/\b(?:el\s+)?(?:dia\s+)(\d{1,2}|[a-z]+)\b/);
  if (m) {
    const day = smallNumber(m[1]);
    if (day && day >= 1 && day <= 31) {
      let [y, mo] = today.split("-").map(Number);
      let iso = `${y}-${pad(mo)}-${pad(day)}`;
      if (!validIso(y, mo, day) || iso < today) { mo += 1; if (mo > 12) { mo = 1; y += 1; } iso = `${y}-${pad(mo)}-${pad(day)}`; }
      if (validIso(y, mo, day)) return { date: iso, said: said(m), note: "Se asumió el próximo día con ese número; confirma el mes." };
    }
  }
  return null;
}

export type SpokenTime = { time: string | null; said: string; doubt?: string };

/** Hora dicha: «a las 10», «10:30», «a las diez y media», «a las 3 de la tarde», «al mediodía». */
export function resolveSpokenTime(text: string): SpokenTime | null {
  const n = fold(text.normalize("NFC"));
  if (/\b(?:al\s+)?medio\s*dia\b/.test(n)) return { time: "12:00", said: "mediodía" };
  const word = "(\\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte)";
  const minutesWord = "(?:[:.h]\\s*(\\d{2})|\\s+y\\s+(media|cuarto|quince|treinta|cuarenta(?:\\s+y\\s+cinco)?|cinco|diez|veinte|\\d{2}))?";
  const re = new RegExp(`\\b(?:a\\s+las?|tipo|desde\\s+las?)\\s+${word}${minutesWord}(?:\\s*(?:horas|hrs|h)\\b)?(?:\\s+(de\\s+la\\s+manana|am|de\\s+la\\s+tarde|de\\s+la\\s+noche|pm))?`);
  let m = n.match(re);
  if (!m) m = n.match(new RegExp(`\\b(\\d{1,2})[:](\\d{2})()(?:\\s*(?:horas|hrs|h)\\b)?(?:\\s+(de\\s+la\\s+manana|am|de\\s+la\\s+tarde|de\\s+la\\s+noche|pm))?`));
  if (!m) m = n.match(new RegExp(`\\b(\\d{1,2})()()\\s+(?:horas|hrs)\\b()`));
  if (!m) return null;
  const hourRaw = m[1];
  let hour = /^\d+$/.test(hourRaw) ? Number(hourRaw) : (UNITS[hourRaw] ?? NaN);
  let minute = 0;
  if (m[2]) minute = Number(m[2]);
  else if (m[3]) {
    const extra: Record<string, number> = { media: 30, cuarto: 15, quince: 15, treinta: 30, "cuarenta y cinco": 45, cinco: 5, diez: 10, veinte: 20 };
    minute = /^\d+$/.test(m[3]) ? Number(m[3]) : (extra[m[3]] ?? NaN);
  }
  const qualifier = m[4] ?? "";
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute > 59 || hour > 23) return { time: null, said: original(text, n, m), doubt: `No se entendió la hora «${original(text, n, m)}».` };
  if (/tarde|noche|pm/.test(qualifier) && hour < 12) hour += 12;
  if (/manana|am/.test(qualifier) && hour === 12) hour = 0;
  const said = original(text, n, m);
  if (!qualifier && hour >= 1 && hour <= 7) return { time: `${pad(hour + 12)}:${pad(minute)}`, said, doubt: `Se asumió ${pad(hour + 12)}:${pad(minute)} (de la tarde) para «${said}»: confirma la hora.` };
  return { time: `${pad(hour)}:${pad(minute)}`, said };
}

const APPOINTMENT_CUE_FOLDED = /\b(?:proxim[ao]\s+(?:cita|control|sesion|atencion|hora)|(?:se\s+)?(?:cita|agenda|reagenda|cito|agendo)\s+(?:para|el|la|al|en|control)|control\s+(?:el\s+(?:\d|lunes|martes|miercoles|jueves|viernes|sabado|domingo|proxim[ao]|dia|mes|hoy|manana|pasado)|en|para)|vuelve\s+(?:el|en|a\s+control)|nos\s+vemos\s+(?:el|en|la|para|al|dentro)|(?:volver|regresar|regresa)\s+en|nueva\s+(?:cita|hora)|citar\s+(?:el|en|para)|se\s+controla(?:ra)?\s+(?:en|para|dentro|el\s+(?:\d|lunes|martes|miercoles|jueves|viernes|sabado|domingo|proxim[ao]|dia|mes|hoy|manana|pasado)))\b/;
/** «Para la próxima sesión se planifican fotografías y escaneo»: es plan de tratamiento, no una cita que agendar (sin «cita», «control», «hora» ni «agenda»). */
const SESSION_PLAN_FOLDED = /\b(?:proxima|siguiente)\s+(?:sesion|cita|hora|atencion)\b/;
const BARE_NEXT_SESSION_FOLDED = /^\W*(?:en|para)\s+la\s+(?:proxima|siguiente)\s+(?:sesion|cita|hora|atencion)\W*$/;
const PLAN_VERB_FOLDED = /\b(?:se\s+(?:evaluar|planific|realizar|tomar|har|indic|coloc|instalar|cement)\w*|evaluar|planific\w*)/;
export const isAppointmentText = (text: string) => {
  const folded = fold(text);
  if (SESSION_PLAN_FOLDED.test(folded) && PLAN_VERB_FOLDED.test(folded) && !/\b(?:citar|se\s+cita|control|agend\w*|reagend\w*)\b/.test(folded)) return false;
  if (BARE_NEXT_SESSION_FOLDED.test(folded)) return false;
  return APPOINTMENT_CUE_FOLDED.test(folded);
};

// ---------- Corrección del texto mal oído ----------

/** Errores frecuentes del reconocimiento de voz en dictado dental. Solo palabras que no tienen otro sentido clínico. */
const LEXICON: Array<[RegExp, string]> = [
  [/(?<!\p{L})circ[óÓ]nio(?!\p{L})/giu, "circonio"],
  [/\bme\s?ci?al(es)?\b/gi, "mesial$1"],
  [/\bmecia(?:l|n)?\b/gi, "mesial"],
  [/\bmesia\b/gi, "mesial"],
  [/\bdis\s+tal\b/gi, "distal"],
  [/\bo\s+clusal\b/gi, "oclusal"],
  [/\boclu(?:sar|zal|cal)\b/gi, "oclusal"],
  [/\bocusal\b/gi, "oclusal"],
  [/\bbestibular\b/gi, "vestibular"],
  [/\bcarie\b/gi, "caries"],
  [/\bcaris\b/gi, "caries"],
  [/\bcomp[oó]sito(s)?\b/gi, "composite$1"],
  // Periodoncia: el reconocimiento suele separar «destartraje» en «de estar traje».
  [/\bde\s+estar\s+traje(s)?\b/gi, "destartraje$1"],
  [/\bdeestartraje(s)?\b/gi, "destartraje$1"],
  [/\bdestar\s+traje(s)?\b/gi, "destartraje$1"],
  [/\bdestartrage(s)?\b/gi, "destartraje$1"],
  [/\bdestartaraje(s)?\b/gi, "destartraje$1"],
  // «Tartrectomía» no existe en esta consulta (en Chile se dice destartraje): se corrige siempre.
  [/(?<!\p{L})tartrectom[ií]a(s)?(?!\p{L})/giu, "destartraje$1"],
  // Solo en contexto gingival: el ASR a veces transcribe «destartraje» como «tatuaje».
  [/\b(de\s+)?tatuaje(?=\s+(?:sub|supra)\s*[- ]?\s*gingival(?:es)?\b)/gi, "$1destartraje"],
  // Cirugía bucal: «alvéolo» suele oírse «velo» o «a velo». «Velo» solo se corrige con palabras propias del alvéolo
  // (fresco, postextracción, vacío…); «velo palatino» o «velo del paladar» son términos válidos y no se tocan.
  [/\b(?:a|al)\s+velo(s)?(?=\s+(?:fresco|frescos|post\s*[- ]?\s*extracci[oó]n|vac[ií]o|vac[ií]os|cicatrizad[oa]s?|remanente|residual|de\s+la\s+pieza|del\s+diente)\b)/gi, "alvéolo$1"],
  [/\bvelo(s)?(?=\s+(?:fresco|frescos|post\s*[- ]?\s*extracci[oó]n|vac[ií]o|vac[ií]os|cicatrizad[oa]s?)\b)/gi, "alvéolo$1"],
  [/\b(?:el\s+)?alveolo(s)?\b/gi, "alvéolo$1"],
  [/\bsupra\s*[- ]\s*gingival(es)?\b/gi, "supragingival$1"],
  [/\bsub\s*[- ]\s*gingival(es)?\b/gi, "subgingival$1"],
  [/\bligamento\s+(?:peridontal|periodental)\b/gi, "ligamento periodontal"],
  [/\bpulpeptom[ií]a\b/gi, "pulpectomía"],
  [/\b(?:ic\s?das|i\s?c\s?das|ikdas|icda|y\s?cdas|hic\s?das)\b/gi, "ICDAS"],
  [/\bson\s?daje\b/gi, "sondaje"],
  [/\bsondage\b/gi, "sondaje"],
  [/\bobtura(?:sion|zion)\b/gi, "obturación"],
  [/\bovturaci[oó]n\b/gi, "obturación"],
  [/\bendo\s+doncia\b/gi, "endodoncia"],
  [/\bexo\s+doncia\b/gi, "exodoncia"],
  [/\bimplan\s+te\b/gi, "implante"],
  [/\bperiodo\s+de\s+autograma\b/gi, "periodontograma"],
  [/\bperio\s?donto\s?grama\b/gi, "periodontograma"],
  [/\bautograma\b/gi, "odontograma"],
  [/\bodonto\s+grama\b/gi, "odontograma"],
  [/\blo\s?zart[aá]n\b/gi, "losartán"],
  [/\bamoxi\s+cilina\b/gi, "amoxicilina"],
  [/\bpeni\s+cilina\b/gi, "penicilina"],
  [/\bmilimetro(s)?\b/gi, "milímetro$1"],
  [/\bsupura(?:sion|zion)\b/gi, "supuración"],
  [/\ba\s+bono\b/gi, "abonó"],
  [/\bre\s?d\s?compra\b/gi, "Redcompra"],
  // Incisiones y colgajos: solo se corrige junto a «incisión» o «colgajo» (y sus plurales), para no tocar otras frases.
  [/\b(incisi[oó]n(?:es)?|colgajos?)(\s+(?:de\s+tipo\s+|tipo\s+|en\s+forma\s+)?)(?:semi\s*[- ]?\s*(?:nueva|nuevo|humana|humano|lunar|lunal|luna|lunas|unar|lular)|seminueva|seminuevo|semihumana|semilunal|semilunas)\b/giu, "$1$2semilunar"],
  [/\b(incisi[oó]n(?:es)?|colgajos?)(\s+(?:de\s+)?)(?:new\s?man|neu\s?man|nueva\s+man|neuman|newmann|nauman|naumann)\b/giu, "$1$2Neumann"],
  [/\b(incisi[oó]n(?:es)?|colgajos?)(\s+(?:de\s+)?)(?:parch|parsh|partch|parts|pars)\b/giu, "$1$2Partsch"],
  [/\b(incisi[oó]n(?:es)?|colgajos?)(\s+)(?:intra\s*[- ]?\s*(?:circular|surcular|sulcular|sulcar|surcar)|intrasulcar|intrasurcar|intracircular)\b/giu, "$1$2intrasurcular"],
  [/\b(incisi[oó]n(?:es)?)(\s+(?:supra\s*|para\s*|medio\s*)?)cristal(es)?\b/giu, "$1$2crestal$3"],
  [/\b(incisi[oó]n(?:es)?|colgajos?)(\s+)festonad([oa]s?)\b/giu, "$1$2festonead$3"],
  [/\b(?:oxen|oschen|ochen|oksen)\s*bein(?:\s*[- ]?\s*(?:luebke|lubke|luque|lueke|lucke))?\b/giu, "Ochsenbein-Luebke"],
  // Cirugía: «descarga de human parcial» → Neumann (también tras «incisión/colgajo de», ya cubierto arriba).
  [/\b(descargas?\s+de\s+)(?:human|humman|huemann|new\s?man|neu\s?man|nueva\s+man|neuman|newmann|numan|noiman|nayman)\b/giu, "$1Neumann"],
  // «encía herida» → «encía adherida» cuando se habla de incisiones, descargas o colgajos.
  [/\b((?:incisi[oó]n|descarga|colgajo)[^.]{0,100}?\benc[ií]a\s+)(?:herida|aderida|aderente|adherente)\b/giu, "$1adherida"],
  // Suturas: Vicryl mal oído («bicril», «vicril», «bicri»).
  [/\b(?:bicril|vicril|bicryl|bicri|vicri|bicrilo)\b/giu, "Vicryl"],
  // Torque del implante: «45 newton centímetro cuadrado» → «45 N·cm».
  [/\bnewtons?\s+cent[ií]metros?(?:\s+cuadrados?)?\b/giu, "N·cm"],
  // Implantes: «técnica Flappers» → flapless (sin colgajo); «pieza 2,6» → 2.6 (FDI con punto).
  [/\bflap+(?:ers?|les+|leis|lis|ess)\b/gi, "flapless"],
  [/\b(pieza|diente)\s+([1-8]),([1-8])(?![\d,.])/gi, "$1 $2.$3"],
  // «pieza: 30» (dos puntos que pone el reconocimiento de voz) → «pieza 30».
  [/\b(pieza|diente)\s*:\s*(?=\d)/gi, "$1 "],
];

/**
 * Saludo y cierre dichos al dictar («Hola, quiero evolucionar la ficha de <nombre>», «eso es todo lo que quiero evolucionar»):
 * no son nota clínica. Se quitan del texto que se rutea; la transcripción literal se guarda igual al final.
 * Devuelve el nombre oído en el saludo para compararlo con el paciente abierto (sin enviarlo a la IA).
 */
const FRAME_OPEN = /^\s*(?:(?:hola|buenas?(?:\s+(?:tardes|d[ií]as|noches))?|ok|bueno|ya)[\s,.!]+)*(?:y\s+)?(?:(?:ahora\s+)?(?:quiero|quisiera|voy\s+a|vamos\s+a|necesito)\s+)(?:evolucionar|dictar|registrar|anotar|actualizar)(?:\s+(?:la\s+)?(?:ficha|evoluci[oó]n|atenci[oó]n|consulta))?(?:\s+(?:de|a|del|para)\s+(?:la\s+|el\s+)?(?:paciente\s+)?)?/iu;
const NAME_STOP = /^(?:la|el|los|las)\s+paciente\b|^paciente\b|^(?:viene|vino|acude|asiste|consulta|controla\p{L}*|control|se|hoy|motivo|refiere|presenta|tiene|est[aá]|con|pieza|diente)\b/iu;
const FRAME_CLOSE = /[\s,.;:]*\b(?:y\s+)?eso\s+(?:es|ser[ií]a)\s+todo(?:\s+lo\s+que\s+(?:quiero|quer[ií]a|voy\s+a)\s+(?:evolucionar|dictar|decir|registrar|anotar)(?:\s+(?:por\s+)?(?:ahora|hoy))?)?(?:\s+(?:por\s+)?(?:ahora|hoy))?(?:\s*,?\s*gracias)?[\s,.;:]*/giu;

/** Línea que es solo el nombre de una sección de la nota (con o sin «:»). */
const SECTION_HEADING_LINE = /^[ \t]*(?:Motivo de consulta|Anamnesis y antecedentes|Alergias|Medicamentos|Examen(?: \(odontograma\))?|Diagn[óo]sticos?(?: \(CIE-11\)| registrados)?|Procedimientos realizados|Prestaciones realizadas|Prestaciones \(arancel\)|Plan de tratamiento|Indicaciones|Presupuesto|Pr[óo]xima cita|Condici[óo]n al egreso)[ \t]*:?[ \t]*$\n?/gim;

export function stripDictationFrame(text: string): { text: string; corrections: TranscriptCorrection[]; spokenName: string; nameEnd: number } {
  let out = text;
  const corrections: TranscriptCorrection[] = [];
  let spokenName = "";
  let nameEnd = 0;
  const open = out.match(FRAME_OPEN);
  if (open && open.index === 0) {
    let rest = out.slice(open[0].length);
    // El nombre: hasta 8 palabras o hasta «la paciente», «viene», un signo… lo que llegue primero.
    const words: string[] = [];
    const wordRe = /^\s*([\p{L}'’-]+)/u;
    while (words.length < 8) {
      const trimmed = rest.replace(/^\s+/, "");
      if (!trimmed || /^[.,;:!?]/.test(trimmed) || NAME_STOP.test(trimmed)) break;
      const word = rest.match(wordRe);
      if (!word) break;
      words.push(word[1]);
      rest = rest.slice(word[0].length);
    }
    const said = `${open[0]}${words.join(" ")}`.trim();
    nameEnd = text.length - rest.length;
    spokenName = words.join(" ");
    const next = rest.replace(/^[\s,.;:]+/, "");
    out = next ? next.charAt(0).toUpperCase() + next.slice(1) : "";
    corrections.push({ original: said, corrected: "", origin: "diccionario", applied: true, reason: "Saludo del dictado: no es nota clínica (queda en la transcripción literal)." });
  }
  out = out.replace(FRAME_CLOSE, (match, offset: number, whole: string) => {
    corrections.push({ original: match.trim(), corrected: "", origin: "diccionario", applied: true, reason: "Cierre del dictado: no es nota clínica (queda en la transcripción literal)." });
    const tail = whole.slice(offset + match.length).trim();
    return tail ? ". " : "";
  });
  // Un encabezado de la nota («Procedimientos realizados») solo en su línea no es algo dicho: dejarlo entra como frase y dispara avisos falsos.
  out = out.replace(SECTION_HEADING_LINE, "").replace(/^\s*\n+/, "").replace(/\n{3,}/g, "\n\n");
  out = out.replace(/\.\s*([a-záéíóúñ])/g, (_, c: string) => `. ${c.toUpperCase()}`).trim();
  return { text: out || text, corrections: out ? corrections : [], spokenName: out ? spokenName : "", nameEnd: out ? nameEnd : 0 };
}

/** «implante de 33 × 8» → «3,3 × 8 mm»: diámetro por largo del implante, con coma decimal para no leerse como pieza 3.3. */
const IMPLANT_SIZE = /(?<![\d.,])([3-6])([0-9])\s*(?:×|x)\s*(\d{1,2})(?:\s*(?:mm|mil[ií]metros?))?(?![\d.,])/gi;

/** Frases mal oídas sin una corrección segura (se marcan como desconocidas). */
const UNKNOWN_PHRASES: Array<[RegExp, string]> = [
  [/\ben\s+la\s+mesa\b/i, " (¿«en boca»? ¿«en la mesial»? ¿«está estable»?)"],
];

/** Dichos que el diccionario no corrige solo: quedan como pregunta para el profesional. */
export function lexiconDoubts(text: string): string[] {
  const out: string[] = [];
  // «Arsis», «Arxis», «Arsys»… solo cuentan como la marca si acompañan a FGM, «marca» o «implante»; «arcis/arcys» ya bastaba solo.
  const brand = text.match(/\b(?:marca\s+)?(arc[iy]s+(?:\s+dos)?)\b/i) ?? text.match(/\b(?:fgm|marca|implante)\s+(?:de\s+)?(?:marca\s+)?(?:fgm\s+)?(ar[cxks]{1,2}[iy]s+(?:\s+dos)?)\b/i);
  // «Arcsys» bien escrito no necesita confirmación; sí las variantes oídas («Arcis», «Arsis»…).
  if (brand && !/^arcsys$/i.test(brand[1])) out.push(`¿La marca del implante es Arcsys (FGM)? Se oyó «${brand[1]}»: confírmala o corrígela.`);
  const integral = text.match(/\bimplantes?\s+integral(?:es)?\b/i);
  if (integral) out.push(`Se oyó «${integral[0]}»: ¿es un implante oseointegrado o la marca/modelo del implante?`);
  // Frases que no tienen sentido clínico: se preguntan, no se adivinan.
  for (const [pattern, hint] of UNKNOWN_PHRASES) {
    const match = text.match(pattern);
    if (match) out.push(`Se oyó «${match[0].trim()}»: no se entendió${hint}. No se cambió; corrígelo si quieres que quede en la nota.`);
  }
  return out;
}

export function applyLexicon(text: string): { text: string; corrections: TranscriptCorrection[] } {
  let out = text;
  const corrections: TranscriptCorrection[] = [];
  for (const [pattern, replacement] of LEXICON) {
    out = out.replace(pattern, (match, ...groups) => {
      const value = replacement.replace(/\$(\d)/g, (_, i) => String(groups[Number(i) - 1] ?? ""));
      const keepCase = /^[A-ZÁÉÍÓÚ]/.test(match) && value === value.toLowerCase() ? value[0].toUpperCase() + value.slice(1) : value;
      if (fold(match) !== fold(keepCase) && !corrections.some(c => c.original === match && c.corrected === keepCase)) corrections.push({ original: match, corrected: keepCase, origin: "diccionario", applied: true });
      return keepCase;
    });
  }
  if (/\bimplantes?\b/i.test(out)) {
    out = out.replace(IMPLANT_SIZE, (match, whole: string, decimal: string, length: string) => {
      const value = `${whole},${decimal} × ${length} mm`;
      if (!corrections.some(c => c.original === match)) corrections.push({ original: match, corrected: value, origin: "diccionario", applied: true });
      return value;
    });
  }
  return { text: out, corrections };
}

/** Palabras con sentido clínico o temporal propio: nunca se reemplazan por otra palabra distinta. */
const PROTECTED = new Set(("mesial distal oclusal incisal vestibular palatino palatina lingual bucal labial cervical proximal " +
  "caries sana sano sanas sanos ausente ausentes implante implantes corona coronas obturacion obturada obturado sellante resina amalgama restauracion fractura fracturada " +
  "exodoncia endodoncia extraida extraido extraccion activa activo inactiva inactivo incierta detenida " +
  "no si sin niega nunca nada ni tampoco mas menos solo " +
  "fdi iso chilena chileno nacional universal temporal temporales permanente " +
  "derecha derecho izquierda izquierdo superior inferior arriba abajo " +
  "hoy manana ayer lunes martes miercoles jueves viernes sabado domingo enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre semana semanas dias mes meses " +
  "efectivo debito credito transferencia cheque " +
  "sangrado sangra supuracion movilidad furca furcacion sondaje recesion pulpa pulpar pulpitis pulpectomia pulpotomia " +
  "encia gingiva gingival periodontal periodonto periodontitis destartraje supragingival subgingival " +
  "alergia alergias alergico alergica penicilina amoxicilina ibuprofeno paracetamol losartan metformina aspirina clorhexidina " +
  "media cuarto tarde noche " +
  "mg ml gramos dosis cada horas").split(/\s+/));
const INSERTABLE = new Set("pieza piezas diente dientes la el los las de del en y con a al cara caras mm por que se su".split(/\s+/));
const FILLERS = new Set("eh ehh eeh ehm em emm mmm este bueno ya ok okay".split(/\s+/));
const UNIT_FORMS: Record<string, string> = { milimetro: "mm", milimetros: "mm", mm: "mm", pesos: "", peso: "", clp: "", luca: "", lucas: "" };

const key = (token: string) => fold(token).replace(/[^a-z0-9.,$]/g, "").replace(/[.,]+$/, "").replace(/^[.,]+/, "");

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

const letterWords = (text: string) => fold(text).split(/[^a-z0-9]+/).filter(Boolean)
  .filter(w => !/^\d/.test(w) && w !== "$" && !isNumberWord(w) && w !== "y")
  .map(w => (w in UNIT_FORMS ? UNIT_FORMS[w] : w)).filter(Boolean);

function multisetMinus(a: string[], b: string[]) {
  const rest = [...b];
  const out: string[] = [];
  for (const w of a) { const i = rest.indexOf(w); if (i >= 0) rest.splice(i, 1); else out.push(w); }
  return out;
}

/** Decide si un cambio propuesto por la IA solo corrige lo mal oído, sin cambiar el sentido. */
export function judgeCorrection(original: string, corrected: string): { safe: boolean; reason?: string } {
  const sigO = numberSignature(original), sigC = numberSignature(corrected);
  if (sigO.join("|") !== sigC.join("|")) return { safe: false, reason: "cambia números o piezas" };
  const wordsO = letterWords(original), wordsC = letterWords(corrected);
  const removed = multisetMinus(wordsO, wordsC).filter(w => !FILLERS.has(w));
  const added = multisetMinus(wordsC, wordsO).filter(w => !INSERTABLE.has(w));
  const repeated = multisetMinus(wordsO, wordsC).filter(w => wordsC.includes(w));
  if (!removed.length && !added.length) return { safe: true };
  if (removed.some(w => (PROTECTED.has(w) || dentalProtectedWords().has(w)) && !repeated.includes(w))) return { safe: false, reason: "reemplaza un término que ya era válido" };
  if (!removed.length) return { safe: false, reason: "agrega contenido que no se dictó" };
  if (!added.length) return removed.every(w => FILLERS.has(w) || INSERTABLE.has(w)) ? { safe: true } : { safe: false, reason: "borra contenido dictado" };
  const a = removed.join(""), b = added.join("");
  const limit = Math.max(1, Math.round(Math.max(a.length, b.length) * 0.34));
  if (Math.min(a.length, b.length) < 3 || levenshtein(a, b) > limit) return { safe: false, reason: "no se parece a lo dictado" };
  return { safe: true };
}

/**
 * Compara el texto dictado con la versión corregida por la IA palabra a palabra y aplica solo los cambios seguros.
 * Lo que cambia números, piezas, negaciones o términos clínicos válidos se devuelve como «no aplicado».
 */
export function reconcileCorrection(source: string, aiText: string): { text: string; corrections: TranscriptCorrection[] } {
  const a = source.split(/\s+/).filter(Boolean), b = aiText.split(/\s+/).filter(Boolean);
  if (!b.length || !a.length) return { text: source, corrections: [] };
  if (b.length > a.length * 2 + 10 || b.length * 3 < a.length) return { text: source, corrections: [{ original: "(texto completo)", corrected: "(reescrito)", origin: "ia", applied: false, reason: "la IA reescribió demasiado; se dejó el texto dictado" }] };
  let pre = 0;
  while (pre < a.length && pre < b.length && key(a[pre]) === key(b[pre])) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && key(a[a.length - 1 - suf]) === key(b[b.length - 1 - suf])) suf++;
  const midA = a.slice(pre, a.length - suf), midB = b.slice(pre, b.length - suf);
  if (midA.length * midB.length > 1_500_000) return { text: source, corrections: [{ original: "(texto completo)", corrected: "(muy largo)", origin: "ia", applied: false, reason: "dictado demasiado largo para comparar; se dejó el texto dictado" }] };
  const ka = midA.map(key), kb = midB.map(key);
  const dp: Uint32Array[] = Array.from({ length: ka.length + 1 }, () => new Uint32Array(kb.length + 1));
  for (let i = ka.length - 1; i >= 0; i--) for (let j = kb.length - 1; j >= 0; j--) dp[i][j] = ka[i] === kb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: string[] = a.slice(0, pre).map((token, i) => (key(token) === key(b[i]) ? b[i] : token));
  const corrections: TranscriptCorrection[] = [];
  let i = 0, j = 0;
  const flush = (origTokens: string[], aiTokens: string[]) => {
    if (!origTokens.length && !aiTokens.length) return;
    const original = origTokens.join(" "), corrected = aiTokens.join(" ");
    if (origTokens.map(key).filter(Boolean).join(" ") === aiTokens.map(key).filter(Boolean).join(" ")) { out.push(...(aiTokens.length ? aiTokens : origTokens)); return; }
    const verdict = judgeCorrection(original, corrected);
    if (verdict.safe) { out.push(...aiTokens); corrections.push({ original: original || "—", corrected: corrected || "—", origin: "ia", applied: true }); }
    else { out.push(...origTokens); corrections.push({ original: original || "—", corrected: corrected || "—", origin: "ia", applied: false, reason: verdict.reason }); }
  };
  let hunkA: string[] = [], hunkB: string[] = [];
  while (i < ka.length || j < kb.length) {
    if (i < ka.length && j < kb.length && ka[i] === kb[j]) {
      flush(hunkA, hunkB); hunkA = []; hunkB = [];
      out.push(midB[j]); i++; j++;
    } else if (j < kb.length && (i >= ka.length || dp[i][j + 1] >= dp[i + 1][j])) { hunkB.push(midB[j]); j++; }
    else { hunkA.push(midA[i]); i++; }
  }
  flush(hunkA, hunkB);
  out.push(...a.slice(a.length - suf).map((token, k) => { const other = b[b.length - suf + k]; return key(token) === key(other) ? other : token; }));
  return { text: out.join(" "), corrections };
}

// ---------- Autocorrecciones dictadas («la 2.4, no, perdón, la 2.5») ----------
const SPOKEN_UNIT = "(?:uno|dos|tres|cuatro|cinco|seis|siete|ocho)";
const TOOTH_TOKEN = `(?:\\d\\.\\d|\\d{1,2}|${SPOKEN_UNIT}\\s+(?:punto\\s+)?${SPOKEN_UNIT})`;
const FIX_CUE = "(?:no[,\\s]+)?(?:perd[oó]n|mejor\\s+dicho|digo|corrijo|me\\s+equivoqu[eé])";
const TOOTH_INTRO = "(?:es\\s+)?(?:en\\s+)?(?:la\\s+|el\\s+|(?:pieza|diente)\\s+)?(?:(?:fdi|iso)\\s+)?";
// Lo que va entre la pieza dicha y la corrección no puede nombrar otra pieza.
const NO_OTHER_TOOTH = "(?:(?!\\d\\.\\d|\\bpieza\\b|\\bdiente\\b)[^.;\\n])*?";
const NOT_A_TOOTH_AFTER = "(?![\\d.]?\\d)(?!\\s*(?:mil\\b|mm\\b|mil[ií]metros|pesos|%|hrs?\\b|horas))";
const SELF_FIX_TOOTH = new RegExp(`(?<![\\p{L}\\d.])((?:pieza|diente|(?:en\\s+)?(?:la|el))\\s+)?(?:(?:fdi|iso)\\s+)?(${TOOTH_TOKEN})${NOT_A_TOOTH_AFTER}(${NO_OTHER_TOOTH})[,\\s]+${FIX_CUE}[,:\\s]+${TOOTH_INTRO}(${TOOTH_TOKEN})${NOT_A_TOOTH_AFTER}`, "giu");
// «…la 2.4 caries mesial, no, la 2.5»: un «no» seguido de otra pieza con punto FDI también corrige.
// Solo si la pieza nueva cierra la frase («…, no, la 2.5.» o «…, no, la 2.5, caries…»): «caries no la 4.6 sana» no se toca.
const SELF_FIX_TOOTH_NO = /(?<![\p{L}\d.])(\d\.\d)((?:(?!\d\.\d|\bpieza\b|\bdiente\b)[^.;\n])*?)[,\s]+no[,\s]+(?:es\s+)?(?:la|el|(?:pieza|diente))\s+(\d\.\d)(?![\d.]?\d)(?=\s*(?:[,.;\n]|$))/giu;
// «la muela 36 no, la 46 perdón»: la pieza equivocada, un «no», la correcta y el «perdón» al final. Solo con «muela/pieza/diente» delante.
const SELF_FIX_TOOTH_NO_PARDON = /(?<![\p{L}\d.])((?:la\s+|el\s+)?(?:muela|pieza|diente)\s+)(?:\d\.\d|\d{2})\s*,?\s*no[,\s]+(?:es\s+)?(?:la\s+|el\s+)?(?:(?:muela|pieza|diente)\s+)?(\d\.\d|(?:[1-4]\d|5[1-9]|6\d|7\d|8[0-5]))(?![\d.]?\d)\s*,?\s*(?:perd[oó]n|mejor\s+dicho|digo)(?!\p{L})/giu;
const FACE = "(?:mesial|distal|oclusal|vestibular|palatin[ao]|lingual|incisal)";
const SELF_FIX_FACE = new RegExp(`(?<!\\p{L})${FACE}[,\\s]+${FIX_CUE}[,:\\s]+(${FACE})(?!\\p{L})`, "giu");

/**
 * Aplica las autocorrecciones dichas en voz alta: deja solo lo corregido y registra el cambio
 * para mostrarlo en «Texto corregido». Corre antes de las reglas y de la IA.
 */
/**
 * «resina Filtek resina Filtek Z250»: el reconocimiento de voz (o el dictado a trompicones) repite un tramo de hasta tres palabras
 * pegado a sí mismo. Se deja una sola vez y queda visible en «Texto corregido». Solo palabras de 3 o más letras (no toca «tubo, tubo» con coma ni cifras).
 */
export function collapseRepeatedPhrases(text: string): { text: string; corrections: TranscriptCorrection[] } {
  const corrections: TranscriptCorrection[] = [];
  const out = text.replace(/(?<!\p{L})(\p{L}{3,}(?:[ \t]+\p{L}{3,}){0,2})[ \t]+\1(?!\p{L})/giu, (match, phrase: string) => {
    corrections.push({ original: match, corrected: phrase, origin: "diccionario", applied: true, reason: "Tramo repetido en el dictado: se dejó una sola vez." });
    return phrase;
  });
  return { text: out, corrections };
}

export function applySelfCorrections(text: string): { text: string; corrections: TranscriptCorrection[] } {
  const corrections: TranscriptCorrection[] = [];
  const note = (original: string, corrected: string) => corrections.push({ original, corrected, origin: "diccionario", applied: true, reason: "Autocorrección dictada" });
  let out = text.replace(SELF_FIX_TOOTH, (whole, intro: string | undefined, old: string, middle: string, next: string) => {
    // Un número suelto («20 … perdón 30») no es una pieza: solo «pieza 20», «la 16», «2.4» o «dos cuatro».
    // «la 16» (artículo) solo cuenta si el número puede ser una pieza y no es un día del mes («la 20 de marzo»).
    const article = Boolean(intro) && !/^(?:pieza|diente)/i.test(intro ?? "");
    if (/^\d{1,2}$/.test(old) && !intro) return whole;
    if (article && /^\d{1,2}$/.test(old) && (!/^(?:1\d|2\d|3\d|4[0-8]|5[1-9]|6\d|7\d|8[0-5])$/.test(old) || /^\s*de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/i.test(middle))) return whole;
    // El artículo y la etiqueta «FDI» de lo corregido no se repiten: «la 16 por oclusal, no perdón, en la FDI 1.6» → «la 1.6 por oclusal».
    const value = `${intro ?? ""}${next}${middle}`;
    note(whole, value);
    return value;
  });
  out = out.replace(SELF_FIX_TOOTH_NO_PARDON, (whole, intro: string, next: string) => { const value = `${intro}${next}`; note(whole, value); return value; });
  out = out.replace(SELF_FIX_TOOTH_NO, (whole, _old: string, middle: string, next: string) => { const value = `${next}${middle}`; note(whole, value); return value; });
  // «mesial vestibular 5, perdón, 6 milímetros» / «movilidad uno, no, movilidad dos»: vale lo corregido.
  out = out.replace(/(?<![\d.,])(\d{1,2})(\s*(?:mm|mil[ií]metros)?)\s*,?\s*(?:perd[oó]n|mejor\s+dicho|quise\s+decir|digo)\s*,?\s*(\d{1,2})(?![\d.,]?\d)/giu, (whole, _old: string, _unit: string, next: string) => { note(whole, next); return next; });
  out = out.replace(/(?<!\p{L})(movilidad(?:\s+dentaria)?(?:\s+(?:de\s+)?grado)?)\s+(?:0|1|2|3|cero|uno|dos|tres|i{1,3})\s*,?\s*(?:no|perd[oó]n|mejor\s+dicho)\s*,?\s*(movilidad(?:\s+dentaria)?(?:\s+(?:de\s+)?grado)?\s+(?:0|1|2|3|cero|uno|dos|tres|i{1,3}))(?!\p{L})/giu, (whole, _old: string, next: string) => { note(whole, next); return next; });
  out = out.replace(SELF_FIX_FACE, (whole, next: string) => { note(whole, next); return next; });
  return { text: out, corrections };
}

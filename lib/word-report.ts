/**
 * Informes que los centros radiológicos y médicos mandan en Word (.doc, .docx), LibreOffice (.odt), RTF o texto (.txt).
 * La bandeja y la ficha guardan PDF o imágenes, así que el documento se pasa a un PDF con su texto (y, en .docx y .odt,
 * las imágenes que trae) antes de guardarlo o leerlo con IA.
 * Funciona igual en el navegador y en el Worker: no usa nada de Node ni programas externos.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

export type WordKind = "docx" | "doc" | "odt" | "rtf" | "txt";
/** Lo que el selector de archivos debe ofrecer además de PDF e imágenes. */
export const WORD_ACCEPT = ".doc,.docx,.odt,.rtf,.txt,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/rtf,text/rtf,text/plain";
/** ¿El nombre parece un documento de texto que se pasa a PDF? (para el navegador, antes de leer el contenido). */
export const looksLikeTextDocument = (name: string) => /\.(docx?|odt|rtf|txt)$/i.test(name);

/**
 * Reconoce el documento por su contenido: .docx (ZIP con word/document.xml), .odt (ZIP con content.xml de texto),
 * .doc (OLE con «WordDocument») y .rtf («{\\rtf»). Un .txt no tiene firma: solo se acepta por el nombre y si es texto.
 */
export function wordKind(bytes: Uint8Array, name = ""): WordKind | null {
  if (bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "{\\rtf") return "rtf";
  if (bytes.length > 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 && bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1) {
    try { return readCfb(bytes).has("WordDocument") ? "doc" : null; } catch { return null; }
  }
  if (bytes.length > 30 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    try {
      const entries = zipEntries(bytes);
      if (entries.has("word/document.xml")) return "docx";
      const mime = entries.get("mimetype");
      return entries.has("content.xml") && mime && mime.method === 0 && new TextDecoder().decode(bytes.subarray(mime.offset, mime.offset + mime.size)) === "application/vnd.oasis.opendocument.text" ? "odt" : null;
    } catch { return null; }
  }
  if (/\.txt$/i.test(name) && bytes.length && !bytes.includes(0)) return "txt";
  return null;
}

/** Nombre del PDF que reemplaza al documento: «informe.docx» → «informe.pdf». */
export const pdfNameFor = (name: string) => (name.replace(/\.(docx?|odt|rtf|txt)$/i, "").trim() || "informe") + ".pdf";

// ───────────────────────────── .docx (ZIP + XML) ─────────────────────────────

type ZipEntry = { method: number; offset: number; size: number };

function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("zip sin directorio");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const offset = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    entries.set(name, { method, offset, size });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

async function unzip(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const data = bytes.slice(entry.offset, entry.offset + entry.size);
  if (entry.method === 0) return data;
  if (entry.method !== 8) throw new Error("compresión no soportada");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decodeXml = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) =>
  code[0] === "#" ? String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : ENTITIES[code] ?? all);

/** Párrafos del cuerpo de un .docx. Las celdas de una tabla quedan en la misma línea, separadas por « · ». */
export function docxParagraphs(xml: string): string[] {
  const body = xml.replace(/<w:(del|instrText)\b[\s\S]*?<\/w:\1>/g, "");
  const lines: string[] = [];
  let text = "", cells = 0;
  for (const token of body.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<(\/?)w:(tc|tr|p)\b[^>]*?(\/?)>/g)) {
    const [, chars, inline, closing, tag, self] = token;
    if (chars !== undefined) text += decodeXml(chars);
    else if (inline === "tab") text += "\t";
    else if (inline) text += "\n";
    else if (tag === "tc") { if (closing) { cells--; text += " · "; } else if (!self) cells++; }
    else if (tag === "tr" && closing) { lines.push(...text.split("\n")); text = ""; }
    // Dentro de una celda, el párrafo no corta la fila: las celdas quedan en una misma línea.
    else if (tag === "p" && (closing || self) && cells <= 0) { lines.push(...text.split("\n")); text = ""; }
  }
  if (text) lines.push(...text.split("\n"));
  return tidy(lines);
}

export async function docxContent(bytes: Uint8Array): Promise<{ lines: string[]; images: Uint8Array[] }> {
  const entries = zipEntries(bytes);
  const main = entries.get("word/document.xml");
  if (!main) throw new Error("sin documento");
  const xml = new TextDecoder().decode(await unzip(bytes, main));
  const parts = [...entries.keys()].filter(name => /^word\/(header|footer)\d*\.xml$/.test(name)).sort();
  const header: string[] = [];
  for (const name of parts.filter(name => name.includes("header"))) header.push(...docxParagraphs(new TextDecoder().decode(await unzip(bytes, entries.get(name)!))));
  const lines = [...new Set(header)].concat(docxParagraphs(xml));
  const images: Uint8Array[] = [];
  for (const [name, entry] of entries) {
    if (!/^word\/media\/[^/]+\.(png|jpe?g)$/i.test(name) || images.length >= 12) continue;
    const image = await unzip(bytes, entry).catch(() => null);
    if (image && image.length > 8 * 1024) images.push(image);
  }
  return { lines, images };
}

// ─────────────────────────── .doc (Word 97-2003, OLE) ───────────────────────────

/** Lee los flujos de un archivo OLE (Compound File Binary). Solo lo necesario para sacar el texto de un .doc. */
function readCfb(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorSize = 1 << view.getUint16(0x1e, true), miniSize = 1 << view.getUint16(0x20, true);
  const firstDir = view.getUint32(0x30, true), miniCutoff = view.getUint32(0x38, true);
  const firstMiniFat = view.getUint32(0x3c, true), firstDifat = view.getUint32(0x44, true);
  const sectorAt = (n: number) => 512 + n * sectorSize;
  const difat: number[] = [];
  for (let i = 0; i < 109; i++) difat.push(view.getUint32(0x4c + i * 4, true));
  for (let next = firstDifat, guard = 0; next < 0xfffffffa && guard < 1000; guard++) {
    const at = sectorAt(next), per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) difat.push(view.getUint32(at + i * 4, true));
    next = view.getUint32(at + per * 4, true);
  }
  const fat: number[] = [];
  for (const sector of difat) {
    if (sector >= 0xfffffffa) continue;
    const at = sectorAt(sector);
    if (at + sectorSize > bytes.length) continue;
    for (let i = 0; i < sectorSize / 4; i++) fat.push(view.getUint32(at + i * 4, true));
  }
  const chain = (start: number, table: number[]) => { const list: number[] = []; for (let s = start; s < 0xfffffffa && list.length <= table.length; s = table[s] ?? 0xfffffffe) list.push(s); return list; };
  const read = (start: number) => { const list = chain(start, fat); const out = new Uint8Array(list.length * sectorSize); list.forEach((s, i) => out.set(bytes.subarray(sectorAt(s), sectorAt(s) + sectorSize), i * sectorSize)); return out; };
  const dir = read(firstDir), dirView = new DataView(dir.buffer);
  const miniFatBytes = firstMiniFat < 0xfffffffa ? read(firstMiniFat) : new Uint8Array(0);
  const miniFat = Array.from({ length: miniFatBytes.length / 4 }, (_, i) => new DataView(miniFatBytes.buffer).getUint32(i * 4, true));
  const rootStart = dirView.getUint32(0x74, true);
  const miniStream = read(rootStart);
  const streams = new Map<string, Uint8Array>();
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const nameLength = dirView.getUint16(at + 0x40, true), type = dir[at + 0x42];
    if (type !== 2 || nameLength < 2) continue;
    const name = String.fromCharCode(...new Uint16Array(dir.slice(at, at + nameLength - 2).buffer));
    const start = dirView.getUint32(at + 0x74, true), size = dirView.getUint32(at + 0x78, true);
    if (size < miniCutoff) {
      const list = chain(start, miniFat), out = new Uint8Array(list.length * miniSize);
      list.forEach((s, i) => out.set(miniStream.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize));
      streams.set(name, out.subarray(0, size));
    } else streams.set(name, read(start).subarray(0, size));
  }
  return streams;
}

const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const cp1252 = (code: number) => code >= 0x80 && code < 0xa0 ? CP1252[code - 0x80] : String.fromCharCode(code);

/** Texto de un .doc a partir de su tabla de piezas (Word 97 en adelante). Quita los códigos de campo. */
export function docText(bytes: Uint8Array): string {
  const streams = readCfb(bytes);
  const word = streams.get("WordDocument");
  if (!word || word.length < 0x1aa) throw new Error("sin WordDocument");
  const wv = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (wv.getUint16(0x0b, true) & 0x01) throw new Error("cifrado");
  const table = streams.get(wv.getUint16(0x0a, true) & 0x0200 ? "1Table" : "0Table");
  if (!table) throw new Error("sin tabla");
  const fcClx = wv.getUint32(0x1a2, true), lcbClx = wv.getUint32(0x1a6, true);
  const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let at = fcClx;
  while (at < fcClx + lcbClx && table[at] === 0x01) at += 3 + tv.getUint16(at + 1, true);
  if (table[at] !== 0x02) throw new Error("sin piezas");
  const lcb = tv.getUint32(at + 1, true), pieces = (lcb - 4) / 12, base = at + 5;
  let raw = "";
  for (let i = 0; i < pieces; i++) {
    const start = tv.getUint32(base + i * 4, true), end = tv.getUint32(base + (i + 1) * 4, true);
    const fcValue = tv.getUint32(base + (pieces + 1) * 4 + i * 8 + 2, true);
    const compressed = (fcValue & 0x40000000) !== 0, fc = fcValue & 0x3fffffff;
    if (compressed) for (let c = 0; c < end - start; c++) raw += cp1252(word[fc / 2 + c] ?? 32);
    else for (let c = 0; c < end - start; c++) raw += String.fromCharCode(wv.getUint16(fc + c * 2, true));
  }
  // Campos: \x13 código \x14 resultado \x15 → se deja solo el resultado.
  let text = "", depth = 0;
  const skipping: boolean[] = [];
  // Fin de fila de tabla: marca de celda seguida de marca de fila (\x07\x07) → salto de línea.
  for (const ch of raw.replace(/\x07\x07/g, "\x07\r")) {
    if (ch === "\x13") { skipping.push(true); depth++; continue; }
    if (ch === "\x14") { if (depth) skipping[depth - 1] = false; continue; }
    if (ch === "\x15") { skipping.pop(); depth = Math.max(0, depth - 1); continue; }
    if (skipping.some(Boolean)) continue;
    text += ch === "\x07" ? " · " : ch === "\x0b" || ch === "\x0c" ? "\n" : ch === "\r" ? "\n" : ch === "\t" ? "\t" : ch < " " ? "" : ch;
  }
  return text;
}

// ───────────────────────────── .odt (LibreOffice) ─────────────────────────────

/** Párrafos de un .odt: text:p y text:h; las celdas de tabla en una línea, separadas por « · ». */
export function odtParagraphs(xml: string): string[] {
  const body = xml.slice(Math.max(0, xml.indexOf("<office:body")));
  const lines: string[] = [];
  let text = "";
  for (const token of body.matchAll(/<(\/?)(text:p|text:h|text:tab|text:line-break|text:s|table:table-cell|table:table-row|text:list-item)\b([^>]*?)(\/?)>|<[^>]*>|([^<]+)/g)) {
    const [, closing, tag, attrs, self, chars] = token;
    if (chars !== undefined) { text += decodeXml(chars); continue; }
    if (!tag) continue;
    if (tag === "text:tab") text += "\t";
    else if (tag === "text:line-break") text += "\n";
    else if (tag === "text:s") text += " ".repeat(Number(/text:c="(\d+)"/.exec(attrs)?.[1] ?? 1));
    else if (tag === "table:table-cell" && closing) text += " · ";
    else if (tag === "table:table-row" && closing) { lines.push(...text.split("\n")); text = ""; }
    else if ((tag === "text:p" || tag === "text:h") && (closing || self)) {
      // Dentro de una celda, el párrafo no corta la fila.
      if (!insideCell(body, token.index ?? 0)) { lines.push(...text.split("\n")); text = ""; }
    }
  }
  if (text) lines.push(...text.split("\n"));
  return tidy(lines);
}
function insideCell(xml: string, at: number): boolean {
  const open = xml.lastIndexOf("<table:table-cell", at), close = xml.lastIndexOf("</table:table-cell>", at);
  return open > close;
}

async function odtContent(bytes: Uint8Array): Promise<{ lines: string[]; images: Uint8Array[] }> {
  const entries = zipEntries(bytes);
  const lines = odtParagraphs(new TextDecoder().decode(await unzip(bytes, entries.get("content.xml")!)));
  const images: Uint8Array[] = [];
  for (const [name, entry] of entries) {
    if (!/^Pictures\/[^/]+\.(png|jpe?g)$/i.test(name) || images.length >= 12) continue;
    const image = await unzip(bytes, entry).catch(() => null);
    if (image && image.length > 8 * 1024) images.push(image);
  }
  return { lines, images };
}

// ─────────────────────────────── .rtf ───────────────────────────────

/** Texto de un RTF: quita tablas de fuentes y colores, imágenes y demás grupos ocultos; respeta \par, \tab, \'xx y \uN. */
export function rtfText(source: string): string {
  const skipWords = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "headerl", "headerr", "footerl", "footerr", "listtable", "listoverridetable", "rsidtbl", "xmlnstbl", "themedata", "colorschememapping", "datastore", "latentstyles", "generator", "fldinst", "bkmkstart", "bkmkend", "mmathPr", "pgdsctbl", "revtbl"]);
  let out = "", i = 0, uc = 1, pendingSkip = 0;
  const stack: Array<{ skip: boolean; uc: number }> = [];
  let skip = false;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "{") { stack.push({ skip, uc }); i++; if (source.startsWith("\\*", i)) { skip = true; i += 2; } continue; }
    if (ch === "}") { const prev = stack.pop(); skip = prev?.skip ?? false; uc = prev?.uc ?? 1; i++; continue; }
    if (ch === "\\") {
      const next = source[i + 1];
      if (next === "'") { const code = parseInt(source.slice(i + 2, i + 4), 16); i += 4; if (pendingSkip) { pendingSkip--; continue; } if (!skip && !Number.isNaN(code)) out += cp1252(code); continue; }
      if (next === "\\" || next === "{" || next === "}") { if (!skip) out += next; i += 2; continue; }
      if (next === "~") { if (!skip) out += "\u00a0"; i += 2; continue; }
      if (next === "\n" || next === "\r") { if (!skip) out += "\n"; i += 2; continue; }
      const match = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(source.slice(i, i + 40));
      if (!match) { i += 2; continue; }
      i += match[0].length;
      const [, word, arg] = match;
      if (skipWords.has(word)) { skip = true; continue; }
      if (skip) continue;
      if (word === "par" || word === "line" || word === "row" || word === "sect" || word === "page") out += "\n";
      else if (word === "tab") out += "\t";
      else if (word === "cell") out += " · ";
      else if (word === "uc") uc = Number(arg ?? 1);
      else if (word === "u") { const code = Number(arg); out += String.fromCharCode(code < 0 ? code + 65536 : code); pendingSkip = uc; }
      else if (word === "emdash") out += "—"; else if (word === "endash") out += "–"; else if (word === "bullet") out += "•";
      else if (word === "lquote") out += "‘"; else if (word === "rquote") out += "’"; else if (word === "ldblquote") out += "“"; else if (word === "rdblquote") out += "”";
      continue;
    }
    if (ch === "\r" || ch === "\n") { i++; continue; }
    if (pendingSkip) { pendingSkip--; i++; continue; }
    if (!skip) out += ch;
    i++;
  }
  return out;
}

const decodeText = (bytes: Uint8Array) => { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return Array.from(bytes, cp1252).join(""); } };

// ─────────────────────────────── PDF ───────────────────────────────

function tidy(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\t/g, "    ").replace(/( · )+\s*$/, "").replace(/^\s*( · )+/, "").replace(/[ \u00a0]+$/, "");
    if (!line.trim() && (!out.length || !out[out.length - 1].trim())) continue;
    out.push(line);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
/** La letra estándar del PDF solo trae Latin-1 y algunos signos: lo demás se cambia por algo legible. */
const printable = (text: string) => text.replace(/[\u2010\u2011\u2212]/g, "-").replace(/[\u2022\u25cf\u25aa\uf0b7]/g, "•").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, ch => WIN_ANSI_EXTRA.has(ch) ? ch : "");

function wrap(line: string, font: PDFFont, size: number, width: number): string[] {
  const words = line.split(/(\s+)/), out: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current + word;
    if (font.widthOfTextAtSize(next, size) <= width || !current.trim()) { current = next; continue; }
    out.push(current.trimEnd()); current = word.trimStart();
  }
  // Una palabra más larga que la línea (una URL) se corta a la fuerza.
  for (const piece of [current]) {
    let rest = piece;
    while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
      out.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    out.push(rest);
  }
  return out;
}

/** Arma el PDF con el texto del informe y, al final, sus imágenes. Lleva una nota de que viene de un Word. */
export async function textToPdf(lines: string[], images: Uint8Array[], originalName: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfNameFor(originalName)); pdf.setProducer("SpeakDent"); pdf.setCreator("SpeakDent · informe recibido en Word");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const [pageW, pageH, margin, size, lead] = [595.28, 841.89, 56, 10.5, 14.5];
  let page = pdf.addPage([pageW, pageH]), y = pageH - margin;
  const note = printable(`Convertido a PDF por SpeakDent desde «${originalName}». Se conserva el texto; el diseño original puede verse distinto.`);
  for (const part of wrap(note, font, 8, pageW - margin * 2)) { page.drawText(part, { x: margin, y, size: 8, font, color: rgb(0.45, 0.43, 0.5) }); y -= 11; }
  y -= 10;
  for (const line of lines) {
    for (const part of line.trim() ? wrap(printable(line), font, size, pageW - margin * 2) : [""]) {
      if (y < margin) { page = pdf.addPage([pageW, pageH]); y = pageH - margin; }
      if (part) page.drawText(part, { x: margin, y, size, font, color: rgb(0.1, 0.1, 0.12) });
      y -= lead;
    }
  }
  for (const bytes of images) {
    const image = await (bytes[0] === 0x89 ? pdf.embedPng(bytes) : pdf.embedJpg(bytes)).catch(() => null);
    if (!image) continue;
    const scale = Math.min((pageW - margin * 2) / image.width, (pageH - margin * 2) / image.height, 1);
    const w = image.width * scale, h = image.height * scale;
    if (y - h < margin) { page = pdf.addPage([pageW, pageH]); y = pageH - margin; }
    page.drawImage(image, { x: margin, y: y - h, width: w, height: h });
    y -= h + 16;
  }
  return pdf.save();
}

/** Convierte un .doc, .docx, .odt, .rtf o .txt en PDF. Devuelve null si no es un Word o no se pudo leer (cifrado, dañado, vacío). */
export async function wordToPdf(bytes: Uint8Array, name: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const kind = wordKind(bytes, name);
  if (!kind) return null;
  try {
    const { lines, images } = kind === "docx" ? await docxContent(bytes)
      : kind === "odt" ? await odtContent(bytes)
      : { lines: tidy((kind === "doc" ? docText(bytes) : kind === "rtf" ? rtfText(Array.from(bytes, b => String.fromCharCode(b)).join("")) : decodeText(bytes)).replace(/\r\n?/g, "\n").split("\n")), images: [] };
    if (!lines.some(line => line.trim()) && !images.length) return null;
    return { bytes: await textToPdf(lines, images, name || `informe.${kind}`), name: pdfNameFor(name || "informe") };
  } catch { return null; }
}

/** Para la bandeja: cada adjunto Word, LibreOffice, RTF o texto se cambia por su PDF; el resto pasa igual. */
export async function wordAttachmentsAsPdf<T extends { filename?: string | null; mimeType?: string | null; content: ArrayBuffer | Uint8Array | string }>(attachments: readonly T[]): Promise<T[]> {
  const out: T[] = [];
  for (const attachment of attachments) {
    if (typeof attachment.content === "string") { out.push(attachment); continue; }
    const bytes = attachment.content instanceof Uint8Array ? attachment.content : new Uint8Array(attachment.content);
    const converted = wordKind(bytes, attachment.filename ?? "") ? await wordToPdf(bytes, attachment.filename ?? "") : null;
    out.push(converted ? { ...attachment, filename: converted.name, mimeType: "application/pdf", content: converted.bytes } : attachment);
  }
  return out;
}

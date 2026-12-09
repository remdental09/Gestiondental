/**
 * Texto enriquecido exportado por otras plataformas → texto simple.
 * Varias plataformas guardan la evolución como JSON de su editor: Quill ({"ops":[{"insert":"texto\n"}]})
 * o ProseMirror/TipTap ({"type":"doc",…}). Si se guarda tal cual, la ficha muestra llaves, comillas y «\n».
 * Aquí se deja solo el texto del clínico, con sus saltos de línea. Funciones puras, sin dependencias.
 */

type Json = unknown;
const asArray = (value: Json): Json[] => (Array.isArray(value) ? value : []);
const asRecord = (value: Json): Record<string, Json> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Json>) : {});

/** ProseMirror/TipTap → texto con saltos de línea. */
function proseMirrorText(node: Json): string {
  const n = asRecord(node), type = String(n.type ?? "");
  if (type === "text") return String(n.text ?? "");
  if (type === "hardBreak") return "\n";
  const children = asArray(n.content);
  if (type === "listItem") return "• " + children.map(proseMirrorText).join("\n").replace(/\n/g, "\n  ");
  const inner = children.map(proseMirrorText);
  return type === "doc" || type === "bulletList" || type === "orderedList" ? inner.join("\n") : inner.join("");
}

/** Quill Delta → texto; las viñetas de lista quedan como «• ». Los insertos que no son texto (imágenes) se omiten. */
function deltaText(ops: Json[]): string {
  const lines: string[] = [];
  let line = "";
  for (const raw of ops) {
    const op = asRecord(raw), insert = typeof op.insert === "string" ? op.insert : "", attrs = asRecord(op.attributes);
    const parts = insert.split("\n");
    parts.forEach((part, index) => {
      line += part;
      if (index < parts.length - 1) { lines.push((attrs.list === "bullet" || attrs.list === "ordered" ? "• " : "") + line); line = ""; }
    });
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

/** Convierte un valor JSON ya leído; null si no es un formato de editor conocido. */
function fromJson(data: Json): string | null {
  if (typeof data === "string") return looksLikeEditorJson(data) ? richTextToPlain(data) : data; // JSON guardado dos veces
  const record = asRecord(data);
  if (record.type === "doc") return proseMirrorText(data);
  if (Array.isArray(record.ops)) return deltaText(record.ops);
  if (Array.isArray(data) && data.length && data.every(item => item && typeof item === "object" && "insert" in (item as object))) return deltaText(data);
  if (Array.isArray(data) && data.every(item => typeof item === "string")) return (data as string[]).join("\n");
  return null;
}

/** JSON.parse tolerante: algunas exportaciones (o Excel) dejan saltos de línea y tabulaciones reales dentro de las comillas. */
function parseLenient(text: string): Json | undefined {
  try { return JSON.parse(text) as Json; } catch { /* se intenta reparar */ }
  let out = "", quoted = false, escaped = false;
  for (const ch of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
      else if (ch === "\n") { out += "\\n"; continue; }
      else if (ch === "\r") continue;
      else if (ch === "\t") { out += "\\t"; continue; }
    } else if (ch === '"') quoted = true;
    out += ch;
  }
  try { return JSON.parse(out) as Json; } catch { return undefined; }
}

/** Último recurso para JSON cortado o mal formado: junta los textos de cada «"insert":"…"» o «"text":"…"». */
function salvageInserts(text: string): string | null {
  const found = [...text.matchAll(/"(?:insert|text)"\s*:\s*"((?:[^"\\]|\\.)*)"?/g)].map(m => m[1]);
  if (!found.length) return null;
  return found.map(raw => { try { return JSON.parse(`"${raw.replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t")}"`) as string; } catch { return raw.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\"); } }).join("");
}

/** ¿Parece JSON de un editor de texto (Quill u otro)? */
export function looksLikeEditorJson(text: string): boolean {
  const t = text.trim();
  return /^"?\s*[{[]/.test(t) && /\\?"(?:ops|insert|type)\\?"\s*:/.test(t);
}

/** Texto enriquecido (o texto común) → texto simple, con saltos de línea limpios. Un texto común sale igual (salvo espacios). */
export function richTextToPlain(raw: string): string {
  let text = raw.trim();
  if (/^"?\s*[{[]/.test(text)) {
    const data = parseLenient(text);
    const converted = data === undefined ? (looksLikeEditorJson(text) ? salvageInserts(text) : null) : fromJson(data);
    if (converted !== null) text = converted;
  }
  return text
    .replace(/\r\n?/g, "\n").replace(/\\n/g, "\n")
    .replace(/[ \t ]+\n/g, "\n").replace(/[ \t ]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Cuerpo ya guardado de una evolución importada: la línea de procedencia («Importada desde…») se conserva y
 * cada bloque JSON de editor que aparezca (al inicio o tras esa línea) se cambia por su texto. Si no hay nada que limpiar, devuelve el mismo texto.
 */
export function cleanStoredNoteBody(body: string): string {
  if (!/"(?:ops|insert)"|"type"\s*:\s*"doc"/.test(body)) return body;
  // Formatos guardados: «JSON\n\n— Importada desde…» o «Importada desde…\n\nJSON». El JSON puede traer saltos dobles reales
  // adentro, así que se toma completo: desde el primer bloque que parece JSON hasta la línea de procedencia final (o el final).
  const blocks = body.split(/\n{2,}/);
  const start = blocks.findIndex(block => looksLikeEditorJson(block));
  if (start < 0) return body;
  const end = blocks.length - 1 > start && /^— Importada desde/.test(blocks[blocks.length - 1]) ? blocks.length - 1 : blocks.length;
  const plain = richTextToPlain(blocks.slice(start, end).join("\n\n"));
  if (!plain) return body;
  const cleaned = [...blocks.slice(0, start), plain, ...blocks.slice(end)].join("\n\n");
  return cleaned === body ? body : cleaned;
}

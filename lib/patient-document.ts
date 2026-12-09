/**
 * Documento de identidad del paciente. Chile usa RUN/RUT con dígito verificador; un paciente extranjero sin RUT se
 * inscribe con su pasaporte o con otro documento de su país (DNI, cédula, DPI…), que no tienen un formato común.
 * Se guarda en la misma columna `rut`: el RUT sin puntos ni guion; el pasaporte y el documento extranjero en
 * mayúsculas y solo con letras y números (sin tildes, espacios ni guiones). Que sea pasaporte (y su país) queda en
 * los datos adicionales de la ficha (`profile.documentType`, `profile.documentCountry`): las fichas antiguas no
 * cambian y su tipo se sigue deduciendo del valor guardado.
 */
export type DocumentType = "rut" | "pasaporte" | "extranjero";
/** Tipo guardado en los datos adicionales: vacío = se deduce del número (RUT válido o documento extranjero). */
export type StoredDocumentKind = "" | "pasaporte" | "extranjero";

export const FOREIGN_DOCUMENT_MIN = 4;
export const FOREIGN_DOCUMENT_MAX = 20;

export const cleanRutValue = (value: string) => value.toUpperCase().replace(/[^0-9K]/g, "");

export function isValidChileanRut(value: string): boolean {
  const clean = cleanRutValue(value), body = clean.slice(0, -1), digit = clean.slice(-1);
  if (!/^\d{1,9}$/.test(body) || !/^[0-9K]$/.test(digit)) return false;
  let sum = 0, factor = 2;
  for (let index = body.length - 1; index >= 0; index -= 1) { sum += Number(body[index]) * factor; factor = factor === 7 ? 2 : factor + 1; }
  const expected = 11 - (sum % 11);
  return (expected === 11 ? "0" : expected === 10 ? "K" : String(expected)) === digit;
}

export function formatChileanRut(value: string): string {
  const clean = cleanRutValue(value), body = clean.slice(0, -1), digit = clean.slice(-1);
  return body ? `${Number(body).toLocaleString("es-CL")}-${digit}` : value;
}

export const cleanForeignDocument = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Cualquier documento del mundo: de 4 a 20 letras o números y al menos un dígito. */
export function isValidForeignDocument(value: string): boolean {
  const clean = cleanForeignDocument(value);
  return clean.length >= FOREIGN_DOCUMENT_MIN && clean.length <= FOREIGN_DOCUMENT_MAX && /\d/.test(clean);
}

export const asDocumentType = (value: unknown): DocumentType => {
  const text = typeof value === "string" ? value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase() : "";
  return text === "pasaporte" || text === "passport" ? "pasaporte" : text === "extranjero" ? "extranjero" : "rut";
};

/** Todo lo que no es RUT chileno se limpia y valida igual: de 4 a 20 letras o números. */
export const isForeignType = (type: DocumentType) => type !== "rut";

/** Lo que se guarda en `profile.documentType` para un documento de ese tipo. */
export const storedDocumentKind = (type: DocumentType, hasDocument = true): StoredDocumentKind => (hasDocument && type !== "rut" ? type : "");

/**
 * Tipo de un documento ya guardado. Si la ficha dice que es pasaporte (o documento extranjero), manda eso; si no,
 * un RUT válido es chileno y cualquier otra cosa es un documento extranjero (fichas anteriores al pasaporte).
 */
export const documentTypeOf = (stored: string | null | undefined, kind?: unknown): DocumentType => {
  if (!stored) return "rut";
  const saved = asDocumentType(kind);
  if (saved !== "rut") return saved;
  return isValidChileanRut(stored) ? "rut" : "extranjero";
};

export const isValidDocument = (value: string, type: DocumentType) => (isForeignType(type) ? isValidForeignDocument(value) : isValidChileanRut(value));

/** Valor que se guarda en la columna `rut`. */
export const storedDocument = (value: string, type: DocumentType) => (isForeignType(type) ? cleanForeignDocument(value) : cleanRutValue(value));

/** Valor que se muestra y se envía al servidor: el RUT con puntos y guion, el documento extranjero limpio. */
export const displayDocument = (value: string, type: DocumentType = documentTypeOf(value)) => {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return isForeignType(type) ? cleanForeignDocument(trimmed) : isValidChileanRut(trimmed) ? formatChileanRut(trimmed) : trimmed;
};

export const DOCUMENT_LABEL: Record<DocumentType, string> = { rut: "RUN / RUT chileno", pasaporte: "Pasaporte", extranjero: "Otro documento extranjero (DNI, cédula, DPI…)" };
/** Nombre corto del documento, para la ficha y los listados. */
export const DOCUMENT_SHORT_LABEL: Record<DocumentType, string> = { rut: "RUT", pasaporte: "Pasaporte", extranjero: "Documento" };
export const documentInvalidMessage = (type: DocumentType) => (type === "pasaporte" ? "El pasaporte debe tener entre 4 y 20 letras o números, con al menos un número." : type === "extranjero" ? "El documento debe tener entre 4 y 20 letras o números, con al menos un número." : "RUT o dígito verificador no válido.");

/** «RUT 12.345.678-5», «Pasaporte AB123456 (Perú)», «Documento 102340567»; vacío si la ficha no tiene documento. */
export function patientDocumentText(stored: string | null | undefined, kind?: unknown, country?: string): string {
  if (!stored) return "";
  const type = documentTypeOf(stored, kind);
  const place = type !== "rut" && country?.trim() ? ` (${country.trim()})` : "";
  return `${DOCUMENT_SHORT_LABEL[type]} ${displayDocument(stored, type)}${place}`;
}

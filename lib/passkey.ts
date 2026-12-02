/**
 * Llave de acceso (passkey / Face ID) para entrar desde el teléfono sin el código del correo.
 * WebAuthn con WebCrypto, sin dependencias (Workers y Node). Solo ES256 (ECDSA P-256), que usan iPhone y Android.
 * El registro no verifica atestación («none»): la clave pública la entrega el navegador y cada ingreso prueba que
 * el teléfono tiene la clave privada firmando un desafío de un solo uso, con verificación del usuario (Face ID / huella).
 */
export const PASSKEY_ALG = -7;
export const PASSKEY_HINT_COOKIE = "gd_llave";
/** Cada cuánto vence un desafío sin usar. */
export const PASSKEY_CHALLENGE_MS = 5 * 60_000;
/** Llaves por correo (un teléfono propio, quizá uno de repuesto). */
export const PASSKEY_MAX_PER_EMAIL = 4;

/** Teléfono (no tableta ni computador): la misma regla que el tope de inactividad de la sesión. */
export const isPhoneUserAgent = (userAgent: string | null | undefined): boolean => /iPhone|iPod|Android.*Mobile|Mobile.*Android/.test(userAgent || "");

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const encoder = new TextEncoder();
const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

export function newChallenge(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

type ClientData = { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };

function readClientData(raw: Uint8Array | null, type: "webauthn.create" | "webauthn.get", challenge: string, origin: string): boolean {
  if (!raw) return false;
  let data: ClientData;
  try { data = JSON.parse(new TextDecoder().decode(raw)) as ClientData; } catch { return false; }
  return data.type === type && data.challenge === challenge && data.origin === origin && data.crossOrigin !== true;
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

/** Datos del autenticador: hash del sitio (rpId), banderas (presencia y verificación del usuario) y contador. */
function readAuthData(authData: Uint8Array | null, rpIdHash: Uint8Array): { flags: number; counter: number } | null {
  if (!authData || authData.length < 37) return null;
  if (!same(authData.subarray(0, 32), rpIdHash)) return null;
  const flags = authData[32];
  // Siempre se exige presencia y verificación del usuario: Face ID, huella o PIN del teléfono, nunca un simple toque.
  if (!(flags & FLAG_UP) || !(flags & FLAG_UV)) return null;
  const counter = new DataView(authData.buffer, authData.byteOffset + 33, 4).getUint32(0, false);
  return { flags, counter };
}

export type RegistrationInput = { id: unknown; clientDataJSON: unknown; authenticatorData: unknown; publicKey: unknown; publicKeyAlgorithm: unknown };
export type VerifiedRegistration = { id: string; publicKey: string; counter: number };

/**
 * Comprueba un registro: desafío y origen correctos, autenticador del mismo sitio con verificación del usuario,
 * el identificador de la llave coincide con el de los datos del autenticador y la clave pública es una P-256 válida.
 */
export async function verifyRegistration(input: RegistrationInput, expectedChallenge: string, origin: string, rpId: string): Promise<VerifiedRegistration | null> {
  if (input.publicKeyAlgorithm !== PASSKEY_ALG) return null;
  const id = typeof input.id === "string" ? input.id : "";
  const idBytes = fromBase64Url(id);
  const authData = fromBase64Url(input.authenticatorData);
  const spki = fromBase64Url(input.publicKey);
  if (!idBytes || !authData || !spki) return null;
  if (!readClientData(fromBase64Url(input.clientDataJSON), "webauthn.create", expectedChallenge, origin)) return null;
  const parsed = readAuthData(authData, await sha256(encoder.encode(rpId)));
  if (!parsed || !(parsed.flags & FLAG_AT) || authData.length < 55) return null;
  const idLength = new DataView(authData.buffer, authData.byteOffset + 53, 2).getUint16(0, false);
  if (authData.length < 55 + idLength || !same(authData.subarray(55, 55 + idLength), idBytes)) return null;
  try {
    const key = await crypto.subtle.importKey("spki", spki as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    if (!key) return null;
  } catch {
    return null;
  }
  return { id, publicKey: toBase64Url(spki), counter: parsed.counter };
}

export type AssertionInput = { clientDataJSON: unknown; authenticatorData: unknown; signature: unknown };
export type AssertionResult = { ok: true; counter: number } | { ok: false; reason: "invalid" | "replay" };

/** El ECDSA de WebAuthn llega en DER; WebCrypto espera r‖s de 64 bytes. */
function derToRaw(der: Uint8Array): Uint8Array | null {
  let offset = 0;
  if (der[offset++] !== 0x30) return null;
  let length = der[offset++];
  if (length & 0x80) { const bytes = length & 0x7f; if (bytes < 1 || bytes > 2) return null; length = 0; for (let i = 0; i < bytes; i++) length = (length << 8) | der[offset++]; }
  if (length !== der.length - offset) return null;
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    if (der[offset++] !== 0x02) return null;
    let size = der[offset++];
    if (size === 0 || size > 33 || offset + size > der.length) return null;
    let start = offset;
    offset += size;
    while (size > 0 && der[start] === 0) { start++; size--; }
    if (size > 32) return null;
    out.set(der.subarray(start, start + size), part * 32 + (32 - size));
  }
  return offset === der.length ? out : null;
}

/** Comprueba un ingreso: desafío y origen, banderas, contador (si el autenticador lo usa) y firma con la clave guardada. */
export async function verifyAssertion(input: AssertionInput, stored: { publicKey: string; counter: number }, expectedChallenge: string, origin: string, rpId: string): Promise<AssertionResult> {
  const clientDataRaw = fromBase64Url(input.clientDataJSON);
  const authData = fromBase64Url(input.authenticatorData);
  const signature = fromBase64Url(input.signature);
  const spki = fromBase64Url(stored.publicKey);
  if (!clientDataRaw || !authData || !signature || !spki) return { ok: false, reason: "invalid" };
  if (!readClientData(clientDataRaw, "webauthn.get", expectedChallenge, origin)) return { ok: false, reason: "invalid" };
  const parsed = readAuthData(authData, await sha256(encoder.encode(rpId)));
  if (!parsed) return { ok: false, reason: "invalid" };
  const raw = derToRaw(signature);
  if (!raw) return { ok: false, reason: "invalid" };
  try {
    const key = await crypto.subtle.importKey("spki", spki as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const signed = new Uint8Array(authData.length + 32);
    signed.set(authData, 0);
    signed.set(await sha256(clientDataRaw), authData.length);
    if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw as BufferSource, signed as BufferSource))) return { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "invalid" };
  }
  // iCloud y Google Password Manager devuelven siempre 0; si el contador se usa, tiene que avanzar (copia clonada).
  if ((parsed.counter !== 0 || stored.counter !== 0) && parsed.counter <= stored.counter) return { ok: false, reason: "replay" };
  return { ok: true, counter: parsed.counter };
}

/** Identificador estable y sin datos personales para el usuario de la llave (se guarda en el teléfono). */
export async function passkeyUserId(email: string): Promise<string> {
  return toBase64Url((await sha256(encoder.encode("speakdent:" + email.trim().toLowerCase()))).subarray(0, 32));
}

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
/** Cómo se desbloquea la llave en este teléfono: Face ID en iPhone, huella digital (o bloqueo de pantalla) en Android. */
export type UnlockMethod = "face" | "huella";
export const unlockMethod = (userAgent: string | null | undefined): UnlockMethod => (/Android/i.test(userAgent || "") ? "huella" : "face");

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

export type RegistrationInput = { id: unknown; clientDataJSON: unknown; attestationObject: unknown };
export type VerifiedRegistration = { id: string; publicKey: string; counter: number };

/**
 * CBOR mínimo (lo que trae un registro WebAuthn): enteros, bytes, texto, listas y mapas de tamaño definido.
 * Se lee solo el primer elemento; cualquier otra cosa se rechaza. Así el registro no depende de métodos del navegador
 * (getPublicKey, getAuthenticatorData) que no todos los iPhone y Android tienen.
 */
function cborRead(data: Uint8Array, start: number, depth = 0): { value: unknown; end: number } | null {
  if (depth > 6 || start >= data.length) return null;
  const initial = data[start];
  const major = initial >> 5;
  const info = initial & 0x1f;
  let offset = start + 1;
  let length: number;
  if (info < 24) length = info;
  else if (info === 24) { if (offset + 1 > data.length) return null; length = data[offset]; offset += 1; }
  else if (info === 25) { if (offset + 2 > data.length) return null; length = (data[offset] << 8) | data[offset + 1]; offset += 2; }
  else if (info === 26) { if (offset + 4 > data.length) return null; length = new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0, false); offset += 4; }
  else return null;
  if (major === 0) return { value: length, end: offset };
  if (major === 1) return { value: -1 - length, end: offset };
  if (major === 2 || major === 3) {
    if (length > data.length - offset) return null;
    const slice = data.subarray(offset, offset + length);
    return { value: major === 2 ? slice : new TextDecoder().decode(slice), end: offset + length };
  }
  if (major === 4 || major === 5) {
    if (length > 64) return null;
    const out: unknown[] = [];
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < length; i++) {
      const first = cborRead(data, offset, depth + 1);
      if (!first) return null;
      offset = first.end;
      if (major === 4) { out.push(first.value); continue; }
      const second = cborRead(data, offset, depth + 1);
      if (!second) return null;
      offset = second.end;
      map.set(first.value, second.value);
    }
    return { value: major === 4 ? out : map, end: offset };
  }
  return null;
}

/** Prefijo SPKI de una clave pública P-256 sin comprimir: SEQUENCE { ecPublicKey, prime256v1 } BIT STRING 04‖x‖y. */
const P256_SPKI_PREFIX = Uint8Array.from([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04]);

/**
 * Comprueba un registro a partir del attestationObject: desafío y origen correctos, autenticador del mismo sitio con
 * verificación del usuario, el identificador de la llave coincide con el de los datos del autenticador y la clave
 * pública (COSE, ES256 / P-256) es válida. No se verifica atestación («none»).
 */
export async function verifyRegistration(input: RegistrationInput, expectedChallenge: string, origin: string, rpId: string): Promise<VerifiedRegistration | null> {
  const id = typeof input.id === "string" ? input.id : "";
  const idBytes = fromBase64Url(id);
  const attestation = fromBase64Url(input.attestationObject);
  if (!idBytes || !attestation) return null;
  if (!readClientData(fromBase64Url(input.clientDataJSON), "webauthn.create", expectedChallenge, origin)) return null;
  const decoded = cborRead(attestation, 0);
  if (!decoded || !(decoded.value instanceof Map) || decoded.end !== attestation.length) return null;
  const authData = decoded.value.get("authData");
  if (!(authData instanceof Uint8Array)) return null;
  const parsed = readAuthData(authData, await sha256(encoder.encode(rpId)));
  if (!parsed || !(parsed.flags & FLAG_AT) || authData.length < 55) return null;
  const idLength = new DataView(authData.buffer, authData.byteOffset + 53, 2).getUint16(0, false);
  if (authData.length < 55 + idLength || !same(authData.subarray(55, 55 + idLength), idBytes)) return null;
  const cose = cborRead(authData, 55 + idLength);
  if (!cose || !(cose.value instanceof Map)) return null;
  const x = cose.value.get(-2), y = cose.value.get(-3);
  if (cose.value.get(1) !== 2 || cose.value.get(3) !== PASSKEY_ALG || cose.value.get(-1) !== 1) return null;
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) return null;
  const spki = new Uint8Array(P256_SPKI_PREFIX.length + 64);
  spki.set(P256_SPKI_PREFIX, 0);
  spki.set(x, P256_SPKI_PREFIX.length);
  spki.set(y, P256_SPKI_PREFIX.length + 32);
  try {
    await crypto.subtle.importKey("spki", spki as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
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

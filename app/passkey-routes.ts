/**
 * Rutas de la llave de acceso (Face ID / huella). Solo desde un teléfono propio (no equipo compartido):
 * en el computador el ingreso sigue pidiendo el código del correo.
 * La sesión (pendiente o ya abierta) la resuelve el Worker; aquí solo se decide y se verifica.
 */
import { CODE_PATH } from "@/lib/login-code";
import { PASSKEY_ACTIVATE_OPTIONS_PATH, PASSKEY_ACTIVATE_PATH, PASSKEY_ACTIVATE_SAVE_PATH, PASSKEY_LOGIN_PATH, PASSKEY_OPTIONS_PATH, PASSKEY_PATH, PASSKEY_SKIP_PATH, UNLOCK_TEXT, passkeyActivatePage, passkeyLoginPage } from "@/lib/passkey-pages";
import { PASSKEY_HINT_COOKIE, fromBase64Url, isPhoneUserAgent, passkeyUserId, unlockMethod, verifyAssertion, verifyRegistration } from "@/lib/passkey";
import { consumeChallenge, getPasskey, issueChallenge, savePasskey, touchPasskey } from "@/lib/passkey-store";
import { PORTADA_SCENE_CSP } from "@/lib/portada-page";
import { allowLogin, confirmWithoutCode, crossSiteWrite, sha256Hex, type SessionDb } from "@/lib/session-store";
import { cookie } from "@/lib/google-login";

export type PasskeyContext = {
  request: Request;
  db: SessionDb;
  token: string;
  email: string;
  pending: boolean;
  shared: boolean;
  ip: string;
  /** Cookies que deben acompañar a un ingreso completado (p. ej. la puerta de clínica de recepción). */
  afterLogin: () => Promise<string[]>;
};

const YEAR = 365 * 86_400;
const MAX_BODY = 16_384;

const redirectTo = (location: string, cookies: string[] = []) => {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
};

function json(body: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(JSON.stringify(body), { status, headers });
}

function pageResponse(html: string, method: string) {
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" });
  headers.set("Content-Security-Policy", PORTADA_SCENE_CSP);
  return new Response(method === "HEAD" ? null : html, { status: 200, headers });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text().catch(() => "");
  if (!text || text.length > MAX_BODY) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** El desafío viaja dentro de clientDataJSON; se lee solo para buscarlo y gastarlo (la firma lo vuelve a comprobar). */
function challengeOf(clientDataJSON: unknown): string | null {
  const raw = fromBase64Url(clientDataJSON);
  if (!raw) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(raw)) as { challenge?: unknown };
    return typeof data.challenge === "string" && data.challenge.length <= 128 ? data.challenge : null;
  } catch {
    return null;
  }
}

const hintCookie = (value: "1" | "no") => cookie(PASSKEY_HINT_COOKIE, value, value === "1" ? YEAR : 90 * 86_400);

/** ¿Este equipo y esta sesión pueden usar la llave? Solo un teléfono propio. */
export const passkeyAllowed = (userAgent: string | null | undefined, shared: boolean) => isPhoneUserAgent(userAgent) && !shared;

/**
 * Atiende todas las rutas /auth/llave*. Devuelve null si la ruta no es de la llave.
 * Ingreso: solo con sesión pendiente. Activación: solo con sesión ya abierta (se entró antes con el código).
 */
export async function handlePasskeyRoute(path: string, ctx: PasskeyContext): Promise<Response | null> {
  const { request, db } = ctx;
  const method = request.method;
  const origin = new URL(request.url).origin;
  const rpId = new URL(request.url).hostname;
  const phone = passkeyAllowed(request.headers.get("User-Agent"), ctx.shared);
  const unlock = unlockMethod(request.headers.get("User-Agent"));
  const word = UNLOCK_TEXT[unlock];
  const sessionId = await sha256Hex(ctx.token);
  const write = method === "POST";
  if (write && crossSiteWrite(request)) return redirectTo("/");

  if (path === PASSKEY_PATH && (method === "GET" || method === "HEAD")) {
    if (!ctx.pending) return redirectTo("/");
    return phone ? pageResponse(passkeyLoginPage(unlock), method) : redirectTo(CODE_PATH);
  }
  if (path === PASSKEY_ACTIVATE_PATH && (method === "GET" || method === "HEAD")) {
    if (ctx.pending || !phone) return redirectTo("/");
    return pageResponse(passkeyActivatePage(unlock), method);
  }
  if (path === PASSKEY_SKIP_PATH && write) return redirectTo("/", [hintCookie("no")]);

  if (!write) return null;

  if (path === PASSKEY_OPTIONS_PATH || path === PASSKEY_ACTIVATE_OPTIONS_PATH) {
    const login = path === PASSKEY_OPTIONS_PATH;
    if (login !== ctx.pending || !phone) return json({ error: "no-disponible", message: `${word.name[0].toUpperCase() + word.name.slice(1)} no está disponible aquí.` }, 403);
    if (!(await allowLogin(db, ctx.ip, Date.now(), 30, 600_000, "llave"))) return json({ error: "demasiados", message: "Demasiados intentos. Espera unos minutos." }, 429);
    const challenge = await issueChallenge(db, sessionId, login ? "ingreso" : "registro");
    return json(login ? { challenge, rpId } : { challenge, rpId, userId: await passkeyUserId(ctx.email), email: ctx.email });
  }

  if (path === PASSKEY_LOGIN_PATH) {
    if (!ctx.pending || !phone) return json({ error: "no-disponible", message: `${word.name[0].toUpperCase() + word.name.slice(1)} no está disponible aquí.` }, 403);
    if (!(await allowLogin(db, ctx.ip, Date.now(), 30, 600_000, "llave"))) return json({ error: "demasiados", message: "Demasiados intentos. Espera unos minutos." }, 429);
    const body = await readJson(request);
    const challenge = body ? challengeOf(body.clientDataJSON) : null;
    const id = typeof body?.id === "string" ? body.id : "";
    const invalid = () => json({ error: "invalido", message: `No pudimos validar ${word.own}. Prueba de nuevo o pide el código al correo.` }, 400);
    if (!body || !challenge || !id) return invalid();
    // El desafío se gasta antes de mirar la firma: un intento fallido no se puede repetir.
    if (!(await consumeChallenge(db, challenge, sessionId, "ingreso"))) return invalid();
    const stored = await getPasskey(db, id);
    // La llave tiene que ser de la misma cuenta que está entrando (el teléfono puede tener llaves de varias).
    if (!stored || stored.email !== ctx.email.trim().toLowerCase()) return json({ error: "otra-cuenta", message: "Esa llave no es de esta cuenta. Elige la de tu correo o pide el código." }, 400);
    const result = await verifyAssertion({ clientDataJSON: body.clientDataJSON, authenticatorData: body.authenticatorData, signature: body.signature }, { publicKey: stored.publicKey, counter: stored.counter }, challenge, origin, rpId);
    if (!result.ok) return invalid();
    await touchPasskey(db, stored.id, result.counter);
    await confirmWithoutCode(db, ctx.token);
    return json({ ok: true, next: "/" }, 200, [...(await ctx.afterLogin()), hintCookie("1")]);
  }

  if (path === PASSKEY_ACTIVATE_SAVE_PATH) {
    if (ctx.pending || !phone) return json({ error: "no-disponible", message: `${word.name[0].toUpperCase() + word.name.slice(1)} no está disponible aquí.` }, 403);
    if (!(await allowLogin(db, ctx.ip, Date.now(), 30, 600_000, "llave"))) return json({ error: "demasiados", message: "Demasiados intentos. Espera unos minutos." }, 429);
    const body = await readJson(request);
    const challenge = body ? challengeOf(body.clientDataJSON) : null;
    const failed = () => json({ error: "invalido", message: `No pudimos activar ${word.name}. Puedes seguir entrando con el código.` }, 400);
    if (!body || !challenge) return failed();
    if (!(await consumeChallenge(db, challenge, sessionId, "registro"))) return failed();
    const verified = await verifyRegistration({ id: body.id, clientDataJSON: body.clientDataJSON, attestationObject: body.attestationObject }, challenge, origin, rpId);
    if (!verified) return failed();
    const saved = await savePasskey(db, { id: verified.id, email: ctx.email, publicKey: verified.publicKey, counter: verified.counter, label: /iPhone|iPod/.test(request.headers.get("User-Agent") ?? "") ? "iPhone" : "Teléfono Android" });
    if (!saved) return json({ error: "limite", message: `Este correo ya tiene el máximo de teléfonos con ${word.name}. Cierra sesión en todos los equipos para empezar de nuevo.` }, 409);
    return json({ ok: true }, 200, [hintCookie("1")]);
  }

  return null;
}

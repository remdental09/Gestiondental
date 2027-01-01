import {taskPath,statusURL} from "./lib/niza-task";
import { AuthorizationError, OAuthAuthorizationServer, OAuthResourceServer, OAuthProvider, type ConsentDescription, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { createRemoteJWKSet, jwtVerify } from "jose";
import app from "vinext/server/fetch-handler";
import { aboutPage, privacyPage, termsPage } from "./lib/public-pages";
import { portadaPage, sharedLogoutPage, PORTADA_CSP, PORTADA_SCENE_CSP } from "./lib/portada-page";
import { INSTALLED_APP_COOKIE, isInstallAsset } from "./lib/install-app";
import { intakeFormUrl } from "./lib/intake-invite";
import { contactRoute } from "./lib/contact-web";
import { consentPageCsp } from "./lib/oauth-consent-csp";
import type { ContactDb } from "./lib/contact";
import type { ContactMailEnv } from "./lib/contact-mail";
import {
  SESSION_COOKIE, STATE_COOKIE, SESSION_DAYS, LOGIN_PATH, CALLBACK_PATH, LOGOUT_PATH, LOGOUT_ALL_PATH, SHARED_COOKIE, SHARED_SESSION_MS, browserSessionCookie, EMAIL_LOGIN_PATH, VIA_COOKIE,
  signSession, verifySession, readCookie, cookie, randomToken, googleAuthUrl, acceptedGoogleProfile,
} from "./lib/google-login";
import { allowLogin, confirmWithoutCode, createSession, crossSiteWrite, isStoredToken, newLoginCode, ownIdleMs, readSession, revokeAllSessions, revokeSession, sameSiteNavigation, setLoginCode, verifyLoginCode, SESSION_TTL_MS, type SessionDb } from "./lib/session-store";
import { CODE_PATH, CODE_RESEND_PATH, loginCodePage } from "./lib/login-code";
import { sendLoginCode } from "./app/login-code-mail";
import { handlePasskeyRoute, passkeyAllowed } from "./app/passkey-routes";
import { PASSKEY_HINT_COOKIE, passkeyLabel } from "./lib/passkey";
import { PASSKEY_ACTIVATE_PATH, PASSKEY_PATHS, PASSKEY_PATH } from "./lib/passkey-pages";
import { deletePasskeys, hasPasskey } from "./lib/passkey-store";
import { normalizeEmail, EMAIL_LIMIT_SHORT, EMAIL_LIMIT_DAY } from "./lib/email-login";
import { resolveOwner, resolveOwnerWithRegistration, type OwnerConfig, type ClinicOwner } from "./app/access-owners";
import { activeMemberships, listMembers, membershipsOf, type TeamDb } from "./app/clinic-team-db";
import {
  ENTRY_COOKIE, INVITE_COOKIE, INVITE_COOKIE_SECONDS, INVITE_PATH, chooseSpaceForEntry, clinicDisplayName, inviteCookieValue, isExpired, isSupportRole, parseEntry, parseInviteRef, type Space,
} from "./lib/clinic-team";
import { invitePage, type InvitePageState } from "./lib/invite-page";
import { loadClinic } from "./app/clinic-profile-db";
import { loadProfile } from "./app/clinician-profile-db";
import { displayName } from "./lib/clinician-profile";
import { apiDenied } from "./lib/role-policy";
import { isBuildAssetPath, serveBuildAsset } from "./lib/build-assets";

type AccessIdentity = { email?: string | null };
type AccessContext = {
  aud?: string;
  getIdentity: () => Promise<AccessIdentity | null>;
};
type DentalOAuthProps = { ownerId?: string; displayName?: string; diagnosticOwner?: string };
type WorkerContext = ExecutionContext & {
  access?: AccessContext;
  props?: DentalOAuthProps;
  auth?: { scope?: string[] };
};
type OAuthEnv = Cloudflare.Env & OwnerConfig & {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_POLICY_AUD?: string;
  MCP_OAUTH_ALLOWED_EMAIL?: string;
  GOOGLE_DRIVE_CLIENT_ID?: string;
  GOOGLE_DRIVE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  DEVELOPER_EMAILS?: string;
};

const ACCESS_EMAIL_HEADER = "x-clinic-access-email";
const ACCESS_OWNER_ID_HEADER = "x-clinic-access-owner-id";
const ACCESS_NAME_HEADER = "x-clinic-access-name";
const PERSONAL_ID_HEADER = "x-clinic-personal-id";
const SPACE_ROLE_HEADER = "x-clinic-space-role";
const SPACE_COOKIE = "gd_espacio";
const USER_ID_HEADER = "oai-authenticated-user-id";
const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const USER_FULL_NAME_HEADER = "oai-authenticated-user-full-name";
const USER_FULL_NAME_ENCODING_HEADER = "oai-authenticated-user-full-name-encoding";
const MCP_RESOURCE = "https://gestion-dental-luis-rodriguez.remdental09.workers.dev/mcp";
const OAUTH_ISSUER = "https://gestion-dental-luis-rodriguez.remdental09.workers.dev";
const SPEAKDENT_MCP_RESOURCE = "https://speakdent.cl/mcp";
const SPEAKDENT_OAUTH_ISSUER = "https://speakdent.cl";
const TECH_ISSUER = SPEAKDENT_OAUTH_ISSUER + "/niza-oauth";
const TECH_RESOURCE = SPEAKDENT_OAUTH_ISSUER + "/niza-mcp";
const TECH_AUTHORIZE = "/niza-oauth/authorize";
const DIAGNOSTICS_SCOPE = "niza:diagnostics:read";
const DIAGNOSTICS_DETAIL_SCOPE = "niza:diagnostics:detail";
const OAUTH_SCOPES = ["dental:access", "offline_access", DIAGNOSTICS_SCOPE];
const MCP_RETURN_COOKIE = "sd_mcp_return";

const denied = () => new Response("Acceso privado requerido.", {
  status: 401,
  headers: { "Cache-Control": "no-store" },
});
const notReady = () => new Response("Acceso privado en configuración.", {
  status: 503,
  headers: { "Cache-Control": "no-store" },
});

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getAccessKeySet(issuer: string) {
  const existing = keySets.get(issuer);
  if (existing) return existing;

  const keys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
  keySets.set(issuer, keys);
  return keys;
}

function accessIssuer(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".cloudflareaccess.com") ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function issuerFromAccessJwt(assertion: string) {
  try {
    const payloadPart = assertion.split(".")[1];
    if (!payloadPart) return null;
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payloadPart.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { iss?: unknown };
    return typeof payload.iss === "string" ? accessIssuer(payload.iss) : null;
  } catch {
    return null;
  }
}

function ownerConfig(env: OAuthEnv): OwnerConfig {
  return {
    CLINIC_OWNERS: env.CLINIC_OWNERS,
    ACCESS_ALLOWED_EMAIL: env.ACCESS_ALLOWED_EMAIL,
    CLINIC_OWNER_ID: env.CLINIC_OWNER_ID,
    CLINIC_OPEN_REGISTRATION: env.CLINIC_OPEN_REGISTRATION,
  };
}

async function accessOwner(
  request: Request,
  env: OAuthEnv,
  context: ExecutionContext,
  allowRegistration = true,
): Promise<{ email: string; owner: ClinicOwner } | Response> {
  const configuredIssuerValue = env.ACCESS_TEAM_DOMAIN?.trim();
  const configuredIssuer = configuredIssuerValue ? accessIssuer(configuredIssuerValue) : null;
  const audience = env.ACCESS_POLICY_AUD?.trim();
  // Falla cerrado: sin dominio del equipo de Access y sin AUD de la aplicación no se acepta ningún token de Access
  // (si no, serviría el JWT de cualquier otra cuenta de Cloudflare Access).
  if (!configuredIssuerValue || !configuredIssuer || !audience) return notReady();

  const config = ownerConfig(env);
  const configCheck = resolveOwner("", config);
  if (!configCheck.ok && configCheck.status === 503) return notReady();

  let email = "";
  const access = (context as WorkerContext).access;
  if (access) {
    if (access.aud !== audience) return denied();
    try {
      email = (await access.getIdentity())?.email?.trim().toLowerCase() ?? "";
    } catch {
      return denied();
    }
  } else {
    const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!assertion) return denied();
    const issuer = issuerFromAccessJwt(assertion);
    if (!issuer || issuer !== configuredIssuer) return denied();
    try {
      const { payload } = await jwtVerify(assertion, getAccessKeySet(issuer), {
        issuer,
        audience,
      });
      const tokenAudience = payload.aud;
      if (!(typeof tokenAudience === "string" && tokenAudience) && !(Array.isArray(tokenAudience) && tokenAudience.length > 0)) return denied();
      email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    } catch {
      return denied();
    }
  }

  const resolved = allowRegistration
    ? await resolveOwnerWithRegistration(email, config)
    : resolveOwner(email, config);
  if (!resolved.ok) return resolved.status === 503 ? notReady() : denied();
  return { email, owner: resolved.owner };
}

function clearInboundIdentityHeaders(headers: Headers) {
  for (const name of [
    ACCESS_EMAIL_HEADER,
    ACCESS_OWNER_ID_HEADER,
    ACCESS_NAME_HEADER,
    PERSONAL_ID_HEADER,
    SPACE_ROLE_HEADER,
    "Cf-Access-Jwt-Assertion",
    USER_ID_HEADER,
    USER_EMAIL_HEADER,
    USER_FULL_NAME_HEADER,
    USER_FULL_NAME_ENCODING_HEADER,
  ]) {
    headers.delete(name);
  }
}

// ---------- Inicio de sesión con Google (portada) ----------

function googleLoginConfig(env: OAuthEnv) {
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim() || "";
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() || "";
  // SESSION_SECRET propio si existe; si no, una clave derivada del secreto de Google (nunca se expone).
  const sessionSecret = env.SESSION_SECRET?.trim() || (clientSecret ? "google-client:" + clientSecret : "");
  return { clientId, clientSecret, sessionSecret, configured: Boolean(clientId && clientSecret && sessionSecret) };
}

const sessionDb = (env: OAuthEnv) => (env as unknown as { DB?: SessionDb }).DB ?? null;
const clientIp = (request: Request) => request.headers.get("CF-Connecting-IP") || "";
const sessionCookie = (token: string) => cookie(SESSION_COOKIE, token, SESSION_TTL_MS / 1000);
/** La sesión de esta solicitud, con el tope sin actividad que corresponde a su equipo (celular o computador). */
const requestSession = (db: SessionDb, token: string, request: Request) => readSession(db, token, Date.now(), ownIdleMs(request.headers.get("User-Agent"), readCookie(request.headers.get("Cookie"), INSTALLED_APP_COOKIE) === "1")).catch(() => null);

function portadaResponse(errorCode: string | null, method = "GET", status = 200) {
  const headers = securePageHeaders();
  headers.set("Content-Security-Policy", PORTADA_SCENE_CSP);
  // La portada tiene el formulario del correo: con «no-referrer» el navegador enviaría Origin: null.
  headers.set("Referrer-Policy", "same-origin");
  return new Response(method === "HEAD" ? null : portadaPage(errorCode), { status, headers });
}

function redirect(location: string, cookies: string[] = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 302, headers });
}

/** Puerta elegida en la portada («mi consulta» o «una clínica»); dura lo que la sesión. */
const entryCookie = (entry: "personal" | "clinica", shared = false) => shared ? browserSessionCookie(ENTRY_COOKIE, entry) : cookie(ENTRY_COOKIE, entry, SESSION_DAYS * 86_400);

async function startGoogleLogin(request: Request, env: OAuthEnv): Promise<Response> {
  const config = googleLoginConfig(env);
  if (!config.configured) return redirect("/?error=configuracion");
  const db = sessionDb(env);
  if (db && !(await allowLogin(db, clientIp(request)))) return redirect("/?error=demasiados");
  const state = randomToken();
  const redirectUri = new URL(CALLBACK_PATH, request.url).toString();
  const params = new URL(request.url).searchParams;
  const entry = parseEntry(params.get("entrada"));
  const shared = params.get("equipo") === "compartido";
  const resume = safeMcpOAuthReturn(request, params.get("return_to"));
  // Desde la página de una invitación: Google propone el correo invitado.
  const hint = normalizeEmail(params.get("correo")) ?? "";
  return redirect(googleAuthUrl(config.clientId, redirectUri, state, hint), [
    cookie(STATE_COOKIE, state, 600),
    cookie(SHARED_COOKIE, shared ? "1" : "", shared ? 600 : 0),
    entryCookie(entry, shared),
    resume ? cookie(MCP_RETURN_COOKIE, encodeURIComponent(resume), 600) : cookie(MCP_RETURN_COOKIE, "", 0),
  ]);
}

/** Tope de códigos por correo (para que nadie llene la bandeja de otra persona): se cuenta aparte de la conexión. */
async function emailQuotaOk(db: SessionDb, email: string): Promise<boolean> {
  const short = await allowLogin(db, "correo10:" + email, Date.now(), EMAIL_LIMIT_SHORT.limit, EMAIL_LIMIT_SHORT.windowMs);
  const day = await allowLogin(db, "correo24:" + email, Date.now(), EMAIL_LIMIT_DAY.limit, EMAIL_LIMIT_DAY.windowMs);
  return short && day;
}

/**
 * Entrada con correo (sin Google): se escribe el correo y se envía un código de 6 dígitos. La sesión nace pendiente y no da acceso
 * hasta escribir el código; nunca se entra sin él. La respuesta es la misma exista o no la cuenta (no se puede averiguar quién usa SpeakDent).
 */
async function startEmailLogin(request: Request, env: OAuthEnv): Promise<Response> {
  if (crossSiteWrite(request)) return redirect("/");
  const resume = safeMcpOAuthReturn(request, new URL(request.url).searchParams.get("return_to"));
  const db = sessionDb(env);
  if (!db) return redirect("/?error=configuracion");
  const form = await request.formData().catch(() => null);
  const email = normalizeEmail(form?.get("correo"));
  if (!email) return redirect("/?error=correo-invalido");
  const entry = parseEntry(String(form?.get("entrada") ?? ""));
  const shared = form?.get("equipo") === "compartido";
  if (!(await allowLogin(db, clientIp(request))) || !(await emailQuotaOk(db, email))) return redirect("/?error=demasiados");
  const resolved = await resolveOwnerWithRegistration(email, ownerConfig(env));
  if (!resolved.ok && resolved.status === 503) return redirect("/?error=configuracion");
  const token = await createSession(db, { email, name: "" }, Date.now(), shared, true).catch(() => null);
  if (!token) return redirect("/?error=configuracion");
  // Teléfono propio que ya activó Face ID: se entra con la llave y el código del correo solo se envía si la pide («Mejor enviarme el código»).
  // La llave se verifica siempre en el servidor; la sesión sigue pendiente hasta entonces.
  const usePasskey = await wantsPasskey(request, db, email, shared);
  let next = usePasskey ? PASSKEY_PATH : CODE_PATH;
  if (resolved.ok && !usePasskey) {
    const delivery = await deliverLoginCode(env, db, token, email, resolved.owner.ownerId);
    if (delivery === "failed" || delivery === "confirmed") next = CODE_PATH + "?m=envio";
  }
  const lifetime = SESSION_DAYS * 86_400;
  return redirect(next, [
    shared ? browserSessionCookie(SESSION_COOKIE, token) : cookie(SESSION_COOKIE, token, lifetime),
    shared ? browserSessionCookie(VIA_COOKIE, "correo") : cookie(VIA_COOKIE, "correo", lifetime),
    entryCookie(entry, shared),
    ...(resume ? [cookie(MCP_RETURN_COOKIE, encodeURIComponent(resume), 600)] : [cookie(MCP_RETURN_COOKIE, "", 0)]),
  ]);
}

/**
 * Cambiar de puerta sin volver a pasar por Google: la sesión es la misma persona; el acceso a cada clínica se valida en cada solicitud.
 * Recepción y asistentes no tienen consulta propia: para ellos la puerta personal no existe y se quedan en la de la clínica.
 */
async function switchEntry(request: Request, env: OAuthEnv): Promise<Response> {
  const entry = parseEntry(new URL(request.url).searchParams.get("tipo"));
  if (entry === "personal") {
    const identity = await sessionOwner(request, env, true).catch(() => null);
    const team = (env as unknown as { DB?: TeamDb }).DB;
    if (identity && identity !== "pending" && team && await isSupportMember(team, identity.email)) return redirect("/", [entryCookie("clinica")]);
  }
  return redirect("/", [entryCookie(entry)]);
}

/** Tiene un rol de apoyo (recepción o asistente) en alguna clínica, activo o por aceptar. */
async function isSupportMember(team: TeamDb, email: string): Promise<boolean> {
  return membershipsOf(team, email.trim().toLowerCase()).then(rows => rows.some(m => isSupportRole(m.role))).catch(() => false);
}

/**
 * Página de una invitación (/invitacion?c=<clínica>&e=<correo>), el destino del botón «Aceptar invitación» del correo.
 * El enlace no es una llave: solo muestra la clínica y fija el correo con que hay que entrar (Google o código). Recuerda la
 * invitación en una cookie para que, al terminar el ingreso, la app la acepte sola si el correo coincide o avise si no.
 */
async function inviteRoute(request: Request, env: OAuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const ref = parseInviteRef(url.searchParams.get("c"), url.searchParams.get("e"));
  const team = (env as unknown as { DB?: TeamDb }).DB;
  const now = new Date();
  const found = ref && team ? (await listMembers(team, ref.clinicId).catch(() => [])).find(m => m.email === ref.email) : undefined;
  const nameOf = async (ownerId: string, fallback: string) => {
    const profile = await loadProfile(ownerId).catch(() => null);
    return profile ? displayName(profile) : fallback;
  };
  const clinicName = async (clinicId: string) => {
    const clinic = await loadClinic(clinicId).catch(() => null);
    return clinicDisplayName(clinic?.clinicName, clinic?.clinicName?.trim() ? "" : await nameOf(clinicId, ""));
  };
  let state: InvitePageState = { kind: "no-vigente" };
  if (ref && found?.status === "invitada" && !isExpired(found, now)) {
    state = { kind: "pendiente", clinicName: await clinicName(ref.clinicId), inviterName: await nameOf(found.invitedBy, "Un colega"), role: found.role, email: ref.email, expiresAt: found.expiresAt };
  } else if (ref && found?.status === "invitada") {
    state = { kind: "vencida", clinicName: await clinicName(ref.clinicId), inviterName: await nameOf(found.invitedBy, "quien te invitó") };
  } else if (ref && found?.status === "activa") {
    state = { kind: "aceptada", clinicName: await clinicName(ref.clinicId), role: found.role, email: ref.email };
  }
  const remember = ref && (state.kind === "pendiente" || state.kind === "aceptada") ? [cookie(INVITE_COOKIE, inviteCookieValue(ref), INVITE_COOKIE_SECONDS)] : [];
  // Ya tiene una sesión abierta con ese mismo correo: entra directo por la puerta de la clínica (la app acepta sola).
  if (remember.length) {
    const identity = await sessionOwner(request, env, true).catch(() => null);
    if (identity && identity !== "pending" && identity.email.trim().toLowerCase() === ref!.email) return redirect("/", [...remember, entryCookie("clinica", Boolean(identity.shared))]);
  }
  const headers = securePageHeaders();
  headers.set("Content-Security-Policy", PORTADA_CSP);
  // El formulario del código se envía con Origin: con «no-referrer» llegaría Origin: null y se rechazaría.
  headers.set("Referrer-Policy", "same-origin");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  for (const value of remember) headers.append("Set-Cookie", value);
  return new Response(request.method === "HEAD" ? null : invitePage(state), { status: state.kind === "no-vigente" ? 404 : 200, headers });
}

async function finishGoogleLogin(request: Request, env: OAuthEnv): Promise<Response> {
  const config = googleLoginConfig(env);
  const clearState = cookie(STATE_COOKIE, "", 0);
  if (!config.configured) return redirect("/?error=configuracion", [clearState]);
  const url = new URL(request.url);
  if (url.searchParams.get("error")) return redirect("/?error=cancelado", [clearState]);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const expected = readCookie(request.headers.get("Cookie"), STATE_COOKIE);
  if (!code || !state || !expected || state !== expected) return redirect("/?error=vencido", [clearState]);
  const db = sessionDb(env);
  if (db && !(await allowLogin(db, clientIp(request)))) return redirect("/?error=demasiados", [clearState]);
  const shared = readCookie(request.headers.get("Cookie"), SHARED_COOKIE) === "1";
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: new URL(CALLBACK_PATH, request.url).toString(),
        grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) return redirect("/?error=vencido", [clearState]);
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokens.access_token) return redirect("/?error=vencido", [clearState]);
    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
    if (!profileResponse.ok) return redirect("/?error=vencido", [clearState]);
    const profile = acceptedGoogleProfile(await profileResponse.json());
    if (!profile) return redirect("/?error=no-verificado", [clearState]);
    const resolved = await resolveOwnerWithRegistration(profile.email, ownerConfig(env));
    if (!resolved.ok) return redirect(resolved.status === 503 ? "/?error=configuracion" : "/?error=sin-acceso", [clearState]);
    // Sesión guardada en D1 (revocable, vence a los 30 días sin uso). Si D1 fallara, cookie firmada como respaldo.
    // Cada ingreso con Google exige además un código enviado al correo: la sesión nace pendiente (15 min) y no da acceso hasta confirmarlo.
    // Equipo compartido: luego dura 2 horas como máximo y 15 min sin uso (ver lib/session-store.ts); la cookie muere al cerrar el navegador.
    if (!db) return redirect("/?error=configuracion", [clearState]);
    const token = await createSession(db, { email: profile.email, name: profile.name }, Date.now(), shared, true).catch(() => null);
    if (!token) return redirect("/?error=configuracion", [clearState]);
    const resume = mcpOAuthReturnFromCookie(request);
    const usePasskey = await wantsPasskey(request, db, profile.email, shared);
    const delivery = usePasskey ? "passkey" as const : await deliverLoginCode(env, db, token, profile.email, resolved.owner.ownerId, true);
    // Recepción y asistentes no tienen consulta propia: entran siempre por la puerta de la clínica que los invitó.
    const team = (env as unknown as { DB?: TeamDb }).DB;
    const support = team ? await isSupportMember(team, profile.email) : false;
    const next = delivery === "passkey" ? PASSKEY_PATH : delivery === "confirmed" ? resume ?? "/" : CODE_PATH + (delivery === "failed" ? "?m=envio" : "");
    return redirect(next, [
      clearState,
      cookie(SHARED_COOKIE, "", 0),
      cookie(VIA_COOKIE, "", 0),
      shared ? browserSessionCookie(SESSION_COOKIE, token) : cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400),
      ...(support ? [entryCookie("clinica", shared)] : []),
      ...(resume && delivery === "confirmed" ? [cookie(MCP_RETURN_COOKIE, "", 0)] : []),
    ]);
  } catch {
    return redirect("/?error=vencido", [clearState]);
  }
}

/**
 * Teléfono propio (no equipo compartido) con llave activada: el ingreso empieza por la llave, sin código. En computador, siempre código.
 * Basta con la marca de este navegador o con que la cuenta ya tenga una llave de este tipo de teléfono: en iPhone la llave viaja por
 * iCloud entre Safari y el acceso de la pantalla de inicio, pero las cookies no, y la marca por sí sola volvía a pedir el código.
 */
async function wantsPasskey(request: Request, db: SessionDb, email: string, shared: boolean): Promise<boolean> {
  const url = new URL(request.url);
  const mcpResume = safeMcpOAuthReturn(request, url.searchParams.get("return_to"))
    ?? (url.pathname === CALLBACK_PATH ? mcpOAuthReturnFromCookie(request) : null);
  if (mcpResume) return false;
  const userAgent = request.headers.get("User-Agent");
  if (!passkeyAllowed(userAgent, shared)) return false;
  if (readCookie(request.headers.get("Cookie"), PASSKEY_HINT_COOKIE) === "1") return true;
  return hasPasskey(db, email, passkeyLabel(userAgent)).catch(() => false);
}

/** Dueños cuyos Gmail conectados pueden enviar el código: la propia consulta y, de respaldo, la del desarrollador. */
async function codeSenderOwners(env: OAuthEnv, ownerId: string): Promise<string[]> {
  const owners = [ownerId];
  for (const email of (env.DEVELOPER_EMAILS ?? "").split(/[,;\s]+/).filter(Boolean)) {
    const dev = await resolveOwnerWithRegistration(email, ownerConfig(env)).catch(() => null);
    if (dev?.ok) owners.push(dev.owner.ownerId);
  }
  return owners;
}

/**
 * Genera y envía el código. «confirmed» (solo con `allowSkip`, es decir, ingreso con Google): no hay ningún Gmail conectado para enviar
 * (la app aún no está configurada), así que se entra sin código para no dejar a nadie fuera; «wait»: se pidió otro hace menos de 30 s.
 */
async function deliverLoginCode(env: OAuthEnv, db: SessionDb, token: string, email: string, ownerId: string, allowSkip = false): Promise<"sent" | "failed" | "wait" | "confirmed"> {
  const code = newLoginCode();
  if (!(await setLoginCode(db, token, code).catch(() => false))) return "wait";
  const result = await sendLoginCode(email, code, await codeSenderOwners(env, ownerId)).catch(() => ({ status: "failed" as const, reason: "" }));
  if (result.status === "sent") return "sent";
  // Solo el ingreso con Google (donde Google ya comprobó el correo) puede entrar sin código cuando no hay cómo enviarlo.
  // Con el correo escrito a mano el código es la única prueba: sin envío no se entra.
  if (result.status === "no-sender" && allowSkip) {
    console.warn("Código de ingreso: no hay Gmail conectado para enviarlo; se entra sin código.");
    await confirmWithoutCode(db, token).catch(() => undefined);
    return "confirmed";
  }
  console.warn("Código de ingreso: no se pudo enviar.", result.status === "failed" ? result.reason : "sin cuenta de envío");
  return "failed";
}

/** Pantallas y pasos de la llave de acceso (Face ID): solo con sesión propia, pendiente (ingreso) o abierta (activación). */
async function passkeyRoute(request: Request, env: OAuthEnv, path: string): Promise<Response> {
  const db = sessionDb(env);
  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  const expired = () => request.method === "POST"
    ? new Response(JSON.stringify({ error: "sesion", message: "La sesión venció. Vuelve a entrar." }), { status: 401, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } })
    : redirect("/");
  if (!db || !isStoredToken(token)) return expired();
  const found = await requestSession(db, token, request);
  if (!found) return expired();
  const response = await handlePasskeyRoute(path, {
    request, db, token, email: found.session.email, pending: found.pending, shared: found.shared, ip: clientIp(request),
    afterLogin: async () => {
      // Recepción y asistentes no tienen consulta propia: entran siempre por la puerta de la clínica que los invitó.
      const team = (env as unknown as { DB?: TeamDb }).DB;
      const support = team ? await isSupportMember(team, found.session.email) : false;
      return support ? [entryCookie("clinica", found.shared)] : [];
    },
  });
  return response ?? new Response("No encontrado.", { status: 404, headers: { "Cache-Control": "no-store" } });
}

function codePageResponse(email: string, message: string | null, method = "GET", status = 200, shared = false) {
  const headers = securePageHeaders();
  headers.set("Content-Security-Policy", PORTADA_CSP);
  // Con «no-referrer» el navegador envía el formulario con Origin: null y se rechazaría como de otro sitio.
  headers.set("Referrer-Policy", "same-origin");
  return new Response(method === "HEAD" ? null : loginCodePage(email, message, shared), { status, headers });
}

/** Pantalla del código (GET), comprobación (POST) y reenvío. Solo para una sesión pendiente; sin ella, vuelve a la portada. */
async function loginCodeRoute(request: Request, env: OAuthEnv, resend: boolean): Promise<Response> {
  if (crossSiteWrite(request)) return redirect("/");
  const db = sessionDb(env);
  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  if (!db || !isStoredToken(token)) return redirect("/");
  const found = await requestSession(db, token, request);
  if (!found) return redirect("/?error=codigo", [cookie(SESSION_COOKIE, "", 0)]);
  if (!found.pending) return redirect("/");
  const email = found.session.email;
  if (resend) {
    if (!(await allowLogin(db, clientIp(request))) || !(await emailQuotaOk(db, email))) return codePageResponse(email, "espera", request.method, 429, found.shared);
    const resolved = await resolveOwnerWithRegistration(email, ownerConfig(env));
    if (!resolved.ok) return codePageResponse(email, "reenviado", request.method, 200, found.shared);
    // Reenviar nunca salta el código (solo el primer ingreso con Google, sin cómo enviarlo, puede hacerlo).
    const delivery = await deliverLoginCode(env, db, token, email, resolved.owner.ownerId);
    return codePageResponse(email, delivery === "sent" ? "reenviado" : delivery === "wait" ? "espera" : "envio", request.method, 200, found.shared);
  }
  if (request.method !== "POST") return codePageResponse(email, new URL(request.url).searchParams.get("m"), request.method, 200, found.shared);
  const form = await request.formData().catch(() => null);
  const code = String(form?.get("codigo") ?? "");
  const check = await verifyLoginCode(db, token, code);
  if (check === "ok") {
    const resume = mcpOAuthReturnFromCookie(request);
    if (resume) return redirect(resume, [cookie(MCP_RETURN_COOKIE, "", 0)]);
    // Recepción y asistentes no tienen consulta propia: entran siempre por la puerta de la clínica que los invitó.
    const team = (env as unknown as { DB?: TeamDb }).DB;
    const support = team ? await isSupportMember(team, email) : false;
    // Desde un teléfono propio sin Face ID activado (ni rechazado) se ofrece activarlo para la próxima vez.
    const hint = readCookie(request.headers.get("Cookie"), PASSKEY_HINT_COOKIE);
    const offer = passkeyAllowed(request.headers.get("User-Agent"), found.shared) && hint !== "1" && hint !== "no";
    return redirect(offer ? PASSKEY_ACTIVATE_PATH : "/", support ? [entryCookie("clinica", found.shared)] : []);
  }
  if (check === "wrong") return codePageResponse(email, "incorrecto", "POST", 400, found.shared);
  if (check === "expired" && (await requestSession(db, token, request))?.pending) return codePageResponse(email, "vencido", "POST", 400, found.shared);
  return redirect("/?error=codigo", [cookie(SESSION_COOKIE, "", 0)]);
}

async function logout(request: Request, env: OAuthEnv): Promise<Response> {
  // Un enlace desde otro sitio no puede cerrar la sesión (CSRF); desde la app sí.
  if (request.method === "GET" ? !sameSiteNavigation(request) : crossSiteWrite(request)) return redirect("/");
  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  const db = sessionDb(env);
  const wasShared = db && isStoredToken(token) ? await revokeSession(db, token).catch(() => false) : false;
  const viaEmail = readCookie(request.headers.get("Cookie"), VIA_COOKIE) === "correo";
  // Si aún se entró por Cloudflare Access, también se cierra esa sesión.
  const viaAccess = Boolean(request.headers.get("Cf-Access-Jwt-Assertion"));
  const cleared = [cookie(SESSION_COOKIE, "", 0), cookie(ENTRY_COOKIE, "", 0), cookie(VIA_COOKIE, "", 0), cookie(INVITE_COOKIE, "", 0)];
  if (wasShared && !viaAccess) return sharedLogoutResponse(cleared, request.method, false, viaEmail);
  return redirect(viaAccess ? "/cdn-cgi/access/logout" : "/", cleared);
}

/** Al salir de un equipo compartido se recuerda cerrar también la sesión de Google de ese navegador (la app no puede hacerlo por su cuenta). */
function sharedLogoutResponse(cookies: string[], method = "GET", everywhere = false, viaEmail = false) {
  const headers = securePageHeaders();
  headers.set("Content-Security-Policy", PORTADA_CSP);
  headers.set("Cache-Control", "no-store");
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(method === "HEAD" ? null : sharedLogoutPage(everywhere, viaEmail), { headers });
}

/** «Cerrar sesión en todos los equipos»: revoca cada sesión abierta de esta cuenta (también la que se dejó en un computador ajeno). */
async function logoutEverywhere(request: Request, env: OAuthEnv): Promise<Response> {
  if (request.method === "GET" ? !sameSiteNavigation(request) : crossSiteWrite(request)) return redirect("/");
  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  const db = sessionDb(env);
  if (db && isStoredToken(token)) {
    const found = await requestSession(db, token, request);
    if (found) {
      await revokeAllSessions(db, found.session.email).catch(() => undefined);
      // Un teléfono perdido no puede volver a entrar con Face ID: hay que usar el código del correo.
      await deletePasskeys(db, found.session.email).catch(() => undefined);
    }
  }
  const viaEmail = readCookie(request.headers.get("Cookie"), VIA_COOKIE) === "correo";
  return sharedLogoutResponse([cookie(SESSION_COOKIE, "", 0), cookie(ENTRY_COOKIE, "", 0), cookie(VIA_COOKIE, "", 0), cookie(PASSKEY_HINT_COOKIE, "", 0)], request.method, true, viaEmail);
}

type Identity = { email: string; owner: ClinicOwner; setCookies?: string[]; shared?: boolean };

/**
 * Sesión propia: token «v2.» guardado en D1 (deslizante); las cookies firmadas antiguas siguen valiendo
 * y se cambian por una sesión en D1 la primera vez que se usan (nadie tiene que volver a entrar).
 */
async function sessionOwner(request: Request, env: OAuthEnv, allowRegistration: boolean): Promise<Identity | "pending" | null> {
  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  if (!token) return null;
  const db = sessionDb(env);
  let email = "", name = "", shared = false;
  const setCookies: string[] = [];
  if (isStoredToken(token)) {
    if (!db) return null;
    const found = await requestSession(db, token, request);
    if (!found) return null;
    if (found.pending) return "pending";
    ({ email, name } = found.session);
    shared = found.shared;
    if (found.refresh) setCookies.push(sessionCookie(token));
  } else {
    const config = googleLoginConfig(env);
    const legacy = await verifySession(token, config.sessionSecret);
    if (!legacy) return null;
    ({ email, name } = legacy);
    // Solo en la app (no en la pantalla de autorización de MCP, que no reenvía cookies).
    const upgraded = db && allowRegistration ? await createSession(db, { email, name }).catch(() => null) : null;
    if (upgraded) setCookies.push(sessionCookie(upgraded));
  }
  const owners = ownerConfig(env);
  const resolved = allowRegistration ? await resolveOwnerWithRegistration(email, owners) : resolveOwner(email, owners);
  return resolved.ok ? { email, owner: resolved.owner, ...(setCookies.length ? { setCookies } : {}), ...(shared ? { shared } : {}) } : null;
}

/** Sesión de Google primero; Cloudflare Access sigue sirviendo mientras se retira. Sin ninguna: portada (páginas) o 401 (API). */
async function identify(request: Request, env: OAuthEnv, context: ExecutionContext, allowRegistration = true): Promise<Identity | Response> {
  const fromSession = await sessionOwner(request, env, allowRegistration);
  if (fromSession === "pending") {
    // Entró con Google pero falta el código del correo: las páginas llevan a esa pantalla; la API responde 401.
    const wantsCodePage = (request.method === "GET" || request.method === "HEAD") && (request.headers.get("Accept") ?? "").includes("text/html");
    return wantsCodePage ? redirect(CODE_PATH) : denied();
  }
  if (fromSession) return fromSession;
  const hasAccess = Boolean((context as WorkerContext).access) || Boolean(request.headers.get("Cf-Access-Jwt-Assertion"));
  if (hasAccess) return accessOwner(request, env, context, allowRegistration);
  const wantsPage = (request.method === "GET" || request.method === "HEAD") && (request.headers.get("Accept") ?? "").includes("text/html");
  return wantsPage ? portadaResponse(new URL(request.url).searchParams.get("error"), request.method) : denied();
}

/**
 * Espacio de datos de esta solicitud: el personal o el de una clínica donde la persona es miembro activo.
 * Se consulta en cada solicitud, así que revocar a un miembro corta su acceso de inmediato.
 * Si la base no responde, se trabaja en el espacio personal (nunca en uno ajeno).
 */
async function resolveSpace(request: Request, env: OAuthEnv, identity: { email: string; owner: ClinicOwner }): Promise<Space> {
  const personal: Space = { spaceId: identity.owner.ownerId, role: "titular", clinicId: null };
  const db = (env as unknown as { DB?: TeamDb }).DB;
  if (!db || !identity.email) return personal;
  try {
    const entry = parseEntry(readCookie(request.headers.get("Cookie"), ENTRY_COOKIE));
    if (entry !== "clinica") return personal;
    const active = await activeMemberships(db, identity.email.trim().toLowerCase());
    if (!active.length) return personal;
    const raw = readCookie(request.headers.get("Cookie"), SPACE_COOKIE);
    let requested: string | null = null;
    try { requested = raw ? decodeURIComponent(raw) : null; } catch { requested = null; }
    return chooseSpaceForEntry(identity.owner.ownerId, active, requested, entry);
  } catch {
    return personal;
  }
}

async function privateAppFetch(request: Request, env: OAuthEnv, context: ExecutionContext): Promise<Response> {
  // CSRF: ninguna escritura desde otro sitio, aunque el navegador mandara la cookie.
  if (crossSiteWrite(request)) return Response.json({ error: "Origen no permitido." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const identity = await identify(request, env, context);
  if (identity instanceof Response) return identity;
  const space = await resolveSpace(request, env, identity);
  // Permisos por rol aplicados en el servidor: Recepción y Asistente solo llegan a las rutas de su rol.
  const denied = apiDenied(space.role, request.method, new URL(request.url).pathname);
  if (denied) return Response.json({ error: denied }, { status: 403, headers: { "Cache-Control": "no-store" } });

  if(new URL(request.url).pathname==="/api/live/sideband"){
    const {openPilot}=await import("./app/niza-sideband-server");
    return openPilot(request,{owner:identity.owner.ownerId,space:space.spaceId,role:space.role,
      email:identity.email,developers:env.DEVELOPER_EMAILS},env.DB,env.OPENAI_API_KEY?.trim()??"");
  }
  const headers = new Headers(request.headers);
  clearInboundIdentityHeaders(headers);
  headers.set(ACCESS_EMAIL_HEADER, identity.email);
  headers.set(ACCESS_OWNER_ID_HEADER, space.spaceId);
  headers.set(PERSONAL_ID_HEADER, identity.owner.ownerId);
  headers.set(SPACE_ROLE_HEADER, space.role);
  headers.set(ACCESS_NAME_HEADER, encodeURIComponent(identity.owner.name));
  const path=new URL(request.url).pathname;
  if(path==="/api/live/task-control"&&env.DB){
    const {openPreview}=await import("./app/niza-preview-control");
    const origin=new URL(request.url).origin;
    // Construir la llamada interna con los encabezados ya autenticados.
    const inner=new Headers({"Content-Type":"application/json",origin});
    for(const name of [ACCESS_EMAIL_HEADER,ACCESS_OWNER_ID_HEADER,PERSONAL_ID_HEADER,SPACE_ROLE_HEADER,ACCESS_NAME_HEADER])
      inner.set(name,headers.get(name)!);
    return openPreview(request,env.OPENAI_API_KEY?.trim()??"",{
      db:env.DB,email:identity.email,developers:env.DEVELOPER_EMAILS,scope:{actor:identity.owner.ownerId,space:space.spaceId,role:space.role},origin,
      authorize:async()=>{
        const who=await identify(request,env,context);
        if(who instanceof Response||who.owner.ownerId!==identity.owner.ownerId)return false;
        const fresh=await resolveSpace(request,env,who);
        return fresh.spaceId===space.spaceId&&fresh.role===space.role;
      },
      run:async r=>{
        const h=new Headers(inner);
        h.set("x-niza-task",r.headers.get("x-niza-task")!);
        return app.fetch(new Request(r,{headers:h}),env,context);
      }
    });
  }
  const authenticated=new Request(request,{headers});
  let response:Response;
  if(path===statusURL||headers.has("x-niza-task")&&taskPath(path)){
    if(!env.DB)return Response.json({error:"No se pudo reservar la operación."},{status:503});
    const db=env.DB;
    const run=(r:Request)=>app.fetch(r,env,context);
    const work=import("./app/niza-task-server").then(({runTask})=>runTask(authenticated,{
      db,scope:{actor:identity.owner.ownerId,space:space.spaceId,role:space.role},run,
      apiKey:env.OPENAI_API_KEY?.trim()
    })).catch(()=>Response.json({uncertain:true,error:"Revisa el resultado. No se reenvió la orden."},{status:503}));
    // Mantener viva la misma promesa si se va la pestaña, sin otro despacho.
    context.waitUntil(work.then(()=>undefined));
    response=await work;
  }else response=await app.fetch(authenticated,env,context);
  if (!identity.setCookies?.length && !identity.shared) return response;
  // Sesión renovada (30 días más) o recién pasada a D1: se reenvía la cookie. En equipo compartido nada queda en la caché del navegador.
  const withCookies = new Response(response.body, response);
  for (const value of identity.setCookies ?? []) withCookies.headers.append("Set-Cookie", value);
  if (identity.shared) withCookies.headers.set("Cache-Control", "no-store");
  return withCookies;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function scopeLabel(scope: string) {
  if (scope === DIAGNOSTICS_SCOPE) return "Solo leer estadísticas técnicas agregadas de Niza. Sin acceso clínico.";
  if (scope === DIAGNOSTICS_DETAIL_SCOPE) return "Leer recorridos técnicos detallados, fallos, motores y automejora de Niza. Sin acceso a fichas, capturas, audio ni dictados.";
  if (scope === "dental:access") return "Consultar y gestionar las fichas del espacio vinculado a esta cuenta.";
  if (scope === "offline_access") return "Mantener y renovar la conexión de forma segura.";
  return scope;
}

function consentPage(details: ConsentDescription, handle: string, ownerName: string, appName = "Gestión Dental") {
  const name = escapeHtml(details.clientName);
  const escapedAppName = escapeHtml(appName);
  const domain = details.clientDomain
    ? `Dominio verificado: <strong>${escapeHtml(details.clientDomain)}</strong>.`
    : "Este cliente no declara un dominio verificado.";
  const scopes = details.scope.map((scope) => `
    <label><input type="checkbox" name="scope" value="${escapeHtml(scope)}" checked>
      <strong>${escapeHtml(scopeLabel(scope))}</strong></label>`).join("\n");
  const localWarning = details.redirectIsLoopback
    ? "<p><strong>La respuesta de autorización se enviará a una aplicación de este equipo.</strong> Continúa solo si acabas de iniciar esta conexión.</p>"
    : "";

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Autorizar ${escapedAppName}</title></head><body>
<main><h1>Conectar con ${escapedAppName}</h1>
<p>Cuenta clínica: <strong>${escapeHtml(ownerName)}</strong></p>
<p>Cliente que solicita acceso: <strong>${name}</strong></p>
<p>${domain} Los códigos de autorización se enviarán a <strong>${escapeHtml(details.redirectHost)}</strong>.</p>
${localWarning}
<h2>Permisos solicitados</h2><form method="post">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
${scopes}
<p>${details.scope.includes(DIAGNOSTICS_SCOPE) ? "La conexión de diagnóstico requiere un permiso separado y no permite consultar ni modificar fichas." : "El cliente podrá utilizar las herramientas disponibles para esta cuenta. Las acciones clínicas mantienen sus validaciones y confirmaciones."}</p>
<p><button name="decision" value="approve">Autorizar</button>
<button name="decision" value="deny">Cancelar</button></p>
</form></main></body></html>`;
}

function securePageHeaders(headers = new Headers()) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Content-Security-Policy", "default-src 'none'; form-action 'self' https://chatgpt.com; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return headers;
}

function safeMcpOAuthReturn(request: Request, value: string | null | undefined): string | null {
  if (!value || value.length > 3500) return null;
  try {
    const current = new URL(request.url);
    const target = new URL(value, current);
    if (target.origin !== current.origin || !(target.pathname === "/authorize" || (target.pathname === TECH_AUTHORIZE && current.origin === SPEAKDENT_OAUTH_ISSUER)) || !target.search || target.search.length > 3000 || target.hash) return null;
    return target.pathname + target.search;
  } catch {
    return null;
  }
}

function mcpOAuthReturnFromCookie(request: Request): string | null {
  const value = readCookie(request.headers.get("Cookie"), MCP_RETURN_COOKIE);
  if (!value) return null;
  try { return safeMcpOAuthReturn(request, decodeURIComponent(value)); }
  catch { return null; }
}

function mcpOAuthReturnCookie(request: Request): string {
  const url = new URL(request.url);
  const target = safeMcpOAuthReturn(request, url.pathname + url.search);
  return target ? cookie(MCP_RETURN_COOKIE, encodeURIComponent(target), 600) : cookie(MCP_RETURN_COOKIE, "", 0);
}

function mcpOAuthSignInPage(request: Request): Response {
  const url = new URL(request.url);
  const target = safeMcpOAuthReturn(request, url.pathname + url.search);
  if (!target) return denied();
  const returnQuery = encodeURIComponent(target);
  const googleHref = `${LOGIN_PATH}?return_to=${returnQuery}`;
  const emailAction = `${EMAIL_LOGIN_PATH}?return_to=${returnQuery}`;
  const headers = securePageHeaders();
  headers.set("Content-Security-Policy", PORTADA_CSP);
  headers.append("Set-Cookie", cookie(MCP_RETURN_COOKIE, encodeURIComponent(target), 600));
  return new Response(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Conectar tu Dot · SpeakDent</title>
<style>
:root{font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#242235;background:#f1f0f5}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}
main{width:min(100%,460px);background:#fff;border:1px solid #e4e1ea;border-radius:20px;padding:32px;box-shadow:0 18px 60px #211e3214}
.brand{font-weight:750;letter-spacing:.02em;color:#c45f36}.eyebrow{margin:24px 0 8px;color:#777487;font-size:.88rem}
h1{font-size:1.8rem;line-height:1.15;margin:0 0 12px}p{line-height:1.55;color:#686675}
a.button,button{width:100%;min-height:52px;border-radius:10px;font:inherit;font-weight:700;display:flex;justify-content:center;align-items:center;text-decoration:none;cursor:pointer}
a.button{background:#c45f36;color:#fff;margin-top:24px}
form{margin-top:16px}label{display:block;font-size:.9rem;font-weight:650;margin-bottom:8px}
input{width:100%;height:48px;border:1px solid #ccc9d3;border-radius:8px;padding:0 12px;font:inherit}
button{margin-top:12px;border:1px solid #d2ced8;background:#fff;color:#242235}
.note{font-size:.84rem;margin-top:20px}
@media(max-width:520px){body{padding:14px}main{padding:24px}}
</style></head>
<body><main><div class="brand">SpeakDent</div><p class="eyebrow">Conexión privada</p><h1>Conecta tu Dot con SpeakDent</h1>
<p>Ingresa a tu cuenta. Después podrás autorizar el acceso al espacio clínico de esta cuenta.</p>
<a class="button" href="${escapeHtml(googleHref)}">Continuar con Google</a>
<form action="${escapeHtml(emailAction)}" method="post">
<label for="correo">También puedes ingresar con tu correo</label>
<input id="correo" name="correo" type="email" autocomplete="email" placeholder="nombre@consulta.cl" required>
<button type="submit">Enviar código de acceso</button>
</form>
<p class="note">La autorización se aplica a la cuenta con la que iniciaste sesión. Revisa los permisos antes de aceptar.</p>
</main></body></html>`, { status: 200, headers });
}

async function legacyAuthorizeIdentity(request: Request, env: OAuthEnv, context: ExecutionContext): Promise<Identity | Response> {
  const identity = await identify(request, env, context, false);
  return identity;
}

async function authorize(request: Request, env: OAuthEnv, context: ExecutionContext, multiUser = false): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Método no permitido.", { status: 405, headers: { Allow: "GET, POST", "Cache-Control": "no-store" } });
  }

  const identity = multiUser
    ? await sessionOwner(request, env, true)
    : await legacyAuthorizeIdentity(request, env, context);
  if (identity === "pending") {
    return multiUser && request.method === "GET"
      ? redirect(CODE_PATH, [mcpOAuthReturnCookie(request)])
      : denied();
  }
  if (!identity || identity instanceof Response) {
    if (multiUser && request.method === "GET") return mcpOAuthSignInPage(request);
    return identity instanceof Response ? identity : denied();
  }
  if (!multiUser) {
    const allowedEmail = env.MCP_OAUTH_ALLOWED_EMAIL?.trim().toLowerCase();
    if (!allowedEmail) return notReady();
    if (identity.email !== allowedEmail) return denied();
  }
  const technical = new URL(request.url).pathname === TECH_AUTHORIZE;
  const oauth = technical ? technicalAuth.getOAuthApi(env) : env.OAUTH_PROVIDER;

  if (request.method === "GET") {
    try {
      const oauthRequest = await oauth.parseAuthRequest(request);
      if (technical && !technicalScopes(oauthRequest.scope)) return denied();
      const details = await oauth.describeConsent(oauthRequest);
      const consent = await oauth.beginConsent(oauthRequest);
      const headers = securePageHeaders(consent.headers);
      // Al aprobar, el navegador sigue la redirección al cliente (Claude, ChatGPT…): debe estar permitida en form-action.
      headers.set("Content-Security-Policy", consentPageCsp(details.redirectUri));
      if (multiUser) headers.append("Set-Cookie", cookie(MCP_RETURN_COOKIE, "", 0));
      for (const value of identity.setCookies ?? []) headers.append("Set-Cookie", value);
      return new Response(consentPage(details, consent.handle, identity.owner.name, multiUser ? "SpeakDent" : "Gestión Dental"), { headers });
    } catch (error) {
      if (error instanceof AuthorizationError) {
        if (error.redirectTo) {
          const headers = new Headers({ Location: error.redirectTo, "Cache-Control": "no-store" });
          if (multiUser) headers.append("Set-Cookie", cookie(MCP_RETURN_COOKIE, "", 0));
          for (const value of identity.setCookies ?? []) headers.append("Set-Cookie", value);
          return new Response(null, { status: 302, headers });
        }
        return new Response(escapeHtml(error.description), { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
      }
      return new Response("No se pudo iniciar la autorización. Vuelve a conectar el complemento.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  }

  const form = await request.formData();
  const handle = typeof form.get("handle") === "string" ? String(form.get("handle")) : "";
  if (form.get("decision") !== "approve") {
    try {
      const deniedConsent = await oauth.denyConsent(request, handle);
      deniedConsent.headers.set("Cache-Control", "no-store");
      if (multiUser) deniedConsent.headers.append("Set-Cookie", cookie(MCP_RETURN_COOKIE, "", 0));
      for (const value of identity.setCookies ?? []) deniedConsent.headers.append("Set-Cookie", value);
      return new Response(null, { status: 302, headers: deniedConsent.headers });
    } catch {
      return new Response("La solicitud de autorización venció. Vuelve a conectar el complemento.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  }

  try {
    const approved = await oauth.approveConsent(request, handle, {
      scope: form.getAll("scope").filter((scope): scope is string => typeof scope === "string"),
    });
    if (technical && !technicalScopes(approved.request.scope)) return denied();
    const diagnosticsOnly = approved.request.scope.includes(DIAGNOSTICS_SCOPE);
    if (!diagnosticsOnly && !approved.request.scope.includes("dental:access")) return denied();
    if (diagnosticsOnly && approved.request.scope.some(s => s !== DIAGNOSTICS_SCOPE && s !== "offline_access" && !(technical && s === DIAGNOSTICS_DETAIL_SCOPE)))
      return new Response("Conecta el diagnóstico por separado del acceso clínico.", { status: 400 });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: `owner-${encodeURIComponent(identity.owner.ownerId)}`,
      metadata: {},
      scope: approved.request.scope,
      // Un Worker anterior tampoco debe interpretar la concesión técnica como una identidad clínica.
      props: diagnosticsOnly ? { diagnosticOwner: identity.owner.ownerId } :
        { ownerId: identity.owner.ownerId, displayName: identity.owner.name },
    });
    approved.headers.set("Location", redirectTo);
    approved.headers.set("Cache-Control", "no-store");
    if (multiUser) approved.headers.append("Set-Cookie", cookie(MCP_RETURN_COOKIE, "", 0));
    for (const value of identity.setCookies ?? []) approved.headers.append("Set-Cookie", value);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch {
    return new Response("La autorización venció o no pudo completarse. Vuelve a conectar el complemento.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}

const CANONICAL_ORIGIN = "https://speakdent.cl";
const CANONICAL_PATHS = new Set(["/", LOGIN_PATH, "/api/drive/connect"]);
function canonicalGoogleRedirect(request: Request) {
  const url = new URL(request.url);
  if (!url.hostname.endsWith(".workers.dev") || request.method !== "GET" || !CANONICAL_PATHS.has(url.pathname)) return null;
  return Response.redirect(CANONICAL_ORIGIN + url.pathname + url.search, 302);
}

const mcpHandler = {
  async fetch(request: Request, env: OAuthEnv, context: ExecutionContext): Promise<Response> {
    const {ownerId, diagnosticOwner} = (context as WorkerContext).props ?? {};
    const scopes = (context as WorkerContext).auth?.scope ?? [];
    // La concesión técnica no puede convertirse en clínica al renovar o reducir permisos.
    if (diagnosticOwner || scopes.includes(DIAGNOSTICS_SCOPE) || scopes.includes(DIAGNOSTICS_DETAIL_SCOPE)) {
      if (ownerId || !diagnosticOwner || !scopes.includes(DIAGNOSTICS_SCOPE) ||
          scopes.some(s => s !== DIAGNOSTICS_SCOPE && s !== "offline_access")) return denied();
      const { diagnosticMcp } = await import("./app/niza-learning-db");
      return diagnosticMcp(request, env, diagnosticOwner);
    }
    if (!ownerId) return denied();
    if ((context as WorkerContext).auth && !scopes.includes("dental:access")) return denied();

    const headers = new Headers(request.headers);
    clearInboundIdentityHeaders(headers);
    headers.set(USER_ID_HEADER, ownerId);
    return app.fetch(new Request(request, { headers }), env, context);
  },
};

/** Rutas públicas de la app: se quita toda cabecera de identidad que venga de afuera. */
function publicAppFetch(request: Request, env: OAuthEnv, context: ExecutionContext) {
  const headers = new Headers(request.headers);
  for (const name of [ACCESS_EMAIL_HEADER, ACCESS_OWNER_ID_HEADER, ACCESS_NAME_HEADER, PERSONAL_ID_HEADER, SPACE_ROLE_HEADER, USER_ID_HEADER, USER_EMAIL_HEADER, USER_FULL_NAME_HEADER, USER_FULL_NAME_ENCODING_HEADER]) headers.delete(name);
  return app.fetch(new Request(request, { headers }), env, context);
}

function createOAuthProvider(resource: string, issuer: string, multiUser: boolean) {
  return new OAuthProvider<OAuthEnv>({
    apiRoute: "/mcp",
    apiHandler: mcpHandler,
    defaultHandler: {
      async fetch(request, env, context) {
        const path = new URL(request.url).pathname;
        const canonical = canonicalGoogleRedirect(request);
        if (canonical) return canonical;
        // Enlace corto de preingreso: público y sin identidad, igual que la ruta del formulario.
        const intakeUrl = request.method === "GET" || request.method === "HEAD" ? intakeFormUrl(request.url) : null;
        if (intakeUrl) return publicAppFetch(new Request(intakeUrl, request), env, context);
        if ((path === "/acerca" || path === "/privacidad" || path === "/terminos") && (request.method === "GET" || request.method === "HEAD")) {
          return new Response(request.method === "HEAD" ? null : path === "/acerca" ? aboutPage() : path === "/terminos" ? termsPage() : privacyPage(), {
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
          });
        }
        if (path === "/contacto") return contactRoute(request, (env as unknown as { DB?: ContactDb }).DB, Date.now(), env as unknown as ContactMailEnv);
        if ((path === "/api/confirmar" && (request.method === "GET" || request.method === "HEAD" || request.method === "POST")) || (path === "/api/verificar" && (request.method === "GET" || request.method === "HEAD")) || (path === "/api/firmar" && (request.method === "GET" || request.method === "HEAD" || request.method === "POST")) || (path === "/api/ingreso-paciente" && (request.method === "GET" || request.method === "HEAD" || request.method === "POST"))) {
          return publicAppFetch(request, env, context);
        }
        if (path.startsWith("/portada/") && (request.method === "GET" || request.method === "HEAD")) return (env as unknown as { ASSETS: Fetcher }).ASSETS.fetch(request);
        // Instalación en el teléfono: el navegador pide el manifiesto sin cookies y la portada ya lo enlaza, así que van sin sesión (no tienen datos).
        if (isInstallAsset(path) && (request.method === "GET" || request.method === "HEAD")) return (env as unknown as { ASSETS: Fetcher }).ASSETS.fetch(request);
        if (path === LOGIN_PATH && request.method === "GET") return startGoogleLogin(request, env);
        if (path === EMAIL_LOGIN_PATH && request.method === "POST") return startEmailLogin(request, env);
        if (path === CALLBACK_PATH && request.method === "GET") return finishGoogleLogin(request, env);
        if (path === LOGOUT_PATH && (request.method === "GET" || request.method === "POST")) return logout(request, env);
        if (path === LOGOUT_ALL_PATH && (request.method === "GET" || request.method === "POST")) return logoutEverywhere(request, env);
        if (path === CODE_PATH && (request.method === "GET" || request.method === "HEAD" || request.method === "POST")) return loginCodeRoute(request, env, false);
        if (path === CODE_RESEND_PATH && request.method === "POST") return loginCodeRoute(request, env, true);
        if ((PASSKEY_PATHS as readonly string[]).includes(path)) return passkeyRoute(request, env, path);
        if (path === "/auth/entrada" && request.method === "GET") return switchEntry(request, env);
        if (path === INVITE_PATH && (request.method === "GET" || request.method === "HEAD")) return inviteRoute(request, env);
        if (path === "/authorize") return authorize(request, env, context, multiUser);
        return privateAppFetch(request, env, context);
      },
    },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: OAUTH_SCOPES,
    requiredScopes: ["dental:access"],
    resourceMetadata: {
      resource,
      authorization_servers: [issuer],
      resource_name: multiUser ? "SpeakDent" : "Gestión Dental",
    },
    clientIdMetadataDocumentEnabled: true,
  });
}

// Emisor, audiencia y consentimiento propios. No cambia la conexión histórica de /mcp.
function technicalScopes(scopes: readonly string[]) {
  return scopes.includes(DIAGNOSTICS_SCOPE) && scopes.every(s=>s===DIAGNOSTICS_SCOPE || s===DIAGNOSTICS_DETAIL_SCOPE || s==="offline_access");
}
const technicalAuth = new OAuthAuthorizationServer<OAuthEnv>({
  issuer: TECH_ISSUER, resources: [TECH_RESOURCE], defaultResource: TECH_RESOURCE,
  clientRegistrationEndpoint: TECH_ISSUER + "/register",
  scopesSupported: [DIAGNOSTICS_SCOPE, DIAGNOSTICS_DETAIL_SCOPE, "offline_access"],
  cookiePrefix: "__Host-niza-diagnostics",
  clientIdMetadataDocumentEnabled: true,
});
const technicalMcp = new OAuthResourceServer<OAuthEnv,DentalOAuthProps>({
  resourceMetadata: {resource:TECH_RESOURCE, authorization_servers:[TECH_ISSUER], resource_name:"Diagnóstico técnico de Niza"},
  requiredScopes: [DIAGNOSTICS_SCOPE],
  validateToken: env => (resource,token) => technicalAuth.validateToken<DentalOAuthProps>(resource,token,env),
  handler: {async fetch(request,env,ctx){
    if (!ctx.props?.diagnosticOwner || ctx.props.ownerId || !technicalScopes(ctx.auth.scope??[])) return denied();
    const { diagnosticMcp } = await import("./app/niza-learning-db");
    return diagnosticMcp(request,env,ctx.props.diagnosticOwner,ctx.auth.scope?.includes(DIAGNOSTICS_DETAIL_SCOPE)===true);
  }},
});
const legacyOauthProvider = createOAuthProvider(MCP_RESOURCE, OAUTH_ISSUER, false);
const speakdentOauthProvider = createOAuthProvider(SPEAKDENT_MCP_RESOURCE, SPEAKDENT_OAUTH_ISSUER, true);
declare const __NIZA_COMMIT__:string;
declare const __BUILD_TIME__:string;
const worker = {
  fetch(request: Request, env: OAuthEnv, context: ExecutionContext) {
    // Archivos del build: públicos como siempre, pero un faltante no queda en caché (ver lib/build-assets.ts).
    const assets = (env as unknown as { ASSETS?: Fetcher }).ASSETS;
    if (assets && isBuildAssetPath(new URL(request.url).pathname)) return serveBuildAsset(request, assets);
    const {hostname,origin,pathname} = new URL(request.url);
    if (origin === SPEAKDENT_OAUTH_ISSUER) {
      if (pathname === "/.well-known/oauth-protected-resource/niza-mcp" && request.method === "GET")
        return technicalMcp.fetch(request,env,context).then(async response=>{
          if(!response.ok)return response;
          const metadata=await response.json() as Record<string,unknown>;
          // El recurso admite un permiso adicional optativo; el requisito mínimo sigue siendo read.
          return Response.json({...metadata,scopes_supported:[DIAGNOSTICS_SCOPE,DIAGNOSTICS_DETAIL_SCOPE]}, {headers:response.headers});
        });
      if (pathname === "/niza-mcp" || pathname === "/.well-known/oauth-protected-resource/niza-mcp")
        return technicalMcp.fetch(request,env,context);
      if (pathname === TECH_AUTHORIZE) return authorize(request,env,context,true);
      if (pathname.startsWith("/niza-oauth/") || pathname === "/.well-known/oauth-authorization-server/niza-oauth")
        return technicalAuth.fetch(request,env,context);
    }
    const provider = hostname === "speakdent.cl" ? speakdentOauthProvider : legacyOauthProvider;
    return provider.fetch(request, env, context);
  },
  // Correo entrante (Email Routing → informes@speakdent.cl): informes por reenvío desde el celular.
  async email(message: ForwardableEmailMessage, env: OAuthEnv, context: ExecutionContext) {
    const { handleInboundEmail } = await import("./app/inbound-mail");
    try { await handleInboundEmail(message, env as unknown as Parameters<typeof handleInboundEmail>[1], context); }
    catch (error) {
      console.error("inbound-email-processing-failed", { name: error instanceof Error ? error.name : "unknown", message: error instanceof Error ? error.message.slice(0, 180) : "unknown" });
      message.setReject("No se pudo procesar el correo. Intenta otra vez.");
    }
  },
  async scheduled(controller: ScheduledController, env: OAuthEnv, context: ExecutionContext) {
    if(controller.cron==="* * * * *" && env.BUCKET){
      if(env.DB && controller.scheduledTime<Date.parse("2027-01-02T03:00:00Z"))
        context.waitUntil(import("./app/niza-scoped-trial").then(m=>m.runTrial(env as unknown as Parameters<typeof m.runTrial>[0])).catch(()=>undefined));
      if(env.DB && new Date(controller.scheduledTime).getUTCMinutes()%15===5)
        context.waitUntil(import("./app/niza-lab").then(m=>m.tick(env as unknown as Parameters<typeof m.tick>[0],controller.scheduledTime)));
      // Biblioteca de voz autorizada: ensayo de las 03:05 de Chile, en su propia pasada para no demorar el informe.
      if(env.DB && new Date(controller.scheduledTime).getUTCMinutes()===5)
        context.waitUntil(import("./app/niza-replay").then(m=>m.replayNight(env as unknown as Parameters<typeof m.replayNight>[0],controller.scheduledTime)).catch(()=>undefined));
      if(env.DB&&new Date(controller.scheduledTime).getUTCMinutes()===15)
        context.waitUntil(env.DB.prepare("DELETE FROM niza_sideband_returns WHERE expires_at<=?").bind(Date.now()).run().catch(()=>undefined));
      if(env.DB&&new Date(controller.scheduledTime).getUTCMinutes()===25){
        context.waitUntil(env.DB.prepare("DELETE FROM niza_tasks WHERE created_at<?").bind(Date.now()-7*86400000).run().catch(()=>undefined));
        context.waitUntil(env.DB.prepare("DELETE FROM niza_task_sessions WHERE created_at<?").bind(Date.now()-86400000).run().catch(()=>undefined));
      }
      const bucket=env.BUCKET;
      context.waitUntil(import("./lib/niza-audio-vault").then(m=>m.purgeVoiceIncidents(bucket)));
      context.waitUntil(import("./app/niza-replay").then(m=>m.purgeLibrary(bucket)).catch(()=>undefined));
    }
    // Trabajo independiente del guardián de voz. Nunca se escribe desde MCP.
    if(controller.cron==="* * * * *" && env.DB && typeof __NIZA_COMMIT__==="string" && typeof __BUILD_TIME__==="string"){
      const db=env.DB;
      context.waitUntil(import("./app/niza-learning-db").then(m=>
        m.measureRelease(db,Date.parse(__BUILD_TIME__),__NIZA_COMMIT__)));
    }
    const { runScheduled } = await import("./app/scheduled");
    context.waitUntil(runScheduled(controller.cron, env as unknown as Parameters<typeof runScheduled>[1]));
  },
};

export default worker;

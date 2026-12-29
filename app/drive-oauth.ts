import { env } from "cloudflare:workers";
import { isAppointmentMinutes } from "@/lib/agenda-box";
import { isBlockGoogleEvent, type BlockGoogleEvent } from "@/lib/agenda-block-google";
import type { ChatGPTUser } from "@/app/chatgpt-auth";
import { attachmentFileName, signatureFileName, signatureImageBytes } from "@/lib/attachment-name";
import { BACKUP_QUERIES, DRIVE_BACKUP_MAX_PER_RUN, MIRROR_COPY_QUERIES, MIRROR_RESERVE_QUERIES, SNAPSHOT_QUERIES, affordablePage, fairQueryShare, fairShare, nextCursor, queryBudget, rotateOwners, runClock, type QueryBudget } from "@/lib/drive-backup-rotation";
import { BackupReason, LARGE_BACKUP_CHARS, backupReason, confirmDriveSnapshot, getDriveSnapshot, listDriveBackupQueue, technicalDetail, type QueryCost } from "@/app/drive-backup";
import { saveSender, type MailSender } from "@/app/appointment-mail-db";
import { cachedAccessToken, cachedLiveEvents, forgetLiveEvents, withDeadline } from "@/lib/google-live-cache";

type DriveStatement = {
  bind(...values: unknown[]): DriveStatement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<unknown>;
  all<T = unknown>(): Promise<{ results: T[] }>;
};
type DriveDatabase = { prepare(sql: string): DriveStatement; batch?(statements: DriveStatement[]): Promise<unknown> };

/** Escrituras en tandas (db.batch) en vez de una por una; si el binding no tiene batch, se ejecutan en orden. */
async function runBatched(statements: DriveStatement[]) {
  const db = database();
  const { chunks } = await import("@/lib/cron-budget");
  for (const part of chunks(statements)) {
    if (db.batch) await db.batch(part);
    else for (const statement of part) await statement.run();
  }
}
type DriveEnvironment = {
  DB?: DriveDatabase;
  BUCKET?: { get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null> };
  GOOGLE_DRIVE_CLIENT_ID?: string;
  GOOGLE_DRIVE_CLIENT_SECRET?: string;
  GOOGLE_PICKER_API_KEY?: string;
};
type DriveConnection = {
  owner_id: string;
  google_sub: string;
  google_email: string;
  refresh_token_ciphertext: string;
  root_folder_id: string | null;
  connected_at: string;
  updated_at: string;
};
type GoogleFile = { id: string; name?: string; mimeType?: string; parents?: string[] };
type GoogleTokens = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; token_type?: string };
type GoogleDocument = { documentId?: string; body?: { content?: Array<{ endIndex?: number; paragraph?: { elements?: Array<{ textRun?: { content?: string } }> }; table?: { tableRows?: Array<{ tableCells?: Array<{ content?: Array<unknown> }> }> } }> } };

const GOOGLE_DOC = "application/vnd.google-apps.document";
const GOOGLE_FOLDER = "application/vnd.google-apps.folder";
const encoder = new TextEncoder();
const now = () => new Date().toISOString();
const getEnvironment = () => env as unknown as DriveEnvironment;

function database(): DriveDatabase {
  const db = getEnvironment().DB;
  if (!db) throw new Error("La base de datos de la aplicación no está disponible.");
  return db;
}

function configuration() {
  const values = getEnvironment();
  const clientId = values.GOOGLE_DRIVE_CLIENT_ID?.trim() || "";
  const clientSecret = values.GOOGLE_DRIVE_CLIENT_SECRET?.trim() || "";
  return { clientId, clientSecret, configured: Boolean(clientId && clientSecret) };
}

async function ensureConnectionTable() {
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS google_drive_connections (" +
    "owner_id TEXT PRIMARY KEY, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, " +
    "refresh_token_ciphertext TEXT NOT NULL, root_folder_id TEXT, connected_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
}

async function connectionFor(ownerId: string): Promise<DriveConnection | null> {
  await ensureConnectionTable();
  return database().prepare(
    "SELECT owner_id, google_sub, google_email, refresh_token_ciphertext, root_folder_id, connected_at, updated_at " +
    "FROM google_drive_connections WHERE owner_id = ?"
  ).bind(ownerId).first<DriveConnection>();
}

export async function googleDriveStatus(user: ChatGPTUser) {
  const config = configuration();
  if (!config.configured) return { configured: false, connected: false, email: null as string | null };
  const connection = await connectionFor(user.userId);
  return {
    configured: true,
    connected: Boolean(connection),
    email: connection?.google_email ?? null,
    connectedAt: connection?.connected_at ?? null,
    lastRun: connection ? await lastBackupRun(user.userId) : null,
    lastCheck: connection ? await lastHeartbeat(user.userId) : null,
    failures: connection ? await backupFailures(user.userId) : [],
    accountProblems: connection ? await accountProblems(user.userId, connection.google_email) : [],
    mirrors: await mirrorStatus(user.userId),
  };
}

function randomToken(byteCount: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(normalized);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function cookieValue(request: Request, name: string) {
  const cookieHeader = request.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

function safeReturnPath(request: Request) {
  const origin = new URL(request.url).origin;
  const referer = request.headers.get("referer");
  if (!referer) return "/";
  try {
    const url = new URL(referer);
    if (url.origin !== origin || !url.pathname.startsWith("/") || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

function redirectWithDriveStatus(request: Request, returnTo: string, status: string, clearCookies = false) {
  const origin = new URL(request.url).origin;
  let destination: URL;
  try {
    destination = new URL(returnTo, origin);
    if (destination.origin !== origin) destination = new URL("/", origin);
  } catch {
    destination = new URL("/", origin);
  }
  destination.searchParams.set("drive", status);
  const headers = new Headers({ Location: destination.toString(), "Cache-Control": "no-store" });
  if (clearCookies) {
    headers.append("Set-Cookie", "__Host-gd-drive-state=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
    headers.append("Set-Cookie", "__Host-gd-drive-verifier=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
    headers.append("Set-Cookie", "__Host-gd-drive-mode=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  }
  return new Response(null, { status: 302, headers });
}

export async function beginGoogleDriveConnect(request: Request, user: ChatGPTUser, notificationAccount?: { id: string; email: string }) {
  const config = configuration();
  const returnTo = notificationAccount ? "/?seccion=configuracion" : safeReturnPath(request);
  if (!config.configured) return redirectWithDriveStatus(request, returnTo, "not-configured");

  const state = randomToken(24);
  const ownerTag = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(user.userId))));
  const stateValue = state + "." + base64Url(encoder.encode(returnTo)) + "." + ownerTag + (notificationAccount ? "." + base64Url(encoder.encode(notificationAccount.id)) : "");
  const verifier = randomToken(48);
  const redirectUri = new URL("/api/drive/callback", request.url).toString();
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
  const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorization.searchParams.set("client_id", config.clientId);
  authorization.searchParams.set("redirect_uri", redirectUri);
  authorization.searchParams.set("response_type", "code");
  const calendarMode = new URL(request.url).searchParams.get("calendar") === "1";
  // ?mail=1: cuenta de Google desde la que se enviarán las confirmaciones de cita (solo permiso de enviar correo).
  const mailMode = !calendarMode && new URL(request.url).searchParams.get("mail") === "1";
  // ?withCalendar=1 (registro): un solo consentimiento para Drive y Calendar.
  const withCalendar = !calendarMode && new URL(request.url).searchParams.get("withCalendar") === "1";
  authorization.searchParams.set("scope", notificationAccount ? "openid email " + CALENDAR_LIST_SCOPE : mailMode ? "openid email " + GMAIL_SEND_SCOPE : calendarMode ? "openid email " + CALENDAR_SCOPE + " " + CALENDAR_WRITE_SCOPE : "openid email https://www.googleapis.com/auth/drive.file" + (withCalendar ? " " + CALENDAR_SCOPE + " " + CALENDAR_WRITE_SCOPE : ""));
  authorization.searchParams.set("access_type", "offline");
  if (!notificationAccount) authorization.searchParams.set("include_granted_scopes", "true");
  // ?auto=1 (registro): Google parte con la misma cuenta con que se entró y no muestra el selector de cuentas.
  const auto = new URL(request.url).searchParams.get("auto") === "1" && new URL(request.url).searchParams.get("mirror") !== "1";
  if (notificationAccount) authorization.searchParams.set("login_hint", notificationAccount.email);
  else if (auto && user.email) authorization.searchParams.set("login_hint", user.email);
  authorization.searchParams.set("prompt", auto && user.email ? "consent" : "consent select_account");
  authorization.searchParams.set("state", stateValue);
  authorization.searchParams.set("code_challenge", challenge);
  authorization.searchParams.set("code_challenge_method", "S256");

  const headers = new Headers({ Location: authorization.toString(), "Cache-Control": "no-store" });
  headers.append("Set-Cookie", "__Host-gd-drive-state=" + stateValue + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600");
  headers.append("Set-Cookie", "__Host-gd-drive-verifier=" + verifier + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600");
  // ?mirror=1 conecta una segunda cuenta de Google Drive como copia adicional, sin reemplazar la principal.
  // ?calendar=1 conecta el Google Calendar de cualquier cuenta (solo lectura), sin tocar Drive.
  headers.append("Set-Cookie", "__Host-gd-drive-mode=" + (notificationAccount ? "calendar-notifications" : mailMode ? "mail" : calendarMode ? "calendar" : new URL(request.url).searchParams.get("mirror") === "1" ? "mirror" : withCalendar ? "primary-calendar" : "primary") + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600");
  return new Response(null, { status: notificationAccount ? 303 : 302, headers });
}

async function deriveTokenKey(ownerId: string, clientSecret: string) {
  const source = await crypto.subtle.importKey("raw", encoder.encode(clientSecret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("gestion-dental-google-drive-v1"), info: encoder.encode(ownerId) },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptRefreshToken(ownerId: string, token: string, clientSecret: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveTokenKey(ownerId, clientSecret);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, encoder.encode(token)));
  const combined = new Uint8Array(nonce.length + cipher.length);
  combined.set(nonce);
  combined.set(cipher, nonce.length);
  return base64Url(combined);
}

async function decryptRefreshToken(ownerId: string, value: string, clientSecret: string) {
  const combined = fromBase64Url(value);
  if (combined.length < 29) throw new Error("La conexión de Google Drive necesita renovarse.");
  const nonce = combined.slice(0, 12);
  const cipher = combined.slice(12);
  const key = await deriveTokenKey(ownerId, clientSecret);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher);
  return new TextDecoder().decode(plain);
}

export async function finishGoogleDriveConnect(request: Request, user: ChatGPTUser) {
  const config = configuration();
  const url = new URL(request.url);
  const stateCookie = cookieValue(request, "__Host-gd-drive-state");
  const verifier = cookieValue(request, "__Host-gd-drive-verifier");
  const state = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  const returnedError = url.searchParams.get("error");
  const origin = url.origin;

  if (returnedError) return cookieValue(request, "__Host-gd-drive-mode") === "calendar-notifications"
    ? redirectWithDriveStatus(request, "/?seccion=configuracion", "calendar-notifications-denied", true)
    : redirectWithDriveStatus(request, "/", "denied", true);
  if (!config.configured) return redirectWithDriveStatus(request, "/", "not-configured", true);
  if (!code || !state || !verifier || state !== stateCookie) return redirectWithDriveStatus(request, "/", "error", true);

  const stateParts = state.split(".");
  const notificationsMode = cookieValue(request, "__Host-gd-drive-mode") === "calendar-notifications";
  if (stateParts.length !== (notificationsMode ? 4 : 3)) return redirectWithDriveStatus(request, "/", "error", true);
  const ownerTag = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(user.userId))));
  if (ownerTag !== stateParts[2]) return redirectWithDriveStatus(request, "/", "error", true);
  let returnTo = "/";
  try {
    returnTo = new TextDecoder().decode(fromBase64Url(stateParts[1]));
  } catch {
    return redirectWithDriveStatus(request, "/", "error", true);
  }
  if (!returnTo.startsWith("/") || returnTo.startsWith("//")) returnTo = "/";

  try {
    const redirectUri = new URL("/api/drive/callback", origin).toString();
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    if (!tokenResponse.ok) throw new Error("Google no pudo completar la autorización.");
    const tokens = await tokenResponse.json() as GoogleTokens;
    if (!tokens.access_token) throw new Error("Google no entregó autorización.");
    if (notificationsMode) {
      if (!(tokens.scope || "").split(/\s+/).includes(CALENDAR_LIST_SCOPE)) return redirectWithDriveStatus(request, returnTo, "calendar-notifications-scope-missing", true);
      let targetId = "";
      try { targetId = new TextDecoder().decode(fromBase64Url(stateParts[3])); } catch { /* se valida abajo */ }
      const target = await notificationCalendarAccount(user.userId, targetId);
      const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
      const person = who.ok ? await who.json() as { sub?: string; email_verified?: boolean } : {};
      if (!target || person.sub !== target.id || person.email_verified === false) return redirectWithDriveStatus(request, returnTo, "calendar-notifications-account-mismatch", true);
      try {
        const { disableCalendarCreationEmail } = await import("@/lib/google-calendar-notifications");
        const result = await disableCalendarCreationEmail(tokens.access_token);
        return redirectWithDriveStatus(request, returnTo, result === "disabled" ? "calendar-notifications-disabled" : "calendar-notifications-already-off", true);
      } catch {
        return redirectWithDriveStatus(request, returnTo, "calendar-notifications-error", true);
      }
    }
    if (!tokens.refresh_token) throw new Error("Google no entregó autorización permanente para Drive.");
    if (cookieValue(request, "__Host-gd-drive-mode") === "mail") {
      if (!(tokens.scope || "").split(/\s+/).includes(GMAIL_SEND_SCOPE)) return redirectWithDriveStatus(request, returnTo, "mail-scope-missing", true);
      const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
      const person = who.ok ? await who.json() as { sub?: string; email?: string } : {};
      if (!person.sub || !person.email) throw new Error("No se pudo confirmar la cuenta de Google.");
      await saveSender(user.userId, person.sub, person.email, await encryptRefreshToken(user.userId, tokens.refresh_token, config.clientSecret), new URL(request.url).origin);
      return redirectWithDriveStatus(request, returnTo, "mail-connected", true);
    }
    if (cookieValue(request, "__Host-gd-drive-mode") === "calendar") {
      if (!(tokens.scope || "").split(/\s+/).includes(CALENDAR_SCOPE)) return redirectWithDriveStatus(request, returnTo, "calendar-scope-missing", true);
      const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } });
      const person = who.ok ? await who.json() as { sub?: string; email?: string } : {};
      if (!person.sub || !person.email) throw new Error("No se pudo confirmar la cuenta de Google.");
      const canWrite = (tokens.scope || "").split(/\s+/).includes(CALENDAR_WRITE_SCOPE);
      await saveCalendarConnection(user.userId, person.sub, person.email, tokens.refresh_token, config.clientSecret, canWrite);
      return redirectWithDriveStatus(request, returnTo, canWrite ? "calendar-connected" : "calendar-write-missing", true);
    }
    // Google permite desmarcar el permiso de Drive en la pantalla de consentimiento: sin él, todo respaldo falla con 403.
    if (!(tokens.scope || "").split(/\s+/).includes("https://www.googleapis.com/auth/drive.file")) {
      return redirectWithDriveStatus(request, returnTo, "scope-missing", true);
    }

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token },
    });
    if (!profileResponse.ok) throw new Error("No se pudo confirmar la cuenta de Google.");
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean };
    if (!profile.sub || !profile.email || profile.email_verified === false) throw new Error("No se pudo verificar el correo de Google.");

    if (cookieValue(request, "__Host-gd-drive-mode") === "mirror") {
      const primary = await connectionFor(user.userId);
      if (primary && primary.google_sub === profile.sub) return redirectWithDriveStatus(request, returnTo, "mirror-same", true);
      await ensureMirrorTables();
      const stamp = now();
      await database().prepare(
        "INSERT INTO google_drive_mirrors (owner_id, google_sub, google_email, refresh_token_ciphertext, root_folder_id, connected_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?) " +
        "ON CONFLICT(owner_id, google_sub) DO UPDATE SET google_email = excluded.google_email, refresh_token_ciphertext = excluded.refresh_token_ciphertext, updated_at = excluded.updated_at"
      ).bind(user.userId, profile.sub, profile.email, await encryptRefreshToken(user.userId, tokens.refresh_token, config.clientSecret), stamp, stamp).run();
      await clearBackupFailures(user.userId, "copia:" + profile.sub, [ACCOUNT_NOTE]);
      return redirectWithDriveStatus(request, returnTo, "mirror-connected", true);
    }

    const db = database();
    await ensureConnectionTable();
    const previous = await connectionFor(user.userId);
    const encrypted = await encryptRefreshToken(user.userId, tokens.refresh_token, config.clientSecret);
    const timestamp = now();
    await db.prepare(
      "INSERT INTO google_drive_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, root_folder_id, connected_at, updated_at) " +
      "VALUES (?, ?, ?, ?, NULL, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET " +
      "google_sub = excluded.google_sub, google_email = excluded.google_email, refresh_token_ciphertext = excluded.refresh_token_ciphertext, " +
      "root_folder_id = CASE WHEN google_drive_connections.google_sub = excluded.google_sub THEN google_drive_connections.root_folder_id ELSE NULL END, " +
      "connected_at = excluded.connected_at, updated_at = excluded.updated_at"
    ).bind(user.userId, profile.sub, profile.email, encrypted, timestamp, timestamp).run();
    await clearBackupFailures(user.userId, "principal", [ACCOUNT_NOTE]);

    if (!previous || previous.google_sub !== profile.sub) {
      await db.prepare("UPDATE drive_backups SET snapshot_digest = '' WHERE owner_id = ?").bind(user.userId).run();
    }
    // Registro con «Ver mis citas de Google Calendar»: el mismo permiso sirve para la agenda.
    if (cookieValue(request, "__Host-gd-drive-mode") === "primary-calendar" && (tokens.scope || "").split(/\s+/).includes(CALENDAR_SCOPE)) {
      // Antes se guardaba siempre «solo lectura» aunque Google hubiera dado permiso de editar.
      await saveCalendarConnection(user.userId, profile.sub, profile.email, tokens.refresh_token, config.clientSecret, (tokens.scope || "").split(/\s+/).includes(CALENDAR_WRITE_SCOPE)).catch(() => undefined);
    }
    return redirectWithDriveStatus(request, returnTo, "connected", true);
  } catch {
    return redirectWithDriveStatus(request, returnTo, notificationsMode ? "calendar-notifications-error" : "error", true);
  }
}

/** Estado HTTP y motivo que informa Google (por ejemplo «403 accessNotConfigured»); nunca incluye datos clínicos. */
async function googleErrorReason(response: Response): Promise<string> {
  let detail = "";
  try {
    const body = await response.json() as { error?: string | { status?: string; errors?: Array<{ reason?: string }>; message?: string }; error_description?: string };
    if (typeof body.error === "string") detail = body.error;
    else if (body.error) detail = body.error.errors?.[0]?.reason || body.error.status || "";
  } catch { /* cuerpo no JSON */ }
  return ("HTTP " + response.status + (detail ? " " + detail : "")).replace(/[^\w .:-]/g, "").slice(0, 80);
}

async function ensureRunLogTable() {
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS backup_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, source TEXT NOT NULL, ran_at TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT NOT NULL)"
  ).run();
}

/** Registra el resultado de un respaldo (manual o automático) para poder ver por qué falla. Solo guarda mensajes de error, sin datos de pacientes. */
async function recordBackupRun(ownerId: string, source: "manual" | "cron" | "guardado", ok: boolean, detail: string) {
  try {
    await ensureRunLogTable();
    await database().prepare("INSERT INTO backup_runs (owner_id, source, ran_at, ok, detail) VALUES (?,?,?,?,?)").bind(ownerId, source, now(), ok ? 1 : 0, detail.slice(0, 300)).run();
    await database().prepare("DELETE FROM backup_runs WHERE owner_id = ? AND id NOT IN (SELECT id FROM backup_runs WHERE owner_id = ? ORDER BY id DESC LIMIT 60)").bind(ownerId, ownerId).run();
  } catch { /* el registro nunca debe impedir el respaldo */ }
}

async function lastBackupRun(ownerId: string) {
  try {
    await ensureRunLogTable();
    return await database().prepare("SELECT source, ran_at AS ranAt, ok, detail FROM backup_runs WHERE owner_id = ? ORDER BY id DESC LIMIT 1").bind(ownerId).first<{ source: string; ranAt: string; ok: number; detail: string }>();
  } catch { return null; }
}

// Fichas cuyo último intento de respaldo falló (por cuenta de Drive). Se borran cuando la ficha vuelve a quedar copiada.
async function ensureFailureTable() {
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS drive_backup_failures (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, reason TEXT NOT NULL, failed_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, patient_id))"
  ).run();
}
async function noteBackupFailure(ownerId: string, account: string, patientId: number, reason: string) {
  try {
    await ensureFailureTable();
    await database().prepare("INSERT INTO drive_backup_failures (owner_id, account, patient_id, reason, failed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner_id, account, patient_id) DO UPDATE SET reason = excluded.reason, failed_at = excluded.failed_at")
      .bind(ownerId, account, patientId, reason.slice(0, 200), now()).run();
  } catch { /* el aviso nunca debe impedir el respaldo */ }
}
/** Varias fichas en una sola escritura (tope de 100 parámetros por consulta en D1). */
async function noteBackupFailures(ownerId: string, account: string, items: { patientId: number; message: string }[]) {
  try {
    await ensureFailureTable();
    for (let start = 0; start < items.length; start += 18) {
      const part = items.slice(start, start + 18), stamp = now();
      await database().prepare(`INSERT INTO drive_backup_failures (owner_id, account, patient_id, reason, failed_at) VALUES ${part.map(() => "(?, ?, ?, ?, ?)").join(", ")} ON CONFLICT(owner_id, account, patient_id) DO UPDATE SET reason = excluded.reason, failed_at = excluded.failed_at`)
        .bind(...part.flatMap(item => [ownerId, account, item.patientId, item.message.slice(0, 200), stamp])).run();
    }
  } catch { /* el aviso nunca debe impedir el respaldo */ }
}
async function clearBackupFailures(ownerId: string, account: string, patientIds: number[]) {
  if (!patientIds.length) return;
  try {
    await ensureFailureTable();
    // D1 admite hasta 100 parámetros por consulta.
    for (let start = 0; start < patientIds.length; start += 90) {
      const ids = patientIds.slice(start, start + 90);
      await database().prepare(`DELETE FROM drive_backup_failures WHERE owner_id = ? AND account = ? AND patient_id IN (${ids.map(() => "?").join(",")})`)
        .bind(ownerId, account, ...ids).run();
    }
  } catch { /* se limpia en la próxima revisión */ }
}
/** Para el aviso en pantalla: nombre y motivo de cada ficha sin respaldo al día (una vez por ficha). */
async function backupFailures(ownerId: string) {
  try {
    await ensureFailureTable();
    const { results } = await database().prepare(
      "SELECT f.patient_id AS patientId, p.name AS name, MAX(f.reason) AS reason FROM drive_backup_failures f JOIN patients p ON p.id = f.patient_id AND p.owner_id = f.owner_id WHERE f.owner_id = ? GROUP BY f.patient_id, p.name ORDER BY p.name"
    ).bind(ownerId).all<{ patientId: number; name: string; reason: string }>();
    return results;
  } catch { return []; }
}

/** Fila de aviso que no es de una ficha sino de la cuenta de Drive entera. */
const ACCOUNT_NOTE = 0;
async function accountProblems(ownerId: string, primaryEmail: string) {
  try {
    await ensureFailureTable();
    await ensureMirrorTables();
    const { results } = await database().prepare(
      "SELECT f.account AS account, m.google_email AS email FROM drive_backup_failures f LEFT JOIN google_drive_mirrors m ON m.owner_id = f.owner_id AND 'copia:' || m.google_sub = f.account WHERE f.owner_id = ? AND f.patient_id = 0"
    ).bind(ownerId).all<{ account: string; email: string | null }>();
    return results.map(row => ({ mirror: row.account !== "principal", email: row.account === "principal" ? primaryEmail : row.email || "cuenta adicional" }));
  } catch { return []; }
}

/** No se pudo entrar a la cuenta de Drive: se avisa una vez por la cuenta, no ficha por ficha. */
class DriveAccountError extends Error {}
async function accountToken(user: ChatGPTUser, connection: DriveConnection, clientSecret: string, account: string) {
  try {
    const token = await getAccessToken(user, connection, clientSecret);
    await clearBackupFailures(user.userId, account, [ACCOUNT_NOTE]);
    return token;
  } catch (error) {
    await noteBackupFailure(user.userId, account, ACCOUNT_NOTE, "No se pudo entrar a la cuenta de Drive.");
    throw new DriveAccountError(error instanceof Error ? error.message : "No se pudo entrar a la cuenta de Drive.");
  }
}

// Carpeta y documento creados para una copia que aún no termina: se reutilizan, para que cada intento avance.
async function ensureDraftTable() {
  await database().prepare("CREATE TABLE IF NOT EXISTS drive_backup_drafts (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, folder_id TEXT NOT NULL, document_id TEXT, PRIMARY KEY (owner_id, account, patient_id))").run();
}
async function readDraft(ownerId: string, account: string, patientId: number) {
  await ensureDraftTable();
  return database().prepare("SELECT folder_id, document_id FROM drive_backup_drafts WHERE owner_id = ? AND account = ? AND patient_id = ?")
    .bind(ownerId, account, patientId).first<{ folder_id: string; document_id: string | null }>();
}
async function saveDraft(ownerId: string, account: string, patientId: number, folderId: string, documentId: string | null) {
  await database().prepare("INSERT INTO drive_backup_drafts (owner_id, account, patient_id, folder_id, document_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner_id, account, patient_id) DO UPDATE SET folder_id = excluded.folder_id, document_id = excluded.document_id")
    .bind(ownerId, account, patientId, folderId, documentId).run();
}
async function clearDraft(ownerId: string, account: string, patientId: number) {
  await database().prepare("DELETE FROM drive_backup_drafts WHERE owner_id = ? AND account = ? AND patient_id = ?").bind(ownerId, account, patientId).run();
}
/** Antes de reescribir el documento, la copia anterior deja de darse por verificada (se confirma de nuevo al terminar). */
async function unverifyPrimary(ownerId: string, patientId: number) {
  await database().prepare("UPDATE drive_backups SET snapshot_digest = '' WHERE owner_id = ? AND patient_id = ?").bind(ownerId, patientId).run();
}
async function unverifyMirror(ownerId: string, googleSub: string, patientId: number) {
  await database().prepare("UPDATE drive_mirror_backups SET snapshot_digest = '' WHERE owner_id = ? AND google_sub = ? AND patient_id = ?").bind(ownerId, googleSub, patientId).run();
}

/** Token de acceso reutilizado mientras vale (~1 h): antes se pedía uno nuevo a Google en cada consulta de agenda. */
function getAccessToken(user: ChatGPTUser, connection: DriveConnection, clientSecret: string) {
  return cachedAccessToken(user.userId + "\u0000" + connection.refresh_token_ciphertext, () => refreshAccessToken(user, connection, clientSecret));
}

async function refreshAccessToken(user: ChatGPTUser, connection: DriveConnection, clientSecret: string) {
  const refreshToken = await decryptRefreshToken(user.userId, connection.refresh_token_ciphertext, clientSecret);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: configuration().clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) {
    const reason = await googleErrorReason(response);
    throw new Error("La autorización de Google Drive venció o fue rechazada (" + reason + "). Vuelve a conectarla.");
  }
  const tokens = await response.json() as GoogleTokens;
  if (!tokens.access_token) throw new Error("Google no entregó un token de acceso.");
  return { token: tokens.access_token, expiresInSec: tokens.expires_in };
}

async function googleApi<T>(accessToken: string, url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Authorization", "Bearer " + accessToken);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...init, headers });
  // Una escritura en Google Calendar deja vieja la lectura en vivo que Niza guardó unos segundos.
  if (init?.method && init.method !== "GET" && url.includes("/calendar/v3/")) forgetLiveEvents();
  if (!response.ok) {
    const reason = await googleErrorReason(response);
    const service = new URL(url).hostname.startsWith("docs") ? "Docs" : "Drive";
    throw new Error("Google " + service + " rechazó una operación de respaldo (" + reason + ")." + (reason.includes("insufficientPermissions") ? " Falta el permiso de Drive: vuelve a conectar Google Drive y deja marcada la casilla de Drive." : ""));
  }
  if (response.status === 204) return {} as T;
  return response.json() as Promise<T>;
}

async function getGoogleFile(accessToken: string, fileId: string) {
  const query = new URLSearchParams({ fields: "id,name,mimeType,parents" });
  return googleApi<GoogleFile>(
    accessToken,
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?" + query.toString(),
  );
}

async function createGoogleFolder(accessToken: string, name: string, parentId?: string | null) {
  const body: { name: string; mimeType: string; parents?: string[] } = { name, mimeType: GOOGLE_FOLDER };
  if (parentId) body.parents = [parentId];
  return googleApi<GoogleFile>(
    accessToken,
    "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType",
    { method: "POST", body: JSON.stringify(body) },
  );
}

async function ensureRootFolder(connection: DriveConnection, accessToken: string, ownerId: string) {
  if (connection.root_folder_id) {
    try {
      const existing = await getGoogleFile(accessToken, connection.root_folder_id);
      if (existing.mimeType === GOOGLE_FOLDER) return existing.id;
    } catch {
      // Si se revocó la carpeta antigua, se crea una nueva dentro del Drive autorizado.
    }
  }
  const created = await createGoogleFolder(accessToken, "Pacientes");
  if (!created.id) throw new Error("No se pudo crear la carpeta de respaldos.");
  await database().prepare(
    "UPDATE google_drive_connections SET root_folder_id = ?, updated_at = ? WHERE owner_id = ?"
  ).bind(created.id, now(), ownerId).run();
  return created.id;
}

async function ensurePatientFolder(
  accessToken: string,
  rootFolderId: string,
  patientId: number,
  patientName: string,
  existingFolderId: string | null,
) {
  if (existingFolderId) {
    try {
      const existing = await getGoogleFile(accessToken, existingFolderId);
      if (existing.mimeType === GOOGLE_FOLDER) return { id: existing.id, replaced: false };
    } catch {
      // El ID antiguo puede pertenecer a otra cuenta de Google; se crea una carpeta en la cuenta actual.
    }
  }
  const created = await createGoogleFolder(
    accessToken,
    patientName + " - ficha " + patientId,
    rootFolderId,
  );
  if (!created.id) throw new Error("No se pudo crear la carpeta del paciente.");
  return { id: created.id, replaced: Boolean(existingFolderId) };
}

function textInDocument(document: GoogleDocument): string {
  const output: string[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const record = value as Record<string, unknown>;
    const textRun = record.textRun;
    if (textRun && typeof textRun === "object") {
      const content = (textRun as { content?: unknown }).content;
      if (typeof content === "string") output.push(content);
    }
    for (const [key, child] of Object.entries(record)) {
      if (key !== "textRun") visit(child);
    }
  };
  visit(document.body?.content || []);
  return output.join("");
}

async function createGoogleDocument(accessToken: string, title: string, folderId: string) {
  return googleApi<GoogleFile>(
    accessToken,
    "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType",
    { method: "POST", body: JSON.stringify({ name: title, mimeType: GOOGLE_DOC, parents: [folderId] }) },
  );
}

/** Se pide solo lo necesario (una ficha grande ocupa mucha memoria completa); si no sirve, se pide el documento entero. */
async function readDocument(accessToken: string, documentUrl: string, fields: string, useful: (document: GoogleDocument) => boolean) {
  try {
    const partial = await googleApi<GoogleDocument>(accessToken, documentUrl + "?fields=" + encodeURIComponent(fields));
    if (useful(partial)) return partial;
  } catch { /* se intenta sin filtro */ }
  return googleApi<GoogleDocument>(accessToken, documentUrl);
}

async function replaceDocumentText(accessToken: string, documentId: string, original: string) {
  // Google Docs quita estos caracteres al insertar (p. ej. viñetas pegadas desde Word): se quitan antes, o nunca verificaría.
  const text = original.replace(/[\u0000-\u0008\u000C-\u001F\uE000-\uF8FF]/g, "");
  const documentUrl = "https://docs.googleapis.com/v1/documents/" + encodeURIComponent(documentId);
  const current = await readDocument(accessToken, documentUrl, "body(content(endIndex))", document => Boolean(document.body?.content?.some(item => item.endIndex)));
  const content = current.body?.content || [];
  const endIndex = content.reduce((maximum, item) => Math.max(maximum, item.endIndex || 0), 1);
  const requests: Array<Record<string, unknown>> = [];
  if (endIndex > 2) {
    requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: endIndex - 1 } } });
  }
  requests.push({ insertText: { location: { index: 1 }, text } });
  await googleApi(accessToken, documentUrl + ":batchUpdate", {
    method: "POST",
    body: JSON.stringify({ requests }),
  });
  const verified = await readDocument(accessToken, documentUrl, "body(content(paragraph(elements(textRun(content)))))", document => textInDocument(document).includes(text));
  if (!textInDocument(verified).includes(text)) throw new Error("No se pudo verificar el contenido guardado en Drive.");
}


// ---------------------------------------------------------------------------
// Copia en Markdown (.md) de cada ficha, junto al documento de Google Docs.
async function ensureMarkdownTable() {
  await database().prepare("CREATE TABLE IF NOT EXISTS drive_md_files (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, file_id TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, patient_id))").run();
}

/** Crea o actualiza `ficha.md` en la carpeta del paciente. `account` = "principal" o la cuenta adicional. Una sola llamada a Google por ficha. */
async function writeMarkdownFile(accessToken: string, ownerId: string, account: string, patientId: number, folderId: string, fileName: string, markdown: string) {
  await ensureMarkdownTable();
  const row = await database().prepare("SELECT file_id FROM drive_md_files WHERE owner_id = ? AND account = ? AND patient_id = ?").bind(ownerId, account, patientId).first<{ file_id: string }>();
  let fileId = row?.file_id ?? null;
  if (fileId) {
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(fileId) + "?uploadType=media&fields=id", {
      method: "PATCH", headers: { Authorization: "Bearer " + accessToken, "Content-Type": "text/markdown; charset=UTF-8" }, body: markdown,
    });
    if (response.status === 404) fileId = null; // borrado en Drive: se vuelve a crear
    else if (!response.ok) throw new Error("Google Drive rechazó la copia .md (" + await googleErrorReason(response) + ").");
  }
  if (!fileId) {
    const boundary = "gd" + randomToken(12);
    const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify({ name: fileName, mimeType: "text/markdown", parents: [folderId] }) +
      "\r\n--" + boundary + "\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n" + markdown + "\r\n--" + boundary + "--";
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST", headers: { Authorization: "Bearer " + accessToken, "Content-Type": "multipart/related; boundary=" + boundary }, body,
    });
    if (!response.ok) throw new Error("Google Drive rechazó la copia .md (" + await googleErrorReason(response) + ").");
    fileId = (await response.json() as { id?: string }).id ?? null;
    if (!fileId) throw new Error("Google Drive no devolvió la copia .md.");
  }
  await database().prepare("INSERT INTO drive_md_files (owner_id, account, patient_id, file_id, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner_id, account, patient_id) DO UPDATE SET file_id = excluded.file_id, updated_at = excluded.updated_at")
    .bind(ownerId, account, patientId, fileId, now()).run();
  return fileId;
}

// ---------------------------------------------------------------------------
// Archivos adjuntos (radiografías, fotos, PDF): se copian desde R2 a la carpeta del paciente.
async function ensureAttachmentTable() {
  await database().prepare("CREATE TABLE IF NOT EXISTS drive_attachment_files (owner_id TEXT NOT NULL, account TEXT NOT NULL, image_id INTEGER NOT NULL, file_id TEXT NOT NULL, size INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, image_id))").run();
}

/** Sube el binario a Drive (subida reanudable) y devuelve su id. */
async function uploadAttachment(accessToken: string, folderId: string, fileName: string, contentType: string, bytes: ArrayBuffer) {
  const start = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": contentType, "X-Upload-Content-Length": String(bytes.byteLength) },
    body: JSON.stringify({ name: fileName, parents: [folderId] }),
  });
  const location = start.headers.get("Location");
  if (!start.ok || !location) throw new Error("Google Drive rechazó un adjunto (" + await googleErrorReason(start) + ").");
  let response = await fetch(location, { method: "PUT", headers: { "Content-Type": contentType }, body: bytes });
  if (response.status >= 500 || response.status === 429) response = await fetch(location, { method: "PUT", headers: { "Content-Type": contentType }, body: bytes });
  if (!response.ok) throw new Error("Google Drive rechazó un adjunto (" + await googleErrorReason(response) + ").");
  const id = (await response.json() as { id?: string }).id;
  if (!id) throw new Error("Google Drive no devolvió el adjunto.");
  return id;
}

/** Comprueba en Drive que el archivo existe, está en la carpeta, no está en la papelera y pesa lo mismo. */
async function attachmentIsInDrive(accessToken: string, fileId: string, folderId: string, size: number) {
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,size,parents,trashed", { headers: { Authorization: "Bearer " + accessToken } });
  if (response.status === 404 || response.status === 403) return false; // borrado o de otro Drive: se vuelve a subir
  if (!response.ok) throw new Error("No pude verificar un adjunto en Drive (" + await googleErrorReason(response) + ").");
  const file = await response.json() as { size?: string; parents?: string[]; trashed?: boolean };
  return !file.trashed && Number(file.size) === size && Boolean(file.parents?.includes(folderId));
}

/** Un archivo de la ficha que debe quedar en la carpeta del paciente. `id` distingue su registro: las firmas usan negativos. */
type PatientFile = { id: number; label: string; name: string; contentType: string; size: number; load: () => Promise<ArrayBuffer> };

/** Radiografías, fotos y PDF (desde R2) y las imágenes de las firmas de consentimientos (desde la base). */
async function patientFiles(ownerId: string, patientId: number): Promise<PatientFile[]> {
  const { results: images } = await database().prepare("SELECT id, object_key, name, content_type, size FROM clinical_images WHERE owner_id = ? AND patient_id = ? AND kind NOT LIKE 'Comprobante de pago %' ORDER BY id").bind(ownerId, patientId)
    .all<{ id: number; object_key: string; name: string; content_type: string; size: number }>();
  const signatures = await database().prepare("SELECT id, document_id, image FROM consent_signatures WHERE owner_id = ? AND patient_id = ? AND status = 'firmado' AND image != '' ORDER BY id").bind(ownerId, patientId)
    .all<{ id: number; document_id: number; image: string }>()
    .catch((error: unknown) => { if (/no such table/i.test(String(error))) return { results: [] }; throw error; });
  return [
    ...images.map(image => ({
      id: image.id, label: "El adjunto " + image.id, name: attachmentFileName(image.id, image.name, image.content_type), contentType: image.content_type, size: image.size,
      load: async () => {
        const bucket = getEnvironment().BUCKET;
        if (!bucket) throw new Error("No puedo leer los adjuntos para respaldarlos (almacenamiento no disponible).");
        const object = await bucket.get(image.object_key);
        if (!object) throw new BackupReason("El adjunto " + image.id + " no está en el almacenamiento; no se puede respaldar.");
        return object.arrayBuffer();
      },
    })),
    ...signatures.results.map(signature => {
      const bytes = signatureImageBytes(signature.image);
      if (!bytes) throw new BackupReason("La imagen de una firma está dañada; requiere revisión.");
      return { id: -signature.id, label: "La firma " + signature.id, name: signatureFileName(signature.id, signature.document_id), contentType: "image/png", size: bytes.byteLength, load: async () => bytes.buffer as ArrayBuffer };
    }),
  ];
}

/**
 * Copia a Drive todos los archivos de la ficha. Lanza error si alguno no queda verificado,
 * de modo que la ficha no se declara respaldada con archivos faltantes.
 */
async function backupAttachments(accessToken: string, ownerId: string, account: string, patientId: number, folderId: string) {
  const files = await patientFiles(ownerId, patientId);
  if (!files.length) return 0;
  await ensureAttachmentTable();
  const { results: known } = await database().prepare("SELECT image_id, file_id, size FROM drive_attachment_files WHERE owner_id = ? AND account = ?").bind(ownerId, account)
    .all<{ image_id: number; file_id: string; size: number }>();
  const byImage = new Map(known.map(row => [row.image_id, row]));
  let uploaded = 0;
  for (const file of files) {
    const row = byImage.get(file.id);
    if (row && row.size === file.size && await attachmentIsInDrive(accessToken, row.file_id, folderId, file.size)) continue;
    // Tope por corrida para no pasar el límite de llamadas del Worker; lo que falte sigue en la próxima.
    if (uploaded >= MAX_ATTACHMENT_UPLOADS_PER_RUN) throw new BackupInProgress("Faltan archivos adjuntos por copiar; continúa en las próximas revisiones.");
    const bytes = await file.load();
    if (bytes.byteLength !== file.size) throw new BackupReason(file.label + " no coincide con su tamaño registrado.");
    const fileId = await uploadAttachment(accessToken, folderId, file.name, file.contentType, bytes);
    if (!await attachmentIsInDrive(accessToken, fileId, folderId, file.size)) {
      throw new Error(file.id < 0 ? "No se pudo verificar la imagen de una firma en Drive." : "No se pudo verificar el adjunto " + file.id + " en Drive.");
    }
    uploaded++;
    await database().prepare("INSERT INTO drive_attachment_files (owner_id, account, image_id, file_id, size, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, account, image_id) DO UPDATE SET file_id = excluded.file_id, size = excluded.size, updated_at = excluded.updated_at")
      .bind(ownerId, account, file.id, fileId, file.size, now()).run();
  }
  return files.length;
}

const MAX_ATTACHMENT_UPLOADS_PER_RUN = 3;
/** Ficha con muchos adjuntos: avanza de a pocos, y mientras tanto se avisa que aún no está completa. */
class BackupInProgress extends BackupReason {}
/** La ficha se editó mientras se copiaba: la siguiente copia lo resuelve, no es una falla que avisar. */
class BackupChanged extends Error {}

const markdownName = (patientId: number, name: string) => `Ficha ${patientId} - ${name.replace(/[\\/:*?"<>|]/g, " ").trim()}.md`;

async function backupPatient(user: ChatGPTUser, patientId: number, tokenCache?: Map<string, string>, cost?: QueryCost) {
  try {
    const result = await copyPatient(user, patientId, tokenCache, cost);
    if (result.saved) await clearBackupFailures(user.userId, "principal", [patientId]);
    return result;
  } catch (error) {
    if (!(error instanceof DriveAccountError || error instanceof BackupChanged)) await noteBackupFailure(user.userId, "principal", patientId, backupReason(error));
    throw error;
  }
}

async function copyPatient(user: ChatGPTUser, patientId: number, tokenCache?: Map<string, string>, cost?: QueryCost) {
  const config = configuration();
  if (!config.configured) return { saved: false, configured: false, connected: false, message: "Google Drive requiere configuración." };
  const connection = await connectionFor(user.userId);
  if (!connection) return { saved: false, configured: true, connected: false, message: "Conecta un Google Drive para activar el respaldo." };

  let snapshot: Awaited<ReturnType<typeof getDriveSnapshot>>;
  try {
    snapshot = await getDriveSnapshot(user.userId, patientId, connection.connected_at, cost);
  } catch (error) {
    // La ficha no se pudo armar: no es un problema de la cuenta de Drive, así que se avisa y se sigue con las demás.
    await noteBackupFailure(user.userId, "principal", patientId, backupReason(error));
    return { saved: false, configured: true, connected: true, patientId, message: backupReason(error) };
  }
  if (!snapshot) return { saved: false, configured: true, connected: true, message: "No se encontró la ficha de este usuario." };
  if (!snapshot.pending) return { saved: true, skipped: true, patientId };

  const accessToken = tokenCache?.get(user.userId) || await accountToken(user, connection, config.clientSecret, "principal");
  tokenCache?.set(user.userId, accessToken);
  if (snapshot.documentText.length > LARGE_BACKUP_CHARS) await noteBackupFailure(user.userId, "principal", patientId, "Ficha grande: la copia aún no termina; se reintentará.");
  const rootFolderId = await ensureRootFolder(connection, accessToken, user.userId);
  const draft = await readDraft(user.userId, "principal", patientId);
  const patientFolder = await ensurePatientFolder(
    accessToken, rootFolderId, patientId, snapshot.name, draft?.folder_id ?? snapshot.driveFolderId,
  );

  let documentId: string | null = draft?.document_id ?? snapshot.previousDocumentId;
  let replacedDocument = false;
  if (documentId) {
    try {
      const existing = await getGoogleFile(accessToken, documentId);
      if (existing.mimeType !== GOOGLE_DOC) throw new Error("El respaldo anterior ya no está disponible.");
    } catch {
      documentId = null;
      replacedDocument = true;
    }
  }
  const newDocument = !documentId;
  if (patientFolder.id !== (draft?.folder_id ?? snapshot.driveFolderId)) await saveDraft(user.userId, "principal", patientId, patientFolder.id, documentId);
  if (!documentId) {
    const created = await createGoogleDocument(accessToken, snapshot.documentTitle, patientFolder.id);
    if (!created.id) throw new Error("No se pudo crear el documento de respaldo.");
    documentId = created.id;
  }
  if (newDocument) await saveDraft(user.userId, "principal", patientId, patientFolder.id, documentId);

  await unverifyPrimary(user.userId, patientId);
  await replaceDocumentText(accessToken, documentId, snapshot.documentText);
  await writeMarkdownFile(accessToken, user.userId, "principal", patientId, patientFolder.id, markdownName(patientId, snapshot.name), snapshot.markdown);
  await backupAttachments(accessToken, user.userId, "principal", patientId, patientFolder.id);
  const confirmed = await confirmDriveSnapshot(
    user.userId,
    patientId,
    documentId,
    snapshot.digest,
    patientFolder.id,
    Boolean(draft) || replacedDocument || patientFolder.replaced || Boolean(snapshot.verifiedAt && snapshot.verifiedAt < connection.connected_at),
    connection.connected_at,
    cost,
  );
  if (!confirmed.saved) {
    if (confirmed.stale) await unverifyPrimary(user.userId, patientId);
    if (confirmed.stale || !confirmed.error) throw new BackupChanged("La ficha cambió durante el respaldo; se copiará en el próximo intento.");
    throw new Error(confirmed.error);
  }
  await clearDraft(user.userId, "principal", patientId);
  return {
    saved: true,
    patientId,
    documentId,
    folderId: patientFolder.id,
    verifiedAt: confirmed.verifiedAt,
    attachmentCount: confirmed.attachmentCount,
  };
}

export async function syncGoogleDrive(user: ChatGPTUser, body: unknown) {
  const config = configuration();
  if (!config.configured) return { configured: false, connected: false, results: [] as Array<Record<string, unknown>> };
  const connection = await connectionFor(user.userId);
  if (!connection) return { configured: true, connected: false, results: [] as Array<Record<string, unknown>> };

  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const patientId = Number(input.patientId);
  if (Number.isSafeInteger(patientId) && patientId > 0) {
    try {
      const single = await backupPatient(user, patientId);
      await recordBackupRun(user.userId, "guardado", Boolean(single.saved), single.saved ? "ficha " + patientId + " respaldada" : String((single as { message?: string }).message || "no se respaldó"));
      const extra = await syncDriveMirrors(user, "guardado", 1, patientId).catch(() => ({ results: [] as Array<Record<string, unknown>> }));
      return { configured: true, connected: true, results: [single, ...extra.results], complete: true };
    } catch (error) {
      const message = technicalDetail(error);
      await recordBackupRun(user.userId, "guardado", false, "ficha " + patientId + ": " + message);
      return { configured: true, connected: true, results: [{ saved: false, patientId, message }], complete: true };
    }
  }

  const afterPatientId = Number.isSafeInteger(Number(input.afterPatientId)) && Number(input.afterPatientId) >= 0
    ? Number(input.afterPatientId)
    : 0;
  const queue = await listDriveBackupQueue(user.userId, afterPatientId, 3, connection.connected_at);
  const results: Array<Record<string, unknown>> = [];
  await clearBackupFailures(user.userId, "principal", queue.upToDate);
  await noteBackupFailures(user.userId, "principal", queue.failed);
  for (const item of queue.failed) {
    results.push({ saved: false, patientId: item.patientId, message: item.message });
    await recordBackupRun(user.userId, "manual", false, "ficha " + item.patientId + ": " + item.detail);
  }
  for (const item of queue.pending) {
    try {
      results.push(await backupPatient(user, item.patientId));
    } catch (error) {
      const message = technicalDetail(error);
      results.push({ saved: false, patientId: item.patientId, message });
      await recordBackupRun(user.userId, "manual", false, "ficha " + item.patientId + ": " + message);
      if (error instanceof DriveAccountError) break; // las demás fichas fallarían igual
    }
  }
  if (results.length && results.every(item => item.saved)) await recordBackupRun(user.userId, "manual", true, results.length + " fichas respaldadas");
  // Cuando la cuenta principal terminó, se copian las cuentas adicionales de a 3 fichas por página.
  if (queue.nextAfterPatientId === null) {
    // Un fallo en una cuenta adicional (p. ej. autorización vencida) no debe tumbar el respaldo de la cuenta principal.
    const extra = await syncDriveMirrors(user, "manual", 3).catch((error: unknown) => ({
      results: [{ saved: false, message: "Cuenta adicional: " + (error instanceof Error ? error.message : "error") }] as Array<Record<string, unknown>>,
      budget: 0,
    }));
    results.push(...extra.results);
    if (extra.budget <= 0) return { configured: true, connected: true, results, nextAfterPatientId: 0, complete: false };
  }
  return {
    configured: true,
    connected: true,
    results,
    nextAfterPatientId: queue.nextAfterPatientId,
    complete: queue.nextAfterPatientId === null,
  };
}

/**
 * Respaldo automático (Cron) para cada cuenta que conectó Google Drive en la app.
 * Turno justo entre cuentas (ver lib/drive-backup-rotation.ts): el inicio rota en cada pasada,
 * primero una cuota pareja por cuenta y luego lo que sobre; tope de fichas y de tiempo por pasada.
 */
export async function runScheduledDriveBackup(maxPatients = DRIVE_BACKUP_MAX_PER_RUN, nowMs = Date.now()) {
  const config = configuration();
  if (!config.configured) return { configured: false, results: [] as Array<Record<string, unknown>> };
  // Tope de consultas a D1 de esta pasada (Cloudflare corta en 1.000 por invocación; ver lib/drive-backup-rotation.ts).
  const queries = queryBudget();
  await ensureConnectionTable();
  await ensureCursorTable();
  queries.spend(2);
  const { results: allConnections } = await database().prepare(
    "SELECT owner_id, google_email, connected_at FROM google_drive_connections ORDER BY owner_id"
  ).all<{ owner_id: string; google_email: string; connected_at: string }>();
  queries.spend(1);
  const connections = rotateOwners(allConnections, nowMs);
  const clock = runClock();
  const tokens = new Map<string, string>();
  const results: Array<Record<string, unknown>> = [];
  const failedOwners = new Set<string>();
  const attempted = new Set<string>();
  const scanned = new Map<string, number>();
  const passComplete = new Set<string>();
  const leftPending = new Set<string>();
  let principalCopies = 0;
  let budget = maxPatients;
  const share = fairShare(maxPatients, connections.length);
  // Con cuentas adicionales, la principal no gasta todo: antes las copias casi no avanzaban en cuentas con muchas fichas.
  await ensureMirrorTables();
  const hasMirrors = Boolean(await database().prepare("SELECT 1 AS found FROM google_drive_mirrors LIMIT 1").first());
  queries.charge(3);
  const reserve = hasMirrors ? MIRROR_RESERVE_QUERIES : 0;
  const outOfBudget = () => budget <= 0 || clock.expired() || affordablePage(queries, undefined, queries.left - reserve) < 1;
  // También las consultas se reparten: una cuenta grande y al día no se come la pasada revisando fichas sin cambios.
  const queryShare = fairQueryShare(queries.left, connections.length);
  // Vuelta 1: cuota pareja por cuenta. Vuelta 2: lo que sobre, en el mismo orden rotado.
  for (const quota of [share, Number.POSITIVE_INFINITY]) {
    const ownerQueries = quota === share ? queryShare : Number.POSITIVE_INFINITY;
    for (const connection of connections) {
      if (outOfBudget()) break;
      if (failedOwners.has(connection.owner_id) || passComplete.has(connection.owner_id)) continue;
      const user: ChatGPTUser = { userId: connection.owner_id, displayName: "", email: connection.google_email, fullName: null };
      let ownerQuota = quota;
      // Cada cuenta retoma donde quedó la pasada anterior (antes partía siempre de la ficha 1 y revisaba de nuevo lo ya copiado).
      let after = await readCursor(user.userId, "principal");
      queries.spend(1);
      const ownerStart = queries.used;
      while (ownerQuota > 0 && !failedOwners.has(user.userId) && !outOfBudget() && queries.used - ownerStart < ownerQueries) {
        const pageSize = affordablePage(queries, undefined, Math.min(ownerQueries - (queries.used - ownerStart), queries.left - reserve));
        if (pageSize < 1) break;
        let queue: Awaited<ReturnType<typeof listDriveBackupQueue>>;
        try {
          queue = await listDriveBackupQueue(user.userId, after, pageSize, connection.connected_at);
          // Se descuenta lo que de verdad se revisó (una cuenta con 1 ficha no consume una página entera).
          queries.spend(1 + queue.scanned * SNAPSHOT_QUERIES);
          queries.charge(queue.extraQueries);
        } catch (error) {
          queries.spend(1 + pageSize * SNAPSHOT_QUERIES);
          // Una cuenta con un problema no detiene a las demás ni la constancia de la pasada.
          const message = technicalDetail(error);
          results.push({ ownerId: user.userId, saved: false, error: message });
          await recordBackupRun(user.userId, "cron", false, "revisión de la cola: " + message);
          failedOwners.add(user.userId);
          break;
        }
        if (queue.upToDate.length) { queries.spend(2); await clearBackupFailures(user.userId, "principal", queue.upToDate); }
        // Las fichas que no se pudieron leer se anotan juntas, para no gastar consultas una por una.
        const unread = queue.failed.filter(item => !attempted.has(user.userId + ":" + item.patientId));
        if (unread.length) {
          for (const item of unread) {
            attempted.add(user.userId + ":" + item.patientId);
            results.push({ ownerId: user.userId, patientId: item.patientId, saved: false, error: item.detail });
          }
          queries.charge(6);
          await noteBackupFailures(user.userId, "principal", unread);
          await recordBackupRun(user.userId, "cron", false, unread.length + " sin leer; ficha " + unread[0].patientId + ": " + unread[0].detail);
        }
        let stoppedBefore: number | null = null;
        for (const item of queue.pending) {
          // La primera copia de la pasada no respeta la reserva: si revisar sale caro, la cuenta principal igual avanza.
          if (budget <= 0 || ownerQuota <= 0 || clock.expired() || !queries.canAfford(BACKUP_QUERIES + (principalCopies ? reserve : 0))) { stoppedBefore = item.patientId; break; }
          const key = user.userId + ":" + item.patientId;
          if (attempted.has(key)) continue; // una ficha que falló no se reintenta en la misma pasada
          attempted.add(key);
          budget--;
          ownerQuota--;
          principalCopies++;
          queries.spend(BACKUP_QUERIES);
          // Si una ficha grande corta la invocación, la próxima pasada sigue después de ella y no se traba.
          if (item.large) { queries.charge(1); await saveCursor(user.userId, "principal", item.patientId); }
          const cost: QueryCost = { extra: 0 };
          try {
            const result = await backupPatient(user, item.patientId, tokens, cost);
            results.push({ ownerId: user.userId, patientId: item.patientId, saved: Boolean(result.saved) });
            await recordBackupRun(user.userId, "cron", Boolean(result.saved), "ficha " + item.patientId + (result.saved ? " respaldada" : ": " + String((result as { message?: string }).message || "no se respaldó")));
          } catch (error) {
            const message = technicalDetail(error);
            results.push({ ownerId: user.userId, patientId: item.patientId, saved: false, error: message });
            await recordBackupRun(user.userId, "cron", false, "ficha " + item.patientId + ": " + message);
            if (!tokens.has(user.userId)) { failedOwners.add(user.userId); stoppedBefore = item.patientId; break; } // token refresh failed: skip owner
          } finally {
            queries.charge(cost.extra);
          }
        }
        scanned.set(user.userId, (scanned.get(user.userId) ?? 0) + queue.scanned);
        after = nextCursor(after, stoppedBefore, queue.nextAfterPatientId, stoppedBefore === null);
        queries.charge(1);
        await saveCursor(user.userId, "principal", after); // el avance queda guardado aunque la pasada se corte
        if (stoppedBefore === null && queue.nextAfterPatientId === null) { passComplete.add(user.userId); break; }
        if (stoppedBefore !== null) { leftPending.add(user.userId); break; }
        leftPending.delete(user.userId);
      }
      await saveCursor(user.userId, "principal", after);
      queries.spend(1);
    }
  }
  for (const connection of connections) {
    if (budget <= 0 || clock.expired() || !queries.canAfford(SNAPSHOT_QUERIES + 2)) break;
    const user: ChatGPTUser = { userId: connection.owner_id, displayName: "", email: connection.google_email, fullName: null };
    try {
      const extra = await syncDriveMirrors(user, "cron", budget, undefined, queries);
      results.push(...extra.results.map(item => ({ ownerId: connection.owner_id, ...item })));
      budget = extra.budget;
    } catch (error) {
      results.push({ ownerId: connection.owner_id, saved: false, error: error instanceof Error ? error.message : "error en copia adicional" });
    }
  }
  // Constancia de cada revisión automática, aunque no haya nada que copiar: así se ve que la tarea corre.
  const unfinished = budget <= 0 || clock.expired() || affordablePage(queries) < 1;
  for (const connection of connections) {
    const own = results.filter(item => item.ownerId === connection.owner_id);
    const saved = own.filter(item => item.saved).length, failed = own.length - saved;
    const more = !passComplete.has(connection.owner_id) && (unfinished || (scanned.get(connection.owner_id) ?? 0) > 0);
    await recordHeartbeat(connection.owner_id, own.length
      ? `${saved} copiada${saved === 1 ? "" : "s"}${failed ? `, ${failed} con error` : ""}${more ? ", continúa en la próxima revisión" : ""}`
      : more ? `${scanned.get(connection.owner_id) ?? 0} fichas revisadas${leftPending.has(connection.owner_id) ? ", quedan copias pendientes" : " al día"}, continúa en la próxima revisión` : "sin cambios pendientes");
  }
  return { configured: true, owners: connections.length, results, budgetLeft: budget, d1Queries: queries.used };
}

async function ensureCursorTable() {
  await database().prepare("CREATE TABLE IF NOT EXISTS drive_backup_cursor (owner_id TEXT NOT NULL, account TEXT NOT NULL, after_patient_id INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account))").run();
}
/** Última ficha revisada por el respaldo automático de esta cuenta (0 = desde el principio). */
async function readCursor(ownerId: string, account: string) {
  try {
    const row = await database().prepare("SELECT after_patient_id AS after FROM drive_backup_cursor WHERE owner_id = ? AND account = ?").bind(ownerId, account).first<{ after: number }>();
    return Number(row?.after) || 0;
  } catch { return 0; }
}
async function saveCursor(ownerId: string, account: string, after: number) {
  try {
    await database().prepare("INSERT INTO drive_backup_cursor (owner_id, account, after_patient_id, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, account) DO UPDATE SET after_patient_id = excluded.after_patient_id, updated_at = excluded.updated_at").bind(ownerId, account, after, now()).run();
  } catch { /* el cursor nunca impide el respaldo: en el peor caso se revisa de nuevo */ }
}

async function ensureHeartbeatTable() {
  await database().prepare("CREATE TABLE IF NOT EXISTS backup_heartbeat (owner_id TEXT PRIMARY KEY, ran_at TEXT NOT NULL, detail TEXT NOT NULL)").run();
}
async function recordHeartbeat(ownerId: string, detail: string) {
  try {
    await ensureHeartbeatTable();
    await database().prepare("INSERT INTO backup_heartbeat (owner_id, ran_at, detail) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET ran_at = excluded.ran_at, detail = excluded.detail").bind(ownerId, now(), detail.slice(0, 200)).run();
  } catch { /* la constancia nunca debe impedir el respaldo */ }
}
async function lastHeartbeat(ownerId: string) {
  try {
    await ensureHeartbeatTable();
    return await database().prepare("SELECT ran_at AS ranAt, detail FROM backup_heartbeat WHERE owner_id = ?").bind(ownerId).first<{ ranAt: string; detail: string }>();
  } catch { return null; }
}

// ---------------------------------------------------------------------------
// Copias adicionales: una o más cuentas de Google Drive que reciben la misma ficha.
// La cuenta principal no cambia; cada copia lleva su propia carpeta «Pacientes» y su propio control de versión.

type MirrorConnection = DriveConnection;
type MirrorBackup = { patient_id: number; document_id: string; folder_id: string | null; snapshot_digest: string; verified_at: string };

async function ensureMirrorTables() {
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS google_drive_mirrors (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, " +
    "refresh_token_ciphertext TEXT NOT NULL, root_folder_id TEXT, connected_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, google_sub))"
  ).run();
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS drive_mirror_backups (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, patient_id INTEGER NOT NULL, " +
    "document_id TEXT NOT NULL, folder_id TEXT, snapshot_digest TEXT NOT NULL, verified_at TEXT NOT NULL, PRIMARY KEY (owner_id, google_sub, patient_id))"
  ).run();
}

async function mirrorsFor(ownerId: string): Promise<MirrorConnection[]> {
  await ensureMirrorTables();
  const { results } = await database().prepare(
    "SELECT owner_id, google_sub, google_email, refresh_token_ciphertext, root_folder_id, connected_at, updated_at FROM google_drive_mirrors WHERE owner_id = ? ORDER BY connected_at"
  ).bind(ownerId).all<MirrorConnection>();
  return results;
}

async function mirrorStatus(ownerId: string) {
  try {
    const mirrors = await mirrorsFor(ownerId);
    const total = await database().prepare("SELECT COUNT(*) AS n FROM patients WHERE owner_id = ?").bind(ownerId).first<{ n: number }>();
    return await Promise.all(mirrors.map(async (mirror) => {
      const row = await database().prepare(
        "SELECT COUNT(*) AS n, MAX(verified_at) AS last FROM drive_mirror_backups WHERE owner_id = ? AND google_sub = ? AND snapshot_digest != ''"
      ).bind(ownerId, mirror.google_sub).first<{ n: number; last: string | null }>();
      return { email: mirror.google_email, backedUp: row?.n ?? 0, total: total?.n ?? 0, lastVerifiedAt: row?.last ?? null };
    }));
  } catch {
    return [];
  }
}

async function ensureMirrorRoot(mirror: MirrorConnection, accessToken: string) {
  if (mirror.root_folder_id) {
    try {
      const existing = await getGoogleFile(accessToken, mirror.root_folder_id);
      if (existing.mimeType === GOOGLE_FOLDER) return existing.id;
    } catch { /* carpeta revocada o borrada: se crea otra */ }
  }
  const created = await createGoogleFolder(accessToken, "Pacientes");
  if (!created.id) throw new Error("No se pudo crear la carpeta de respaldos en la cuenta adicional.");
  await database().prepare("UPDATE google_drive_mirrors SET root_folder_id = ?, updated_at = ? WHERE owner_id = ? AND google_sub = ?")
    .bind(created.id, now(), mirror.owner_id, mirror.google_sub).run();
  mirror.root_folder_id = created.id;
  return created.id;
}

async function mirrorBackupOf(mirror: MirrorConnection, patientId: number) {
  return database().prepare(
    "SELECT patient_id, document_id, folder_id, snapshot_digest, verified_at FROM drive_mirror_backups WHERE owner_id = ? AND google_sub = ? AND patient_id = ?"
  ).bind(mirror.owner_id, mirror.google_sub, patientId).first<MirrorBackup>();
}

/** Copia una ficha a una cuenta adicional. Relee el documento antes de darla por respaldada. */
async function backupPatientToMirror(user: ChatGPTUser, mirror: MirrorConnection, patientId: number, tokens: Map<string, string>, cost?: QueryCost, fromPage = false) {
  const config = configuration();
  let snapshot: Awaited<ReturnType<typeof getDriveSnapshot>>;
  try {
    // Un tropiezo pasajero de la base no debe dejar un aviso: se intenta una segunda vez (un dato dañado no se reintenta).
    snapshot = await getDriveSnapshot(user.userId, patientId, null, cost).catch((error: unknown) => {
      if (error instanceof BackupReason) throw error;
      if (cost) cost.extra += SNAPSHOT_QUERIES;
      return getDriveSnapshot(user.userId, patientId, null, cost);
    });
  } catch (error) {
    // La ficha no se pudo armar (no es un problema de la cuenta de Drive): se avisa y se sigue con la siguiente.
    await noteBackupFailure(user.userId, "copia:" + mirror.google_sub, patientId, backupReason(error));
    return { saved: false, patientId, message: backupReason(error), detail: technicalDetail(error) };
  }
  if (!snapshot) return { saved: false, patientId, message: "Ficha no encontrada." };
  const previous = await mirrorBackupOf(mirror, patientId);
  if (previous && previous.snapshot_digest === snapshot.digest) return { saved: true, skipped: true, patientId };

  const key = "mirror:" + mirror.google_sub;
  const account = "copia:" + mirror.google_sub;
  const accessToken = tokens.get(key) || await accountToken(user, mirror, config.clientSecret, account);
  tokens.set(key, accessToken);
  if (snapshot.documentText.length > LARGE_BACKUP_CHARS) {
    await noteBackupFailure(user.userId, account, patientId, "Ficha grande: la copia aún no termina; se reintentará.");
    if (fromPage) await saveCursor(user.userId, account, patientId); // si corta la invocación, no se traba en ella
  }
  const root = await ensureMirrorRoot(mirror, accessToken);
  const draft = await readDraft(user.userId, account, patientId);
  const folder = await ensurePatientFolder(accessToken, root, patientId, snapshot.name, draft?.folder_id ?? previous?.folder_id ?? null);
  let documentId = draft?.document_id ?? previous?.document_id ?? null;
  if (documentId) {
    try {
      const existing = await getGoogleFile(accessToken, documentId);
      if (existing.mimeType !== GOOGLE_DOC) documentId = null;
    } catch { documentId = null; }
  }
  const newDocument = !documentId;
  if (folder.id !== (draft?.folder_id ?? previous?.folder_id)) await saveDraft(user.userId, account, patientId, folder.id, documentId);
  if (!documentId) {
    const created = await createGoogleDocument(accessToken, snapshot.documentTitle, folder.id);
    if (!created.id) throw new Error("No se pudo crear el documento de respaldo en la cuenta adicional.");
    documentId = created.id;
  }
  if (newDocument) await saveDraft(user.userId, account, patientId, folder.id, documentId);
  await unverifyMirror(user.userId, mirror.google_sub, patientId);
  await replaceDocumentText(accessToken, documentId, snapshot.documentText);
  await writeMarkdownFile(accessToken, user.userId, "copia:" + mirror.google_sub, patientId, folder.id, markdownName(patientId, snapshot.name), snapshot.markdown);
  await backupAttachments(accessToken, user.userId, "copia:" + mirror.google_sub, patientId, folder.id);
  const current = await getDriveSnapshot(user.userId, patientId, null, cost);
  if (!current || current.digest !== snapshot.digest) {
    await unverifyMirror(user.userId, mirror.google_sub, patientId);
    return { saved: false, patientId, message: "La ficha cambió durante el respaldo; se copiará en el próximo intento." };
  }
  await database().prepare(
    "INSERT INTO drive_mirror_backups (owner_id, google_sub, patient_id, document_id, folder_id, snapshot_digest, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(owner_id, google_sub, patient_id) DO UPDATE SET document_id = excluded.document_id, folder_id = excluded.folder_id, snapshot_digest = excluded.snapshot_digest, verified_at = excluded.verified_at"
  ).bind(user.userId, mirror.google_sub, patientId, documentId, folder.id, snapshot.digest, now()).run();
  await clearDraft(user.userId, account, patientId);
  return { saved: true, patientId };
}

/**
 * Copia a todas las cuentas adicionales las fichas que cambiaron. `budget` limita cuántas fichas se escriben
 * (cada ficha usa ~6 llamadas a Google). Devuelve resultados y el presupuesto restante.
 */
export async function syncDriveMirrors(user: ChatGPTUser, source: "manual" | "cron" | "guardado", budget = 6, onlyPatientId?: number, queries: QueryBudget = queryBudget()) {
  const config = configuration();
  if (!config.configured) return { results: [] as Array<Record<string, unknown>>, budget };
  const mirrors = await mirrorsFor(user.userId);
  queries.charge(3);
  const results: Array<Record<string, unknown>> = [];
  const tokens = new Map<string, string>();
  if (!onlyPatientId && mirrors.length) { await ensureCursorTable(); queries.spend(1); }
  for (const mirror of mirrors) {
    const account = "copia:" + mirror.google_sub;
    // Antes se revisaban TODAS las fichas en cada pasada (~16 consultas por ficha): con cientos de fichas se pasaba
    // el tope de 1.000 consultas por invocación. Ahora se revisa una página desde donde quedó la pasada anterior.
    let after = onlyPatientId ? 0 : await readCursor(user.userId, account);
    let ids: { id: number }[];
    let reachedEnd = true;
    if (onlyPatientId) ids = [{ id: onlyPatientId }];
    else {
      const pageSize = affordablePage(queries, 200);
      if (pageSize < 1) break;
      ({ results: ids } = await database().prepare("SELECT id FROM patients WHERE owner_id = ? AND id > ? ORDER BY id LIMIT ?").bind(user.userId, after, pageSize + 1).all<{ id: number }>());
      queries.spend(2);
      reachedEnd = ids.length <= pageSize;
      ids = ids.slice(0, pageSize);
    }
    let stoppedBefore: number | null = null;
    const upToDate: number[] = []; // se limpian sus avisos de una sola vez, al terminar la página
    for (const { id } of ids) {
      // Se exige espacio para revisar y copiar: si no alcanza, la ficha queda para la próxima pasada.
      if (budget <= 0 || !queries.canAfford(SNAPSHOT_QUERIES + 1 + MIRROR_COPY_QUERIES)) { stoppedBefore = id; break; }
      queries.spend(SNAPSHOT_QUERIES + 1);
      const cost: QueryCost = { extra: 0 };
      try {
        const result = await backupPatientToMirror(user, mirror, id, tokens, cost, !onlyPatientId);
        if ((result as { skipped?: boolean }).skipped) { after = id; upToDate.push(id); continue; }
        queries.charge(MIRROR_COPY_QUERIES);
        budget--;
        after = id;
        results.push({ mirror: mirror.google_email, ...result });
        if (result.saved) upToDate.push(id);
        await recordBackupRun(user.userId, source, Boolean(result.saved), "copia en " + mirror.google_email + ": ficha " + id + (result.saved ? " respaldada" : " " + String((result as { message?: string }).message || "") + ("detail" in result ? " Causa: " + String(result.detail) : "")));
      } catch (error) {
        budget--;
        after = id;
        queries.charge(MIRROR_COPY_QUERIES);
        const message = technicalDetail(error);
        results.push({ mirror: mirror.google_email, saved: false, patientId: id, message });
        if (!(error instanceof DriveAccountError)) await noteBackupFailure(user.userId, account, id, backupReason(error));
        await recordBackupRun(user.userId, source, false, "copia en " + mirror.google_email + ": ficha " + id + ": " + message);
        if (!tokens.has("mirror:" + mirror.google_sub)) { stoppedBefore = id; break; } // token inválido: no insistir con esta cuenta
      } finally {
        queries.charge(cost.extra);
      }
    }
    if (upToDate.length) { queries.spend(1 + Math.ceil(upToDate.length / 90)); await clearBackupFailures(user.userId, account, upToDate); }
    if (!onlyPatientId) {
      await saveCursor(user.userId, account, stoppedBefore === null && reachedEnd ? 0 : stoppedBefore !== null ? Math.max(0, stoppedBefore - 1) : after);
      queries.spend(1);
    }
  }
  return { results, budget };
}


// ---------------------------------------------------------------------------
// Google Calendar de cualquier cuenta (solo lectura). Se conecta con «Conectar con Google», como Drive.
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Crear y modificar citas en el calendario (sin acceso a borrar calendarios ni a ajustes). */
const CALENDAR_WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist";
const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
type CalendarConnection = { owner_id: string; google_sub: string; google_email: string; refresh_token_ciphertext: string; connected_at: string; last_sync_at: string | null; last_result: string | null; ok: number; can_write?: number };

async function ensureCalendarTable() {
  await database().prepare(
    "CREATE TABLE IF NOT EXISTS google_calendar_connections (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, " +
    "connected_at TEXT NOT NULL, last_sync_at TEXT, last_result TEXT, ok INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, google_sub))"
  ).run();
  try { await database().prepare("ALTER TABLE google_calendar_connections ADD COLUMN can_write INTEGER NOT NULL DEFAULT 0").run(); } catch { /* la columna ya existe */ }
  await database().prepare("CREATE TABLE IF NOT EXISTS calendar_choices (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, calendar_id TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', is_primary INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, google_sub, calendar_id))").run();
  await database().prepare("CREATE TABLE IF NOT EXISTS appointment_google_events (owner_id TEXT NOT NULL, appointment_id INTEGER NOT NULL, google_sub TEXT NOT NULL, calendar_id TEXT NOT NULL, event_id TEXT NOT NULL, PRIMARY KEY (owner_id, appointment_id))").run();
}

async function notificationCalendarAccount(ownerId: string, id: string): Promise<{ id: string; email: string } | null> {
  if (!/^[A-Za-z0-9_-]{1,255}$/.test(id)) return null;
  await ensureCalendarTable();
  const row = await database().prepare("SELECT google_sub, google_email FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, id).first<{ google_sub: string; google_email: string }>();
  return row ? { id: row.google_sub, email: row.google_email } : null;
}

/** Solo autoriza el cambio de avisos de una cuenta ya vinculada a este espacio. */
export async function beginCalendarNotificationsConnect(request: Request, user: ChatGPTUser, accountId: string) {
  const account = await notificationCalendarAccount(user.userId, accountId);
  if (!account) return new Response("Cuenta de calendario no vinculada.", { status: 404 });
  return beginGoogleDriveConnect(request, user, account);
}

async function saveCalendarConnection(ownerId: string, googleSub: string, email: string, refreshToken: string, clientSecret: string, canWrite = false) {
  await ensureCalendarTable();
  const stamp = now();
  await database().prepare(
    "INSERT INTO google_calendar_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, connected_at, last_sync_at, last_result, ok, can_write) VALUES (?, ?, ?, ?, ?, NULL, NULL, 0, ?) " +
    "ON CONFLICT(owner_id, google_sub) DO UPDATE SET google_email = excluded.google_email, refresh_token_ciphertext = excluded.refresh_token_ciphertext, can_write = excluded.can_write"
  ).bind(ownerId, googleSub, email, await encryptRefreshToken(ownerId, refreshToken, clientSecret), stamp, canWrite ? 1 : 0).run();
  await syncGoogleCalendars(ownerId).catch(() => undefined);
  const { retryAgendaBlockGoogleSync } = await import("@/app/agenda-block-google");
  await retryAgendaBlockGoogleSync(ownerId).catch(() => undefined);
}

/**
 * Una conexión puede figurar «solo lectura» aunque Google sí haya dado el permiso de editar
 * (p. ej. la conectada al registrarse, o un permiso aceptado después). Antes de decir «solo lectura»
 * se le pregunta a Google qué permisos tiene de verdad y, si puede editar, se corrige la marca.
 */
async function confirmCalendarWrite(row: CalendarConnection | null | undefined): Promise<boolean> {
  if (!row) return false;
  if (row.can_write) return true;
  const config = configuration();
  if (!config.configured) return false;
  try {
    const refreshToken = await decryptRefreshToken(row.owner_id, row.refresh_token_ciphertext, config.clientSecret);
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    if (!response.ok) return false;
    const tokens = await response.json() as GoogleTokens;
    if (!(tokens.scope || "").split(/\s+/).includes(CALENDAR_WRITE_SCOPE)) return false;
    await database().prepare("UPDATE google_calendar_connections SET can_write = 1 WHERE owner_id = ? AND google_sub = ?").bind(row.owner_id, row.google_sub).run();
    row.can_write = 1;
    return true;
  } catch { return false; }
}

/** Primera cuenta conectada que puede escribir en Google Calendar (comprobando con Google las que figuran solo lectura). */
async function firstWritableCalendar(rows: CalendarConnection[]): Promise<CalendarConnection | undefined> {
  const marked = rows.find(r => r.can_write);
  if (marked) return marked;
  for (const r of rows) if (await confirmCalendarWrite(r)) return r;
  return undefined;
}

/** Destino de bloqueos: calendario principal de la misma cuenta usada para escribir citas.
 * Una vez enlazado, nunca se cambia de cuenta automáticamente. */
export async function agendaBlockGoogleAccess(ownerId: string, target?: { googleSub: string; calendarId: string }): Promise<
  { status: "ok"; accessToken: string; googleSub: string; calendarId: string } |
  { status: "sin_conexion" | "solo_lectura" | "error" }> {
  const config = configuration();
  if (!config.configured) return { status: "sin_conexion" };
  try {
    await ensureCalendarTable();
    const query = target
      ? database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id=? AND google_sub=?").bind(ownerId, target.googleSub)
      : database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id=? ORDER BY connected_at").bind(ownerId);
    const { results } = await query.all<CalendarConnection>();
    if (!results.length) return { status: "sin_conexion" };
    const row = await firstWritableCalendar(results);
    if (!row) return { status: "solo_lectura" };
    const accessToken = await getAccessToken({ userId: ownerId, displayName: "", email: row.google_email, fullName: null }, row as unknown as DriveConnection, config.clientSecret);
    const calendarId = target?.calendarId ?? (await googleApi<{ id: string }>(accessToken,
      "https://www.googleapis.com/calendar/v3/calendars/primary?fields=id", { signal: AbortSignal.timeout(5000) })).id;
    if (!calendarId) return { status: "error" };
    const calendar = await googleApi<{ accessRole?: string }>(accessToken,
      "https://www.googleapis.com/calendar/v3/users/me/calendarList/" + encodeURIComponent(calendarId) + "?fields=accessRole", { signal: AbortSignal.timeout(5000) });
    if (calendar.accessRole !== "writer" && calendar.accessRole !== "owner") return { status: "solo_lectura" };
    return { status: "ok", accessToken, googleSub: row.google_sub, calendarId };
  } catch { return { status: "error" }; }
}

export async function listCalendarConnections(ownerId: string) {
  await ensureCalendarTable();
  const { results } = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? ORDER BY connected_at").bind(ownerId).all<CalendarConnection>();
  for (const row of results) if (!row.can_write) await confirmCalendarWrite(row);
  return results.map(row => ({ id: row.google_sub, email: row.google_email, connectedAt: row.connected_at, lastSyncAt: row.last_sync_at, lastResult: row.last_result, ok: Boolean(row.ok), canWrite: Boolean(row.can_write) }));
}

export async function listCalendarChoices(ownerId: string) {
  await ensureCalendarTable();
  const { results } = await database().prepare("SELECT google_sub AS account, calendar_id AS id, summary, is_primary AS isPrimary, enabled FROM calendar_choices WHERE owner_id = ? ORDER BY is_primary DESC, summary").bind(ownerId).all<{ account: string; id: string; summary: string; isPrimary: number; enabled: number }>();
  return results.map(item => ({ ...item, isPrimary: Boolean(item.isPrimary), enabled: Boolean(item.enabled) }));
}

export async function setCalendarChoice(ownerId: string, googleSub: string, calendarId: string, enabled: boolean) {
  await ensureCalendarTable();
  await database().prepare("UPDATE calendar_choices SET enabled = ? WHERE owner_id = ? AND google_sub = ? AND calendar_id = ?").bind(enabled ? 1 : 0, ownerId, googleSub, calendarId).run();
  await syncGoogleCalendars(ownerId);
}

export async function removeCalendarConnection(ownerId: string, googleSub: string) {
  await ensureCalendarTable();
  await database().prepare("DELETE FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, googleSub).run();
  await database().prepare("DELETE FROM calendar_choices WHERE owner_id = ? AND google_sub = ?").bind(ownerId, googleSub).run();
  await database().prepare("UPDATE calendar_events SET status = 'cancelled', imported_at = ? WHERE owner_id = ? AND calendar_id LIKE ?").bind(now(), ownerId, "g:" + googleSub + ":%").run();
}

type GoogleEvent = BlockGoogleEvent & { description?: string; attendees?: Array<{ email?: string; self?: boolean; resource?: boolean }>; updated?: string };

export type LiveGoogleAgendaRow = { calendarKey: string; eventId: string; calendarUid?: string; title: string; start: string; end: string };

/** Lo más que la voz espera a Google en una lectura de agenda; pasado eso responde con la copia importada (imported_only). */
const LIVE_AGENDA_DEADLINE_MS = 4500;

/** Solo lectura. No importa eventos ni modifica citas, calendarios o estados de asistencia. */
export function readLiveGoogleAgenda(ownerId: string, from: string, to: string): Promise<LiveGoogleAgendaRow[] | null> {
  return withDeadline(readLiveGoogleAgendaNow(ownerId, from, to), LIVE_AGENDA_DEADLINE_MS, null);
}

async function readLiveGoogleAgendaNow(ownerId: string, from: string, to: string): Promise<LiveGoogleAgendaRow[] | null> {
  const config = configuration();
  if (!config.configured) return null;
  try {
    const db = database();
    // Las tres lecturas de D1 van juntas: antes se esperaban una tras otra en cada tramo.
    const [chosen, connections, links] = await Promise.all([
      db.prepare("SELECT google_sub, calendar_id FROM calendar_choices WHERE owner_id = ? AND enabled = 1 ORDER BY google_sub, calendar_id LIMIT 6").bind(ownerId).all<{ google_sub: string; calendar_id: string }>(),
      db.prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ?").bind(ownerId).all<CalendarConnection>(),
      db.prepare("SELECT calendar_id, event_id FROM appointment_google_events WHERE owner_id = ?").bind(ownerId).all<{ calendar_id: string; event_id: string }>(),
    ]);
    if (!chosen.results.length || chosen.results.length > 5) return null;
    const bySub = new Map(connections.results.map(row => [row.google_sub, row]));
    const linked = new Set(links.results.map(row => JSON.stringify([row.calendar_id, row.event_id])));
    const { zonedToIso } = await import("@/app/calendar-ics");
    const afterTo = new Date(Date.parse(to + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    const timeMin = zonedToIso(from), timeMax = zonedToIso(afterTo);
    const tokens = new Map<string, Promise<string>>();
    const rows = await Promise.all(chosen.results.map(async choice => {
      const account = bySub.get(choice.google_sub);
      if (!account) throw new Error("Calendario sin conexión");
      const calendarKey = "g:" + choice.google_sub + ":" + choice.calendar_id;
      // Lo leído de Google se reutiliza unos segundos (página siguiente, «¿y quién confirmó?»); los vínculos con fichas se
      // vuelven a leer de D1 en cada consulta.
      const all = await cachedLiveEvents(JSON.stringify([ownerId, calendarKey, timeMin, timeMax]), async () => {
        let pending = tokens.get(choice.google_sub);
        if (!pending) {
          pending = getAccessToken({ userId: ownerId, displayName: "", email: account.google_email, fullName: null }, account as unknown as DriveConnection, config.clientSecret);
          tokens.set(choice.google_sub, pending);
        }
        const token = await pending;
        const events: LiveGoogleAgendaRow[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 2; page++) {
          const params = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "500", showDeleted: "false", fields: "nextPageToken,items(id,iCalUID,summary,status,start(dateTime),end(dateTime),recurringEventId,extendedProperties(private))" });
          if (cursor) params.set("pageToken", cursor);
          const result = await googleApi<{ items?: Array<GoogleEvent & { iCalUID?: string }>; nextPageToken?: string }>(token,
            "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(choice.calendar_id) + "/events?" + params, { signal: AbortSignal.timeout(3500) });
          for (const item of result.items ?? []) {
            if (isBlockGoogleEvent(item) || !item.id || !item.start?.dateTime || !item.end?.dateTime || item.status === "cancelled") continue;
            events.push({ calendarKey, eventId: item.id, calendarUid: item.iCalUID, title: (item.summary || "(sin título)").slice(0, 300), start: item.start.dateTime, end: item.end.dateTime });
          }
          cursor = result.nextPageToken;
          if (!cursor) return events;
        }
        throw new Error("Google devolvió más páginas de las que admite una consulta de voz");
      });
      return all.filter(row => !linked.has(JSON.stringify([calendarKey, row.eventId])));
    }));
    const unique = new Map<string, LiveGoogleAgendaRow>();
    for (const row of rows.flat()) {
      const key = row.calendarUid ? JSON.stringify([row.calendarUid, Date.parse(row.start)]) : JSON.stringify([row.calendarKey, row.eventId]);
      if (!unique.has(key)) unique.set(key, row);
    }
    return [...unique.values()];
  } catch {
    return null;
  }
}

/** Lee los calendarios visibles de cada cuenta conectada y los copia a la agenda (ventana de 2 semanas). La escritura de citas está en pushAppointmentToGoogle. */
export async function syncGoogleCalendars(ownerId?: string) {
  const config = configuration();
  if (!config.configured) return [];
  await ensureCalendarTable();
  const { syncWindow } = await import("@/app/calendar-ics");
  const { UPSERT_EVENT, PRUNE_EVENTS } = await import("@/app/calendar-sync");
  const query = ownerId
    ? database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ?").bind(ownerId)
    // Cron: todas las cuentas, la que lleva más tiempo sin sincronizar primero; el presupuesto de la pasada decide dónde parar.
    : database().prepare("SELECT * FROM google_calendar_connections ORDER BY COALESCE(last_sync_at, '') ASC").bind();
  const { results } = await query.all<CalendarConnection>();
  const { cronBudget, oldestFirst } = await import("@/lib/cron-budget");
  const budget = cronBudget(ownerId ? { maxItems: 20 } : {});
  const out: Array<{ email: string; ok: boolean; detail: string }> = [];
  for (const row of oldestFirst(results, item => item.last_sync_at)) {
    if (!budget.take()) continue;
    const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
    let detail: string, ok = false;
    try {
      const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
      const list = await googleApi<{ items?: Array<{ id: string; summary?: string; selected?: boolean; primary?: boolean }> }>(token,
        "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&fields=items(id,summary,selected,primary)");
      // Solo se importan los calendarios que la clínica eligió; por defecto, solo el principal de la cuenta.
      // Los compartidos (p. ej. el de la técnico) o personales (familia) no entran a la agenda clínica a menos que se marquen.
      const all = list.items ?? [];
      await runBatched(all.map(cal => database().prepare("INSERT INTO calendar_choices (owner_id, google_sub, calendar_id, summary, is_primary, enabled) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, google_sub, calendar_id) DO UPDATE SET summary = excluded.summary, is_primary = excluded.is_primary").bind(row.owner_id, row.google_sub, cal.id, (cal.summary ?? "").slice(0, 120), cal.primary ? 1 : 0, cal.primary ? 1 : 0)));
      const chosen = await database().prepare("SELECT calendar_id FROM calendar_choices WHERE owner_id = ? AND google_sub = ? AND enabled = 1").bind(row.owner_id, row.google_sub).all<{ calendar_id: string }>();
      const enabledIds = new Set(chosen.results.map(item => item.calendar_id));
      const calendars = all.filter(cal => enabledIds.has(cal.id)).slice(0, 5);
      const keep = calendars.map(cal => "g:" + row.google_sub + ":" + cal.id);
      await database().prepare(`UPDATE calendar_events SET status = 'cancelled', imported_at = ? WHERE owner_id = ? AND calendar_id LIKE ? AND status <> 'cancelled'${keep.length ? ` AND calendar_id NOT IN (${keep.map(() => "?").join(",")})` : ""}`).bind(now(), row.owner_id, "g:" + row.google_sub + ":%", ...keep).run();
      const win = syncWindow(new Date());
      const stamp = now();
      let count = 0;
      for (const cal of calendars) {
        const params = new URLSearchParams({ timeMin: win.fromIso, timeMax: win.toIso, singleEvents: "true", orderBy: "startTime", maxResults: "2500", showDeleted: "false", fields: "items(id,status,summary,description,attendees(email,self,resource),updated,start,end,recurringEventId,extendedProperties(private))" });
        const events = await googleApi<{ items?: GoogleEvent[] }>(token, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(cal.id) + "/events?" + params.toString());
        const calendarId = "g:" + row.google_sub + ":" + cal.id;
        const rows = (events.items ?? []).filter(e => !isBlockGoogleEvent(e) && e.id && (e.start?.dateTime || e.start?.date));
        const stmts = rows.map(e => {
          const allDay = !e.start?.dateTime;
          const startAt = e.start?.dateTime ? new Date(e.start.dateTime).toISOString() : e.start!.date! + "T03:00:00.000Z";
          const endAt = e.end?.dateTime ? new Date(e.end.dateTime).toISOString() : (e.end?.date ?? e.start!.date!) + "T03:00:00.000Z";
          return database().prepare(UPSERT_EVENT).bind(row.owner_id, calendarId, e.id, (e.summary || "(sin título)").slice(0, 300), startAt, endAt, "America/Santiago", e.status === "cancelled" ? "cancelled" : "confirmed", allDay ? 1 : 0, stamp, e.updated ?? null);
        });
        stmts.push(database().prepare(PRUNE_EVENTS).bind(stamp, row.owner_id, calendarId, win.fromIso, win.toIso, JSON.stringify(rows.map(e => e.id))));
        await runBatched(stmts);
        // Celulares y correos de la descripción o de los invitados, para reconocer al paciente de cada cita (solo esos datos, no el texto).
        try {
          const { HINTS_DDL, HINTS_UPSERT, HINTS_DELETE } = await import("@/app/calendar-hints-db");
          const { contactTokens } = await import("@/lib/today-agenda");
          await database().prepare(HINTS_DDL).run();
          await runBatched(rows.map(e => {
            const guests = (e.attendees ?? []).filter(a => a.email && !a.self && !a.resource).map(a => a.email!.toLowerCase());
            const tokens = [...new Set([...contactTokens(e.description ?? ""), ...guests])].slice(0, 12);
            return tokens.length ? database().prepare(HINTS_UPSERT).bind(row.owner_id, calendarId, e.id, tokens.join(" ")) : database().prepare(HINTS_DELETE).bind(row.owner_id, calendarId, e.id);
          }));
        } catch { /* las pistas son un extra: la agenda ya quedó importada */ }
        count += rows.length;
      }
      ok = true;
      detail = `${count} citas en ${calendars.length} ${calendars.length === 1 ? "calendario" : "calendarios"}`;
    } catch (error) {
      const raw = error instanceof Error ? error.message : "error";
      const code = raw.match(/\((HTTP [^)]*)\)/)?.[1] ?? "";
      detail = /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(raw)
        ? "Falta activar la «Google Calendar API» en el proyecto de Google Cloud de la app (" + code + ")."
        : /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|HTTP 403/.test(raw)
          ? "Google no dio permiso para ver el calendario: desconecta y vuelve a conectar marcando la casilla del calendario (" + code + ")."
          : /venció|invalid_grant|rechazada/.test(raw)
            ? "Google pide volver a conectar esta cuenta."
            : "No se pudo leer el calendario (" + (code || raw.slice(0, 60)) + "); se reintentará en la próxima actualización.";
    }
    await database().prepare("UPDATE google_calendar_connections SET last_sync_at = ?, last_result = ?, ok = ? WHERE owner_id = ? AND google_sub = ?").bind(now(), detail, ok ? 1 : 0, row.owner_id, row.google_sub).run();
    out.push({ email: row.google_email, ok, detail });
  }
  if (budget.skipped) out.push({ email: "", ok: true, detail: `${budget.skipped} cuentas quedan primeras para la próxima pasada` });
  return out;
}


/** Envía un correo con la cuenta de Google elegida por el clínico (permiso «solo enviar»). Nunca lee la bandeja. */
export async function sendMailWithSender(sender: MailSender, raw: string, phase?:(step:"mail_auth"|"provider"|"mail_rejected")=>void): Promise<string|null> {
  phase?.("mail_auth");
  const config = configuration();
  if (!config.configured) throw new Error("Falta configurar Google en la aplicación.");
  const user: ChatGPTUser = { userId: sender.owner_id, displayName: "", email: sender.google_email, fullName: null };
  const token = await getAccessToken(user, sender as unknown as DriveConnection, config.clientSecret);
  phase?.("provider");
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) {
    if (response.status>=400&&response.status<500) phase?.("mail_rejected");
    const reason = await googleErrorReason(response);
    throw new Error(/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(reason) ? "Falta activar la «Gmail API» en el proyecto de Google Cloud (" + reason + ")." : "Gmail no aceptó el envío (" + reason + ").");
  }
  const result=await response.json().catch(()=>null) as {id?:unknown}|null;
  return typeof result?.id==="string"?result.id:null;
}


export type CalendarPushStatus = "ok" | "sin-conexion" | "solo-lectura" | "error";
type AppointmentForGoogle = { id: number; day: string; time: string; reason: string; box?: string; minutes?: number | null; professional?: string | null };

/** Agendamiento por voz: no refresca token ni llama a Google. La cola sobrevive al cierre de Niza. */
export async function queueAppointmentForGoogle(ownerId: string, appointmentId: number): Promise<"pending" | "sin-conexion"> {
  if (!configuration().configured) return "sin-conexion";
  await ensureCalendarTable();
  const connected = await database().prepare("SELECT 1 AS connected FROM google_calendar_connections WHERE owner_id = ? LIMIT 1").bind(ownerId).first<{ connected: number }>();
  if (!connected) return "sin-conexion";
  const twoWay = await import("@/app/calendar-two-way");
  await twoWay.enqueuePending(ownerId, appointmentId, "upsert", "agendamiento por voz: pendiente de sincronizar");
  return "pending";
}
/** El box va en «location» y en la descripción del evento (no en el título, para que el título siga siendo «Paciente · motivo»). */
/** El profesional que atiende también va en la descripción («Profesional: …»). */
const boxFields = (box: string | null | undefined, professional?: string | null) => {
  const lines = [box ? "Box: " + box : "", professional ? "Profesional: " + professional : ""].filter(Boolean);
  return { ...(box ? { location: box } : {}), ...(lines.length ? { description: lines.join("\n") + "\nGestión Dental" } : {}) };
};

/** Crea la cita agendada en la ficha dentro del calendario principal de Google del profesional (si dio permiso de escritura). */
export async function pushAppointmentToGoogle(ownerId: string, appointment: AppointmentForGoogle, patientName: string, patientId?: number): Promise<CalendarPushStatus> {
  const config = configuration();
  if (!config.configured) return "sin-conexion";
  await ensureCalendarTable();
  const { results } = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? ORDER BY connected_at").bind(ownerId).all<CalendarConnection>();
  if (!results.length) return "sin-conexion";
  const row = await firstWritableCalendar(results);
  if (!row) return "solo-lectura";
  try {
    const { chileLocalToIso } = await import("@/lib/appointment-events");
    const startIso = chileLocalToIso(appointment.day, appointment.time);
    if (!startIso) return "error";
    const endIso = new Date(new Date(startIso).getTime() + (appointment.minutes && appointment.minutes > 0 ? appointment.minutes : 30) * 60000).toISOString();
    const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
    const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
    const summary = [patientName, appointment.reason].filter(Boolean).join(" · ").slice(0, 300);
    const wall = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(" ", "T");
    const created = await googleApi<{ id?: string; updated?: string; iCalUID?: string; organizer?: { email?: string } }>(token, "https://www.googleapis.com/calendar/v3/calendars/primary/events?fields=id,updated,iCalUID,organizer(email)", {
      method: "POST",
      body: JSON.stringify({ summary, ...boxFields(appointment.box, appointment.professional), start: { dateTime: wall(startIso), timeZone: "America/Santiago" }, end: { dateTime: wall(endIso), timeZone: "America/Santiago" } }),
    });
    if (!created.id) return "error";
    const calendarId = "g:" + row.google_sub + ":" + (created.organizer?.email || row.google_email);
    const { UPSERT_EVENT } = await import("@/app/calendar-sync");
    await database().prepare(UPSERT_EVENT).bind(ownerId, calendarId, created.id, summary, startIso, endIso, "America/Santiago", "confirmed", 0, now(), null).run();
    if (patientId) await database().prepare("UPDATE calendar_events SET patient_id = ? WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(patientId, ownerId, calendarId, created.id).run();
    await database().prepare("INSERT OR REPLACE INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES (?, ?, ?, ?, ?)").bind(ownerId, appointment.id, row.google_sub, calendarId, created.id).run();
    await noteAppWrite(ownerId, appointment.id, created.updated, created.iCalUID);
    return "ok";
  } catch (error) {
    await enqueueGoogleWrite(ownerId, appointment.id, "upsert", error instanceof Error ? error.message : "error");
    return "error";
  }
}

/** Si la cita ya está en Google, actualiza su título cuando cambia el motivo. */
export async function updateAppointmentInGoogle(ownerId: string, appointmentId: number, patientName: string, reason: string): Promise<CalendarPushStatus> {
  const config = configuration();
  if (!config.configured) return "sin-conexion";
  await ensureCalendarTable();
  const link = await database().prepare("SELECT * FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, appointmentId).first<{ google_sub: string; calendar_id: string; event_id: string }>();
  if (!link) return "sin-conexion";
  const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, link.google_sub).first<CalendarConnection>();
  if (!row || !await confirmCalendarWrite(row)) return "solo-lectura";
  try {
    const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
    const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
    const summary = [patientName, reason].filter(Boolean).join(" · ").slice(0, 300);
    const patched = await googleApi<{ updated?: string }>(token, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(googleCalendarIdOf(link.calendar_id) || "primary") + "/events/" + encodeURIComponent(link.event_id) + "?fields=id,updated", { method: "PATCH", body: JSON.stringify({ summary }) });
    await noteAppWrite(ownerId, appointmentId, patched.updated);
    await database().prepare("UPDATE calendar_events SET title = ? WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(summary, ownerId, link.calendar_id, link.event_id).run();
    return "ok";
  } catch (error) {
    await enqueueGoogleWrite(ownerId, appointmentId, "upsert", error instanceof Error ? error.message : "error");
    return "error";
  }
}

export type PriorityReminderStatus = "ok" | "sin-google" | "solo-lectura" | "error";

/** Pone (o quita) en el evento de Google la notificación de una cita prioritaria. No cambia título, día ni hora. */
export async function setPriorityReminderInGoogle(ownerId: string, eventId: number, remindDays: number | null, repeatEvery = 0): Promise<PriorityReminderStatus> {
  const config = configuration();
  if (!config.configured) return "sin-google";
  await ensureCalendarTable();
  await (await import("@/app/calendar-two-way")).ensureTwoWay();
  type Link = { appointment_id: number; calendar_id: string; event_id: string };
  let target: { calendar_id: string; event_id: string } | null = null;
  let appointmentId: number | null = null;
  if (eventId < 0) {
    const link = await database().prepare("SELECT appointment_id, calendar_id, event_id FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, -eventId).first<Link>();
    target = link; appointmentId = -eventId;
  } else {
    target = await database().prepare("SELECT calendar_id, google_event_id AS event_id FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, eventId).first<{ calendar_id: string; event_id: string }>();
    if (target) appointmentId = (await database().prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND calendar_id = ? AND event_id = ?").bind(ownerId, target.calendar_id, target.event_id).first<{ appointment_id: number }>())?.appointment_id ?? null;
  }
  const pending = !!appointmentId && !!await database().prepare("SELECT 1 AS x FROM google_pending_writes WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, appointmentId).first<{ x: number }>();
  // Cita que todavía no llega a Google: se dice, para que se vuelva a guardar cuando esté allá.
  if (!target) return pending ? "error" : "sin-google";
  const match = target.calendar_id.match(/^g:([^:]+):(.+)$/);
  // Calendario leído por enlace (iCal): no es una conexión de Google donde escribir.
  if (!match) return "sin-google";
  const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, match[1]).first<CalendarConnection>();
  if (!row) return "sin-google";
  if (!await confirmCalendarWrite(row)) return "solo-lectura";
  // Con un cambio de la app aún sin escribir, tocar el evento haría parecer más nuevo lo que hay en Google.
  if (pending) return "error";
  try {
    const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
    const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
    const { googleReminders } = await import("@/lib/priority");
    await googleApi(token, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(match[2]) + "/events/" + encodeURIComponent(target.event_id) + "?fields=id", { method: "PATCH", body: JSON.stringify({ reminders: googleReminders(remindDays, repeatEvery) }) });
    return "ok";
  } catch { return "error"; }
}

export type AgendaEventResult = { ok: true; eventId?: number } | { ok: false; error: string };
type StoredEvent = { id: number; calendar_id: string; google_event_id: string; title: string; start_at: string; end_at: string };

async function writableGoogleEvent(ownerId: string, eventId: number): Promise<{ ev: StoredEvent; row: CalendarConnection; calendar: string } | { error: string }> {
  await ensureCalendarTable();
  const ev = await database().prepare("SELECT id, calendar_id, google_event_id, title, start_at, end_at FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, eventId).first<StoredEvent>();
  if (!ev) return { error: "No encontré esa cita en la agenda." };
  const match = ev.calendar_id.match(/^g:([^:]+):(.+)$/);
  if (!match) return { error: "Esta cita viene de un calendario de solo lectura (dirección iCal); se cambia en su calendario original." };
  const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, match[1]).first<CalendarConnection>();
  if (!row) return { error: "La cuenta de Google de esta cita ya no está conectada." };
  if (!await confirmCalendarWrite(row)) return { error: "Tu Google Calendar está conectado solo para lectura: vuelve a conectarlo dando permiso para modificar eventos." };
  return { ev, row, calendar: match[2] };
}

/** Busca una cita duplicada: mismo título a la misma hora (a otra hora del día se permite). */
async function calendarTitleAlreadyBooked(ownerId: string, title: string, day: string, time: string, excludeEventId?: number, excludeAppointmentId?: number): Promise<boolean> {
  await ensureCalendarTable();
  const { chileLocalToIso } = await import("@/lib/appointment-events");
  const { normalizedAppointmentText } = await import("@/lib/appointment-booking");
  const from = chileLocalToIso(day, time);
  if (!from) return false;
  const to = new Date(Date.parse(from) + 60000).toISOString(), isoDay = day.split("-")[0].length === 4 ? day : day.split("-").reverse().join("-");
  const key = normalizedAppointmentText(title);
  const db = database();
  const events = await db.prepare("SELECT id, title FROM calendar_events WHERE owner_id = ? AND all_day = 0 AND status <> 'cancelled' AND start_at >= ? AND start_at < ? AND (? IS NULL OR id <> ?) LIMIT 1000")
    .bind(ownerId, from, to, excludeEventId ?? null, excludeEventId ?? null).all<{ id: number; title: string }>();
  if (events.results.some(row => normalizedAppointmentText(row.title) === key)) return true;
  const appointments = await db.prepare("SELECT a.id, p.name, a.reason FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id WHERE a.owner_id = ? AND a.day = ? AND a.time = ? AND (? IS NULL OR a.id <> ?) LIMIT 1000")
    .bind(ownerId, isoDay, time, excludeAppointmentId ?? null, excludeAppointmentId ?? null).all<{ id: number; name: string | null; reason: string }>();
  return appointments.results.some(row => normalizedAppointmentText([row.name, row.reason].filter(Boolean).join(" · ")) === key);
}

/** Trae a SpeakDent un solo evento de Google (el elegido en la agenda en vivo), aunque esté fuera de la ventana de sincronización de dos semanas. */
export async function importGoogleEvent(ownerId: string, calendarKey: string, eventId: string): Promise<number | null> {
  const config = configuration();
  const match = calendarKey.match(/^g:([^:]+):(.+)$/);
  if (!config.configured || !match) return null;
  await ensureCalendarTable();
  const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(ownerId, match[1]).first<CalendarConnection>();
  if (!row) return null;
  const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
  const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
  const e = await googleApi<GoogleEvent>(token, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(match[2]) + "/events/" + encodeURIComponent(eventId) + "?fields=id,status,summary,updated,start,end");
  if (!e.id || !(e.start?.dateTime || e.start?.date)) return null;
  const allDay = !e.start?.dateTime;
  const startAt = e.start?.dateTime ? new Date(e.start.dateTime).toISOString() : e.start!.date! + "T03:00:00.000Z";
  const endAt = e.end?.dateTime ? new Date(e.end.dateTime).toISOString() : (e.end?.date ?? e.start!.date!) + "T03:00:00.000Z";
  const { UPSERT_EVENT } = await import("@/app/calendar-sync");
  await database().prepare(UPSERT_EVENT).bind(ownerId, calendarKey, e.id, (e.summary || "(sin título)").slice(0, 300), startAt, endAt, "America/Santiago", e.status === "cancelled" ? "cancelled" : "confirmed", allDay ? 1 : 0, now(), e.updated ?? null).run();
  const saved = await database().prepare("SELECT id FROM calendar_events WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(ownerId, calendarKey, e.id).first<{ id: number }>();
  return saved?.id ?? null;
}

/** Borra una cita de la agenda: en Google (si hay permiso) y, si venía de «Agendar control», también de la ficha. */
const markAppChanged = (ownerId: string, appointmentId: number) => import("@/app/calendar-two-way").then(m => m.markAppChanged(ownerId, appointmentId)).catch(() => undefined);
const noteAppWrite = (ownerId: string, appointmentId: number, updated: string | null | undefined, iCalUID?: string) => import("@/app/calendar-two-way").then(m => m.noteAppWrite(ownerId, appointmentId, updated, iCalUID)).catch(() => undefined);
/** Escritura en Google que falló: queda «pendiente de sincronizar» y se reintenta (cron y al abrir la agenda). */
const enqueueGoogleWrite = (ownerId: string, appointmentId: number, op: "upsert" | "delete", error: string, target?: { googleSub: string; calendarId: string; eventId: string }) =>
  import("@/app/calendar-two-way").then(m => m.enqueuePending(ownerId, appointmentId, op, error.replace(/[A-Za-z0-9_-]{40,}/g, "…"), target)).catch(() => undefined);

/** La cita de un próximo control se movió o se borró en la agenda: el control la sigue (nunca bloquea la agenda). */
const followControl = (ownerId: string, appointmentId: number, change: { day: string } | { deleted: true }) =>
  import("@/app/followup-db").then(m => m.controlFollowsAppointment(ownerId, appointmentId, change)).catch(() => undefined);

export async function deleteAgendaEvent(ownerId: string, eventId: number): Promise<AgendaEventResult> {
  const config = configuration();
  if (eventId < 0) { // cita de la ficha que no está en Google
    await database().prepare("DELETE FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, -eventId).run();
    await followControl(ownerId, -eventId, { deleted: true });
    return { ok: true };
  }
  if (!config.configured) return { ok: false, error: "Falta configurar Google en la aplicación." };
  const found = await writableGoogleEvent(ownerId, eventId);
  if ("error" in found) return { ok: false, error: found.error };
  try {
    const user: ChatGPTUser = { userId: found.row.owner_id, displayName: "", email: found.row.google_email, fullName: null };
    const token = await getAccessToken(user, found.row as unknown as DriveConnection, config.clientSecret);
    const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(found.calendar) + "/events/" + encodeURIComponent(found.ev.google_event_id), { method: "DELETE", headers: { Authorization: "Bearer " + token } });
    forgetLiveEvents();
    if (!response.ok && response.status !== 404 && response.status !== 410) return { ok: false, error: "Google no permitió borrar la cita (HTTP " + response.status + ")." };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "No se pudo borrar en Google." }; }
  const link = await database().prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND calendar_id = ? AND event_id = ?").bind(ownerId, found.ev.calendar_id, found.ev.google_event_id).first<{ appointment_id: number }>();
  if (link) {
    await database().prepare("DELETE FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, link.appointment_id).run();
    await database().prepare("DELETE FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, link.appointment_id).run();
    await followControl(ownerId, link.appointment_id, { deleted: true });
  }
  await database().prepare("UPDATE calendar_events SET status = 'cancelled', imported_at = ? WHERE owner_id = ? AND id = ?").bind(now(), ownerId, eventId).run();
  return { ok: true };
}

/** Cambia título, día y tramo de una cita (sin `minutes`, mantiene su duración). */
export async function updateAgendaEvent(ownerId: string, eventId: number, change: { title: string; day: string; time: string; minutes?: number }): Promise<AgendaEventResult> {
  const config = configuration();
  const { chileLocalToIso } = await import("@/lib/appointment-events");
  const startIso = chileLocalToIso(change.day, change.time);
  const title = change.title.trim().slice(0, 300);
  if (!startIso || !title) return { ok: false, error: "Revisa el título, el día y la hora." };
  const { isFutureChileAppointment } = await import("@/lib/appointment-booking");
  if (!isFutureChileAppointment(change.day, change.time)) return { ok: false, error: "La fecha y la hora deben ser futuras." };
  const splitReason = (value: string) => value.includes(" · ") ? value.slice(value.indexOf(" · ") + 3) : value;
  const isoDay = change.day.split("-")[0].length === 4 ? change.day : change.day.split("-").reverse().join("-");
  if (eventId < 0) {
    const conflict = await (await import("@/app/agenda-box-db")).validateAppointmentBooking(ownerId, { patientId: null, day: isoDay, time: change.time, reason: splitReason(title), minutes: change.minutes }, -eventId);
    if (conflict) return { ok: false, error: conflict };
    await database().prepare("UPDATE appointments SET day = ?, time = ?, reason = ?, minutes = COALESCE(?, minutes) WHERE owner_id = ? AND id = ?").bind(isoDay, change.time, splitReason(title).slice(0, 500), change.minutes ?? null, ownerId, -eventId).run();
    await followControl(ownerId, -eventId, { day: isoDay });
    return { ok: true };
  }
  if (!config.configured) return { ok: false, error: "Falta configurar Google en la aplicación." };
  const found = await writableGoogleEvent(ownerId, eventId);
  if ("error" in found) return { ok: false, error: found.error };
  const linked = await database().prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND calendar_id = ? AND event_id = ?").bind(ownerId, found.ev.calendar_id, found.ev.google_event_id).first<{ appointment_id: number }>();
  if (await calendarTitleAlreadyBooked(ownerId, title, isoDay, change.time, eventId, linked?.appointment_id)) return { ok: false, error: "Ya existe una cita con ese título a esa hora." };
  if (linked) {
    const conflict = await (await import("@/app/agenda-box-db")).validateAppointmentBooking(ownerId, { patientId: null, day: isoDay, time: change.time, reason: splitReason(title), minutes: change.minutes }, linked.appointment_id);
    if (conflict) return { ok: false, error: conflict };
  }
  const duration = change.minutes ? change.minutes * 60000 : Math.max(15 * 60000, new Date(found.ev.end_at).getTime() - new Date(found.ev.start_at).getTime());
  // Los eventos externos sin ficha no tienen identidad de profesional verificable.
  if (!linked) {
    const blocked = await (await import("@/app/agenda-box-db")).validateAgendaBlockBooking(ownerId, { day: isoDay, time: change.time, minutes: Math.ceil(duration / 60000) });
    if (blocked) return { ok: false, error: blocked };
  }
  let googleUpdated: string | undefined;
  const endIso = new Date(new Date(startIso).getTime() + duration).toISOString();
  const wall = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(" ", "T");
  try {
    const user: ChatGPTUser = { userId: found.row.owner_id, displayName: "", email: found.row.google_email, fullName: null };
    const token = await getAccessToken(user, found.row as unknown as DriveConnection, config.clientSecret);
    const linkedBefore = await database().prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND calendar_id = ? AND event_id = ?").bind(ownerId, found.ev.calendar_id, found.ev.google_event_id).first<{ appointment_id: number }>();
    if (linkedBefore) await markAppChanged(ownerId, linkedBefore.appointment_id);
    googleUpdated = (await googleApi<{ updated?: string }>(token, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(found.calendar) + "/events/" + encodeURIComponent(found.ev.google_event_id) + "?fields=id,updated", {
      method: "PATCH", body: JSON.stringify({ summary: title, start: { dateTime: wall(startIso), timeZone: "America/Santiago" }, end: { dateTime: wall(endIso), timeZone: "America/Santiago" } }),
    })).updated;
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "No se pudo cambiar en Google." }; }
  await database().prepare("UPDATE calendar_events SET title = ?, start_at = ?, end_at = ?, all_day = 0, imported_at = ? WHERE owner_id = ? AND id = ?").bind(title, startIso, endIso, now(), ownerId, eventId).run();
  if (linked) {
    await database().prepare("UPDATE appointments SET day = ?, time = ?, reason = ?, minutes = COALESCE(?, minutes) WHERE owner_id = ? AND id = ?").bind(isoDay, change.time, splitReason(title).slice(0, 500), change.minutes ?? null, ownerId, linked.appointment_id).run();
    await followControl(ownerId, linked.appointment_id, { day: isoDay });
    await noteAppWrite(ownerId, linked.appointment_id, googleUpdated);
  }
  return { ok: true };
}

/** Cita nueva directamente en la agenda (p. ej. un paciente que aún no tiene ficha): se crea en el Google Calendar principal con permiso de escritura. */
export async function createAgendaEvent(ownerId: string, input: { title: string; day: string; time: string; minutes?: number }): Promise<AgendaEventResult> {
  const config = configuration();
  if (!config.configured) return { ok: false, error: "Falta configurar Google en la aplicación." };
  const { chileLocalToIso } = await import("@/lib/appointment-events");
  const startIso = chileLocalToIso(input.day, input.time);
  const title = input.title.trim().slice(0, 300);
  if (!startIso || !title) return { ok: false, error: "Revisa el nombre, el día y la hora." };
  const { isFutureChileAppointment } = await import("@/lib/appointment-booking");
  if (!isFutureChileAppointment(input.day, input.time)) return { ok: false, error: "La fecha y la hora deben ser futuras." };
  await ensureCalendarTable();
  if (await calendarTitleAlreadyBooked(ownerId, title, input.day, input.time)) return { ok: false, error: "Ya existe una cita con ese título a esa hora." };
  const { results } = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? ORDER BY connected_at").bind(ownerId).all<CalendarConnection>();
  if (!results.length) return { ok: false, error: "Primero conecta tu Google Calendar." };
  const row = await firstWritableCalendar(results);
  if (!row) return { ok: false, error: "Tu Google Calendar está conectado solo para lectura: vuelve a conectarlo dando permiso para modificar eventos." };
  const minutes = isAppointmentMinutes(input.minutes) ? Number(input.minutes) : 30;
  const blocked = await (await import("@/app/agenda-box-db")).validateAgendaBlockBooking(ownerId, { day: input.day, time: input.time, minutes });
  if (blocked) return { ok: false, error: blocked };
  const endIso = new Date(new Date(startIso).getTime() + minutes * 60000).toISOString();
  const wall = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(" ", "T");
  try {
    const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
    const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
    const created = await googleApi<{ id?: string; organizer?: { email?: string } }>(token, "https://www.googleapis.com/calendar/v3/calendars/primary/events?fields=id,organizer(email)", {
      method: "POST",
      body: JSON.stringify({ summary: title, start: { dateTime: wall(startIso), timeZone: "America/Santiago" }, end: { dateTime: wall(endIso), timeZone: "America/Santiago" } }),
    });
    if (!created.id) return { ok: false, error: "Google no devolvió la cita creada." };
    const calendarId = "g:" + row.google_sub + ":" + (created.organizer?.email || row.google_email);
    const { UPSERT_EVENT } = await import("@/app/calendar-sync");
    await database().prepare(UPSERT_EVENT).bind(ownerId, calendarId, created.id, title, startIso, endIso, "America/Santiago", "confirmed", 0, now(), null).run();
    const saved = await database().prepare("SELECT id FROM calendar_events WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(ownerId, calendarId, created.id).first<{ id: number }>().catch(() => null);
    return { ok: true, ...(saved ? { eventId: saved.id } : {}) };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "No se pudo crear la cita en Google." }; }
}

/** Cita de la ficha → id de su evento en la agenda (si se escribió en Google Calendar). */
async function agendaEventForAppointment(ownerId: string, appointmentId: number): Promise<number | null> {
  await ensureCalendarTable();
  const row = await database().prepare("SELECT e.id AS id FROM appointment_google_events l JOIN calendar_events e ON e.owner_id = l.owner_id AND e.calendar_id = l.calendar_id AND e.google_event_id = l.event_id WHERE l.owner_id = ? AND l.appointment_id = ?").bind(ownerId, appointmentId).first<{ id: number }>();
  return row?.id ?? null;
}

/** Cambia fecha, hora y motivo de una cita de la ficha también en Google Calendar (si está allá). */
export async function rescheduleAppointmentInGoogle(ownerId: string, appointmentId: number, change: { day: string; time: string; title: string; minutes?: number }): Promise<CalendarPushStatus> {
  await markAppChanged(ownerId, appointmentId); // la app cambió la cita: si Google trae algo más viejo, gana la app
  const eventId = await agendaEventForAppointment(ownerId, appointmentId).catch(() => null);
  if (!eventId) return "sin-conexion";
  const result = await updateAgendaEvent(ownerId, eventId, change).catch(() => ({ ok: false as const, error: "error" }));
  const status: CalendarPushStatus = result.ok ? "ok" : /solo lectura/.test(result.error) ? "solo-lectura" : "error";
  if (status === "error") await enqueueGoogleWrite(ownerId, appointmentId, "upsert", result.ok ? "" : result.error);
  return status;
}

/** Borra la cita de la ficha y, si está en Google Calendar, también allá. */
export async function deleteAppointmentEverywhere(ownerId: string, appointmentId: number): Promise<CalendarPushStatus> {
  const eventId = await agendaEventForAppointment(ownerId, appointmentId).catch(() => null);
  const target = await database().prepare("SELECT google_sub, calendar_id, event_id FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, appointmentId).first<{ google_sub: string; calendar_id: string; event_id: string }>().catch(() => null);
  let status: CalendarPushStatus = "sin-conexion";
  if (eventId) {
    const result = await deleteAgendaEvent(ownerId, eventId).catch(() => ({ ok: false as const, error: "error" }));
    status = result.ok ? "ok" : /solo lectura/.test(result.error) ? "solo-lectura" : "error";
    // No se pudo borrar en Google: queda en la cola y se reintenta (la cita de la app sí se borra).
    if (status === "error" && target) await enqueueGoogleWrite(ownerId, appointmentId, "delete", result.ok ? "" : result.error, { googleSub: target.google_sub, calendarId: target.calendar_id, eventId: target.event_id });
  }
  await database().prepare("DELETE FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, appointmentId).run();
  await followControl(ownerId, appointmentId, { deleted: true });
  return status;
}

/** Cancela solo el evento de Google enlazado; la cita de SpeakDent permanece en el historial. */
export async function cancelLinkedAppointmentInGoogle(ownerId: string, appointmentId: number, retain?: (task: Promise<unknown>) => void): Promise<"ok" | "pending" | "sin-conexion"> {
  const db = database();
  await ensureCalendarTable();
  await (await import("@/app/calendar-two-way")).ensureTwoWay();
  const link = await db.prepare("SELECT google_sub, calendar_id, event_id, google_status FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?")
    .bind(ownerId, appointmentId).first<{ google_sub: string; calendar_id: string; event_id: string; google_status: string | null }>();
  if (!link) {
    await db.prepare("DELETE FROM google_pending_writes WHERE owner_id = ? AND appointment_id = ? AND op = 'upsert'").bind(ownerId, appointmentId).run();
    return "sin-conexion";
  }
  if (link.google_status === "cancelled") return "ok";
  const twoWay = await import("@/app/calendar-two-way");
  await twoWay.enqueuePending(ownerId, appointmentId, "delete", "cancelación en SpeakDent", { googleSub: link.google_sub, calendarId: link.calendar_id, eventId: link.event_id });
  if (retain) { retain(processPendingWrites(ownerId).catch(() => undefined)); return "pending"; }
  await processPendingWrites(ownerId);
  const pending = await db.prepare("SELECT appointment_id FROM google_pending_writes WHERE owner_id = ? AND appointment_id = ? AND op = 'delete'")
    .bind(ownerId, appointmentId).first<{ appointment_id: number }>();
  return pending ? "pending" : "ok";
}

/** Estado comprobado de la sincronización de una cita después de moverla o cancelarla. */
export async function appointmentGoogleSyncState(ownerId: string, appointmentId: number): Promise<"ok" | "pending" | "sin-conexion"> {
  await ensureCalendarTable();
  await (await import("@/app/calendar-two-way")).ensureTwoWay();
  const db = database();
  const pending = await db.prepare("SELECT appointment_id FROM google_pending_writes WHERE owner_id = ? AND appointment_id = ? LIMIT 1")
    .bind(ownerId, appointmentId).first<{ appointment_id: number }>();
  if (pending) return "pending";
  const link = await db.prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?")
    .bind(ownerId, appointmentId).first<{ appointment_id: number }>();
  return link ? "ok" : "sin-conexion";
}

type TwoWayGoogleEvent = BlockGoogleEvent & { updated?: string; iCalUID?: string };
const googleCalendarIdOf = (calendarKey: string) => calendarKey.split(":").slice(2).join(":");

/**
 * Cola de escrituras pendientes: lo que no se pudo escribir en Google se reintenta en cada pasada del cron y al abrir la agenda.
 * Antes de reescribir se compara con Google: si allá hay un cambio más reciente que el de la app, gana Google (se aplica a la app).
 */
export async function processPendingWrites(ownerId?: string, round = 0): Promise<{ done: number; failed: number }> {
  const config = configuration();
  if (!config.configured) return { done: 0, failed: 0 };
  await ensureCalendarTable();
  const twoWay = await import("@/app/calendar-two-way");
  const owners = ownerId ? [ownerId] : await twoWay.pendingOwners();
  let done = 0, failed = 0;
  for (const owner of owners) {
    let changedMeanwhile = false;
    for (const item of await twoWay.listPending(owner)) {
      try {
        if (item.op === "delete") {
          if (!item.google_sub || !item.calendar_id || !item.event_id) { await twoWay.finishPending(owner, item.appointment_id, "delete"); continue; }
          const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(owner, item.google_sub).first<CalendarConnection>();
          if (!row || !await confirmCalendarWrite(row)) throw new Error("sin permiso de escritura");
          const token = await getAccessToken({ userId: owner, displayName: "", email: row.google_email, fullName: null }, row as unknown as DriveConnection, config.clientSecret);
          const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(googleCalendarIdOf(item.calendar_id)) + "/events/" + encodeURIComponent(item.event_id), { method: "DELETE", headers: { Authorization: "Bearer " + token } });
          forgetLiveEvents();
          if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error("HTTP " + response.status);
          const kept = await database().prepare("SELECT id FROM appointments WHERE owner_id = ? AND id = ?").bind(owner, item.appointment_id).first<{ id: number }>();
          if (kept) {
            await database().prepare("UPDATE appointment_google_events SET google_status = 'cancelled', app_changed_at = NULL WHERE owner_id = ? AND appointment_id = ? AND event_id = ?").bind(owner, item.appointment_id, item.event_id).run();
          } else {
            await database().prepare("DELETE FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ? AND event_id = ?").bind(owner, item.appointment_id, item.event_id).run();
          }
          await database().prepare("UPDATE calendar_events SET status = 'cancelled', imported_at = ? WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(now(), owner, item.calendar_id, item.event_id).run();
          await twoWay.finishPending(owner, item.appointment_id, "delete");
          done++;
          continue;
        }
        const appointment = await database().prepare("SELECT a.id, a.patient_id, a.day, a.time, a.reason, a.minutes, p.name, b.name AS box, COALESCE(pr.name, a.professional) AS professional FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id LEFT JOIN treatment_boxes b ON b.id = a.box_id AND b.owner_id = a.owner_id LEFT JOIN professionals pr ON pr.id = a.professional_id AND pr.owner_id = a.owner_id WHERE a.id = ? AND a.owner_id = ?").bind(item.appointment_id, owner).first<{ id: number; patient_id: number; day: string; time: string; reason: string; minutes: number | null; name: string | null; box: string | null; professional: string | null }>();
        if (!appointment) { await twoWay.finishPending(owner, item.appointment_id, "upsert"); continue; }
        const cancelled = await database().prepare("SELECT status FROM appointment_attendance WHERE owner_id = ? AND source = 'app' AND ref_id = ?").bind(owner, item.appointment_id).first<{ status: string }>();
        if (cancelled?.status === "cancelada") { await twoWay.finishPending(owner, item.appointment_id, "upsert"); continue; }
        const link = await database().prepare("SELECT google_sub, calendar_id, event_id, app_changed_at FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(owner, item.appointment_id).first<{ google_sub: string; calendar_id: string; event_id: string; app_changed_at: string | null }>();
        if (!link) {
          const status = await pushAppointmentToGoogle(owner, { id: appointment.id, day: appointment.day, time: appointment.time, reason: appointment.reason, minutes: appointment.minutes, box: appointment.box ?? undefined, professional: appointment.professional }, appointment.name ?? "", appointment.patient_id);
          if (status === "ok") { await twoWay.finishPending(owner, item.appointment_id, "upsert"); done++; } else { await twoWay.finishPending(owner, item.appointment_id, "upsert", status); failed++; }
          continue;
        }
        const row = await database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND google_sub = ?").bind(owner, link.google_sub).first<CalendarConnection>();
        if (!row || !await confirmCalendarWrite(row)) throw new Error("sin permiso de escritura");
        const token = await getAccessToken({ userId: owner, displayName: "", email: row.google_email, fullName: null }, row as unknown as DriveConnection, config.clientSecret);
        const url = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(googleCalendarIdOf(link.calendar_id)) + "/events/" + encodeURIComponent(link.event_id);
        const current = await googleApi<TwoWayGoogleEvent>(token, url + "?fields=id,status,updated,summary,iCalUID,start,end");
        // Reconciliación: gana el cambio más reciente.
        if (current.updated && link.app_changed_at && Date.parse(current.updated) > Date.parse(link.app_changed_at)) {
          await twoWay.applyGoogleEvents(owner, link.google_sub, [{ calendarKey: link.calendar_id, importable: false, event: { ...current, id: link.event_id } }]);
          await twoWay.finishPending(owner, item.appointment_id, "upsert");
          done++;
          continue;
        }
        const { chileLocalToIso } = await import("@/lib/appointment-events");
        const startIso = chileLocalToIso(appointment.day, appointment.time);
        if (!startIso) throw new Error("fecha inválida");
        const endIso = new Date(Date.parse(startIso) + (appointment.minutes ?? 30) * 60000).toISOString();
        const wall = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(" ", "T");
        const summary = [appointment.name ?? "", appointment.reason].filter(Boolean).join(" · ").slice(0, 300);
        const patched = await googleApi<{ updated?: string; iCalUID?: string }>(token, url + "?fields=id,updated,iCalUID", { method: "PATCH", body: JSON.stringify({ status: "confirmed", summary, ...boxFields(appointment.box, appointment.professional), start: { dateTime: wall(startIso), timeZone: "America/Santiago" }, end: { dateTime: wall(endIso), timeZone: "America/Santiago" } }) });
        await database().prepare("UPDATE calendar_events SET title = ?, start_at = ?, end_at = ?, status = 'confirmed', imported_at = ? WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(summary, startIso, endIso, now(), owner, link.calendar_id, link.event_id).run();
        // La cita pudo cambiar mientras Google respondía: lo escrito ya no vale y se repite con lo último guardado en SpeakDent.
        const latest = await database().prepare("SELECT a.day, a.time, a.minutes, a.reason, b.name AS box, COALESCE(pr.name, a.professional) AS professional, COALESCE(aa.status, '') AS status FROM appointments a LEFT JOIN treatment_boxes b ON b.id = a.box_id AND b.owner_id = a.owner_id LEFT JOIN professionals pr ON pr.id = a.professional_id AND pr.owner_id = a.owner_id LEFT JOIN appointment_attendance aa ON aa.owner_id = a.owner_id AND aa.source = 'app' AND aa.ref_id = a.id WHERE a.id = ? AND a.owner_id = ?").bind(item.appointment_id, owner).first<{ day: string; time: string; minutes: number | null; reason: string; box: string | null; professional: string | null; status: string }>();
        if (!latest || latest.status === "cancelada") {
          await twoWay.enqueuePending(owner, item.appointment_id, "delete", "cancelada durante la escritura", { googleSub: link.google_sub, calendarId: link.calendar_id, eventId: link.event_id });
          changedMeanwhile = true;
          continue;
        }
        if ((["day", "time", "minutes", "reason", "box", "professional"] as const).some(field => latest[field] !== appointment[field])) {
          await twoWay.markAppChanged(owner, item.appointment_id); // el eco de esta escritura no es un cambio hecho en Google
          await twoWay.enqueuePending(owner, item.appointment_id, "upsert", "cambió durante la escritura");
          changedMeanwhile = true;
          continue;
        }
        await twoWay.noteAppWrite(owner, item.appointment_id, patched.updated, patched.iCalUID);
        done++;
      } catch (error) {
        await twoWay.finishPending(owner, item.appointment_id, item.op, (error instanceof Error ? error.message : "error").replace(/[A-Za-z0-9_-]{40,}/g, "…"));
        failed++;
      }
    }
    if (changedMeanwhile && round < 2) {
      const again = await processPendingWrites(owner, round + 1);
      done += again.done; failed += again.failed;
    }
  }
  return { done, failed };
}

/**
 * Ida y vuelta con Google Calendar: lee con syncToken (solo lo que cambió, incluidos borrados) TODOS los calendarios
 * que la cuenta posee o puede editar (calendarList, uno con su propio token) y:
 * - aplica a la app los cambios a eventos enlazados (mover, duración, título, borrar, restaurar, cambio de calendario);
 * - convierte en citas las creadas directo en Google en los calendarios de la agenda.
 * Primera vez: lectura completa por páginas (se retoma en la siguiente pasada si es larga). HTTP 410 → se empieza de nuevo.
 * onDemand: al abrir agenda/controles, como máximo una vez cada 2 minutos por cuenta. Antes, se reintentan las escrituras pendientes.
 */
export async function syncAppEventsFromGoogle(ownerId?: string, options: { onDemand?: boolean } = {}) {
  const config = configuration();
  if (!config.configured) return [];
  await ensureCalendarTable();
  const twoWay = await import("@/app/calendar-two-way");
  await twoWay.ensureTwoWay();
  const { shouldSyncNow } = await import("@/lib/calendar-two-way");
  const query = ownerId
    ? database().prepare("SELECT * FROM google_calendar_connections WHERE owner_id = ? AND can_write = 1").bind(ownerId)
    // Cron: todas las cuentas con escritura, la de lectura más antigua primero (estado en google_calendar_sync).
    : database().prepare("SELECT c.* FROM google_calendar_connections c LEFT JOIN google_calendar_sync s ON s.owner_id = c.owner_id AND s.google_sub = c.google_sub WHERE c.can_write = 1 ORDER BY COALESCE(s.last_run_at, '') ASC").bind();
  const { results } = await query.all<CalendarConnection>();
  const { cronBudget } = await import("@/lib/cron-budget");
  const runBudget = cronBudget(ownerId ? { maxItems: 20 } : {});
  const out: Array<{ ok: boolean; moved: number; cancelled: number; restored: number; imported: number; unassigned: number; calendars: number; detail: string }> = [];
  for (const row of results) {
    if (!runBudget.take()) continue;
    const state = await twoWay.readSyncState(row.owner_id, row.google_sub);
    if (options.onDemand && !shouldSyncNow(state.last_run_at, new Date())) continue;
    await twoWay.writeSyncState(row.owner_id, row.google_sub, { last_run_at: now() });
    if (options.onDemand) await processPendingWrites(row.owner_id).catch(() => undefined);
    const summary = { ok: false, moved: 0, cancelled: 0, restored: 0, imported: 0, unassigned: 0, calendars: 0, detail: "" };
    try {
      const user: ChatGPTUser = { userId: row.owner_id, displayName: "", email: row.google_email, fullName: null };
      const token = await getAccessToken(user, row as unknown as DriveConnection, config.clientSecret);
      const list = await googleApi<{ items?: Array<{ id: string; primary?: boolean; accessRole?: string }> }>(token, "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer&fields=items(id,primary,accessRole)");
      const calendars = (list.items ?? []).sort((a, b) => Number(!!b.primary) - Number(!!a.primary)).slice(0, 10);
      const chosen = await database().prepare("SELECT calendar_id FROM calendar_choices WHERE owner_id = ? AND google_sub = ? AND enabled = 1").bind(row.owner_id, row.google_sub).all<{ calendar_id: string }>();
      const agendaCalendars = new Set(chosen.results.map(item => item.calendar_id));
      const seen: Array<{ calendarKey: string; importable: boolean; event: TwoWayGoogleEvent & { id: string } }> = [];
      const cursors: Array<{ calendarId: string; cursor: { sync_token: string | null; page_token: string | null } }> = [];
      let budget = options.onDemand ? 6 : 16, partial = false;
      for (const cal of calendars) {
        if (budget <= 0) { partial = true; break; }
        summary.calendars++;
        const calendarKey = "g:" + row.google_sub + ":" + cal.id;
        const importable = agendaCalendars.size ? agendaCalendars.has(cal.id) : !!cal.primary;
        let { sync_token: syncToken, page_token: pageToken } = await twoWay.readCursor(row.owner_id, row.google_sub, cal.id);
        // La versión anterior guardaba un solo token, del calendario principal: se reutiliza.
        if (!syncToken && !pageToken && cal.primary && state.sync_token) syncToken = state.sync_token;
        let restarted = false, finished = false;
        while (budget > 0) {
          const params = new URLSearchParams({ showDeleted: "true", maxResults: syncToken ? "250" : "2500", fields: "items(id,status,updated,etag,summary,iCalUID,location,start,end,recurrence,recurringEventId,originalStartTime,extendedProperties(private)),nextPageToken,nextSyncToken" });
          if (syncToken) params.set("syncToken", syncToken);
          if (pageToken) params.set("pageToken", pageToken);
          const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(cal.id) + "/events?" + params.toString(), { headers: { Authorization: "Bearer " + token } });
          budget--;
          if (response.status === 410 && !restarted) { restarted = true; syncToken = null; pageToken = null; continue; } // token vencido: lectura completa
          if (!response.ok) throw new Error("Google Calendar respondió HTTP " + response.status);
          const data = await response.json() as { items?: TwoWayGoogleEvent[]; nextPageToken?: string; nextSyncToken?: string };
          for (const event of data.items ?? []) if (event.id) seen.push({ calendarKey, importable, event: { ...event, id: event.id } });
          if (data.nextPageToken) { pageToken = data.nextPageToken; continue; }
          if (data.nextSyncToken) { syncToken = data.nextSyncToken; pageToken = null; }
          finished = true;
          break;
        }
        if (!finished) partial = true;
        cursors.push({ calendarId: cal.id, cursor: { sync_token: syncToken, page_token: pageToken } });
      }
      const blocks = seen.filter(item => isBlockGoogleEvent(item.event));
      if (blocks.length) {
        const { applyBlockGoogleExceptions } = await import("@/app/agenda-block-google");
        await applyBlockGoogleExceptions(row.owner_id, row.google_sub, blocks);
      }
      const applied = await twoWay.applyGoogleEvents(row.owner_id, row.google_sub, seen.filter(item => !isBlockGoogleEvent(item.event)));
      // Los tokens se guardan después de aplicar: si algo falla antes (o quedaron citas nuevas por importar), la próxima pasada vuelve a leer lo mismo.
      if (!applied.deferred) for (const item of cursors) await twoWay.writeCursor(row.owner_id, row.google_sub, item.calendarId, item.cursor);
      else partial = true;
      Object.assign(summary, { moved: applied.moved, cancelled: applied.cancelled, restored: applied.restored, imported: applied.imported, unassigned: applied.unassigned });
      summary.ok = true;
      summary.detail = applied.deferred ? "citas nuevas por tandas; sigue en la próxima pasada" : partial ? "lectura parcial; sigue en la próxima pasada" : "al día";
    } catch (error) {
      summary.detail = (error instanceof Error ? error.message : "error").replace(/[A-Za-z0-9_-]{40,}/g, "…").slice(0, 160);
    }
    await twoWay.writeSyncState(row.owner_id, row.google_sub, { last_result: `${summary.ok ? "ok" : "error"}: ${summary.detail} (${summary.calendars} calendarios; movidas ${summary.moved}, canceladas ${summary.cancelled}, restauradas ${summary.restored}, nuevas ${summary.imported}, sin paciente ${summary.unassigned})` });
    out.push(summary);
  }
  return out;
}

/** Acceso a Drive para guardar archivos CAD/CAM; null si el profesional no tiene Drive conectado. */
export async function driveAccessFor(user: ChatGPTUser): Promise<{ accessToken: string; email: string } | null> {
  const config = configuration();
  if (!config.configured) return null;
  const connection = await connectionFor(user.userId);
  if (!connection) return null;
  return { accessToken: await getAccessToken(user, connection, config.clientSecret), email: connection.google_email };
}
/** Solo para el módulo CAD/CAM: llamada a la API de Drive con error legible y creación de carpetas. */
export const driveApi = googleApi;
export const driveCreateFolder = createGoogleFolder;
export const driveErrorReason = googleErrorReason;
/** Correo de la cuenta de Drive conectada, sin pedir un token (para mostrar si hay Drive disponible). */
export async function driveConnectedEmail(user: ChatGPTUser): Promise<string | null> {
  if (!configuration().configured) return null;
  return (await connectionFor(user.userId))?.google_email ?? null;
}

/** ¿Está configurado el selector de archivos de Google Drive? (clave de navegador + cliente OAuth) */
export function drivePickerEnabled(): boolean {
  return Boolean(getEnvironment().GOOGLE_PICKER_API_KEY?.trim() && configuration().configured);
}
/** Datos para abrir el selector de Google en el navegador: clave, número de proyecto y un token corto (≈1 h) de drive.file. */
export async function drivePickerFor(user: ChatGPTUser): Promise<{ apiKey: string; appId: string; accessToken: string } | null> {
  const apiKey = getEnvironment().GOOGLE_PICKER_API_KEY?.trim();
  const appId = configuration().clientId.split("-")[0];
  if (!apiKey || !/^\d+$/.test(appId)) return null;
  const access = await driveAccessFor(user);
  return access ? { apiKey, appId, accessToken: access.accessToken } : null;
}

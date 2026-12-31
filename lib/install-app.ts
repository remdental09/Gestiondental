/**
 * SpeakDent instalado en el teléfono (pantalla de inicio): cuándo mostrar la pantalla «Hablar con Niza».
 * El teléfono no deja encender el micrófono sin un toque, así que al abrir desde el ícono se ofrece un botón grande:
 * un toque y Niza escucha. Sin datos de pacientes: solo la URL, el modo de pantalla y una marca en sessionStorage.
 */
/** Parámetro del atajo «Hablar con Niza» (Android: mantener presionado el ícono). */
export const NIZA_LAUNCH_PARAM = "niza";
/** Marca de esta visita: la pantalla de Niza ya se ofreció y no vuelve a salir al navegar o recargar. */
export const NIZA_LAUNCHER_KEY = "gd-niza-launcher";
/** Si la app instalada quedó en segundo plano al menos este tiempo, al volver se ofrece Niza otra vez (como abrirla desde el ícono). */
export const NIZA_RELAUNCH_HIDDEN_MS = 5 * 60_000;
// En el teléfono una salida breve puede ser solo un cambio de pestaña.
export const PHONE_NIZA_RELAUNCH_HIDDEN_MS = 15_000;

/** Abierta desde la pantalla de inicio (Android: display-mode standalone; iPhone: navigator.standalone). */
export function isInstalledDisplay(matches: (query: string) => boolean, iosStandalone?: boolean, userAgent = ""): boolean {
  if (iosStandalone === true) return true;
  // Cápsula Android de Niza (android/): una WebView que se identifica con este texto.
  if (/SpeakDentApp\//.test(userAgent)) return true;
  try {
    return matches("(display-mode: standalone)") || matches("(display-mode: fullscreen)");
  } catch {
    return false;
  }
}

/** ¿Pide la URL abrir Niza? (`/?niza=1`, el atajo del ícono). */
export function wantsNizaLaunch(search: string): boolean {
  const value = new URLSearchParams(search).get(NIZA_LAUNCH_PARAM);
  return value === "1" || value === "";
}

/** Al cargar: con el atajo siempre; en manos libres (app instalada o teléfono), la primera vez de esta visita. En el navegador del PC, nunca. */
export function shouldShowNizaLauncher(input: { search: string; installed: boolean; shownThisVisit: boolean }): boolean {
  if (wantsNizaLaunch(input.search)) return true;
  return input.installed && !input.shownThisVisit;
}

/** Al volver a primer plano: solo donde Niza parte en manos libres (app instalada o teléfono), tras un rato en segundo plano y sin Niza ya hablando. */
export function shouldRelaunchNiza(input: { installed: boolean; hiddenMs: number; nizaOpen: boolean; phone?: boolean; installedPhoneHome?: boolean; protectedWork?: boolean }): boolean {
  if (!input.installed || input.nizaOpen || input.protectedWork) return false;
  // El ícono puede recuperar la misma ventana sin recargar el documento.
  if (input.phone && input.installedPhoneHome) return true;
  return input.hiddenMs >= (input.phone ? PHONE_NIZA_RELAUNCH_HIDDEN_MS : NIZA_RELAUNCH_HIDDEN_MS);
}

/** Quita `niza` de la URL (sin crear historial) para que Atrás o recargar no vuelva a abrir la pantalla. */
export function searchWithoutNizaLaunch(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(NIZA_LAUNCH_PARAM);
  const rest = params.toString();
  return rest ? "?" + rest : "";
}

/** Archivos públicos de la instalación (manifiesto e íconos): sin datos, se sirven sin sesión. */
export function isInstallAsset(path: string): boolean {
  // El lector de audio de los aplausos (lib/niza-clap-wake.ts) es código sin datos y se sirve igual.
  return path === "/manifest.webmanifest" || path === "/niza-clap-worklet.js" || /^\/icons\/[a-z0-9-]+\.png$/.test(path);
}

/**
 * Marca de «app instalada»: la pone la propia app al abrirse desde el ícono. Con ella, en un celular, la sesión aguanta 12 h sin uso
 * en vez de 3 h (lib/session-store.ts). Solo alarga la inactividad de una sesión ya abierta y válida; no da acceso por sí sola.
 * En iPhone la app instalada tiene sus propias cookies; en Android las comparte con Chrome de ese mismo teléfono.
 */
export const INSTALLED_APP_COOKIE = "gd_app";
/** La marca dura lo mismo que la sesión más larga (30 días) y se renueva cada vez que se abre la app instalada. */
export const INSTALLED_APP_COOKIE_VALUE = `${INSTALLED_APP_COOKIE}=1; Path=/; Max-Age=${30 * 86_400}; Secure; SameSite=Lax`;

/**
 * ¿Se llegó a la app recién entrando (Google, código del correo o huella)? Entonces es una visita nueva aunque la marca de
 * sessionStorage haya sobrevivido (sesión vencida, recarga, portada e ingreso en la misma pestaña).
 */
export function cameFromLogin(referrer: string, origin: string): boolean {
  if (!referrer) return false;
  try {
    const from = new URL(referrer);
    return from.origin !== origin || from.pathname.startsWith("/auth/");
  } catch {
    return false;
  }
}

/** Modos de Niza: «manos» = voz sola (app instalada en el teléfono, conduciendo); «pantalla» = el profesional mira la pantalla (PC o navegador). */
export type NizaMode = "manos" | "pantalla";
/**
 * Elección manual del interruptor «Niza manos libres», guardada por aparato.
 * Clave nueva (16-dic-2026): la anterior (`gd-niza-modo`) guardaba también el «Ir a SpeakDent» de la pantalla del micrófono,
 * y desde ese toque el teléfono ya nunca volvía a partir en manos libres. De la clave vieja solo se respeta «manos».
 */
export const NIZA_MODE_KEY = "gd-niza-modo-2";
export const LEGACY_NIZA_MODE_KEY = "gd-niza-modo";
/** «Ir a SpeakDent»: con pantalla solo durante esta visita (sessionStorage); la próxima vez Niza vuelve a partir en manos libres. */
export const NIZA_VISIT_MODE_KEY = "gd-niza-modo-visita";
/** Android: «Volumen con los botones del teléfono» (micrófono sin cancelación de eco; conviene usar audífonos o el auto). */
export const NIZA_BUTTON_VOLUME_KEY = "gd-niza-botones-volumen";
/** El panel de Niza deja aquí el modo vigente para quien lo necesite (p. ej. los recordatorios, que no deben sonar en manos libres). */
export const NIZA_MODE_EVENT = "gd-niza-mode";
export function publishNizaMode(mode: NizaMode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.nizaMode = mode;
  window.dispatchEvent(new CustomEvent(NIZA_MODE_EVENT, { detail: mode }));
}
/** Modo de Niza ya publicado por el panel; si aún no lo publicó, lo guardado en el aparato. */
export function currentNizaMode(): NizaMode | null {
  if (typeof document === "undefined") return null;
  const published = document.documentElement.dataset.nizaMode;
  if (published === "manos" || published === "pantalla") return published;
  try { return storedNizaMode(window.localStorage.getItem(NIZA_MODE_KEY), window.localStorage.getItem(LEGACY_NIZA_MODE_KEY)); } catch { return null; }
}

/** Teléfono o tableta Android (Chrome, app instalada o cápsula SpeakDentApp). */
export function isAndroidDevice(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Android/i.test(userAgent);
}

const isMode = (value: string | null | undefined): value is NizaMode => value === "manos" || value === "pantalla";

/** Elección guardada: la clave nueva manda; de la vieja solo «manos» (su «pantalla» pudo venir de «Ir a SpeakDent»). */
export function storedNizaMode(current: string | null, legacy: string | null): NizaMode | null {
  if (isMode(current)) return current;
  return legacy === "manos" ? "manos" : null;
}

/** En el teléfono siempre se inicia en Manos libres, incluso en el navegador y con una elección antigua. */
export function resolveNizaMode(stored: string | null, installed: boolean, phone = false): NizaMode {
  if (phone) return "manos";
  if (isMode(stored)) return stored;
  return installed ? "manos" : "pantalla";
}

/** Modo al abrir: lo elegido en esta visita; en el teléfono esta elección vive solo en memoria, no en sessionStorage, que puede sobrevivir a un cierre. */
export function startupNizaMode(input: { visit: string | null; stored: string | null; installed: boolean; phone: boolean }): NizaMode {
  if (isMode(input.visit)) return input.visit;
  return resolveNizaMode(input.stored, input.installed, input.phone);
}

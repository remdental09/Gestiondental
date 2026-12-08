/**
 * Política de seguridad de la pantalla «Autorizar» del conector MCP. Al aprobar, el formulario se envía a esta misma app y
 * ella redirige al cliente que pidió la conexión (ChatGPT, Claude u otro). El navegador aplica `form-action` también a esa
 * redirección, así que se permite solo el origen de la dirección de retorno que el propio cliente registró, además de chatgpt.com.
 * Funciones puras, sin red.
 */
const BASE = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

/** Origen permitido para la redirección del cliente: https (o http solo en el propio equipo); nada más. */
export function consentRedirectOrigin(redirectUri: string): string | null {
  let url: URL;
  try { url = new URL(redirectUri); } catch { return null; }
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return url.origin;
  return null;
}

export function consentPageCsp(redirectUri?: string): string {
  const origin = redirectUri ? consentRedirectOrigin(redirectUri) : null;
  const targets = ["'self'", "https://chatgpt.com", ...(origin && origin !== "https://chatgpt.com" ? [origin] : [])];
  return `${BASE}; form-action ${targets.join(" ")}`;
}

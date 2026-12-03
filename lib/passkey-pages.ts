/** Pantallas de la llave de acceso (Face ID en iPhone, huella digital en Android). El script que las maneja es /portada/llave.js (mismo origen). */
import { CODE_RESEND_PATH } from "./login-code.ts";
import type { UnlockMethod } from "./passkey.ts";

export const PASSKEY_PATH = "/auth/llave";
export const PASSKEY_OPTIONS_PATH = "/auth/llave/opciones";
export const PASSKEY_LOGIN_PATH = "/auth/llave/entrar";
export const PASSKEY_ACTIVATE_PATH = "/auth/llave/activar";
export const PASSKEY_ACTIVATE_OPTIONS_PATH = "/auth/llave/activar/opciones";
export const PASSKEY_ACTIVATE_SAVE_PATH = "/auth/llave/activar/guardar";
export const PASSKEY_SKIP_PATH = "/auth/llave/ahora-no";

export const PASSKEY_PATHS = [PASSKEY_PATH, PASSKEY_OPTIONS_PATH, PASSKEY_LOGIN_PATH, PASSKEY_ACTIVATE_PATH, PASSKEY_ACTIVATE_OPTIONS_PATH, PASSKEY_ACTIVATE_SAVE_PATH, PASSKEY_SKIP_PATH] as const;

const STYLE = `<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#eeedf3;background:#0d0a16}
main{width:min(400px,100%)}h1{font-size:24px;margin:0 0 8px}p{color:#bdb7d3;margin:0 0 14px}
button{width:100%;min-height:52px;margin-top:12px;border:0;border-radius:12px;background:linear-gradient(135deg,#c95f35,#b2522c);color:#fff;font-size:17px;font-weight:700;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
.link{background:none;color:#d6d4e2;text-decoration:underline;font-weight:500;min-height:44px;font-size:15px}
.msg{padding:10px 12px;border-radius:10px;font-size:14px}.err{background:#4c0519;color:#fecdd3}.ok{background:#052e16;color:#bbf7d0}
a{color:#d6d4e2}:focus-visible{outline:2px solid #ef895f;outline-offset:2px}</style>`;

const head = (title: string) => `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · SpeakDent</title><meta name="robots" content="noindex">${STYLE}</head>`;

/** Palabras de cada método: «Face ID» en iPhone y «huella digital» en Android (el mismo teléfono también puede usar su bloqueo de pantalla). */
export const UNLOCK_TEXT: Record<UnlockMethod, { name: string; own: string; enterTitle: string; enterLead: string; enterButton: string; activateTitle: string; activateLead: string; activateButton: string }> = {
  face: {
    name: "Face ID", own: "tu Face ID",
    enterTitle: "Entra con Face ID", enterLead: "Usa el Face ID o la huella de este teléfono. No necesitas el código del correo.", enterButton: "Entrar con Face ID",
    activateTitle: "¿Entrar con Face ID la próxima vez?", activateLead: "Este teléfono podrá entrar sin el código del correo, solo con tu Face ID o huella. En un computador seguirá pidiéndose el código.", activateButton: "Activar Face ID en este teléfono",
  },
  huella: {
    name: "la huella digital", own: "tu huella",
    enterTitle: "Entra con tu huella", enterLead: "Usa la huella digital o el bloqueo de pantalla de este teléfono. No necesitas el código del correo.", enterButton: "Entrar con huella digital",
    activateTitle: "¿Entrar con tu huella la próxima vez?", activateLead: "Este teléfono podrá entrar sin el código del correo, solo con tu huella digital o el bloqueo de pantalla. En un computador seguirá pidiéndose el código.", activateButton: "Activar huella en este teléfono",
  },
};

/** Ingreso con la llave: sin código. Si no sirve, se pide el código al correo (mismo camino de siempre). */
export function passkeyLoginPage(method: UnlockMethod = "face"): string {
  const t = UNLOCK_TEXT[method];
  return `${head(t.enterButton)}
<body data-modo="entrar" data-nombre="${t.name}" data-propio="${t.own}" data-metodo="${method}"><main>
<h1>${t.enterTitle}</h1>
<p>${t.enterLead}</p>
<p id="mensaje" class="msg" role="status" hidden></p>
<button id="accion" type="button" disabled>${t.enterButton}</button>
<noscript><p class="msg err">Para usar ${t.name} hace falta JavaScript. Pide el código al correo.</p></noscript>
<form method="post" action="${CODE_RESEND_PATH}"><button class="link" type="submit">Mejor enviarme el código al correo</button></form>
<p style="margin-top:14px;font-size:13px"><a href="/auth/salir">Cancelar y volver al inicio</a></p>
</main><script src="/portada/llave.js" defer></script></body></html>`;
}

/** Ofrecimiento tras entrar con código desde un teléfono: activar la llave para la próxima vez. */
export function passkeyActivatePage(method: UnlockMethod = "face"): string {
  const t = UNLOCK_TEXT[method];
  return `${head(method === "face" ? "Activar Face ID" : "Activar huella")}
<body data-modo="activar" data-nombre="${t.name}" data-propio="${t.own}" data-metodo="${method}"><main>
<h1>${t.activateTitle}</h1>
<p>${t.activateLead}</p>
<p id="mensaje" class="msg" role="status" hidden></p>
<button id="accion" type="button" disabled>${t.activateButton}</button>
<noscript><p class="msg err">Para activar ${t.name} hace falta JavaScript.</p></noscript>
<form method="post" action="${PASSKEY_SKIP_PATH}"><button class="link" type="submit">Ahora no</button></form>
</main><script src="/portada/llave.js" defer></script></body></html>`;
}

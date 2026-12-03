/** Pantallas de la llave de acceso (Face ID / huella). El script que las maneja es /portada/llave.js (mismo origen). */
import { CODE_RESEND_PATH } from "./login-code.ts";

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

/** Ingreso con la llave: sin código. Si no sirve, se pide el código al correo (mismo camino de siempre). */
export function passkeyLoginPage(): string {
  return `${head("Entrar con huella o Face ID")}
<body data-modo="entrar"><main>
<h1>Entra con tu huella o Face ID</h1>
<p>Usa tu huella, tu rostro o la clave de este teléfono. No necesitas el código del correo.</p>
<p id="mensaje" class="msg" role="status" hidden></p>
<button id="accion" type="button" disabled>Entrar con huella o Face ID</button>
<noscript><p class="msg err">Para usar la huella o Face ID hace falta JavaScript. Pide el código al correo.</p></noscript>
<form method="post" action="${CODE_RESEND_PATH}"><button class="link" type="submit">Mejor enviarme el código al correo</button></form>
<p style="margin-top:14px;font-size:13px"><a href="/auth/salir">Cancelar y volver al inicio</a></p>
</main><script src="/portada/llave.js" defer></script></body></html>`;
}

/** Ofrecimiento tras entrar con código desde un teléfono: activar Face ID para la próxima vez. */
export function passkeyActivatePage(): string {
  return `${head("Activar huella o Face ID")}
<body data-modo="activar"><main>
<h1>¿Entrar con huella o Face ID la próxima vez?</h1>
<p>Este teléfono podrá entrar sin el código del correo, solo con tu huella, tu rostro o la clave del teléfono. En un computador seguirá pidiéndose el código.</p>
<p id="mensaje" class="msg" role="status" hidden></p>
<button id="accion" type="button" disabled>Activar huella o Face ID en este teléfono</button>
<noscript><p class="msg err">Para activar la huella o Face ID hace falta JavaScript.</p></noscript>
<form method="post" action="${PASSKEY_SKIP_PATH}"><button class="link" type="submit">Ahora no</button></form>
</main><script src="/portada/llave.js" defer></script></body></html>`;
}

/** speakdent.cl/contacto: formulario público (sin sesión y sin JavaScript). */
import { cleanContact, saveContact, CONTACT_WINDOW_MS, CONTACT_PER_PERSON, type ContactDb } from "./contact.ts";
import { notifyContact, type ContactMailEnv } from "./contact-mail.ts";
import { contactPage } from "./public-pages.ts";
import { allowLogin, crossSiteWrite, type SessionDb } from "./session-store.ts";

const MAX_BODY = 40_000;

function respond(html: string | null, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      // «same-origin»: con «no-referrer» el navegador enviaría el formulario con Origin: null.
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

export async function contactRoute(request: Request, db: ContactDb | null | undefined, now = Date.now(), mail?: ContactMailEnv): Promise<Response> {
  if (request.method === "GET" || request.method === "HEAD") {
    const sent = new URL(request.url).searchParams.get("enviado") === "1";
    return respond(request.method === "HEAD" ? null : contactPage({ sent }));
  }
  if (request.method !== "POST") return new Response("Método no permitido.", { status: 405, headers: { Allow: "GET, HEAD, POST", "Cache-Control": "no-store" } });
  if (crossSiteWrite(request)) return respond(contactPage({ error: "Envía el mensaje desde esta página." }), 403);
  if (Number(request.headers.get("Content-Length")) > MAX_BODY) return respond(contactPage({ error: "El mensaje es muy largo." }), 413);
  const body = await request.text().catch(() => "");
  if (body.length > MAX_BODY) return respond(contactPage({ error: "El mensaje es muy largo." }), 413);
  const form = new URLSearchParams(body);
  const sent = () => new Response(null, { status: 303, headers: { Location: "/contacto?enviado=1", "Cache-Control": "no-store" } });
  // Casilla oculta que solo rellenan los programas automáticos: se responde igual, sin guardar.
  if (form.get("sitio")) return sent();
  const values = { name: form.get("nombre") ?? "", email: form.get("correo") ?? "", topic: form.get("tema") ?? "", message: form.get("mensaje") ?? "" };
  const checked = cleanContact(values);
  if (!checked.ok) return respond(contactPage({ error: checked.error, values }), 400);
  const busy = () => respond(contactPage({ error: "Ya recibimos varios mensajes. Espera unos minutos antes de enviar otro.", values }), 429);
  const failed = () => respond(contactPage({ error: "No pudimos guardar tu mensaje. Inténtalo de nuevo o escríbenos al correo que aparece abajo.", values }), 503);
  if (!db) return failed();
  try {
    if (!(await allowLogin(db as unknown as SessionDb, request.headers.get("CF-Connecting-IP") || "", now, CONTACT_PER_PERSON, CONTACT_WINDOW_MS, "contacto"))) return busy();
    if ((await saveContact(db, checked.value, { source: "web" }, now)) !== "ok") return busy();
  } catch {
    return failed();
  }
  await notifyContact(mail, checked.value, "web", now);
  return sent();
}

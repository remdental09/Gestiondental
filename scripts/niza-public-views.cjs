// Plantillas completas de las páginas auxiliares, sin servidor ni sesiones.
// Solo los módulos de presentación y los datos ficticios entran en este ensayo.
const { scan } = require("./niza-control-source.cjs");
const ts = require("typescript");
function source(file) {
  return scan(file, undefined, true).source.replace(/\r\n/g, "\n");
}
function part(text, start, end) {
  const i = text.indexOf(start),
    j = text.indexOf(end, i);
  if (i < 0 || j < 0) throw Error("No se encontró el bloque " + start);
  return text.slice(i, j);
}
function render(text, bindings = {}) {
  const js = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const exports = {};
  const localModule = (name) => {
    if (!/^(?:\.\/|@\/lib\/)[\w/-]+(?:\.ts)?$/.test(name))
      throw Error("Dependencia no prevista: " + name);
    return require(
      "../lib/" +
        name.replace(/^(?:\.\/|@\/lib\/)/, "").replace(/\.ts$/, "") +
        ".ts",
    );
  };
  new Function("exports", "require", ...Object.keys(bindings), js)(
    exports,
    localModule,
    ...Object.values(bindings),
  );
  return exports;
}
async function pages() {
  const email = "prueba@example.test",
    clinicName = "Ensayo";
  const portada = render(source("lib/portada-page.ts"));
  const pass = render(source("lib/passkey-pages.ts"));
  const intake = source("app/api/ingreso-paciente/route.ts"),
    sign = source("app/api/firmar/route.ts"),
    confirm = source("app/api/confirmar/route.ts");
  const form = render(
    part(intake, "import { PHONE_COUNTRIES", "import { queueIntakeReceipt") +
      part(intake, "import { COMUNAS", "export const runtime") +
      part(intake, "const headers", "async function activeLink") +
      part(intake, "function page(", "export async function GET") +
      "export function intake(){" +
      part(
        intake.slice(intake.indexOf("export async function GET")),
        "const input =",
        "export async function POST",
      ),
  );
  const consent = render(
    part(sign, "import {\n  SIGN_ACCEPTANCE", "import { sendSignedCopy") +
      part(sign, "const esc =", "async function resolve") +
      part(sign, "const SECTIONS", "export async function GET") +
      'export function consent(doc,patient){const clinic="Ensayo",content=JSON.parse(doc.content);' +
      part(sign, "const section =", "export async function POST"),
  );
  const cita = render(
    part(confirm, "const esc =", "async function resolve") +
      part(confirm, "const button =", "async function resolveWhatsApp") +
      'export function appointment(){const token="ensayo",decline=true,found={clinic:"Ensayo",reminder:{start_at:"2026-12-21T13:00:00Z"}};' +
      part(
        confirm,
        'const btn = (answer: string, label: string, primary: boolean) => button("t"',
        "export async function POST",
      ),
    { whenParts: require("../lib/appointment-mail.ts").whenParts },
  );
  const worker = source("worker.ts");
  const auth = render(
    part(worker, "function escapeHtml(", "function securePageHeaders") +
      "export {consentPage};export function emailPage(googleHref,emailAction,headers){" +
      part(
        worker.slice(worker.indexOf("function mcpOAuthSignInPage")),
        "return new Response(",
        "async function legacyAuthorizeIdentity",
      ),
  );
  const old = source("workers/patient-intake/worker.mjs");
  const legacy = render(
    part(old, "function escapeHtml(", "async function hashToken") +
      part(old, "function page(", "async function getForm") +
      "export function form(){" +
      part(
        old.slice(old.indexOf("async function getForm")),
        "const input =",
        "async function submitForm",
      ),
    { responseHeaders: {}, chileToday: () => "2026-12-21" },
  );
  return [
    ["Portada", portada.portadaPage()],
    ["Cierre compartido", portada.sharedLogoutPage()],
    [
      "Invitación",
      render(source("lib/invite-page.ts")).invitePage({
        kind: "pendiente",
        clinicName,
        inviterName: "Prueba",
        role: "admin",
        email,
        expiresAt: "2030-01-01",
      }),
    ],
    ["Contacto público", render(source("lib/public-pages.ts")).contactPage({})],
    [
      "Código de acceso",
      render(source("lib/login-code.ts")).loginCodePage(email),
    ],
    ["Acceso por dispositivo", pass.passkeyLoginPage()],
    ["Activación en dispositivo", pass.passkeyActivatePage()],
    [
      "Consentimiento de acceso",
      auth.consentPage(
        {
          clientName: "Prueba",
          redirectHost: "example.test",
          scope: ["dental:access", "offline_access"],
        },
        "ensayo",
        "Prueba",
      ),
    ],
    ["Correo de acceso", await auth.emailPage("#", "#", {}).text()],
    ["Ingreso de paciente", await form.intake().text()],
    ["Formulario de ingreso anterior", await legacy.form().text()],
    [
      "Firma de documento",
      await consent
        .consent(
          { content: "{}", createdByName: "Prueba", verifyToken: "prueba" },
          { name: "Paciente de ensayo", rut: "PAS:TEST000" },
        )
        .text(),
    ],
    ["Confirmación de cita", await cita.appointment().text()],
  ];
}
exports.pages = pages;
if (require.main === module)
  pages().then((list) =>
    console.log(list.map(([title, html]) => [title, html.length])),
  );

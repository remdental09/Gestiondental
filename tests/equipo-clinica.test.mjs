import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canChangeBudget, canChangeEvolution, canEditClinic, canManageTeam, checkInvite, checkRoleChange, chooseSpace, evolutionAuthor, inviteExpiry,
  chooseSpaceForEntry, clinicDisplayName, parseEntry, inviteEmail, inviteMessage, isExpired, visibleStatus, MAX_MEMBERS,
  inviteLink, parseInviteRef, inviteCookieValue, readInviteCookie, INVITE_PATH,
} from "../lib/clinic-team.ts";
import { invitePage } from "../lib/invite-page.ts";

const NOW = new Date("2026-11-16T12:00:00Z");
const TITULAR = "titular-owner-0001";
const COLEGA = "email:colega-0002";
const CLINICA_B = "otra-clinica-0003";
const member = (over = {}) => ({
  clinicId: TITULAR, email: "colega@gmail.com", role: "dentista", status: "activa", invitedBy: TITULAR,
  invitedAt: "2026-11-01T00:00:00Z", expiresAt: "2026-11-15T00:00:00Z", acceptedAt: "2026-11-02T00:00:00Z", revokedAt: null, memberId: COLEGA, name: "", ...over,
});

test("invitar: exige correo válido y rol conocido; por omisión, dentista", () => {
  const ctx = { inviterEmail: "titular@gmail.com", existing: [], now: NOW };
  assert.deepEqual(checkInvite({ email: "  Colega@Gmail.com " }, ctx), { ok: true, email: "colega@gmail.com", role: "dentista" });
  assert.equal(checkInvite({ email: "colega@gmail.com", role: "admin" }, ctx).ok, true);
  for (const email of ["", "sin-arroba", "a@b", 42, null]) assert.equal(checkInvite({ email }, ctx).ok, false, String(email));
  assert.equal(checkInvite({ email: "colega@gmail.com", role: "tecnico" }, ctx).ok, false);
  assert.equal(checkInvite({ email: "colega@gmail.com", role: "titular" }, ctx).ok, false);
});

test("invitar: no a uno mismo, no duplica activos ni pendientes vigentes; una vencida se puede volver a invitar", () => {
  const base = { inviterEmail: "titular@gmail.com", now: NOW };
  assert.equal(checkInvite({ email: "TITULAR@gmail.com" }, { ...base, existing: [] }).ok, false);
  assert.equal(checkInvite({ email: "colega@gmail.com" }, { ...base, existing: [member()] }).ok, false);
  const pendiente = member({ status: "invitada", expiresAt: "2026-11-20T00:00:00Z", acceptedAt: null });
  assert.equal(checkInvite({ email: "colega@gmail.com" }, { ...base, existing: [pendiente] }).ok, false);
  const vencida = member({ status: "invitada", expiresAt: "2026-11-10T00:00:00Z", acceptedAt: null });
  assert.equal(checkInvite({ email: "colega@gmail.com" }, { ...base, existing: [vencida] }).ok, true);
  for (const status of ["revocada", "rechazada"]) assert.equal(checkInvite({ email: "colega@gmail.com" }, { ...base, existing: [member({ status })] }).ok, true, status);
});

test("invitar: tope de miembros abiertos", () => {
  const existing = Array.from({ length: MAX_MEMBERS }, (_, i) => member({ email: `p${i}@gmail.com` }));
  assert.equal(checkInvite({ email: "nuevo@gmail.com" }, { inviterEmail: "t@gmail.com", existing, now: NOW }).ok, false);
});

test("las invitaciones vencen a los 14 días y se muestran como vencidas", () => {
  const expires = inviteExpiry(NOW);
  assert.equal(Date.parse(expires) - NOW.getTime(), 14 * 86_400_000);
  const inv = { status: "invitada", expiresAt: "2026-11-16T11:59:59Z" };
  assert.equal(isExpired(inv, NOW), true);
  assert.equal(visibleStatus(inv, NOW), "vencida");
  assert.equal(isExpired({ status: "activa", expiresAt: "2020-01-01T00:00:00Z" }, NOW), false, "una membresía activa no vence");
});

test("espacio: sin membresías se trabaja en el propio", () => {
  assert.deepEqual(chooseSpace(COLEGA, [], null), { spaceId: COLEGA, role: "titular", clinicId: null });
  assert.deepEqual(chooseSpace(COLEGA, [], TITULAR), { spaceId: COLEGA, role: "titular", clinicId: null }, "una cookie sin membresía no abre una clínica ajena");
});

test("espacio: quien aceptó entra a la clínica, salvo que haya elegido su espacio personal", () => {
  const active = [member()];
  assert.deepEqual(chooseSpace(COLEGA, active, null), { spaceId: TITULAR, role: "dentista", clinicId: TITULAR });
  assert.deepEqual(chooseSpace(COLEGA, active, TITULAR), { spaceId: TITULAR, role: "dentista", clinicId: TITULAR });
  assert.equal(chooseSpace(COLEGA, active, COLEGA).spaceId, COLEGA);
});

test("espacio: una cookie de una clínica de la que ya no es miembro vuelve al espacio personal", () => {
  assert.equal(chooseSpace(COLEGA, [member()], CLINICA_B).spaceId, COLEGA);
  assert.equal(chooseSpace(COLEGA, [], TITULAR).spaceId, COLEGA, "revocado: pierde el acceso en la siguiente solicitud");
});

test("espacio: con varias clínicas, entra a la última aceptada; el rol es el de esa clínica", () => {
  const active = [member(), member({ clinicId: CLINICA_B, role: "admin", acceptedAt: "2026-11-10T00:00:00Z" })];
  assert.deepEqual(chooseSpace(COLEGA, active, null), { spaceId: CLINICA_B, role: "admin", clinicId: CLINICA_B });
  assert.equal(chooseSpace(COLEGA, active, TITULAR).role, "dentista");
});

test("espacio: una fila que apunta al propio espacio no cambia el rol de titular", () => {
  assert.deepEqual(chooseSpace(COLEGA, [member({ clinicId: COLEGA, role: "dentista" })], null), { spaceId: COLEGA, role: "titular", clinicId: null });
});

test("permisos: titular y administrador gestionan el equipo y el perfil de la clínica; el dentista no", () => {
  assert.equal(canManageTeam("titular"), true);
  assert.equal(canManageTeam("admin"), true);
  assert.equal(canManageTeam("dentista"), false);
  assert.equal(canEditClinic("dentista"), false);
});

test("autoría: solo quien escribió una evolución la cambia; las antiguas son del titular", () => {
  assert.equal(evolutionAuthor(null, TITULAR), TITULAR);
  assert.equal(canChangeEvolution(null, TITULAR, TITULAR), true);
  assert.equal(canChangeEvolution(null, TITULAR, COLEGA), false);
  assert.equal(canChangeEvolution(COLEGA, TITULAR, COLEGA), true);
  assert.equal(canChangeEvolution(COLEGA, TITULAR, TITULAR), false, "ni el titular cambia la evolución de un colega");
});

test("cambio de rol: solo roles válidos y personas aún en el equipo", () => {
  assert.deepEqual(checkRoleChange(member(), "admin"), { ok: true, role: "admin" });
  assert.equal(checkRoleChange(member(), "titular").ok, false);
  assert.equal(checkRoleChange(member({ status: "revocada" }), "admin").ok, false);
});

test("el mensaje de invitación lleva el enlace de la invitación y el correo con que hay que entrar", () => {
  const link = inviteLink("https://speakdent.cl", TITULAR, "Asistente@Gmail.com");
  const text = inviteMessage({ clinicName: "Clínica Sonrisa", inviterName: "Dr. Luis Rodríguez", link, invitedEmail: "asistente@gmail.com", role: "asistente" });
  assert.ok(text.includes("Clínica Sonrisa") && text.includes(link) && text.includes("asistente@gmail.com"));
  assert.match(text, /trabajar en Clínica Sonrisa como asistente/);
  assert.match(text, /sin crear una cuenta aparte/);
  assert.ok(!/token|codigo=|código=/.test(text));
  assert.ok(inviteMessage({ clinicName: "", inviterName: "", link, invitedEmail: "x@y.cl", role: "dentista" }).includes("atender pacientes de nuestra clínica"));
});

test("enlace de invitación: va a /invitacion con la clínica y el correo; la cookie guarda lo mismo y rechaza basura", () => {
  const link = inviteLink("https://speakdent.cl/", "email:abc123", " Ana@Clinica.CL ");
  assert.equal(link, `https://speakdent.cl${INVITE_PATH}?c=email%3Aabc123&e=ana%40clinica.cl`);
  const url = new URL(link);
  const ref = parseInviteRef(url.searchParams.get("c"), url.searchParams.get("e"));
  assert.deepEqual(ref, { clinicId: "email:abc123", email: "ana@clinica.cl" });
  assert.deepEqual(readInviteCookie(inviteCookieValue(ref)), ref);
  for (const [c, e] of [["", "a@b.cl"], ["x", "sin-arroba"], [null, "a@b.cl"], ["a|b", "a@b.cl"], ["a b", "a@b.cl"]]) assert.equal(parseInviteRef(c, e), null, `${c} ${e}`);
  assert.equal(readInviteCookie("%E0%A4%A"), null);
  assert.equal(readInviteCookie(undefined), null);
});

test("página de invitación: sin «Comenzar gratis» ni «Entrar a mi consulta»; correo fijo, Google o código, siempre puerta de clínica", () => {
  const html = invitePage({ kind: "pendiente", clinicName: "Clínica <Norte>", inviterName: "Dr. Luis", role: "asistente", email: "ana@clinica.cl", expiresAt: "2026-12-25T12:00:00Z" });
  assert.match(html, /Clínica &#60;Norte&#62;/, "escapa el nombre de la clínica");
  assert.match(html, /como <strong>asistente<\/strong>/);
  assert.match(html, /href="\/auth\/google\?entrada=clinica&amp;correo=ana%40clinica\.cl"/, "Google con el correo sugerido y puerta de clínica");
  assert.match(html, /<input type="hidden" name="correo" value="ana@clinica\.cl"><input type="hidden" name="entrada" value="clinica">/, "el código va al correo invitado, sin escribirlo");
  assert.match(html, /No tienes que crear una cuenta ni una consulta propia/);
  assert.doesNotMatch(html, /Comenzar gratis|Entrar a mi consulta|<script/);
  const dentist = invitePage({ kind: "pendiente", clinicName: "C", inviterName: "L", role: "dentista", email: "d@c.cl", expiresAt: "2026-12-25T12:00:00Z" });
  assert.match(dentist, /atender pacientes/);
  assert.match(dentist, /sigue aparte/);
  assert.match(invitePage({ kind: "vencida", clinicName: "C", inviterName: "Dr. Luis" }), /ya venció/);
  assert.doesNotMatch(invitePage({ kind: "vencida", clinicName: "C", inviterName: "Dr. Luis" }), /auth\/google/, "vencida: no ofrece entrar");
  assert.match(invitePage({ kind: "no-vigente" }), /ya no está vigente/);
});

const worker = readFileSync(new URL("../worker.ts", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
const equipo = readFileSync(new URL("../app/api/equipo/route.ts", import.meta.url), "utf8");

test("worker: el espacio sale de la membresía en la base y las cabeceras entrantes se borran", () => {
  assert.ok(worker.includes("activeMemberships(db") && worker.includes("chooseSpaceForEntry("));
  assert.ok(worker.includes("headers.set(ACCESS_OWNER_ID_HEADER, space.spaceId)"));
  assert.ok(worker.includes("headers.set(PERSONAL_ID_HEADER, identity.owner.ownerId)"));
  const clear = worker.slice(worker.indexOf("function clearInboundIdentityHeaders"), worker.indexOf("// ---------- Inicio de sesión"));
  assert.ok(clear.includes("PERSONAL_ID_HEADER") && clear.includes("SPACE_ROLE_HEADER"), "nadie puede inyectar su propio espacio o rol");
  const resolve = worker.slice(worker.indexOf("async function resolveSpace"), worker.indexOf("async function privateAppFetch"));
  assert.ok(resolve.includes("catch") && resolve.includes("return personal"), "si la base falla, se queda en el espacio personal");
});

test("ruta clínica: corregir, anular, eliminar o etiquetar una evolución exige ser su autor", () => {
  for (const action of ["updateEvolution", "annulEvolution", "deleteEvolution", "setEvolutionDiagnoses"]) {
    const start = route.indexOf(`action === "${action}"`);
    const block = route.slice(start, route.indexOf("if (action ===", start + 20));
    assert.ok(block.includes("mayChangeEvolution(ownerId, evolutionId)") && block.includes("403"), action);
  }
  const add = route.slice(route.indexOf('action === "addNote"'), route.indexOf('action === "updateEvolution"'));
  assert.ok(add.includes("db.batch([db.insert(evolutions)") && add.includes("(await authorStatement(db, ownerId)).statement]"), "el autor va en el mismo batch que la evolución");
  assert.equal(route.split("(await authorStatement(db, ownerId)).statement]").length - 1, 3, "nueva, reemplazo al anular y reemplazo al eliminar");
  assert.ok(route.includes("evolutionId: sql`last_insert_rowid()`"));
});

test("API de equipo: solo administradores invitan, revocan o cambian roles; aceptar exige una invitación vigente a su correo", () => {
  assert.ok(equipo.includes('if (!manage) return fail("Solo un administrador puede invitar.", 403)'));
  assert.ok(equipo.includes('if (!manage) return fail("Solo un administrador puede cambiar el equipo.", 403)'));
  assert.ok(equipo.includes("membershipsOf(db, myEmail)") && equipo.includes("isExpired(invite, now)"));
  assert.ok(equipo.includes('m.status === "activa"') && equipo.includes("No perteneces a ese espacio."));
  const accept = equipo.slice(equipo.indexOf('if (action === "aceptar" || action === "rechazar")'));
  assert.ok(accept.indexOf('if (!(await loadProfile(personalId)') < accept.indexOf("acceptInvite("), "el servidor exige un perfil profesional antes de activar la membresía");
  assert.ok(equipo.includes("const profile = m.memberId ? await loadProfile(m.memberId)") && equipo.includes('specialty: profile?.specialty || ""'), "el equipo obtiene la especialidad del perfil personal existente");
  const panel = readFileSync(new URL("../components/equipo-panel.tsx", import.meta.url), "utf8");
  assert.ok(panel.includes(">Identificarme<") && panel.includes("<ProfileDialog"), "el invitado puede completar su perfil antes de aceptar");
  assert.ok(panel.includes("m.specialty ? ` · ${m.specialty}`"), "la clínica puede identificar la especialidad del miembro");
});

test("conexiones compartidas (Drive, calendarios, correo de citas, envío de agenda): solo titular o administrador las cambia", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const path of ["../app/api/drive/connect/route.ts", "../app/api/drive/callback/route.ts"]) assert.ok(read(path).includes("if (!managesSpace(user))"), path);
  assert.ok(read("../app/api/calendar/route.ts").includes('(body?.action === "setCalendar" || body?.action === "remove") && !managesSpace(user)'));
  const mail = read("../app/api/appointment-mail/route.ts");
  for (const fn of ["PUT", "DELETE"]) {
    const start = mail.indexOf(`export async function ${fn}`);
    assert.ok(mail.slice(start, mail.indexOf("export async function", start + 10) >>> 0 || undefined).includes("managesSpace(user)"), fn);
  }
  const digest = read("../app/api/agenda-digest/route.ts");
  const put = digest.slice(digest.indexOf("export async function PUT"), digest.indexOf("export async function POST"));
  assert.ok(put.includes("managesSpace(user)"));
});

test("perfil, aranceles y PDF del presupuesto son de cada profesional; el perfil de la clínica lo cambia un administrador", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.ok(read("../app/api/profile/route.ts").includes("loadProfile(personalIdOf(user))"));
  assert.ok(read("../app/api/aranceles/route.ts").includes("personalIdOf(viewer)"));
  assert.ok(read("../app/api/aranceles/custom/route.ts").includes("personalIdOf(viewer)"));
  assert.ok(read("../app/api/clinica/route.ts").includes("canEditClinic(spaceRoleOf(user))"));
  assert.ok(read("../app/api/importar-plataforma/route.ts").includes("canManageTeam(spaceRoleOf(viewer))"));
});

test("interfaz: la evolución de otro profesional muestra su autor y no ofrece editar ni eliminar", () => {
  const history = readFileSync(new URL("../components/evolution-history.tsx", import.meta.url), "utf8");
  assert.ok(history.includes('note.mine === false && <p') && history.includes('data-testid="note-author"'));
  assert.ok(history.includes("{note.mine !== false && <div"));
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("<ClinicSpaceBar prepareSpaceChange={prepareBudgetSpaceChange}/>") && page.includes("<EquipoPanel/>"));
});

test("revisión: panel de desarrollador por id personal; importar desde Drive y enviar la agenda solo administradores; transcripción por persona", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const path of ["../app/api/mejora/route.ts", "../app/api/auditoria/route.ts"]) assert.ok(read(path).includes("personalIdOf(user) !== owner || user.userId !== owner"), path);
  const drive = route.slice(route.indexOf('action === "previewDriveRecords" || action === "importDriveRecords"'));
  assert.ok(drive.slice(0, 300).includes("canManageTeam(spaceRoleOf(importer))"));
  const digest = read("../app/api/agenda-digest/route.ts");
  const post = digest.slice(digest.indexOf("export async function POST"));
  assert.ok(post.includes("if (!managesSpace(user))"));
  assert.ok(read("../app/api/audio-transcription/route.ts").includes("const owner = personalIdOf(user);"));
  const mail = read("../app/budget-mail.ts");
  assert.ok(mail.includes("professionalId === ownerId ? profile?.clinicName : space?.clinicName"), "nombre de clínica del espacio en PDF y correo");
});

test("presupuesto: queda a nombre de quien lo armó (p. ej. el ortodoncista invitado), lo descargue o envíe quien sea", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const create = route.slice(route.indexOf('action === "addBudget"'), route.indexOf('action === "updateBudget"'));
  assert.ok(create.includes("const insert=db.insert(budgets)") && create.includes("const author=(await budgetAuthorStatement(db,ownerId)).statement") && create.includes("const receipt=db.insert(budgetCreationRequests)") && create.includes("db.batch([insert,author,receipt])") && create.includes("db.batch([guard,insert,author,receipt])"), "autor y presupuesto se guardan en el mismo batch, con recibo si hay clave");
  assert.ok(route.includes("budgetId: sql`last_insert_rowid()`"));
  const mail = read("../app/budget-mail.ts");
  assert.ok(mail.includes("await budgetAuthorOf(") && mail.includes("const professionalId = author || ownerId;"), "PDF con el autor; los antiguos, del titular");
  assert.ok(mail.includes("No pude confirmar qué profesional armó este presupuesto"), "si la lectura falla, no firma con otro profesional");
  assert.ok(!read("../app/api/presupuesto/enviar/route.ts").includes("personalIdOf"), "enviar: no usa a quien envía");
  // En la descarga tampoco decide quien la pide; solo la vista previa (POST) lo usa, y únicamente para saber si el borrador de diseño aplica.
  const pdfRoute = read("../app/api/presupuesto/pdf/route.ts");
  assert.equal(pdfRoute.split("personalIdOf(").length - 1, 1, "una sola vez");
  assert.ok(pdfRoute.indexOf("personalIdOf(") > pdfRoute.indexOf("export async function POST"), "solo dentro de la vista previa");
  assert.ok(mail.includes("formatForPdf(format, draft, professionalId)"), "el borrador solo aplica si quien mira es el autor");
  assert.ok(read("../components/budget-plan.tsx").includes("Presupuesto de ${budget.authorName}"));
});

test("presupuesto: lo modifican quien lo armó y el dueño de la clínica (o sus administradores), no otro dentista invitado", () => {
  const ORTODONCISTA = "email:ortodoncista-0004";
  assert.equal(canChangeBudget(ORTODONCISTA, TITULAR, ORTODONCISTA, "dentista"), true, "el ortodoncista modifica el suyo");
  assert.equal(canChangeBudget(ORTODONCISTA, TITULAR, TITULAR, "titular"), true, "el dueño modifica el del ortodoncista");
  assert.equal(canChangeBudget(ORTODONCISTA, TITULAR, COLEGA, "admin"), true, "un administrador nombrado por el dueño también");
  assert.equal(canChangeBudget(ORTODONCISTA, TITULAR, COLEGA, "dentista"), false, "otro invitado no");
  assert.equal(canChangeBudget(null, TITULAR, ORTODONCISTA, "dentista"), false, "los antiguos son del dueño");
  assert.equal(canChangeBudget(null, TITULAR, TITULAR, "titular"), true);
  for (const action of ["updateBudget", "selectBudgetAlternative"]) {
    const start = route.indexOf(`action === "${action}"`);
    const block = route.slice(start, route.indexOf("if (action ===", start + 20));
    assert.ok(block.includes(".editable) return error(NOT_BUDGET_OWNER, 403)"), action);
  }
  const plan = readFileSync(new URL("../components/budget-plan.tsx", import.meta.url), "utf8");
  assert.ok(plan.includes("onEdit && budget.editable !== false") && plan.includes("onSelectPrimary && budget.editable !== false"));
});

test("la invitación se envía sola por correo desde el Gmail conectado, con un botón a su página, y nunca bloquea si falla", () => {
  const link = inviteLink("https://speakdent.cl", TITULAR, "asistente@gmail.com");
  const mail = inviteEmail({ clinicName: "Clínica <Norte>", inviterName: "Dr(a). Ana Pérez", link, invitedEmail: "asistente@gmail.com", role: "asistente" });
  assert.match(mail.subject, /Dr\(a\)\. Ana Pérez te invitó a trabajar como asistente en Clínica <Norte>/);
  assert.match(mail.text, /Entra con este correo: asistente@gmail\.com/);
  assert.match(mail.text, /la invitación se acepta sola/);
  assert.match(mail.text, /No tienes que crear una cuenta ni una consulta propia/);
  assert.doesNotMatch(mail.text + mail.html, /Entrar a mi consulta|tu consulta personal/, "a una asistente no se le habla de una consulta propia");
  assert.ok(mail.html.includes(`href="${link.replace(/&/g, "&amp;")}"`) && mail.html.includes(">Aceptar invitación</a>"), "un solo botón a la página de la invitación");
  assert.match(mail.html, /Clínica &lt;Norte&gt;/, "el HTML escapa el nombre de la clínica");
  assert.doesNotMatch(mail.html, /token|codigo=|code=/i, "el enlace no es una llave: el acceso lo da el correo invitado");
  const dentist = inviteEmail({ clinicName: "Clínica Norte", inviterName: "Dr. Luis", link, invitedEmail: "colega@gmail.com", role: "dentista" });
  assert.match(dentist.subject, /te invitó a Clínica Norte en SpeakDent/);
  assert.match(dentist.text, /atender pacientes de Clínica Norte como dentista/);
  assert.match(dentist.text, /sigue aparte/);

  const route = readFileSync(new URL("../app/api/equipo/route.ts", import.meta.url), "utf8");
  assert.match(route, /const mail = await mailInvite\(clinicId, personalId, checked\.email/);
  assert.match(route, /const mail = await mailInvite\(clinicId, personalId, email, target\.role/, "renovar también reenvía el correo");
  assert.match(route, /upsertInvite\(.*\);\n\s+const inviter = .*\n\s+const mail = await mailInvite/, "la invitación se guarda antes de intentar el correo");
  assert.match(route, /catch \(error\) \{\n\s+return \{ sent: false, to, reason: "error"/, "un fallo de Gmail no rompe la invitación");
  const panel = readFileSync(new URL("../components/equipo-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /invite-mail-sent/);
  assert.match(panel, /invite-mail-none/);
  assert.match(panel, /copy-invite-link/, "el administrador puede copiar el enlace para WhatsApp");
});

test("entrada por el enlace: se acepta sola si el correo coincide, avisa si no, y asistente/recepción no ven «Mi consulta»", () => {
  const route = readFileSync(new URL("../app/api/equipo/route.ts", import.meta.url), "utf8");
  assert.match(route, /match: link\.email === me/, "el servidor compara el correo de la sesión con el invitado");
  assert.match(route, /\[spaceCookie\(target\), clearInviteCookie\]/, "al aceptar se olvida la invitación del enlace");
  const panel = readFileSync(new URL("../components/equipo-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /invite-wrong-email/);
  assert.match(panel, /act\(\{ action: "aceptar", clinicId: target\.clinicId \}\)/, "aceptación automática");
  assert.match(panel, /!noPersonal && <a href="\/auth\/entrada\?tipo=personal"/, "la puerta de clínica no ofrece consulta propia a roles de apoyo");
  assert.match(panel, /!support\(state\.space\.role\) && !state\.supportOnly/);
  const inviteRoute = worker.slice(worker.indexOf("async function inviteRoute"), worker.indexOf("function portadaResponse") > worker.indexOf("async function inviteRoute") ? worker.indexOf("function portadaResponse") : undefined);
  assert.ok(inviteRoute.includes("parseInviteRef(") && inviteRoute.includes("INVITE_COOKIE") && inviteRoute.includes("PORTADA_CSP"));
  assert.match(worker, /path === INVITE_PATH && \(request\.method === "GET"/, "la página de invitación se abre sin sesión");
  const switchEntry = worker.slice(worker.indexOf("async function switchEntry"), worker.indexOf("async function isSupportMember"));
  assert.ok(switchEntry.includes("isSupportMember(") && switchEntry.includes('entryCookie("clinica")'), "recepción y asistente no pasan a una consulta personal");
});

test("dos puertas: la consulta personal y la clínica no se abren por la misma entrada", () => {
  const active = [member()];
  assert.equal(parseEntry(undefined), "personal");
  assert.equal(parseEntry("algo"), "personal");
  assert.equal(parseEntry("clinica"), "clinica");
  assert.deepEqual(chooseSpaceForEntry(COLEGA, active, TITULAR, "personal"), { spaceId: COLEGA, role: "titular", clinicId: null });
  assert.deepEqual(chooseSpaceForEntry(COLEGA, active, null, "clinica"), { spaceId: TITULAR, role: "dentista", clinicId: TITULAR });
  assert.equal(chooseSpaceForEntry(COLEGA, active, COLEGA, "clinica").spaceId, TITULAR, "en la puerta de clínica no se cuela la consulta personal");
  assert.equal(chooseSpaceForEntry(COLEGA, [], null, "clinica").spaceId, COLEGA, "sin clínica activa no se abre un espacio ajeno");
});

test("nombre de la clínica: si no tiene, «Clínica de <titular>», nunca solo el nombre de una persona", () => {
  assert.equal(clinicDisplayName("Centro Dental Norte", "Dr(a). Ana"), "Centro Dental Norte");
  assert.equal(clinicDisplayName("  ", "Dr(a). Luis Paul Rodríguez Murga"), "Clínica de Dr(a). Luis Paul Rodríguez Murga");
  assert.equal(clinicDisplayName(null, ""), "Clínica");
  const panel = readFileSync(new URL("../components/equipo-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /clinic-entry-gate/, "entrada de clínica sin clínica activa: pantalla que solo ofrece invitaciones o ir a la consulta");
  assert.match(panel, /clinic-entry-badge/, "en la clínica, barra fija con su nombre y el rol");
});

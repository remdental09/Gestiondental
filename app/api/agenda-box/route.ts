import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { agendaActionDenied, statusDenied } from "@/lib/role-policy";
import { recordEvent } from "@/app/account-events";
import { listBoxes } from "@/app/box-db";
import { editBlock, addBlock, createBoxAppointment, deleteSchedule, getActiveBlock, listBlocks, listSchedules, loadBoxAppointments, removeBlock, saveSchedule, setBoxStatus, skipBlockOccurrence, updateBoxAppointment } from "@/app/agenda-box-db";
import { isIsoDay, addDays } from "@/lib/agenda-box";
import { syncAgendaBlock } from "@/app/agenda-block-google";
import { afterResponse } from "@/app/after-response";
import { isAttendanceStatus } from "@/lib/dashboard";
import { ownerSeedOf } from "@/app/professional-owner";
import { listProfessionals } from "@/app/professionals-db";
import { professionalForEmail } from "@/lib/professionals";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD → box, horarios, bloqueos, citas (con estado) y pacientes para el buscador. */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
  if (!isIsoDay(from) || !isIsoDay(to) || to < from || to > addDays(from, 41)) return fail("Rango de fechas no válido.");
  // Lo movido en Google se trae antes de mostrar (como máximo cada 2 minutos; nunca bloquea la vista).
  const { syncAppEventsFromGoogle } = await import("@/app/drive-oauth");
  await syncAppEventsFromGoogle(user.userId, { onDemand: true }).catch(() => []);
  const seed = await ownerSeedOf(user);
  const professionals = await listProfessionals(user.userId, seed); // primero: enlaza nombres escritos a mano con la lista
  const [boxes, schedules, blocks, appointments] = await Promise.all([listBoxes(user.userId), listSchedules(user.userId), listBlocks(user.userId, from, to), loadBoxAppointments(user.userId, from, to)]);
  const { db } = await import("@/app/box-db");
  const patients = (await db()?.prepare("SELECT id, name, rut, phone FROM patients WHERE owner_id = ? ORDER BY name LIMIT 3000").bind(user.userId).all<{ id: number; name: string; rut: string | null; phone: string }>())?.results ?? [];
  const owner = professionals.find(p => p.isOwner && p.active) ?? professionals.find(p => p.active);
  return Response.json({ boxes, schedules, blocks, appointments, patients, professionals, professional: owner?.name ?? seed.name, defaultProfessionalId: owner?.id ?? null, myProfessionalId: professionalForEmail(professionals, user.email) }, { headers });
}

const idOf = (value: unknown) => { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : null; };

/**
 * POST {action}:
 * «cita» {patientId | newPatient{name,phone}, day, time, minutes, boxId, reason, professionalId?} · «mover» {id, boxId?, time?, day?, minutes?, professionalId?}
 * «estado» {source:"app"|"cal", id, status} · «bloquear» {boxId, day, start, end, repeat, until, reason, note} · «quitarBloqueo» {id, occurrenceDay?, unlockReason?}
 * «horario» {id?, boxId, professionalId, weekdays[], start, end, validFrom, validTo, blockMinutes} · «borrarHorario» {id}
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return fail("Solicitud no válida."); }
  const owner = user.userId;
  const role = spaceRoleOf(user);
  const denied = agendaActionDenied(role, body.action) ?? (body.action === "estado" ? statusDenied(role, body.status) : null);
  if (denied) return fail(denied, 403);
  const response = await runAction(user, owner, body);
  // La explicación pertenece al retiro, nunca al motivo original ni a las otras fechas.
  const unlockReason = body.action === "quitarBloqueo" && typeof body.unlockReason === "string"
    ? body.unlockReason.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (response.ok && AGENDA_AUDIT[String(body.action)]) await recordEvent(user, AGENDA_AUDIT[String(body.action)], body.id ?? body.patientId ?? "", { ...(unlockReason ? { unlockReason } : {}), ...(typeof body.status === "string" ? { status: body.status } : {}), ...(body.day ? { day: body.day } : {}), ...(body.occurrenceDay ? { occurrenceDay: body.occurrenceDay } : {}), ...(body.time ? { time: body.time } : {}), ...(body.boxId !== undefined ? { boxId: body.boxId } : {}), ...(body.professionalId !== undefined ? { professionalId: body.professionalId } : {}) });
  return response;
}

/** El bloqueo ya está guardado: Google se actualiza después de responder y, si falla, lo reintenta su cola. */
async function blockToGoogle(owner: string, id: number) {
  const job = syncAgendaBlock(owner, id).catch(() => "pendiente" as const), retain = await afterResponse();
  if (!retain) return job;
  retain(job);
  return "pendiente" as const;
}

const AGENDA_AUDIT: Record<string, string> = { cita: "cita.crear", mover: "cita.mover", estado: "cita.estado", editarBloqueo: "agenda.editarBloqueo", bloquear: "agenda.bloquear", quitarBloqueo: "agenda.desbloquear", horario: "agenda.horario", borrarHorario: "agenda.horario" };

async function runAction(user: NonNullable<Awaited<ReturnType<typeof getChatGPTUser>>>, owner: string, body: Record<string, unknown>): Promise<Response> {
  switch (body.action) {
    case "cita": {
      const result = await createBoxAppointment(owner, body as never, await ownerSeedOf(user));
      return result.ok ? Response.json({ appointment: result.appointment, calendar: result.calendar }, { status: 201, headers }) : fail(result.error);
    }
    case "mover": {
      const id = idOf(body.id);
      if (!id) return fail("Cita no válida.");
      const result = await updateBoxAppointment(owner, id, { boxId: body.boxId, time: body.time, day: body.day, minutes: body.minutes, professionalId: body.professionalId }, { retain: await afterResponse() });
      return result.ok ? Response.json({ ok: true }, { headers }) : fail(result.error);
    }
    case "estado": {
      const id = idOf(body.id);
      const source = body.source === "cal" ? "cal" : body.source === "app" ? "app" : null;
      if (!id || !source || !isAttendanceStatus(body.status)) return fail("Estado no válido.");
      if (!(await setBoxStatus(owner, source, id, body.status))) return fail("Cita no encontrada.", 404);
      if (source === "app" && body.status === "cancelada") {
        const { cancelLinkedAppointmentInGoogle } = await import("@/app/drive-oauth");
        const googleSync = await cancelLinkedAppointmentInGoogle(owner, id, await afterResponse()).catch(() => "error" as const);
        return Response.json({ ok: true, googleSync }, { headers });
      }
      return Response.json({ ok: true }, { headers });
    }
    case "editarBloqueo": {
      const previous=body.previous as import("@/lib/agenda-box").AgendaBlock;
      if(!previous || previous.id!==idOf(body.id))return fail("Selecciona el bloqueo vigente.");
      const result=await editBlock(owner,previous,body);
      if(!result.ok)return fail(result.error,409);
      const googleSync=await blockToGoogle(owner,result.block.id);
      return Response.json({block:result.block,verified:true,googleSync},{headers});
    }
    case "bloquear": {
      const result = await addBlock(owner, body, true);
      if (!result.ok) return fail(result.error);
      const googleSync = await blockToGoogle(owner, result.block.id);
      return Response.json({ block: result.block, googleSync }, { status: 201, headers });
    }
    case "quitarBloqueo": {
      const id = idOf(body.id);
      if (body.occurrenceDay !== undefined) {
        if (!id || !isIsoDay(body.occurrenceDay)) return fail("Fecha de desbloqueo inválida.");
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        if (body.occurrenceDay < today) return fail("No se puede liberar una fecha pasada.");
        const block = await getActiveBlock(owner, id);
        if (!block || !(await skipBlockOccurrence(owner, block, body.occurrenceDay))) return fail("La ocurrencia no está activa o cambió. Actualiza la agenda.", 409);
        const googleSync = await blockToGoogle(owner, id);
        return Response.json({ ok: true, googleSync }, { headers });
      }
      if (!id || !(await removeBlock(owner, id))) return fail("Bloqueo no encontrado.", 404);
      const googleSync = await blockToGoogle(owner, id);
      return Response.json({ ok: true, googleSync }, { headers });
    }
    case "horario": {
      const result = await saveSchedule(owner, body, await ownerSeedOf(user));
      return result.ok ? Response.json({ schedules: result.schedules }, { headers }) : fail(result.error);
    }
    case "borrarHorario": {
      const id = idOf(body.id);
      if (!id) return fail("Horario no válido.");
      return Response.json({ schedules: await deleteSchedule(owner, id) }, { headers });
    }
    default:
      return fail("Acción no válida.");
  }
}

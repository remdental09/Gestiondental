import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { budgetAuthorOf, type TeamDb } from "@/app/clinic-team-db";
import { canChangeBudget } from "@/lib/clinic-team";
import { canUseVoiceBudgetTariffs, clinicalActionDenied } from "@/lib/role-policy";
import { budgetPdfDigest } from "@/lib/budget-document-proof";
import { budgetVersionData, decodeBudgetData } from "@/lib/budget-plans";
import { ensureBudgetDrafts, type DraftDb, type PersistResponse } from "@/lib/budget-draft-engine";
import { DRAFT_OPS, runDraftOperation, type DraftServiceContext } from "@/lib/budget-draft-service";
import { loadVoiceTariffs } from "@/app/voice-tariffs";
import { POST as clinicalPost } from "@/app/api/clinical/route";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
type Row = { id: number; patient_id: number; title: string; items: string; status: string };

/**
 * Motor de borradores de presupuesto en el servidor. Mismas facultades que el profesional autenticado:
 * titular, administrador y dentista (también invitado) de la clínica; recepción y asistente no.
 * El guardado definitivo pasa por /api/clinical (autoría, abonos, papelera, idempotencia), nunca por un atajo.
 */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin || !request.headers.get("content-type")?.includes("application/json")) return json({ ok: false, reason: "request_origin", message: "La solicitud de guardado no superó la validación de origen o formato. Actualiza SpeakDent e inténtalo nuevamente." }, 403);
  const user = await getChatGPTUser();
  const role = user ? spaceRoleOf(user) : null;
  if (!user) return json({ ok: false, reason: "authentication", message: "La sesión de SpeakDent expiró. Inicia sesión nuevamente; el borrador se conserva." }, 401);
  if (!canUseVoiceBudgetTariffs(role) || clinicalActionDenied(role, "addBudget")) return json({ ok: false, reason: "permission", message: "Tu rol no permite preparar presupuestos en esta clínica." }, 403);
  if (Number(request.headers.get("content-length")) > 60000) return json({ ok: false, message: "Solicitud demasiado extensa." }, 413);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.op !== "string" || !DRAFT_OPS.has(body.op)) return json({ ok: false, message: "Operación inválida." }, 400);
  const db = env.DB as unknown as (DraftDb & TeamDb) | undefined;
  if (!db) return json({ ok: false, message: "Base de datos no disponible." }, 503);
  const saving = body.op === "save" || body.op === "compose" && body.save === true;
  const space = user.userId, personal = personalIdOf(user);
  try {
    await ensureBudgetDrafts(db);
    const scope = await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([space, personal])));
    const readRow = (budgetId: number) => db.prepare("SELECT id,patient_id,title,items,status FROM budgets WHERE owner_id=? AND id=?").bind(space, budgetId).first<Row>();
    const ctx: DraftServiceContext = {
      db, owner: { space, user: personal },
      patient: async patientId => db.prepare("SELECT id,name FROM patients WHERE owner_id=? AND id=?").bind(space, patientId).first<{ id: number; name: string }>(),
      budgetSource: async (patientId, budgetId) => {
        const row = await readRow(budgetId);
        if (!row || row.patient_id !== patientId) return null;
        const data = decodeBudgetData(row.items);
        const author = await budgetAuthorOf(db, space, budgetId).catch(() => null);
        return { id: row.id, patientId: row.patient_id, title: row.title, items: data.items, parentBudgetId: data.parentBudgetId,
          version: budgetVersionData({ title: row.title, status: row.status, ...data }), editable: canChangeBudget(author, space, personal, role as never) };
      },
      requireTariff: true,
      tariffs: async () => (await loadVoiceTariffs(personal)).tariffs,
      hasPayments: async (patientId, budgetId) => !!(await db.prepare("SELECT 1 AS x FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=? LIMIT 1").bind(space, patientId, budgetId).first()),
      readBudget: async budgetId => {
        const row = await readRow(budgetId);
        if (!row) return null;
        const data = decodeBudgetData(row.items);
        return { id: row.id, patientId: row.patient_id, title: row.title, items: data.items, parentBudgetId: data.parentBudgetId };
      },
      persist: async input => {
        // Misma ruta que el editor manual: hereda permisos, autoría, protección de abonos e idempotencia del folio.
        const response = await clinicalPost(new Request(new URL("/api/clinical", request.url), { method: "POST", headers: (() => { const headers = new Headers(request.headers); headers.delete("content-length"); return headers; })(), body: JSON.stringify({ ...input, expectedBudgetScope: scope }) }));
        return { status: response.status, body: await response.json().catch(() => ({})) as PersistResponse["body"] };
      },
    };
    const result = await runDraftOperation(body.op, body, ctx);
    return json(result);
  } catch {
    return json({ ok: false, uncertain: saving, message: saving ? "No pude confirmar el guardado. El borrador se conserva; vuelve a pedir guardar para comprobarlo sin duplicar." : "No se pudo acceder a los borradores." }, 503);
  }
}

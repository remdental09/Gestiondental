// «Mi glosario»: lo que el dictado de cada usuario aprendió de sus correcciones. Cada cuenta ve y borra solo lo suyo.
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { json, sameOrigin } from "@/app/followup-http";
import { ensureGlossaryTables, forgetAll, forgetTerm, glossaryEnabled, learnPairs, listTerms, setGlossaryEnabled, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { forgetExpression, readExpressionProfile } from "@/lib/dictation/expression-store";
import { ACTIVATE_AT } from "@/lib/dictation/personal-glossary";

export const runtime = "edge";
export const dynamic = "force-dynamic";

async function context(request?: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return { error: json({ error: "Inicia sesión." }, 401) };
  if (request && !sameOrigin(request)) return { error: json({ error: "Origen no permitido." }, 403) };
  const db = (env as unknown as { DB?: GlossaryDb }).DB;
  if (!db) return { error: json({ error: "Base de datos no disponible." }, 503) };
  await ensureGlossaryTables(db);
  return { db, space:user.userId, owner: personalIdOf(user) };
}

export async function GET() {
  try {
    const ctx = await context();
    if ("error" in ctx) return ctx.error;
    const [terms, enabled, style] = await Promise.all([
      listTerms(ctx.db, ctx.owner), glossaryEnabled(ctx.db, ctx.owner),
      readExpressionProfile(ctx.db, ctx.space, ctx.owner).catch(()=>null),
    ]);
    return json({ terms, enabled, style, activateAt: ACTIVATE_AT });
  } catch { return json({ error: "No se pudo leer tu glosario." }, 500); }
}

/** {pairs:[{heard, written}]}: correcciones hechas a mano en el dictado. Se ignoran si el usuario apagó el aprendizaje. */
export async function POST(request: Request) {
  try {
    const ctx = await context(request);
    if ("error" in ctx) return ctx.error;
    const body = await request.json().catch(() => null) as { pairs?: unknown } | null;
    const pairs = Array.isArray(body?.pairs) ? body.pairs.filter((pair): pair is { heard: string; written: string } => Boolean(pair) && typeof (pair as { heard?: unknown }).heard === "string" && typeof (pair as { written?: unknown }).written === "string") : [];
    if (!pairs.length) return json({ learned: 0, activated: [] });
    if (!(await glossaryEnabled(ctx.db, ctx.owner))) return json({ learned: 0, activated: [], disabled: true });
    return json(await learnPairs(ctx.db, ctx.owner, pairs));
  } catch { return json({ error: "No se pudo guardar la corrección." }, 500); }
}

/** {enabled}: «Aprender de mis correcciones» encendido o apagado. Apagado, tampoco se aplica lo aprendido. */
export async function PUT(request: Request) {
  try {
    const ctx = await context(request);
    if ("error" in ctx) return ctx.error;
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return json({ error: "Falta indicar si se activa." }, 400);
    await setGlossaryEnabled(ctx.db, ctx.owner, body.enabled);
    return json({ enabled: body.enabled });
  } catch { return json({ error: "No se pudo cambiar el ajuste." }, 500); }
}

/** {id} borra una palabra, {all:true} todas las palabras, {style:true} el estilo del espacio actual. */
export async function DELETE(request: Request) {
  try {
    const ctx = await context(request);
    if ("error" in ctx) return ctx.error;
    const body = await request.json().catch(() => null) as { id?: unknown; all?: unknown; style?: unknown } | null;
    if (body?.style === true) { await forgetExpression(ctx.db,ctx.space,ctx.owner); return json({ok:true}); }
    if (body?.all === true) { await forgetAll(ctx.db, ctx.owner); return json({ ok: true }); }
    const id = Number(body?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ error: "Palabra inválida." }, 400);
    await forgetTerm(ctx.db, ctx.owner, id);
    return json({ ok: true });
  } catch { return json({ error: "No se pudo borrar." }, 500); }
}

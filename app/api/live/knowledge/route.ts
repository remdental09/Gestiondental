import { getChatGPTUser, managesSpace } from "@/app/chatgpt-auth";
import { searchKnowledge } from "@/lib/knowledge";
import { runAgentTool } from "@/lib/dictation/agent-tools";

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !managesSpace(user) || request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null) as { query?: unknown; catalog?: unknown } | null;
  if (typeof body?.query !== "string" || !body.query.trim() || body.query.length > 200) return Response.json({ error: "Consulta inválida." }, { status: 400 });
  if (body.catalog !== undefined) {
    const names: Record<string, string> = {prestacion:"buscar_prestacion",diagnostico:"buscar_diagnostico",marca_implante:"buscar_marca_implante",termino:"buscar_termino_odontologico"};
    if (typeof body.catalog !== "string" || !names[body.catalog]) return Response.json({ error: "Catálogo inválido." }, { status: 400 });
    return Response.json({ catalog:body.catalog, result:JSON.parse(runAgentTool(names[body.catalog], JSON.stringify({consulta:body.query}))) }, {headers:{"Cache-Control":"no-store"}});
  }
  return Response.json({ matches: searchKnowledge(body.query, { limit: 6 }) }, { headers: { "Cache-Control": "no-store" } });
}

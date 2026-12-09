import { getChatGPTUser, managesSpace } from "@/app/chatgpt-auth";
import { clinicalRpc, liveNames, liveWrites } from "@/lib/live-clinical";
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !managesSpace(user) || request.headers.get("origin") !== new URL(request.url).origin) return new Response(null,{status:403});
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return new Response(null,{status:400});
  const data = body as {name:string;args:Record<string,unknown>;approved?:boolean};
  if (!liveNames.has(data.name) || !data.args || typeof data.args !== "object" || Array.isArray(data.args)) return new Response(null,{status:400});
  const { offset = 0, ...args } = data.args;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return new Response(null,{status:400});
  if (liveWrites.includes(data.name)) {
    if (data.approved !== true) return new Response(null,{status:409});
    args.confirmed = true;
  }
  const result = await clinicalRpc(user.userId,"tools/call",{name:data.name,arguments:data.name === "list_agenda" ? {...args,offset} : args});
  const value = result.structuredContent ?? result.content;
  const serialized = JSON.stringify(value);
  const output = serialized.length > 6000 ? { fragment: serialized.slice(offset,offset+6000), nextOffset: offset+6000 < serialized.length ? offset+6000 : null } : value;
  return Response.json(output,{headers:{"Cache-Control":"no-store"}});
}

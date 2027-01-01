import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { json, sameOrigin } from "@/app/followup-http";
import { readNizaPreferences, changeNizaPreferences } from "@/app/niza-preferences-db";

export const runtime="edge";
export const dynamic="force-dynamic";
export async function GET() {
  const user=await getChatGPTUser();
  if(!user?.userId) return json({error:"Inicia sesión."},401);
  try { return json({preferences:await readNizaPreferences(user.userId,personalIdOf(user))}); }
  catch { return json({error:"No se pudieron leer las preferencias."},500); }
}
export async function POST(request:Request) {
  const user=await getChatGPTUser();
  if(!user?.userId) return json({error:"Inicia sesión."},401);
  if(!sameOrigin(request)) return json({error:"Origen no permitido."},403);
  const body=await request.json().catch(()=>null) as {action?:unknown;entry?:unknown}|null;
  if(!body||typeof body.action!=="string") return json({error:"Solicitud inválida."},400);
  try { return json({preferences:await changeNizaPreferences(user.userId,personalIdOf(user),body.action,body.entry)}); }
  catch { return json({error:"No se pudieron guardar las preferencias. Revisa los datos o vuelve a intentar."},400); }
}

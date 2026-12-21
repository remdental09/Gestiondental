import { getChatGPTUser, spaceRoleOf, personalIdOf } from "@/app/chatgpt-auth";
import { canUseVoiceBudgetTariffs } from "@/lib/role-policy";
import { loadVoiceTariffs } from "@/app/voice-tariffs";
import { similarTariffs } from "@/lib/budget-one-step";
import { catalogTariffKey, customTariffKey, rankTariffs, tariffMatches, validTariffKey } from "@/lib/arancel-smart";
import type { VoiceTariff } from "@/lib/live-budget";
import { listProtocols } from "@/app/budget-protocols-db";
import { EXAMPLE_PROTOCOLS, instantiateProtocol } from "@/lib/budget-protocols";
export const runtime="edge";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||!canUseVoiceBudgetTariffs(spaceRoleOf(user))||request.headers.get("origin")!==new URL(request.url).origin)return json({error:"Acceso no autorizado."},403);
 const raw:unknown=await request.json().catch(()=>null);
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return json({error:"Solicitud inválida."},400);
 const body=raw as Record<string,unknown>;
 const query=typeof body.query==="string"?body.query.trim().slice(0,180):"";
 if(body.key!==undefined&&!validTariffKey(body.key))return json({error:"Clave inválida."},400);
 try{
  const owner=personalIdOf(user);
  const protocols=body.protocols===true||typeof body.protocolId==="string"?[...(await listProtocols(owner)),...EXAMPLE_PROTOCOLS.map((draft,i)=>({...draft,id:`example:${i}`}))]:null;
  if(body.protocols===true)return json({protocols:protocols??[]});
  const protocol=protocols?.find(p=>p.id===body.protocolId);
  if(body.protocolId!==undefined&&!protocol)return json({error:"Protocolo no encontrado en tu cuenta."},404);
  const {tariffs:all,preferences:prefs}=await loadVoiceTariffs(owner);
  if(protocol){
    const rows=instantiateProtocol(protocol,row=>{
      const key=row.code?catalogTariffKey(row.code):row.customTariffId?customTariffKey(row.customTariffId):null;
      const matches=key?all.filter(item=>item.key===key):all.filter(item=>item.label.trim().toLocaleLowerCase("es")===row.label.trim().toLocaleLowerCase("es"));
      return matches.length===1?{label:matches[0].label,price:matches[0].price}:null;
    });
    return json({protocolId:protocol.id,rows});
  }
  const exact=all.filter(item=>body.key!==undefined?item.key===body.key:query?tariffMatches(query,item.label,item.original,item.key,item.group):item.favorite||item.price!==null);
  // Sin coincidencia literal («corona de zirconio», «resina dos caras») se ofrecen las más parecidas en vez de una lista vacía.
  const similar=!exact.length&&query&&body.key===undefined;
  const rows=similar?similarTariffs(query,all):exact;
  const ranked=similar?rows:rankTariffs(rows,item=>item.key,prefs,item=>item.price);
  const results:VoiceTariff[]=ranked.slice(0,12).map(({key,label,price,unit,favorite})=>({key,label,price,unit,favorite}));
  return json({...(similar&&results.length?{approximate:true}:{}),results,count:ranked.length,more:ranked.length>results.length});
 }catch{return json({error:"No se pudo leer tu arancel personal."},503);}
}

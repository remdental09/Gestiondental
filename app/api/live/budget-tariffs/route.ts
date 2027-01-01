import { getChatGPTUser, spaceRoleOf, personalIdOf } from "@/app/chatgpt-auth";
import { canUseVoiceBudgetTariffs } from "@/lib/role-policy";
import { loadVoiceTariffs } from "@/app/voice-tariffs";
import { tariffPage } from "@/lib/niza-tariff-page";
import { catalogTariffKey, customTariffKey, validTariffKey } from "@/lib/arancel-smart";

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
 const offset=body.offset===undefined?0:body.offset;
 if(typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0)return json({error:"Página inválida."},400);
 const query=typeof body.query==="string"?body.query.trim().slice(0,180):"";
 if(body.key!==undefined&&!validTariffKey(body.key))return json({error:"Clave inválida."},400);
 try{
  const owner=personalIdOf(user);
  const {tariffs:all,preferences:prefs,personalOnly}=body.protocolId===undefined&&body.key===undefined&&body.includeHidden===true?await loadVoiceTariffs(owner,true):await loadVoiceTariffs(owner);
  const protocols=body.protocols===true||typeof body.protocolId==="string"?[...(await listProtocols(owner)),...(personalOnly?[]:EXAMPLE_PROTOCOLS).map((draft,i)=>({...draft,id:`example:${i}`}))]:null;
  if(body.protocols===true)return json({protocols:protocols??[]});
  const protocol=protocols?.find(p=>p.id===body.protocolId);
  if(body.protocolId!==undefined&&!protocol)return json({error:"Protocolo no encontrado en tu cuenta."},404);

  if(protocol){
    const rows=instantiateProtocol(protocol,row=>{
      const key=row.code?catalogTariffKey(row.code):row.customTariffId?customTariffKey(row.customTariffId):null;
      const matches=key?all.filter(item=>item.key===key):all.filter(item=>item.label.trim().toLocaleLowerCase("es")===row.label.trim().toLocaleLowerCase("es"));
      return matches.length===1?{label:matches[0].label,price:matches[0].price}:null;
    });
    return json({protocolId:protocol.id,rows});
  }
  const source=body.key===undefined&&(body.source==="catalog"||body.source==="custom")?body.source:"all";
  const page=tariffPage(all,prefs,query,offset,body.key as string|undefined,body.favorites===true,source);
  if (!personalOnly) return json(page);
  return json({...page,personalOnly:true,...(!page.count ? {message:"Sin coincidencias en Mis prestaciones. Pregunta el valor o déjalo por definir. No repitas la búsqueda."} : {})});
 }catch{return json({error:"No se pudo leer tu arancel personal."},503);}
}

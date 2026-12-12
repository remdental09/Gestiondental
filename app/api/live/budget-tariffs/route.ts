import { getChatGPTUser, spaceRoleOf, personalIdOf } from "@/app/chatgpt-auth";
import { canUseVoiceBudgetTariffs } from "@/lib/role-policy";
import { loadHidden, loadNames, loadPrices, loadTariffPreferences } from "@/app/aranceles-db";
import { listCustom } from "@/app/custom-prestaciones-db";
import { PRESTACIONES, prestacionLabel } from "@/lib/prestaciones-catalog";
import { catalogTariffKey, customTariffKey, effectiveTariffUnit, rankTariffs, tariffMatches, validTariffKey } from "@/lib/arancel-smart";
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
  const [prices,hidden,names,prefs,customs]=await Promise.all([loadPrices(owner),loadHidden(owner),loadNames(owner),loadTariffPreferences(owner),listCustom(owner)]);
  const catalog=PRESTACIONES.filter(item=>!hidden.includes(item.code)).map(item=>{
    const key=catalogTariffKey(item.code),label=names[item.code]??prestacionLabel(item.name);
    return {key,label,price:prices[item.code]??null,unit:effectiveTariffUnit(label,prefs[key]),favorite:!!prefs[key]?.favorite,group:item.group,original:item.name};
  });
  const own=customs.map(item=>{const key=customTariffKey(item.id);return {key,label:item.name,price:item.price,unit:effectiveTariffUnit(item.name,prefs[key]),favorite:!!prefs[key]?.favorite,group:item.specialty,original:item.name};});
  if(protocol){
    const all=[...catalog,...own];
    const rows=instantiateProtocol(protocol,row=>{
      const key=row.code?catalogTariffKey(row.code):row.customTariffId?customTariffKey(row.customTariffId):null;
      const matches=key?all.filter(item=>item.key===key):all.filter(item=>item.label.trim().toLocaleLowerCase("es")===row.label.trim().toLocaleLowerCase("es"));
      return matches.length===1?{label:matches[0].label,price:matches[0].price}:null;
    });
    return json({protocolId:protocol.id,rows});
  }
  const rows=[...catalog,...own].filter(item=>body.key!==undefined?item.key===body.key:query?tariffMatches(query,item.label,item.original,item.key,item.group):item.favorite||item.price!==null);
  const ranked=rankTariffs(rows,item=>item.key,prefs,item=>item.price);
  const results:VoiceTariff[]=ranked.slice(0,12).map(({key,label,price,unit,favorite})=>({key,label,price,unit,favorite}));
  return json({results,count:ranked.length,more:ranked.length>results.length});
 }catch{return json({error:"No se pudo leer tu arancel personal."},503);}
}

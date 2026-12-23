import { readWithSchemaRepair } from "../lib/d1-setup.ts";
import { env } from "cloudflare:workers";
import { ensureFollowup } from "@/app/followup-db";
import { parsePreference, updatePreferences, type Preference } from "@/lib/niza-preferences";

type Statement = { bind(...values:unknown[]):Statement; first<T>():Promise<T|null>; run():Promise<unknown> };
type DB = { prepare(sql:string):Statement };
async function keyFor(person:string) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(person));
  return "niza-personal:"+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
}
function db() { return (env as unknown as {DB:DB}).DB; }
export async function readNizaPreferences(space:string,person:string):Promise<Preference[]> {
  const row = await readWithSchemaRepair(
    async () => db().prepare("SELECT value FROM owner_prefs WHERE owner_id=? AND key=?").bind(space,await keyFor(person)).first<{value:string}>(),
    () => ensureFollowup(),
  );
  if(!row) return [];
  const parsed:unknown=JSON.parse(row.value);
  if(!Array.isArray(parsed)) return [];
  return parsed.flatMap(p=>{
    const entry=parsePreference(p);
    return entry&&Number.isSafeInteger(p.count)&&p.count>0?[{...entry,count:p.count}]:[];
  }).slice(-80);
}
export async function changeNizaPreferences(space:string,person:string,action:string,input:unknown) {
  const entry=parsePreference(input);
  if(!entry||!["remember","observe","forget"].includes(action)) throw new Error("Preferencia inválida.");
  await ensureFollowup();
  const key=await keyFor(person);
  for(let attempt=0;attempt<4;attempt++){
    const row=await db().prepare("SELECT value FROM owner_prefs WHERE owner_id=? AND key=?").bind(space,key).first<{value:string}>();
    const parsed:unknown=row?JSON.parse(row.value):[];
    if(!Array.isArray(parsed)) throw new Error("Preferencias inválidas.");
    const current:Preference[]=parsed.flatMap(p=>{
      const valid=parsePreference(p);
      return valid&&Number.isSafeInteger(p.count)&&p.count>0?[{...valid,count:p.count}]:[];
    });
    const value=JSON.stringify(updatePreferences(current,action,entry));
    const result=row
      ?await db().prepare("UPDATE owner_prefs SET value=?, updated_at=? WHERE owner_id=? AND key=? AND value=? RETURNING value").bind(value,new Date().toISOString(),space,key,row.value).first<{value:string}>()
      :await db().prepare("INSERT OR IGNORE INTO owner_prefs(owner_id,key,value,updated_at) VALUES(?,?,?,?) RETURNING value").bind(space,key,value,new Date().toISOString()).first<{value:string}>();
    if(result) return JSON.parse(result.value) as Preference[];
  }
  throw new Error("Las preferencias cambiaron en otro equipo. Intenta nuevamente.");
}

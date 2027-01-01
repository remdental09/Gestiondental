// Separate private Worker; never falls through to production's OAuth, email, or scheduled handlers.
import app from "vinext/server/fetch-handler";
import {createRemoteJWKSet,jwtVerify} from "jose";
import {LAB_HOST,LAB_MARKER,labRequestAllowed,labAsset} from "./lib/lab-policy";
type LabEnv=Cloudflare.Env & {DB:D1Database;BUCKET:R2Bucket;ASSETS:Fetcher;SPEAKDENT_LAB?:string;LAB_ACCESS_ISSUER?:string;LAB_ACCESS_AUD?:string;LAB_ALLOWED_EMAILS?:string};
const reject=(error:string,status:number)=>Response.json({error},{status,headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"}});
const jwks=new Map<string,ReturnType<typeof createRemoteJWKSet>>();
async function identity(request:Request,env:LabEnv){
  const issuer=env.LAB_ACCESS_ISSUER,aud=env.LAB_ACCESS_AUD,token=request.headers.get("Cf-Access-Jwt-Assertion");
  if(!issuer||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)||!aud||!token)return null;
  try{
    let keys=jwks.get(issuer);if(!keys){keys=createRemoteJWKSet(new URL("/cdn-cgi/access/certs",issuer));jwks.set(issuer,keys);}
    const {payload}=await jwtVerify(token,keys,{issuer,audience:aud});
    const email=typeof payload.email==="string"?payload.email.trim().toLowerCase():"";
    return email&&env.LAB_ALLOWED_EMAILS?.split(",").some(v=>v.trim().toLowerCase()===email)?email:null;
  }catch{return null;}
}
export default {async fetch(request:Request,env:LabEnv,context:ExecutionContext):Promise<Response>{
  const url=new URL(request.url);
  if(env.SPEAKDENT_LAB!=="1"||url.hostname!==LAB_HOST||url.protocol!=="https:")return reject("LAB no configurado",503);
  const email=await identity(request,env);if(!email)return reject("Acceso privado LAB requerido",401);
  // Both bindings must prove they belong to the isolated lab before running any real application code.
  try{
    const dbGuard=await env.DB.prepare("SELECT marker FROM _speakdent_lab_guard WHERE marker=?").bind(LAB_MARKER).first<string>("marker");
    const objectGuard=await env.BUCKET.head(LAB_MARKER);
    if(dbGuard!==LAB_MARKER||!objectGuard)return reject("Almacenamiento LAB no verificado",503);
  }catch{return reject("Almacenamiento LAB no verificado",503);}
  const method=request.method,path=url.pathname;
  if(!["GET","HEAD"].includes(method)&&request.headers.get("Origin")!==url.origin)return reject("Origen no permitido",403);
  let body:Record<string,unknown>|undefined;
  if(method==="POST"&&(path==="/api/clinical"||path==="/api/live/action")){
    try{const raw=await request.clone().text();if(raw.length>1000000)return reject("Solicitud demasiado grande",413);body=JSON.parse(raw);}catch{return reject("Solicitud inválida",400);}
  }
  if(!labRequestAllowed(method,path,body))return reject("Operación deshabilitada en LAB",403);
  if(labAsset(path))return env.ASSETS.fetch(request);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("speakdent-lab:"+email))),b=>b.toString(16).padStart(2,"0")).join("");
  const headers=new Headers(request.headers);
  for(const name of [...headers.keys()])if(name.startsWith("x-clinic-")||name.startsWith("oai-authenticated-")||name==="cf-access-jwt-assertion"||name==="authorization"||name==="cookie")headers.delete(name);
  headers.set("x-clinic-access-owner-id","lab:"+hash);
  headers.set("x-clinic-personal-id","lab:"+hash);
  headers.set("x-clinic-access-email","lab-"+hash.slice(0,12)+"@example.invalid");
  headers.set("x-clinic-access-name","Profesional%20LAB");
  headers.set("x-clinic-space-role","titular");
  const response=await app.fetch(new Request(request,{headers}),env,context);
  const out=new Headers(response.headers);out.set("Cache-Control","private, no-store");out.set("X-Robots-Tag","noindex, nofollow");out.set("X-SpeakDent-Environment","LAB");out.delete("Set-Cookie");
  // Prevent accidental redirects into production or other external services.
  const location=out.get("Location");if(location&&new URL(location,url).origin!==url.origin)return reject("Redirección externa bloqueada",403);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers:out});
}};

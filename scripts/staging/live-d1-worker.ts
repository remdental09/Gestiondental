import {POST as clinical} from "../../app/api/clinical/route";
import {POST as live} from "../../app/api/live/action/route";
import {withStagingHeaders} from "./request-headers";
import {exactReviewNote} from "../../lib/live-review-receipt";
const space="fiction-space",actor="fiction-clinician",other="fiction-other-space",name="Persona Ficticia de Prueba",date="2026-12-01";
const base="http://localhost";
type Identity={space:string;actor:string;role:string};
const owner:Identity={space,actor,role:"admin"};
const schema=[
 "CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT NOT NULL,name TEXT NOT NULL,birth_date TEXT NOT NULL DEFAULT '',rut TEXT,phone TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT 'Evaluación',status TEXT NOT NULL DEFAULT 'Evaluación',allergies TEXT NOT NULL DEFAULT '',history TEXT NOT NULL DEFAULT '',drive_folder_id TEXT,created_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '')",
 "CREATE TABLE evolutions(id INTEGER PRIMARY KEY AUTOINCREMENT,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL REFERENCES patients(id),clinical_date TEXT NOT NULL,recorded_at TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,source_document_id TEXT,backup_status TEXT NOT NULL DEFAULT 'not_configured',request_id TEXT,status TEXT NOT NULL DEFAULT 'vigente',annulled_at TEXT,annulled_by TEXT,annul_reason TEXT,replaces_id INTEGER,implant_id INTEGER,stage_phase TEXT)",
 "CREATE UNIQUE INDEX evolutions_owner_request_unique ON evolutions(owner_id,request_id)"
];
async function invoke(handler:(r:Request)=>Promise<Response>,path:string,body:unknown,identity:Identity|null=owner,origin=base){
 const h=new Headers();
 if(identity){h.set("x-clinic-access-owner-id",identity.space);h.set("x-clinic-access-email","fiction@example.invalid");h.set("x-clinic-personal-id",identity.actor);h.set("x-clinic-space-role",identity.role);}
 const request=new Request(base+path,{method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify(body)});
 return withStagingHeaders(h,()=>handler(request));
}
const write=(body:unknown,identity:Identity|null=owner,origin=base)=>invoke(clinical,"/api/clinical",body,identity,origin);
const tool=(toolName:string,args:Record<string,unknown>,approved=false,identity:Identity|null=owner,origin=base)=>invoke(live,"/api/live/action",{name:toolName,args,approved},identity,origin);
async function data(r:Response):Promise<Record<string,any>>{return r.json().catch(()=>({}));}
async function run(db:D1Database){
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
 if(tables.results.length)throw Error("Se requiere D1 local temporal vacía");
 await db.batch(schema.map(s=>db.prepare(s)));
 await db.batch([
 db.prepare("INSERT INTO patients(id,owner_id,name,birth_date) VALUES(1,?,?,?)").bind(space,name,"1980-01-01"),
 db.prepare("INSERT INTO patients(id,owner_id,name,birth_date) VALUES(2,?,?,?)").bind(space,name,"1990-01-01"),
 db.prepare("INSERT INTO patients(id,owner_id,name,birth_date) VALUES(3,?,?,?)").bind(other,"Otra Persona Ficticia","1980-01-01")
 ]);
 const count=async()=>Number((await db.prepare("SELECT COUNT(*) AS n FROM evolutions").first<{n:number}>())?.n);
 const outcomes:{label:string;pass:boolean;http?:number}[]=[];
 const check=(label:string,pass:boolean,http?:number)=>outcomes.push({label,pass,...(http!==undefined?{http}:{})});
 const note={action:"addNote",patientId:1,clinicalDate:date,title:"Control ficticio",body:"Registro sintético inicial",requestId:"fiction-request-1",chartHandled:true};
 const readArgs={patientId:1,evolutionId:1};
 for(const [label,res,expected] of [
 ["sin sesión",await write(note,null),401],
 ["recepción no escribe",await write(note,{...owner,role:"recepcion"}),403],
 ["asistente no escribe",await write(note,{...owner,role:"asistente"}),403],
 ["origen externo",await write(note,owner,"https://example.invalid"),403],
 ["ficha de otro espacio",await write({...note,patientId:3}),404],
 ["Live sin sesión",await tool("get_evolution",readArgs,false,null),403],
 ["Live rol no administrador",await tool("get_evolution",readArgs,false,{...owner,role:"dentista"}),403],
 ["Live origen externo",await tool("get_evolution",readArgs,false,owner,"https://example.invalid"),403],
 ["Live sin autorización",await tool("append_clinical_evolution",{patientId:1,fullName:name,body:"Sin autorización"}),409]
 ] as const)check(label,res.status===expected&&(await count())===0,res.status);
 const ambiguous=await tool("append_clinical_evolution",{patientId:1,fullName:name,body:"Homónimo ficticio",clinicalDate:date},true);
 const amb=await data(ambiguous);check("Live homónimos sin identificador no escribe",ambiguous.ok&&amb.saved===false&&amb.needsClarification===true&&(await count())===0,ambiguous.status);
 const created=await write(note),n=(await data(created)).note;
 check("HTTP guardado real con autor",created.status===201&&n?.patientId===1&&n?.body===note.body&&(await count())===1,created.status);
 if(!n?.id)return {allPassed:false,outcomes};
 const authors=await db.prepare("SELECT author_id FROM evolution_authors WHERE owner_id=? AND evolution_id=?").bind(space,n.id).first<{author_id:string}>();
 check("autor personal correcto",authors?.author_id===actor);
 const repeat=await write(note),same=(await data(repeat)).note;
 check("reintento idempotente",repeat.ok&&same?.id===n.id&&(await count())===1,repeat.status);
 const wrong=await write({...note,patientId:2});
 check("clave de otra ficha rechazada",wrong.status===409&&(await count())===1,wrong.status);
 const read=await tool("get_evolution",{patientId:1,evolutionId:n.id}),stored=await data(read);
 check("Live relee exacto desde D1",read.ok&&stored.found===true&&exactReviewNote({id:n.id,title:note.title,body:note.body},date,1,[stored.evolution])===n.id,read.status);
 const foreign=await tool("get_evolution",{patientId:1,evolutionId:n.id},false,{...owner,space:other});
 check("Live no lee otra clínica",foreign.ok&&(await data(foreign)).found===false,foreign.status);
 const edit={action:"updateEvolution",patientId:1,evolutionId:n.id,title:note.title,body:"Registro sintético corregido",expectedBody:note.body};
 const nonAuthor=await write(edit,{...owner,actor:"fiction-other-author"});
 check("otro profesional no corrige",nonAuthor.status===403&&(await count())===1,nonAuthor.status);
 const stale=await write({...edit,expectedBody:"versión obsoleta"});check("edición obsoleta rechazada",stale.status===409,stale.status);
 const updated=await write(edit);const read2=await data(await tool("get_evolution",{patientId:1,evolutionId:n.id}));
 check("edita mismo registro, relee texto corregido",updated.ok&&read2.evolution?.id===n.id&&read2.evolution?.body===edit.body&&(await count())===1,updated.status);
 const history=await db.prepare("SELECT previous_body,edited_by FROM evolution_edits WHERE evolution_id=?").bind(n.id).first<{previous_body:string;edited_by:string}>();
 check("historial conserva texto previo",history?.previous_body===note.body&&history?.edited_by==="fiction@example.invalid");
 const liveArgs={patientId:2,fullName:name,identityBirthDate:"1990-01-01",clinicalDate:date,title:"Control ficticio MCP",body:"Registro sintético MCP",requestId:"fiction-mcp-2"};
 const written=await data(await tool("append_clinical_evolution",liveArgs,true));
 const repeated=await data(await tool("append_clinical_evolution",liveArgs,true));
 check("Live resuelve homónimo y no duplica",written.saved===true&&repeated.alreadySaved===true&&written.evolution?.id===repeated.evolution?.id&&(await count())===2);
 const corrupt=await data(await tool("append_clinical_evolution",{...liveArgs,body:"Versión diferente"},true));
 check("Live rechaza misma clave con contenido distinto",corrupt.saved===false&&(await count())===2);
 const liveRead=await data(await tool("get_evolution",{patientId:2,evolutionId:written.evolution?.id}));
 check("Live relee segunda ficha correcta",liveRead.found===true&&liveRead.evolution?.patientId===2&&liveRead.evolution?.body===liveArgs.body);
 const parallel={...note,requestId:"fiction-concurrent",body:"Registro sintético concurrente"};
 const concurrent=await Promise.all([write(parallel),write(parallel)]);
 const duplicateRows=await db.prepare("SELECT COUNT(*) AS n FROM evolutions WHERE owner_id=? AND request_id=?").bind(space,parallel.requestId).first<{n:number}>();
 check("concurrencia: una sola fila y al menos una respuesta válida",duplicateRows?.n===1&&concurrent.some(r=>r.ok));
 return {allPassed:outcomes.every(x=>x.pass),outcomes};
}
export default {async fetch(request:Request,env:{DB:D1Database;STAGING_SYNTHETIC_ONLY?:string}){
 const url=new URL(request.url);
 if(env.STAGING_SYNTHETIC_ONLY!=="1"||!["localhost","127.0.0.1"].includes(url.hostname)||request.method!=="POST"||url.pathname!=="/run")return new Response("Not found",{status:404});
 try{const result=await run(env.DB);return Response.json(result,{status:result.allPassed?200:500});}
 catch(e){return Response.json({allPassed:false,error:e instanceof Error?e.message:"Fallo sintético"},{status:500});}
}};

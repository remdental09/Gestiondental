import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
const ORIGIN="https://speakdent.cl",HOST="127.0.0.1:18763",MAX=15*1024*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const physicalPrinter=name=>typeof name==="string"&&name.length>0&&name.length<=200&&!/[\r\n\0]/.test(name)&&!name.startsWith("-")&&!/print to pdf|pdf|xps|onenote|fax/i.test(name);
export function createPrintService({printers,submit,allowedPrinters,token=randomBytes(32).toString("hex")}){
 if(!/^[a-f0-9]{64}$/.test(token))throw Error("Invalid pairing key");
 const allowed=new Set(allowedPrinters??[]);
 if(!allowed.size||[...allowed].some(name=>!physicalPrinter(name)))throw Error("Autoriza impresoras físicas concretas antes de iniciar.");
 const available=async()=>(await printers()).filter(p=>physicalPrinter(p.name)&&allowed.has(p.name));
 let busy=false;const jobs=new Map();
 const server=createServer(async(req,res)=>{
  const send=(status,data)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(data));};
  if(req.headers.host!==HOST||req.headers.origin!==ORIGIN)return send(403,{ok:false});
  res.setHeader("Access-Control-Allow-Origin",ORIGIN);res.setHeader("Vary","Origin");
  if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","authorization, content-type, x-print-job, x-printer, x-copies");res.setHeader("Access-Control-Allow-Private-Network","true");res.writeHead(204);return res.end();}
  const auth=req.headers.authorization;
  if(typeof auth!=="string"||!/^Bearer [a-f0-9]{64}$/.test(auth)||!timingSafeEqual(Buffer.from(auth),Buffer.from("Bearer "+token)))return send(401,{ok:false,message:"Empareja SpeakDent Print."});
  try{
   if(req.method==="GET"&&req.url==="/printers"){const list=await available();return send(200,{ok:true,printers:list.map(p=>({name:p.name,default:!!p.default}))});}
   if(req.method==="GET"&&req.url?.startsWith("/jobs/")){const id=req.url.slice(6);return send(200,jobs.get(id)??{ok:false,state:"unknown"});}
   if(req.method!=="POST"||req.url!=="/print")return send(404,{ok:false});
   const id=req.headers["x-print-job"],name=decodeURIComponent(String(req.headers["x-printer"]||"")),copies=Number(req.headers["x-copies"]);
   if(typeof id!=="string"||!uuid.test(id)||!physicalPrinter(name)||!Number.isInteger(copies)||copies<1||copies>5||req.headers["content-type"]!=="application/pdf")return send(400,{ok:false,state:"rejected",message:"Trabajo inválido."});
   if(jobs.has(id))return send(200,jobs.get(id));
   if(busy||jobs.size>=1000)return send(409,{ok:false,state:"rejected",message:"Servicio ocupado o límite de trabajos de esta sesión."});
   busy=true;
   try{
    const list=await available();if(!list.some(p=>p.name===name))return send(409,{ok:false,state:"rejected",message:"La impresora no está disponible."});
    const length=Number(req.headers["content-length"]);if(Number.isFinite(length)&&length>MAX)return send(413,{ok:false,state:"rejected"});
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX){send(413,{ok:false,state:"rejected"});req.destroy();return;}chunks.push(chunk);}
    const bytes=Buffer.concat(chunks);if(bytes.subarray(0,5).toString()!=="%PDF-")return send(400,{ok:false,state:"rejected",message:"PDF inválido."});
    jobs.set(id,{ok:false,state:"processing",jobId:id});
    try{await submit(bytes,name,copies);jobs.set(id,{ok:true,state:"submitted",jobId:id,message:"Trabajo entregado al sistema de impresión; papel no verificado."});}
    catch{jobs.set(id,{ok:false,state:"uncertain",jobId:id,message:"Resultado de impresión incierto. Revisa la cola de Windows; no reintentes automáticamente."});}
    return send(200,jobs.get(id));
   }finally{busy=false;}
  }catch{return send(500,{ok:false,state:"rejected",message:"No se pudo consultar o preparar la impresión."});}
 });
 server.requestTimeout=60000;server.headersTimeout=10000;
 return {server,token};
}

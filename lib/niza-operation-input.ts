import {validOperation, type Operation} from "./niza-operations.ts";

export const maxBatchBytes=24576,maxBatchSize=6;
// "stalled" lo calcula el servidor si no se recibió un cierre.
export function validClientOperation(value:unknown,now=Date.now()):value is Operation{
  return validOperation(value,now)&&value.result!=="stalled";
}

export async function parseBatch(request:Request,now=Date.now()):Promise<Operation[]|null>{
  if(request.headers.get("origin")!==new URL(request.url).origin||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return null;
  const reader=request.body?.getReader();
  if(!reader)return null;
  try{
    let size=0;
    const chunks:Uint8Array[]=[];
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>maxBatchBytes){await reader.cancel();return null;}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let off=0;
    for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.length;}
    const batch:unknown=JSON.parse(new TextDecoder().decode(bytes));
    if(!Array.isArray(batch)||!batch.length||batch.length>maxBatchSize||!batch.every(x=>validClientOperation(x,now)))return null;
    return batch;
  }catch{return null;}
}

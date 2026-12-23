import {validOperation, type Operation} from "./niza-operations.ts";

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
      if(size>24576){await reader.cancel();return null;}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let off=0;
    for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.length;}
    const batch:unknown=JSON.parse(new TextDecoder().decode(bytes));
    if(!Array.isArray(batch)||!batch.length||batch.length>6||!batch.every(x=>validOperation(x,now)&&x.result!=="stalled"))return null;
    return batch;
  }catch{return null;}
}

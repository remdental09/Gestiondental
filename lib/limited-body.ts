/** Lee el cuerpo sin superar el tope, declarado o real. */
export async function limitedBody(request:Request,max:number){
  if(!request.body||Number(request.headers.get("Content-Length"))>max)return;
  const reader=request.body.getReader(),buf=new Uint8Array(max);
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)return buf.subarray(0,length);
    if(length+value.length>max){await reader.cancel();return;}
    buf.set(value,length);length+=value.length;
  }
}

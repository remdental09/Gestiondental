export const RATE=16000;
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;

export function recoveryWave(frames:readonly Int16Array[],samples:number):Blob{
  const buf=new ArrayBuffer(44+samples*2),v=new DataView(buf);
  const ascii=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
  ascii(0,"RIFF");v.setUint32(4,36+samples*2,true);ascii(8,"WAVE");ascii(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,RATE,true);
  v.setUint32(28,RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,"data");v.setUint32(40,samples*2,true);
  // PCM de 16 bits en WAV siempre es little-endian. Copiar por bloques solo si
  // la representación nativa coincide, incluidos los subarrays de un recorte.
  if(littleEndian){
    const out=new Int16Array(buf,44);
    let offset=0;
    for(const frame of frames){out.set(frame,offset);offset+=frame.length;}
  }else{
    let offset=44;
    for(const frame of frames)for(const sample of frame){v.setInt16(offset,sample,true);offset+=2;}
  }
  return new Blob([buf],{type:"audio/wav"});
}

export function monoFrame(input:AudioBuffer){
  const data=input.getChannelData(0),factor=input.sampleRate/RATE,n=Math.floor(data.length/factor);
  const pcm=new Int16Array(n);
  let power=0;
  for(let i=0;i<n;i++){
    const a=Math.floor(i*factor),b=Math.min(data.length,Math.max(a+1,Math.floor((i+1)*factor)));
    let x=0;
    for(let j=a;j<b;j++)x+=data[j];
    x/=(b-a);
    power+=x*x;
    pcm[i]=Math.round(Math.max(-1,Math.min(1,x))*32767);
  }
  return {pcm,voice:power/n>0.0001};
}

export function quietOutput(samples:Float32Array){
  let sum=0;
  for(let i=0;i<samples.length;i++)sum+=samples[i]*samples[i];
  return sum/samples.length<0.00006;
}

// Una copia acústica solo si el residuo de la ventana completa está por debajo
// del umbral de voz. Nunca se resta audio para transcribir ni se guarda el micro.
function matchesEcho(mic:Float32Array,out:Float32Array,history:number){
  const n=mic.length;
  let power=0,dc=0;
  for(let i=0;i<n;i++){
    const x=mic[i];
    power+=x*x;dc+=x;
  }
  if((power-dc*dc/n)/n<=.0001)return false;
  // La energía de las muestras de descarte del micrófono es la misma
  // para todos los retardos. Ante duda el micro se trata como voz nueva.
  const stride=Math.floor(n/8);
  let local=0;
  for(let j=0;j<n;j+=stride)local+=mic[j]*mic[j];
  if(local<.00001)return false;
  for(let i=history;i>=0;i--){
    let dot=0,energy=0;
    for(let j=0;j<n;j+=stride){
      const x=out[i+j];
      dot+=x*mic[j];energy+=x*x;
    }
    if(energy===0||dot<=0||dot*dot<.98*energy*local)continue;
    dot=energy=0;
    for(let j=0;j<n;j++){
      const x=out[i+j];
      dot+=x*mic[j];energy+=x*x;
    }
    if(energy/n>.00006&&dot>0&&dot<=energy*1.2&&power-dot*dot/energy<Math.min(power*.002,n*.000002))return true;
  }
  return false;
}

export class OutputEcho {
  private samples?:Float32Array;
  private history=0;
  clear(){
    this.samples?.fill(0);
    this.samples=undefined;
    this.history=0;
  }
  sample(mic:Float32Array,remote:Float32Array,rate:number){
    if(mic.length!==remote.length||mic.length<256||!Number.isFinite(rate)||rate<8000||rate>192000){
      this.clear();return false;
    }
    const limit=Math.round(rate*.16),history=this.history;
    const capacity=Math.max(limit,history)+remote.length;
    // Reutilizar el espacio para el bloque entrante, sin mantener muestras
    // antiguas fuera de la ventana de 160 ms entre llamadas.
    if(!this.samples||this.samples.length!==capacity){
      const next=new Float32Array(capacity);
      if(this.samples)next.set(this.samples.subarray(0,history));
      this.samples=next;
    }
    const out=this.samples,end=history+remote.length;
    out.set(remote,history);
    const match=matchesEcho(mic,out,history);
    this.history=Math.min(limit,end);
    if(end>limit){
      out.copyWithin(0,end-limit,end);
      out.fill(0,limit,end);
    }
    return match;
  }
}

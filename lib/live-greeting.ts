// Saludo inicial del asistente de voz: al activarse habla primero, con el nombre del usuario y una frase que va
// rotando, para que se note de inmediato que ya está lista para conversar. La asistente se llama Niza.
import type { AudioMeasure } from "./android-audio-guard.ts";
export const ASSISTANT_NAME = "Niza";
const TITLES = /^(dr|dra|doctor|doctora|sr|sra|don|doña)\.?$/i;

/** Primer nombre para saludar; nunca un correo ni un título. */
export function greetingName(fullName: string | null | undefined): string {
  if (!fullName || fullName.includes("@")) return "";
  const first = fullName.trim().split(/\s+/).find(part => !TITLES.test(part)) ?? "";
  return /^[\p{L}'’-]{2,30}$/u.test(first) ? first : "";
}

/** Saludo según la hora de Chile. */
export function timeOfDayGreeting(now = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now));
  return hour >= 5 && hour < 12 ? "Buenos días" : hour >= 12 && hour < 20 ? "Buenas tardes" : "Buenas noches";
}

const OPENERS: Array<(greeting: string, comma: string, name: string) => string> = [
  (g, c) => `${g}${c}. ¿En qué te puedo ayudar?`,
  (_g, c) => `Hola${c}. ¿En qué te puedo ayudar?`,
  (g, c) => `${g}${c}, estoy activa. ¿Qué necesitas?`,
  (_g, c) => `Hola${c}, soy ${ASSISTANT_NAME}, aquí estoy. ¿En qué te ayudo?`,
  (g, _c, n) => `${g}. ¿En qué te puedo ayudar${n ? ", " + n : ""}?`,
  (g, c) => `${g}${c}, habla ${ASSISTANT_NAME}. ¿En qué te puedo ayudar?`,
  (_g, c) => `¡Hola${c}! Lista para ayudarte. ¿Qué hacemos?`,
];
export const OPENER_COUNT = OPENERS.length;

/** Frase de apertura. `pick` (0 a OPENER_COUNT-1) elige la variante; el servidor la sortea en cada sesión. */
export function openingPhrase(fullName: string | null | undefined, pick: number, now = new Date()): string {
  const name = greetingName(fullName);
  const opener = OPENERS[((Math.trunc(pick) % OPENERS.length) + OPENERS.length) % OPENERS.length];
  return opener(timeOfDayGreeting(now), name ? ", " + name : "", name);
}

/** Instrucción que se envía al iniciar la sesión para que la voz salude primero. */
export function greetingInstructions(fullName: string | null | undefined, pick: number, now = new Date()): string {
  return "La sesión acaba de activarse. Saluda ahora mismo, en voz alta y sin esperar a que el profesional hable, con esta frase (puedes variar levemente el tono, sin cambiar el sentido ni agregar nada más): «" + openingPhrase(fullName, pick, now) + "». Después guarda silencio y escucha.";
}

/** Saludo breve y personalizado al volver de una interrupción de audio en el teléfono. */
export function callInterruptionGreeting(fullName: string | null | undefined): string {
  const name = greetingName(fullName);
  const phrase = `Hola${name ? ", " + name : ""}. Se interrumpió la conversación y el proceso quedó incompleto. ¿Retomamos?`;
  return "La conversación volvió después de una interrupción de audio. Di ahora, en voz alta, esta frase y nada más: «" + phrase + "». Después escucha y espera la respuesta del profesional.";
}

/** Reanudar sin saludo personal durante las dos horas posteriores a la última sesión. */
export const GREETING_IDLE_MS = 2 * 60 * 60 * 1000;
export function shouldGreetAfterIdle(lastActivity: string | null | undefined, now = new Date()): boolean {
  if (!lastActivity) return true;
  const last = Date.parse(lastActivity);
  return Number.isFinite(last) && now.getTime() - last >= GREETING_IDLE_MS;
}

/** Una reconexión breve no es una presentación nueva. */
export const RESUME_WITHOUT_GREETING = "La sesión acaba de conectarse. Saluda en voz alta con amabilidad y tono natural diciendo «Hola, qué gusto saludarte. ¿En qué puedo ayudarte?». Si hay una tarea pendiente, saluda brevemente y ofrece retomarla. Después espera la respuesta. Evita responder únicamente «Te escucho».";

/** Cómo se abrió la sesión: con el botón o con la frase «Niza, despierta» (escucha por frase en el computador). */
export type LiveStartTrigger = "button" | "wake";
export function liveStartTrigger(value: unknown): LiveStartTrigger {
  return value === "wake" ? "wake" : "button";
}

/**
 * ¿Saludo personal al abrir? Con la frase de activación siempre: la persona no ve el botón ni toca nada,
 * así que el saludo con su nombre es la única señal de que Niza quedó activa (Luis, 14-dic-2026).
 * Con el botón se mantiene la regla de las dos horas.
 */
export function shouldGreetOnStart(trigger: LiveStartTrigger, historyAvailable: boolean, lastActivity: string | null | undefined, now = new Date()): boolean {
  if (trigger === "wake") return true;
  return historyAvailable && shouldGreetAfterIdle(lastActivity, now);
}

/** Saludo breve al conectar de nuevo, con el nombre del profesional. */
export function resumeGreeting(fullName: string | null | undefined): string {
  const name = greetingName(fullName);
  const phrase = `Hola${name ? ", " + name : ""}, qué gusto saludarte. ¿En qué puedo ayudarte?`;
  return "La sesión acaba de conectarse. Saluda en voz alta con amabilidad diciendo «" + phrase + "». Si hay una tarea pendiente, ofrece retomarla. Después escucha.";
}

/** Un único responsable del saludo, igual en iPhone y Android. Los clientes antiguos no anuncian esta capacidad. */
export function greetingAfterPlayback(input:Record<string,unknown>,quiet:boolean):boolean {
  return input.greetOnPlayback===true && input.startupVersion===1 &&
    (input.enginePlatform==="android" || input.enginePlatform==="ios") && input.mode==="manos" && input.resumeCall!==true && !quiet;
}

// El envío del saludo y su transcripción no prueban que hubiera sonido en el teléfono: con GPT-Live real la voz suena
// unos 0,3 s después del primer texto, pero en un Android se generó el texto y no hubo señal en 6 s (26-dic-2026).
// Se insiste hasta oír señal, sin pisar una voz que viene en camino ni a un profesional que está hablando.
export const GREETING_CHECK = { first: 2400, every: 800, afterAsk: 3000, afterText: 1800, limit: 14_000, retries: 3, playout: 400, reconnects: 4, lostAfter: 1000, askAgain: 2200, away: 1500 } as const;
/** Con GPT-Live real (27-dic-2026), pedir el saludo mientras aún lo dice no lo repite; pedirlo así lo reinicia en menos de 1 s. */
export const GREETING_RESTART = "El profesional no oyó nada de tu saludo: se perdió en el teléfono. Dilo de nuevo ahora, completo, desde el principio y en voz alta. No uses herramientas ni repitas tareas.";
/** Energía RTP acumulada desde la que hubo voz y no solo el piso del códec. */
const HEARD_ENERGY = 0.0005;
export type GreetingSample = { received?: number; remoteDuration?: number; remoteEnergy?: number; measures?: Partial<Record<AudioMeasure, number>> };
export function watchPhoneGreeting(env:{
  active:()=>boolean;
  /** Ya hubo palabras del profesional o hay trabajo en curso: el saludo sobra. */
  interrupted:()=>boolean;
  /** Se oye a alguien, todavía sin palabras: esperar, no cancelar. */
  busy:()=>boolean;
  signal:()=>boolean;
  /** El medidor local funciona: su silencio vale cuando el navegador no informa energía. */
  meter:()=>boolean;
  /** Momento del último texto generado, o 0. */
  generatedAt:()=>number;
  sample:()=>Promise<GreetingSample>;
  /** lost: ya se generó voz y no se oyó; hay que empezar el saludo de nuevo. */
  retry:(lost:boolean)=>void;
  /** Vuelve a conectar la voz al reproductor (Android). Sin ella solo se registra la detención. */
  reconnect?:()=>void;
  report:(stage:"audio_greeting_retry"|"audio_greeting_verified"|"audio_greeting_missing"|"audio_greeting_stalled",code:"ok"|"failed"|"uncertain",sample?:GreetingSample)=>void;
  now:()=>number;
  delay:(fn:()=>void,ms:number)=>void;
}){
  const started=env.now();
  let asked=started,retries=0,stalled=false;
  // Android (26-dic-2026, tres registros): llegan paquetes y el reproductor no los consume, así que la voz aparecía a
  // los 8 s, cuando el vigilante general reconectaba la salida. Se mira desde el inicio y se reconecta al detectarlo.
  let previous:GreetingSample|undefined,frozen=0,reconnects=0,done=false,textSince=0,awaySince:number|undefined;
  // Al abrir, la pantalla puede cambiar el reproductor o pausarlo un instante: eso no termina la vigilancia (27-dic-2026).
  function away(){
    if(env.active()){awaySince=undefined;return false;}
    const now=env.now();
    awaySince??=now;
    if(now-awaySince>=GREETING_CHECK.away)done=true;
    return true;
  }
  function ask(lost:boolean,s:GreetingSample){
    try{env.retry(lost);}catch{done=true;env.report("audio_greeting_retry","failed");return;}
    retries++;asked=env.now();textSince=0;
    env.report("audio_greeting_retry","ok",s);
  }
  // Android: el primer saludo se generaba sin oírse y se esperaba a que terminara para pedir otro. La voz normal suena
  // unos 0,3 s después de su texto; pasado 1 s sin señal se da por perdida, aunque el reproductor avance en silencio.
  function lost(s:GreetingSample){
    if(!env.reconnect||retries>=GREETING_CHECK.retries||env.interrupted()||env.busy()||env.signal()||
      Number(s.remoteEnergy)>HEARD_ENERGY||!(Number(s.received)>0&&(s.remoteEnergy!==undefined||env.meter())))return;
    const now=env.now(),text=env.generatedAt();
    if(!textSince&&text&&text>=asked)textSince=text;
    if(!textSince||now-textSince<GREETING_CHECK.lostAfter||retries&&now-asked<GREETING_CHECK.askAgain)return;
    try{env.reconnect();}catch{/* El saludo se pide igual. */}
    ask(true,s);
  }
  async function playout(){
    if(done||env.signal()||env.now()-started>GREETING_CHECK.limit)return;
    if(away()){env.delay(()=>{void playout();},GREETING_CHECK.playout);return;}
    let s:GreetingSample;
    try{s=await env.sample();}catch{s={};}
    if(done)return;
    // La sesión pudo cerrarse o cambiar durante la lectura: no tocar la salida con datos de la anterior.
    if(away()){env.delay(()=>{void playout();},GREETING_CHECK.playout);return;}
    const stopped=previous!==undefined&&Number(s.received)>Number(previous.received)&&
      s.remoteDuration!==undefined&&s.remoteDuration===previous.remoteDuration;
    previous=s;
    frozen=stopped?frozen+1:0;
    if(frozen>=2){
      if(!stalled){stalled=true;env.report("audio_greeting_stalled","uncertain",s);}
      if(env.reconnect&&reconnects<GREETING_CHECK.reconnects){
        reconnects++;frozen=0;
        try{env.reconnect();}catch{/* La siguiente revisión lo intenta de nuevo. */}
      }
    }
    lost(s);
    env.delay(()=>{void playout();},GREETING_CHECK.playout);
  }
  async function check(){
    if(done)return;
    if(env.interrupted()){done=true;return;}
    if(away()){env.delay(()=>{void check();},GREETING_CHECK.every);return;}
    let s:GreetingSample;
    try{s=await env.sample();}catch{s={};}
    if(done)return;
    if(env.interrupted()){done=true;return;}
    if(away()){env.delay(()=>{void check();},GREETING_CHECK.every);return;}
    if(env.signal()||Number(s.remoteEnergy)>HEARD_ENERGY){done=true;env.report("audio_greeting_verified","ok",s);return;}
    const now=env.now();
    if(now-started>GREETING_CHECK.limit){done=true;env.report("audio_greeting_missing","uncertain",s);return;}
    const silent=Number(s.received)>0&&(s.remoteEnergy!==undefined||env.meter());
    const generated=env.generatedAt();
    if(silent&&!env.busy()&&now-asked>=(retries?GREETING_CHECK.afterAsk:GREETING_CHECK.first)&&(!generated||now-generated>=GREETING_CHECK.afterText)){
      if(retries>=GREETING_CHECK.retries){done=true;env.report("audio_greeting_missing","uncertain",s);return;}
      ask(generated>0&&generated>=asked,s);
      if(done)return;
    }
    env.delay(()=>{void check();},GREETING_CHECK.every);
  }
  env.delay(()=>{void check();},GREETING_CHECK.first);
  env.delay(()=>{void playout();},GREETING_CHECK.playout);
}

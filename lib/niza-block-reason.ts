/**
 * Motivo de un bloqueo recién creado o quitado (30-dic-2026). Niza lo preguntaba después de guardar y la regla le
 * impedía conservar la respuesta: agregarlo exigía listar, revisar y editar. Ahora es un solo paso sobre ese bloqueo.
 */
type Data=Record<string,unknown>;
export const BLOCK_REASON="set_agenda_block_reason";
export const NO_REASON="Bloqueado";
export const blockReasonFunction={
  type:"function" as const,name:BLOCK_REASON,strict:false,
  description:"Guarda el motivo del bloqueo que acabas de crear o quitar, cuando el profesional responde a «¿Quiere agregar un motivo?». Pasa solo el motivo, con sus palabras. SpeakDent ya sabe de qué bloqueo se trata: no listes, no revises, no edites ni confirmes. No crea, quita ni mueve nada. Si dice que no, no la llames.",
  parameters:{type:"object",properties:{reason:{type:"string",maxLength:120,description:"Motivo dictado, sin «sí» ni «por»: «vacaciones», «reunión de equipo»."}},required:["reason"],additionalProperties:false},
};
export const cleanReason=(value:unknown)=>typeof value==="string"?value.replace(/\s+/g," ").trim().slice(0,120):"";

/** «No», «nada» o «no hace falta» rechazan el motivo. «No atiendo ese día» es un motivo: aquí un «no» suelto no retira nada. */
const refusal=/^(?:(?:no|nada|ninguno|nah|gracias|niza|por favor|asi|esta|queda|bien|dejal[ao]|dejemoslo|sin|motivo|ningun|hace|falta|es|necesario|quiero|agregar|poner|le|lo|ponga[sn]?|pongas|agregues|guardes|hagas|me|nunca|tranquil[ao]|dale|entonces|cancela|mas|todavia|aun|ahora|mejor|olvidal[ao]|cancelal[ao]|detente|alto|espera|para)(?: |$))+$/;
export function refusesReason(text:string){
  const said=text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  return !!said&&refusal.test(said)&&/\b(?:no|nada|ninguno|nah|sin motivo|dejal[ao]|dejemoslo|olvidal[ao]|cancelal[ao]|detente|alto|espera|asi)\b/.test(said);
}

export type ReasonTarget={operation:"created"|"removed";blockId:number;occurrenceDay?:string;day?:string;start?:string;end?:string};
/** Solo recuerda el último cambio verificado de esta conversación. No guarda el motivo ni datos de la agenda. */
export class LastBlockChange{
  private last?:ReasonTarget&{at:number};
  observe(name:string,raw:unknown,now=Date.now()){
    const r=raw as Data|null;
    if(!r||typeof r!=="object"||r.saved!==true||r.verified!==true||r.error)return;
    const prior=this.last;
    this.last=undefined;
    const block=name==="create_agenda_block"?r.block as Data|undefined:undefined,id=block?block.id:r.blockId;
    // Una edición técnica no vuelve a preguntar ni da permiso para otro bloqueo.
    // Mantener la caducidad original y solo la franja que el servidor acaba de releer.
    if(r.edited===true){
      if(prior?.operation==="created"&&now-prior.at<=600000&&prior.blockId===id&&block&&
         block.day===prior.day&&block.reason===NO_REASON&&typeof block.start==="string"&&typeof block.end==="string"&&
         !r.verificationFailed)this.last={...prior,start:block.start,end:block.end};
      return;
    }
    if(r.optionalReasonQuestion===undefined||typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return;
    this.last={at:now,blockId:id,operation:name==="create_agenda_block"?"created":"removed",
      // El horario que se comprobó: si otra persona lo cambia antes del motivo, el servidor no lo agrega.
      ...(block?{day:String(block.day),start:String(block.start),end:String(block.end)}:{}),
      ...(typeof r.occurrenceDay==="string"?{occurrenceDay:r.occurrenceDay}:{})};
  }
  target(now=Date.now()):ReasonTarget|undefined{
    if(!this.last||now-this.last.at>600000)return;
    const {at:_at,...target}=this.last;
    return target;
  }
  clear(){this.last=undefined;}
}
export const missingReasonTarget={saved:false,needsBlock:true,
  message:"No hay un bloqueo recién creado o quitado sin motivo. Para otro bloqueo, lista el día y edítalo con editBlockId y editRevision."};

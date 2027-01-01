// Solo clasifica eventos del proveedor. No conserva texto, identificadores ni parámetros biométricos.
import type {AudioStage} from "./android-audio-guard.ts";
export function voiceEventStage(raw:Record<string,unknown>):AudioStage|undefined {
  const event=raw.type==="response.event"?raw.event:raw;
  if(!event||typeof event!=="object")return;
  const type=(event as Record<string,unknown>).type;
  if(typeof type!=="string")return;
  if(/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.delta$/.test(type))return "audio_input_delta";
  if(/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.(done|completed)$/.test(type))return "audio_input_final";
  if(/^(session\.output_transcript|session\.output_audio|response\.audio|response\.output_audio|response\.audio_transcript|response\.output_audio_transcript)\.(delta|done|completed)$/.test(type))return "audio_output_generated";
}
// Una frase finalizada por el proveedor no exige más paquetes durante el silencio.
export function expectedVoiceEvent(raw:Record<string,unknown>):"begin"|"end"|undefined{
  const event=raw.type==="response.event"?raw.event:raw;
  if(!event||typeof event!=="object")return;
  const type=(event as Record<string,unknown>).type;
  if(typeof type!=="string")return;
  if(type==="output_audio_buffer.started"||voiceEventStage(raw)==="audio_output_generated"&&type.endsWith(".delta"))return "begin";
  if(type==="output_audio_buffer.stopped"||type==="output_audio_buffer.cleared"||type==="response.done"||voiceEventStage(raw)==="audio_output_generated"&&!type.endsWith(".delta"))return "end";
}

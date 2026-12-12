/** Live lifecycle envelopes intentionally omit response.output. Reconstruct only the matching response. */
type EventRecord={type?:string;delegation_id?:string;event?:{type?:string;response_id?:string;item?:{id?:string;type?:string;content?:{type?:string;text?:string}[]};response?:{id?:string;status?:string;usage?:{input_tokens?:number;output_tokens?:number;output_tokens_details?:{reasoning_tokens?:number}}}}};
export function reasoningResult(events:EventRecord[],completion:EventRecord){
 const response=completion.event?.response;
 if(completion.type!=="response.event"||completion.event?.type!=="response.completed"||!response?.id||response.status!=="completed")return null;
 const items=new Map<string,NonNullable<NonNullable<EventRecord["event"]>["item"]>>();
 for(const envelope of events){
  const e=envelope.event;
  if(envelope.type!=="response.event"||envelope.delegation_id!==completion.delegation_id||e?.type!=="response.output_item.done"||e.response_id!==response.id||!e.item?.id)continue;
  items.set(e.item.id,e.item);
 }
 const output=Array.from(items.values()).filter(i=>i.type==="message").flatMap(i=>i.content??[]).filter(c=>c.type==="output_text").map(c=>c.text??"").join("").trim();
 return {output,usage:response.usage,itemCount:items.size};
}

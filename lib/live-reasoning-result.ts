/** Associate nested events with the active response in the outer delegation.
 * The documented Responses output-item event has no response_id. Never mix parallel delegations
 * or reuse an item from an earlier response of the same delegation.
 */
type EventRecord={type?:string;delegation_id?:string;event?:{type?:string;response_id?:string;item?:{id?:string;type?:string;content?:{type?:string;text?:string}[]};response?:{id?:string;status?:string;usage?:{input_tokens?:number;output_tokens?:number;output_tokens_details?:{reasoning_tokens?:number}}}}};
export function reasoningResult(events:EventRecord[],completion:EventRecord){
 const response=completion.event?.response;
 if(completion.type!=="response.event"||completion.event?.type!=="response.completed"||!completion.delegation_id||!response?.id||response.status!=="completed")return null;
 const items=new Map<string,NonNullable<NonNullable<EventRecord["event"]>["item"]>>();
 let active:string|undefined,created=false;
 for(const envelope of events){
  if(envelope.type!=="response.event"||envelope.delegation_id!==completion.delegation_id)continue;
  const e=envelope.event;
  if(!e)continue;
  if(e.type==="response.created"){active=e.response?.id;items.clear();created=active===response.id;continue;}
  if(e.type==="response.completed"||e.type==="response.failed"||e.type==="response.incomplete"){
   if(e.response?.id===response.id)break;
   if(e.response?.id===active)active=undefined;
   continue;
  }
  if(active!==response.id||!created||e.type!=="response.output_item.done"||!e.item?.id||(e.response_id!==undefined&&e.response_id!==response.id))continue;
  items.set(e.item.id,e.item);
 }
 if(!created)return null;
 const output=Array.from(items.values()).filter(i=>i.type==="message").flatMap(i=>i.content??[]).filter(c=>c.type==="output_text").map(c=>c.text??"").join("").trim();
 return {output,usage:response.usage,itemCount:items.size};
}

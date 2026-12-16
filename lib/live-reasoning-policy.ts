/** Candidate policy for isolated evaluation. Never changes clinical permissions, tool routing or model configuration on its own. */
export type ReasoningProfile="low"|"medium"|"high";
export type ReasoningTask={kind:"read"|"navigate"|"clinical"|"write"|"unknown";single:boolean;identityVerified:boolean;ambiguous:boolean;pendingConfirmation:boolean;clinicalReview:boolean};
export function candidateReasoning(task:ReasoningTask):ReasoningProfile{
 if(task.ambiguous||task.clinicalReview||task.kind==="clinical")return "high";
 if(task.pendingConfirmation||task.kind==="write"||task.kind==="unknown"||!task.identityVerified||!task.single)return "medium";
 return task.kind==="read"||task.kind==="navigate"?"low":"medium";
}
/** Session updates affect later backend responses; only send while the delegation is idle. */
export function reasoningUpdate(effort:ReasoningProfile,eventId:string){
 return {type:"session.update" as const,event_id:eventId,session:{delegation:{type:"responses",responses:{reasoning:{effort}}}}};
}
export function confirmedReasoning(event:unknown,eventId:string,effort:ReasoningProfile):boolean{
 if(!event||typeof event!=="object")return false;
 const e=event as {type?:string;client_event_id?:string;session?:{delegation?:{responses?:{reasoning?:{effort?:string}}}}};
 return e.type==="session.updated"&&e.client_event_id===eventId&&e.session?.delegation?.responses?.reasoning?.effort===effort;
}

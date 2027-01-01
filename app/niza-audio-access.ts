import {developerEmails} from "../lib/developer-dashboard.ts";
import {resolveOwnerWithRegistration,type OwnerConfig} from "./access-owners.ts";

// La numeración coincide con actor(). El cliente nunca elige un correo ni un owner_id.
export async function audioAccess(config:OwnerConfig & {DEVELOPER_EMAILS?:string},email:string,personal:string,
  target:string|null,action:string|null,readActions:string[]){
  const [first,second]=Array.from(developerEmails(config.DEVELOPER_EMAILS));
  const viewer=email?.trim().toLowerCase();
  const canReview=!!second && viewer===first;
  const shared=!!second && viewer===second;
  if(target===null)return {personal,canReview,shared,remote:false};
  if(!canReview||target!=="2"||!action||!readActions.includes(action))return null;
  const other=await resolveOwnerWithRegistration(second,config);
  if(!other.ok||other.owner.ownerId===personal)return null;
  return {personal:other.owner.ownerId,canReview,shared:false,remote:true};
}

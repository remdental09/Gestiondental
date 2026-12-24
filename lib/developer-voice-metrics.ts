import {developerEmails} from "./developer-dashboard.ts";

export const periods={today:"Hoy",week:"Últimos 7 días",month:"Este mes",last30:"Últimos 30 días"};
export type VoicePeriod=keyof typeof periods;
const zero=()=>({sessions:0,active:0,standby:0,seconds:0,micros:0,measured:0,speech:0,work:0,quiet:0,calls:0,input:0,output:0});
type Usage=ReturnType<typeof zero>;
type Daily=Usage & {owner_id:string;email:string;name:string;day:string|null};
type DB={prepare(sql:string):{bind(...values:unknown[]):{all<T>():Promise<{results:T[]}>}}};
const dayBefore=(day:string,n:number)=>new Date(Date.parse(day+"T12:00:00Z")-n*86400000).toISOString().slice(0,10);

// No sumar audio_seconds de ai_usage: puede incluir segundos que ya informa Live.
// Agrupar antes de cruzar por cuenta para no multiplicar tokens por cada sesión.
export const usageSql=`WITH
 voice AS (
   SELECT u.owner_id,u.day,count(*) sessions,sum(u.active_seconds) active,sum(u.standby_seconds) standby,
     sum(u.billable_seconds) seconds,sum(u.estimated_cost_micros) micros,count(e.session_id) measured,
     sum(e.speech_seconds) speech,sum(e.work_seconds) work,sum(e.quiet_seconds) quiet,
     0 calls,0 input,0 output
   FROM live_session_usage u LEFT JOIN live_session_efficiency e ON e.owner_id=u.owner_id AND e.session_id=u.session_id
   WHERE u.day BETWEEN ? AND ? GROUP BY u.owner_id,u.day
 ), activity AS (
   SELECT * FROM voice UNION ALL
   SELECT owner_id,day,0,0,0,0,0,0,0,0,0,calls,input_tokens,output_tokens FROM ai_usage WHERE day BETWEEN ? AND ?
 ), accounts AS (
   SELECT owner_id FROM app_users UNION SELECT owner_id FROM clinician_profiles
   UNION SELECT owner_id FROM niza_allocations UNION SELECT owner_id FROM activity
 )
 SELECT a.owner_id,lower(coalesce(nullif(trim(u.email),''),trim(p.email),'')) email,
   coalesce(nullif(trim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')),''),u.google_name,'') name,
   v.day,v.sessions,v.active,v.standby,v.seconds,v.micros,v.measured,v.speech,v.work,v.quiet,v.calls,v.input,v.output
 FROM accounts a LEFT JOIN app_users u ON u.owner_id=a.owner_id
 LEFT JOIN clinician_profiles p ON p.owner_id=a.owner_id LEFT JOIN activity v ON v.owner_id=a.owner_id
 ORDER BY email,a.owner_id`;

export async function developerVoiceMetrics(db:DB,raw:string|undefined,today:string){
 const devs=developerEmails(raw);
 const starts={today,week:dayBefore(today,6),month:today.slice(0,7)+"-01",last30:dayBefore(today,29)};
 const first=starts.month<starts.last30?starts.month:starts.last30;
 const {results}=await db.prepare(usageSql).bind(first,today,first,today).all<Daily>();
 const summary=()=>({today:zero(),week:zero(),month:zero(),last30:zero()});
 const totals=summary();
 const accounts=new Map<string,ReturnType<typeof summary>&{email:string;name:string;developer:boolean}>();
 const fields=Object.keys(zero()) as (keyof Usage)[];
 for(const r of results){
  let account=accounts.get(r.owner_id);
  if(!account){
   account={email:r.email,name:r.name,developer:devs.has(r.email),...summary()};
   accounts.set(r.owner_id,account);
  }
  if(!r.day)continue;
  for(const period of Object.keys(starts) as VoicePeriod[]){
   if(r.day<starts[period])continue;
   for(const field of fields){
    const n=Number(r[field])||0;
    account[period][field]+=n;
    totals[period][field]+=n;
   }
  }
 }
 return {today,totals,accounts:[...accounts.values()]};
}
export type DeveloperVoiceMetrics=Awaited<ReturnType<typeof developerVoiceMetrics>>;

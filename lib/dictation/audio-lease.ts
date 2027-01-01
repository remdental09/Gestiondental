type LeaseDb = { prepare(sql: string): { bind(...args: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> } } };
export const AUDIO_LEASE_MS = 120_000;
export const NIZA_RECOVERY_LEASE_MS = 15_000;
export const NIZA_RECOVERY_SERVER_TIMEOUT_MS = 7_000;
const CANCEL_MARKER_MS = 45_000; // exceeds upload + short lease; never contains audio or a patient
export const validRecoveryRequestId=(id:unknown):id is string=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export const recoveryLeaseToken=(id:string)=>`niza:${id}`;
/** Atomic across Worker instances. An expired request cannot release its successor. */
export async function acquireAudioLease(db: LeaseDb, owner: string, token: string, now = Date.now(), leaseMs = AUDIO_LEASE_MS, recovery=false): Promise<boolean> {
  const values=recovery?"SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM audio_recovery_cancellations WHERE owner_id=? AND token=? AND expires_at>?)":"VALUES (?, ?, ?)";
  const args=recovery?[owner,token,now+leaseMs,owner,token,now,now]:[owner,token,now+leaseMs,now];
  const row=await db.prepare(`INSERT INTO audio_transcription_leases (owner_id, token, expires_at) ${values} ON CONFLICT(owner_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at WHERE audio_transcription_leases.expires_at <= ? RETURNING token`).bind(...args).first<{token:string}>();
  return row?.token===token;
}
export async function releaseAudioLease(db:LeaseDb,owner:string,token:string):Promise<void>{
  await db.prepare("DELETE FROM audio_transcription_leases WHERE owner_id = ? AND token = ?").bind(owner,token).run();
}
async function cancelledRecovery(db:LeaseDb,owner:string,token:string,now=Date.now()){
  return !!await db.prepare("SELECT 1 AS cancelled FROM audio_recovery_cancellations WHERE owner_id=? AND token=? AND expires_at>?").bind(owner,token,now).first();
}
/** Only the authenticated owner and exact opaque request ID can mark/release a rescue.
 * Mark first so a canceled upload cannot acquire its lease after the cancellation arrives. */
export async function cancelAudioRecovery(db:LeaseDb,owner:string,token:string,now=Date.now()){
  if(!token.startsWith("niza:")||!validRecoveryRequestId(token.slice(5)))throw new Error("invalid recovery id");
  await db.prepare("INSERT INTO audio_recovery_cancellations(owner_id,token,expires_at) VALUES(?,?,?) ON CONFLICT(owner_id,token) DO UPDATE SET expires_at=excluded.expires_at").bind(owner,token,now+CANCEL_MARKER_MS).run();
  await releaseAudioLease(db,owner,token);
  await purgeAudioRecoveryCancellations(db,now).catch(()=>undefined);
}
export async function purgeAudioRecoveryCancellations(db:LeaseDb,now=Date.now()){
  await db.prepare("DELETE FROM audio_recovery_cancellations WHERE expires_at<=?").bind(now).run();
}
export class AudioLeaseError extends Error {
  readonly kind:"busy"|"unavailable"|"cancelled";
  constructor(kind:"busy"|"unavailable"|"cancelled"){super(kind);this.kind=kind;}
}
/** Retain acquisition/work/cleanup before the first D1 write. The provider receives the
 * abort signal, but cleanup does not. The exact token protects a successor's reservation. */
export function withAudioLease<T>(options:{
  db:LeaseDb;owner:string;token:string;signal:AbortSignal;
  retain:(job:Promise<unknown>)=>void;leaseMs?:number;recovery?:boolean;
  work:(signal:AbortSignal)=>Promise<T>;
}):Promise<T>{
  const {db,owner,token,signal,retain,leaseMs,work,recovery=false}=options;
  let retained=false;
  const job=Promise.resolve().then(async()=>{
    if(!retained)throw new AudioLeaseError("unavailable");
    signal.throwIfAborted();
    // A failed acknowledgement can still mean the INSERT took effect. Delete only our token.
    let mayOwn=true;
    try{
      let acquired:boolean;
      try{acquired=await acquireAudioLease(db,owner,token,Date.now(),leaseMs,recovery);}
      catch{throw new AudioLeaseError("unavailable");}
      mayOwn=acquired;
      if(!acquired)throw new AudioLeaseError(recovery&&await cancelledRecovery(db,owner,token)?"cancelled":"busy");
      signal.throwIfAborted();
      // Explicit cancellation also works behind a proxy that doesn't propagate request.signal.
      const stop=new AbortController(),workSignal=recovery?AbortSignal.any([signal,stop.signal]):signal;
      let checking=false;
      const timer=recovery?setInterval(()=>{
        if(checking||workSignal.aborted)return;checking=true;
        void cancelledRecovery(db,owner,token).then(cancelled=>{if(cancelled)stop.abort(new AudioLeaseError("cancelled"));},()=>stop.abort(new AudioLeaseError("unavailable"))).finally(()=>{checking=false;});
      },250):undefined;
      try{
        if(recovery&&await cancelledRecovery(db,owner,token))stop.abort(new AudioLeaseError("cancelled"));
        workSignal.throwIfAborted();
        const result=await work(workSignal);
        workSignal.throwIfAborted();
        if(recovery&&await cancelledRecovery(db,owner,token))throw new AudioLeaseError("cancelled");
        return result;
      }catch(error){if(stop.signal.aborted)throw stop.signal.reason;if(signal.aborted)throw signal.reason;throw error;}
      finally{clearInterval(timer);}
    }finally{
      if(mayOwn){
        try{await releaseAudioLease(db,owner,token);}
        catch{await releaseAudioLease(db,owner,token).catch(()=>{/* bounded expiry remains */});}
      }
    }
  });
  retain(job.then(()=>undefined,()=>undefined));
  retained=true;
  return job;
}

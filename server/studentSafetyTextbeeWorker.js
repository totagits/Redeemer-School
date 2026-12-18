import { randomUUID, createHash } from 'node:crypto';
import { createTextbeeSafetyAdapter, normalizeSafetyPhone, safetySmsMessage, safetyPayloadFingerprint, TextbeeSafetyError } from './textbeeSafety.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const alertAgeMs=15*60*1000;
const deliveryAgeMs=24*60*60*1000;
export function textbeeWorkerConfig(env=process.env){
 if(env.STUDENT_SAFETY_ENABLE!=='true'||env.STUDENT_SAFETY_SMS_LIVE!=='true')return null;
 const schoolId=env.STUDENT_SAFETY_SMS_SCHOOL_ID;
 if(!uuid.test(String(schoolId)))throw new Error('Safety SMS requires a specific configured school UUID.');
 if(!env.TEXTBEE_API_KEY||!env.TEXTBEE_DEVICE_ID)throw new Error('Safety SMS requires a configured TextBee gateway.');
 return {schoolId,apiKey:env.TEXTBEE_API_KEY,deviceId:env.TEXTBEE_DEVICE_ID};
}
export function idempotencyKey(row){
 return 'eduerp-safety-'+createHash('sha256').update([row.school_id,row.event_id,row.guardian_id].join(':')).digest('hex');
}
export function preflight(row,now=Date.now()){
 if(!row||!row.active||!row.authorized_history||!row.communication_consent||!row.sms_enabled||row.consent_status!=='GRANTED'||!row.phone_verified_at||!row.phone||row.phone!==row.verified_phone)
   return {eligible:false,reason:'CONSENT_OR_VERIFICATION_CHANGED'};
 if(!Number.isFinite(new Date(row.recorded_at).getTime())||now-new Date(row.recorded_at).getTime()>alertAgeMs||new Date(row.recorded_at).getTime()>now)
   return {eligible:false,reason:'STALE_EVENT'};
 if(row.quiet_now)return {eligible:false,reason:'GUARDIAN_QUIET_HOURS'};
 try{return {eligible:true,to:normalizeSafetyPhone(row.phone),message:safetySmsMessage(row.action,row.recorded_at)};}
 catch{return {eligible:false,reason:'INVALID_PHONE_OR_EVENT'};}
}
async function tx(pool,schoolId,fn){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const role=await c.query('SELECT NOT rolsuper AND NOT rolbypassrls AS safe FROM pg_roles WHERE rolname=current_user');
  if(role.rows[0]?.safe!==true)throw new Error('Unsafe SMS worker database role.');
  await c.query("SELECT set_config('app.current_school_id',$1,true)",[schoolId]);
  const r=await fn(c);await c.query('COMMIT');return r;
 }catch(e){try{await c.query('ROLLBACK');}catch{}throw e;}finally{c.release();}
}
async function claim(pool,schoolId){
 return tx(pool,schoolId,async c=>{
   // An expired claim is ambiguous: retry only with the same key and fingerprint.
   const q=await c.query(`SELECT school_id,event_id,guardian_id,attempt_count,status,payload_fingerprint,claimed_at
     FROM safety_sms_outbox WHERE school_id=$1 AND (
       (status IN ('PENDING_REVIEW','RETRY_WAIT') AND next_attempt_at<=now()) OR
       (status='DISPATCHING' AND claimed_at<now()-interval '90 seconds'))
     ORDER BY queued_at LIMIT 1 FOR UPDATE SKIP LOCKED`,[schoolId]);
   if(!q.rowCount)return null;
   const r=q.rows[0],claimId=randomUUID();
   if(r.attempt_count>=3){
     await c.query(`UPDATE safety_sms_outbox SET status='UNKNOWN',claim_id=NULL,last_error_code='ATTEMPT_LIMIT'
       WHERE school_id=$1 AND event_id=$2 AND guardian_id=$3`,[schoolId,r.event_id,r.guardian_id]);
     return {retired:true};
   }
   await c.query(`UPDATE safety_sms_outbox SET status='DISPATCHING',claim_id=$4,claimed_at=now(),attempt_count=attempt_count+1
     WHERE school_id=$1 AND event_id=$2 AND guardian_id=$3`,[schoolId,r.event_id,r.guardian_id,claimId]);
   return {...r,claimId,attempt_count:r.attempt_count+1};
 });
}
async function sendClaim(pool,schoolId,claimRow,adapter,apiKey){
 const keyArgs=[schoolId,claimRow.event_id,claimRow.guardian_id,claimRow.claimId];
 const where='school_id=$1 AND event_id=$2 AND guardian_id=$3 AND claim_id=$4';
 // Persist the exact payload fingerprint before any external request, so a crash
 // can only replay the same body within the alert freshness window.
 const prepared=await tx(pool,schoolId,async c=>{
   const q=await c.query(`SELECT * FROM safety_sms_outbox WHERE ${where} AND status='DISPATCHING' FOR UPDATE`,keyArgs);
   if(!q.rowCount)return false;
   const info=await contact(c,schoolId,claimRow);
   const check=preflight(info);
   if(!check.eligible){
     const status=claimRow.attempt_count>1||claimRow.payload_fingerprint?'UNKNOWN':check.reason==='STALE_EVENT'?'EXPIRED':'CANCELLED';
     await c.query(`UPDATE safety_sms_outbox SET status=$5,claim_id=NULL,last_error_code=$6 WHERE ${where}`,[...keyArgs,status,check.reason]);return false;
   }
   const hash=safetyPayloadFingerprint(apiKey,adapter.deviceId,check.to,check.message);
   if(q.rows[0].payload_fingerprint&&q.rows[0].payload_fingerprint!==hash){
     await c.query(`UPDATE safety_sms_outbox SET status='UNKNOWN',claim_id=NULL,last_error_code='PAYLOAD_CHANGED' WHERE ${where}`,keyArgs);return false;
   }
   await c.query(`UPDATE safety_sms_outbox SET payload_fingerprint=$5,provider_device_id=$6 WHERE ${where}`,[...keyArgs,hash,adapter.deviceId]);
   return hash;
 });
 if(!prepared)return;
 await tx(pool,schoolId,async c=>{
   const q=await c.query(`SELECT * FROM safety_sms_outbox WHERE ${where} AND status='DISPATCHING' FOR UPDATE`,keyArgs);
   if(!q.rowCount)return;
   // Lock consent and verified-contact rows during final preflight and bounded
   // provider call, preventing a concurrent consent/contact edit from racing it.
   const check=preflight(await contact(c,schoolId,claimRow));
   if(!check.eligible||safetyPayloadFingerprint(apiKey,adapter.deviceId,check.to,check.message)!==prepared){
     await c.query(`UPDATE safety_sms_outbox SET status=$5,claim_id=NULL,last_error_code=$6 WHERE ${where}`,[...keyArgs,claimRow.attempt_count>1?'UNKNOWN':'CANCELLED',check.eligible?'PAYLOAD_CHANGED':check.reason]);return;
   }
   let accepted;
   try{accepted=await adapter.send({to:check.to,message:check.message,idempotencyKey:idempotencyKey(claimRow)});}
   catch(e){
     const safe=e instanceof TextbeeSafetyError?e:new TextbeeSafetyError('TEXTBEE_UNCERTAIN',{retry:true,ambiguous:true});
     const retry=safe.retry&&claimRow.attempt_count<3;
     const status=retry?'RETRY_WAIT':safe.ambiguous||claimRow.attempt_count>1?'UNKNOWN':'FAILED';
     await c.query(`UPDATE safety_sms_outbox SET status=$5,claim_id=NULL,last_error_code=$6,next_attempt_at=now()+interval '60 seconds' WHERE ${where}`,[...keyArgs,status,safe.code]);return;
   }
   await c.query(`UPDATE safety_sms_outbox SET status='ACCEPTED',provider_batch_id=$5,accepted_at=now(),claim_id=NULL,last_error_code=NULL,next_attempt_at=now()+interval '30 seconds' WHERE ${where}`,[...keyArgs,accepted.batchId]);
 });
}
async function contact(c,schoolId,r){
 const q=await c.query(`SELECT e.action,e.recorded_at,g.active,g.phone,sg.communication_consent,gc.history_allowed AS authorized_history,
   gc.verified_phone,gc.phone_verified_at,cp.enabled AS sms_enabled,cp.consent_status,
   CASE WHEN cp.quiet_hours_start IS NULL OR cp.quiet_hours_end IS NULL THEN false
     WHEN cp.quiet_hours_start=cp.quiet_hours_end THEN true
     WHEN cp.quiet_hours_start<cp.quiet_hours_end THEN (now() AT TIME ZONE 'Africa/Monrovia')::time>=cp.quiet_hours_start AND (now() AT TIME ZONE 'Africa/Monrovia')::time<cp.quiet_hours_end
     ELSE (now() AT TIME ZONE 'Africa/Monrovia')::time>=cp.quiet_hours_start OR (now() AT TIME ZONE 'Africa/Monrovia')::time<cp.quiet_hours_end END AS quiet_now
   FROM safety_events e JOIN student_guardians sg ON sg.school_id=e.school_id AND sg.student_id=e.student_id
   JOIN guardians g ON g.school_id=sg.school_id AND g.id=sg.guardian_id
   JOIN safety_guardian_controls gc ON gc.school_id=sg.school_id AND gc.student_id=sg.student_id AND gc.guardian_id=sg.guardian_id
   JOIN communication_preferences cp ON cp.school_id=g.school_id AND cp.guardian_id=g.id AND cp.channel='SMS'
   WHERE e.school_id=$1 AND e.id=$2 AND g.id=$3 FOR SHARE OF sg,g,gc,cp`,[schoolId,r.event_id,r.guardian_id]);
 return q.rows[0];
}
async function pollOne(pool,schoolId,adapter){
 return tx(pool,schoolId,async c=>{
   const q=await c.query(`SELECT * FROM safety_sms_outbox WHERE school_id=$1 AND status IN ('ACCEPTED','SENT','UNKNOWN')
      AND provider_batch_id IS NOT NULL AND next_attempt_at<=now() ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED`,[schoolId]);
   const r=q.rows[0];if(!r)return false;
   const args=[schoolId,r.event_id,r.guardian_id];
   if(r.provider_device_id!==adapter.deviceId||!r.accepted_at||Date.now()-new Date(r.accepted_at).getTime()>deliveryAgeMs){
     await c.query(`UPDATE safety_sms_outbox SET status=CASE WHEN status='SENT' THEN 'SENT' ELSE 'UNKNOWN' END,
        last_error_code='DELIVERY_NOT_CONFIRMED',next_attempt_at='infinity' WHERE school_id=$1 AND event_id=$2 AND guardian_id=$3`,args);return true;
   }
   try{
     const state=await adapter.delivery(r.provider_batch_id);
     // Do not downgrade a carrier-accepted send on a transient status response.
     const next=r.status==='SENT'&&state==='ACCEPTED'?'SENT':state;
     await c.query(`UPDATE safety_sms_outbox SET status=$4,last_checked_at=now(),last_error_code=NULL,next_attempt_at=now()+interval '60 seconds' WHERE school_id=$1 AND event_id=$2 AND guardian_id=$3`,[...args,next]);
   }catch{
     await c.query(`UPDATE safety_sms_outbox SET last_checked_at=now(),last_error_code='DELIVERY_CHECK_UNAVAILABLE',next_attempt_at=now()+interval '2 minutes' WHERE school_id=$1 AND event_id=$2 AND guardian_id=$3`,args);
   }
   return true;
 });
}
/** One small cycle; no credentials or payloads logged. The API and worker remain opt-in. */
export async function runSafetyTextbeeCycle({pool,schoolId,apiKey,adapter}){
 const r=await claim(pool,schoolId);
 if(r&&!r.retired)await sendClaim(pool,schoolId,r,adapter,apiKey);
 await pollOne(pool,schoolId,adapter);
 return Boolean(r);
}
export function startSafetyTextbeeWorker({pool,env=process.env}){
 const config=textbeeWorkerConfig(env);
 if(!config)return ()=>{};
 if(!pool)throw new Error('Safety SMS requires the runtime database.');
 const adapter=createTextbeeSafetyAdapter(config);
 let stopped=false,busy=false,timer;
 const tick=async()=>{
   if(stopped||busy)return;busy=true;
   try{await runSafetyTextbeeCycle({pool,...config,adapter});}
   catch(e){console.error('[safety-textbee] cycle failed',{code:String(e?.code||'WORKER_ERROR').slice(0,60)});}
   finally{busy=false;if(!stopped)timer=setTimeout(tick,15000);}
 };
 timer=setTimeout(tick,1000);
 return ()=>{stopped=true;clearTimeout(timer);};
}

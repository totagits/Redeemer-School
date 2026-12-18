import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {runSafetyTextbeeCycle} from './studentSafetyTextbeeWorker.js';
const url=process.env.SAFETY_TEST_DATABASE_URL;
test('TextBee worker queues and reconciles a synthetic event, rechecks withdrawn consent, no live sends',{skip:!url},async()=>{
 if(process.env.SAFETY_TEST_DISPOSABLE!=='true')throw new Error('Disposable safety database required.');
 const pg=(await import('pg')).default;
 const admin=new pg.Client({connectionString:url});await admin.connect();
 const db=(await admin.query('SELECT current_database() AS name')).rows[0].name;assert.match(db,/^safety_test(?:_|$)/);
 const runtime=new pg.Pool({connectionString:url});
 const pool={async connect(){const c=await runtime.connect();try{await c.query('SET ROLE redeemer_runtime');return c;}catch(e){c.release();throw e;}}};
 const school=randomUUID(),campus=randomUUID(),student=randomUUID(),actor=randomUUID(),guardian=randomUUID(),event=randomUUID(),event2=randomUUID();
 const samplePhone='+231887000000';let sent=0,polls=0;
 const adapter={deviceId:'a'.repeat(24),async send({to,message,idempotencyKey}){sent++;assert.equal(to,samplePhone);assert.match(message,/Campus arrival/);assert.match(idempotencyKey,/^eduerp-safety-/);return {batchId:'b'.repeat(24),state:'ACCEPTED'};},async delivery(){polls++;return 'DELIVERED';}};
 const options={pool,schoolId:school,apiKey:'synthetic-key',adapter};
 try{
   await admin.query('BEGIN');
   await admin.query('INSERT INTO schools(id,code,name) VALUES($1,$2,$3)',[school,'SC-TB-'+school,'Synthetic SMS Test']);
   await admin.query('INSERT INTO campuses(id,school_id,code,name) VALUES($1,$2,$3,$4)',[campus,school,'GATE','Synthetic gate']);
   await admin.query('INSERT INTO students(id,school_id,campus_id,student_number,first_name,last_name) VALUES($1,$2,$3,$4,$5,$6)',[student,school,campus,'SAMPLE','Fictional','Learner']);
   await admin.query('INSERT INTO user_accounts(id,school_id,campus_id,email,password_hash,full_name,role) VALUES($1,$2,$3,$4,$5,$6,$7)',[actor,school,campus,'test@example.invalid','not-a-real-login','Fictional Officer','SECURITY_OFFICER']);
   await admin.query('INSERT INTO guardians(id,school_id,first_name,last_name,phone) VALUES($1,$2,$3,$4,$5)',[guardian,school,'Fictional','Guardian',samplePhone]);
   await admin.query('INSERT INTO student_guardians(school_id,student_id,guardian_id,relationship,communication_consent) VALUES($1,$2,$3,$4,true)',[school,student,guardian,'guardian']);
   await admin.query(`INSERT INTO communication_preferences(school_id,guardian_id,channel,enabled,consent_status) VALUES($1,$2,'SMS',true,'GRANTED')`,[school,guardian]);
   await admin.query('INSERT INTO safety_guardian_controls(school_id,student_id,guardian_id,history_allowed,verified_phone,phone_verified_at,reviewed_by) VALUES($1,$2,$3,true,$4,now(),$5)',[school,student,guardian,samplePhone,actor]);
   const insertEvent=async(id,version)=>admin.query(`INSERT INTO safety_events(school_id,id,student_id,campus_id,actor_id,request_id,request_fingerprint,action,prior_state,state,version,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,'GATE_IN','UNKNOWN','CAMPUS',$8,now())`,[school,id,student,campus,actor,randomUUID(),'a'.repeat(64),version]);
   await insertEvent(event,1);
   await admin.query('INSERT INTO safety_sms_outbox(school_id,event_id,guardian_id) VALUES($1,$2,$3)',[school,event,guardian]);
   await admin.query('COMMIT');
   await runSafetyTextbeeCycle(options);
   let r=(await admin.query('SELECT status,provider_batch_id FROM safety_sms_outbox WHERE school_id=$1 AND event_id=$2',[school,event])).rows[0];
   assert.equal(r.status,'ACCEPTED');assert.equal(r.provider_batch_id,'b'.repeat(24));assert.equal(sent,1);
   await admin.query('UPDATE safety_sms_outbox SET next_attempt_at=now() WHERE school_id=$1 AND event_id=$2',[school,event]);
   await runSafetyTextbeeCycle(options);
   r=(await admin.query('SELECT status FROM safety_sms_outbox WHERE school_id=$1 AND event_id=$2',[school,event])).rows[0];
   assert.equal(r.status,'DELIVERED');assert.equal(polls,1);assert.equal(sent,1);
   await admin.query("UPDATE communication_preferences SET consent_status='WITHDRAWN' WHERE school_id=$1 AND guardian_id=$2 AND channel='SMS'",[school,guardian]);
   await insertEvent(event2,2);
   await admin.query('INSERT INTO safety_sms_outbox(school_id,event_id,guardian_id) VALUES($1,$2,$3)',[school,event2,guardian]);
   await runSafetyTextbeeCycle(options);
   r=(await admin.query('SELECT status FROM safety_sms_outbox WHERE school_id=$1 AND event_id=$2',[school,event2])).rows[0];
   assert.equal(r.status,'CANCELLED');assert.equal(sent,1);
 }finally{await runtime.end();await admin.end();}
 // Fixtures reside only in the ephemeral CI database; no real records are read or changed.
});

import test from 'node:test';import assert from 'node:assert/strict';
import {createTextbeeSafetyAdapter,normalizeSafetyPhone,safetySmsMessage,safetyPayloadFingerprint} from './textbeeSafety.js';
import {preflight,textbeeWorkerConfig,idempotencyKey} from './studentSafetyTextbeeWorker.js';
const dev='a'.repeat(24),batch='b'.repeat(24),phone='+231887000000',key='synthetic-key';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
test('TextBee explicit device, one recipient and stable idempotency key',async()=>{
 let call;const a=createTextbeeSafetyAdapter({apiKey:key,deviceId:dev,fetchImpl:async(url,options)=>{call={url,options};return response({data:{success:true,smsBatchId:batch,recipientCount:1}});}});
 const result=await a.send({to:phone,message:'Fictional test',idempotencyKey:'test-key'});
 assert.equal(result.state,'ACCEPTED');assert.equal(result.batchId,batch);
 assert.equal(call.url,'https://api.textbee.dev/api/v1/gateway/send-sms');
 assert.deepEqual(JSON.parse(call.options.body),{recipients:[phone],message:'Fictional test',deviceId:dev});
 assert.equal(call.options.headers['Idempotency-Key'],'test-key');assert.equal(call.options.headers['x-api-key'],key);
 assert.equal(call.options.redirect,'error');
});
test('distinguishes acceptance, carrier send and delivery receipt',async()=>{
 for(const [b,want] of [[{pendingCount:1},'ACCEPTED'],[{sentCount:1},'SENT'],[{deliveredCount:1},'DELIVERED'],[{failureCount:1},'FAILED'],[{unknownCount:1},'UNKNOWN']]){
  const a=createTextbeeSafetyAdapter({apiKey:key,deviceId:dev,fetchImpl:async(url)=>{assert.match(url,new RegExp('/devices/'+dev+'/sms-batch/'+batch+'$'));return response({data:{batch:{_id:batch,recipientCount:1,...b}}});}});
  assert.equal(await a.delivery(batch),want);
 }
});
test('provider rejects, throttles or ambiguous requests never count as delivery',async()=>{
 for(const [status,retry,ambiguous] of [[401,false,false],[429,true,false],[503,true,false],[409,true,true],[500,true,true]]){
   const a=createTextbeeSafetyAdapter({apiKey:key,deviceId:dev,fetchImpl:async()=>response({},status)});
   await assert.rejects(a.send({to:phone,message:'test',idempotencyKey:'k'}),e=>e.retry===retry&&e.ambiguous===ambiguous);
 }
 const a=createTextbeeSafetyAdapter({apiKey:key,deviceId:dev,fetchImpl:async()=>{throw new Error('synthetic timeout');}});
 await assert.rejects(a.send({to:phone,message:'test',idempotencyKey:'k'}),e=>e.retry&&e.ambiguous);
});
test('Liberian phone normalization and minimal notification content',()=>{
 assert.equal(normalizeSafetyPhone('231887000000'),phone);
 assert.equal(normalizeSafetyPhone('0887000000'),phone);
 assert.throws(()=>normalizeSafetyPhone('+12025550123'));
 assert.match(safetySmsMessage('GATE_IN','2026-12-18T07:42:00Z'),/Campus arrival recorded 2026-12-18 07:42 GMT/);
 assert.doesNotMatch(safetySmsMessage('GATE_IN','2026-12-18T07:42:00Z'),/student_number|https?:|guardianId/);
});
test('worker refuses missing opt-in and school id',()=>{
 assert.equal(textbeeWorkerConfig({}),null);
 assert.equal(textbeeWorkerConfig({STUDENT_SAFETY_ENABLE:'true'}),null);
 assert.throws(()=>textbeeWorkerConfig({STUDENT_SAFETY_ENABLE:'true',STUDENT_SAFETY_SMS_LIVE:'true'}));
});
test('contact and consent changes, quiet hours and stale event block dispatch',()=>{
 const now=Date.parse('2026-12-18T07:42:00Z');
 const row={active:true,authorized_history:true,communication_consent:true,sms_enabled:true,consent_status:'GRANTED',phone_verified_at:new Date(now),phone,verified_phone:phone,action:'GATE_IN',recorded_at:new Date(now),quiet_now:false};
 assert.equal(preflight(row,now).eligible,true);
 for(const delta of [{active:false},{consent_status:'WITHDRAWN'},{verified_phone:'+231880000000'},{phone_verified_at:null},{quiet_now:true},{recorded_at:new Date(now-20*60000)}])assert.equal(preflight({...row,...delta},now).eligible,false);
});
test('fingerprint changes if address, device, message or API key changes',()=>{
 const initial=safetyPayloadFingerprint(key,dev,phone,'test');
 for(const args of [['other',dev,phone,'test'],[key,batch,phone,'test'],[key,dev,'+231880000000','test'],[key,dev,phone,'changed']])assert.notEqual(initial,safetyPayloadFingerprint(...args));
 assert.equal(idempotencyKey({school_id:'a',event_id:'b',guardian_id:'c'}),idempotencyKey({school_id:'a',event_id:'b',guardian_id:'c'}));
});

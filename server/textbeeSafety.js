import { createHmac } from 'node:crypto';

const base='https://api.textbee.dev/api/v1/gateway';
const objectId=/^[0-9a-f]{24}$/i;
export class TextbeeSafetyError extends Error {
 constructor(code,{retry=false,ambiguous=false}={}){super(code);this.name='TextbeeSafetyError';this.code=code;this.retry=retry;this.ambiguous=ambiguous;}
}
export function normalizeSafetyPhone(value){
 const v=String(value||'').trim().replace(/[\s()-]/g,'');
 const n=v.startsWith('00231')?'+'+v.slice(2):v.startsWith('231')?'+'+v:v.startsWith('0')?'+231'+v.slice(1):v;
 // Liberia only for this rollout, international format with valid length.
 if(!/^\+231[1-9]\d{7,8}$/.test(n))throw new TextbeeSafetyError('INVALID_LIBERIA_PHONE');
 return n;
}
const wording={GATE_IN:'Campus arrival',BUS_PICKUP:'School bus boarding',BUS_TO_CAMPUS:'Campus handover',CAMPUS_TO_BUS:'School bus boarding',GATE_RELEASE:'Authorized departure',BUS_RELEASE:'Authorized bus release'};
export function safetySmsMessage(action,recordedAt){
 const label=Object.hasOwn(wording,action)?wording[action]:null;
 const d=new Date(recordedAt);
 if(!label||!Number.isFinite(d.getTime()))throw new TextbeeSafetyError('INVALID_EVENT');
 const time=d.toISOString().slice(11,16);
 const date=d.toISOString().slice(0,10);
 // Intentionally exclude names, student numbers, school routes, pickup persons and deep links.
 return 'EduERP school safety: '+label+' recorded '+date+' '+time+' GMT. Open your Parent Portal for learner details.';
}
export function safetyPayloadFingerprint(secret,deviceId,to,message){
 return createHmac('sha256',secret).update(JSON.stringify([deviceId,to,message])).digest('hex');
}
export function createTextbeeSafetyAdapter({apiKey,deviceId,fetchImpl=globalThis.fetch}){
 if(typeof apiKey!=='string'||!apiKey.trim()||!objectId.test(String(deviceId)))throw new TextbeeSafetyError('TEXTBEE_NOT_CONFIGURED');
 const headers={'x-api-key':apiKey,'Content-Type':'application/json','Accept':'application/json'};
 async function request(path,options={}){
   let response;
   try {response=await fetchImpl(base+path,{...options,redirect:'error',signal:AbortSignal.timeout(10000),headers:{...headers,...options.headers}});}
   catch{throw new TextbeeSafetyError('TEXTBEE_NETWORK_UNCERTAIN',{retry:true,ambiguous:true});}
   if(!response.ok){
     if([429,503].includes(response.status))throw new TextbeeSafetyError('TEXTBEE_TEMPORARY_'+response.status,{retry:true});
     if(response.status===409||response.status>=500)throw new TextbeeSafetyError('TEXTBEE_UNCERTAIN_'+response.status,{retry:true,ambiguous:true});
     throw new TextbeeSafetyError('TEXTBEE_REJECTED_'+response.status);
   }
   try{return await response.json();}catch{throw new TextbeeSafetyError('TEXTBEE_INVALID_RESPONSE',{ambiguous:true,retry:true});}
 }
 return {
   deviceId,
   async send({to,message,idempotencyKey}){
     if(!/^[A-Za-z0-9_-]{1,255}$/.test(String(idempotencyKey)))throw new TextbeeSafetyError('INVALID_IDEMPOTENCY_KEY');
     const data=await request('/send-sms',{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify({recipients:[normalizeSafetyPhone(to)],message,deviceId})});
     if(data?.data?.success!==true||!objectId.test(String(data?.data?.smsBatchId))||data.data.recipientCount!==1)
       throw new TextbeeSafetyError('TEXTBEE_ACCEPTANCE_UNCERTAIN',{retry:true,ambiguous:true});
     return {state:'ACCEPTED',batchId:data.data.smsBatchId};
   },
   async delivery(batchId){
     if(!objectId.test(String(batchId)))throw new TextbeeSafetyError('INVALID_BATCH_ID');
     const result=await request('/devices/'+deviceId+'/sms-batch/'+batchId);
     const batch=result?.data?.batch;
     // One recipient per batch. The aggregate counters are unambiguous when
     // the response reports a single recipient and a single terminal count.
     if(!batch||batch._id!==batchId||batch.recipientCount!==1)throw new TextbeeSafetyError('TEXTBEE_STATUS_UNCERTAIN');
     if(batch.deliveredCount===1)return 'DELIVERED';
     if(batch.sentCount===1)return 'SENT';
     if(batch.failureCount===1||batch.status==='cancelled')return 'FAILED';
     if(batch.unknownCount===1||batch.status==='unknown')return 'UNKNOWN';
     if(batch.pendingCount===1||batch.dispatchedCount===1||['pending','processing'].includes(batch.status))return 'ACCEPTED';
     throw new TextbeeSafetyError('TEXTBEE_STATUS_UNCERTAIN');
   }
 };
}

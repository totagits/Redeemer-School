import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { decideSupervision, selectSmsRecipients, SafetyPolicyError } from './studentSafetyCore.js';
import { resolveSafetyCredential, sendSafetyStudentPhoto } from './studentDigitalId.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actions = new Set(['GATE_IN','GATE_RELEASE','BUS_PICKUP','BUS_RELEASE','BUS_TO_CAMPUS','CAMPUS_TO_BUS']);
const busActions = new Set(['BUS_PICKUP','BUS_RELEASE','BUS_TO_CAMPUS','CAMPUS_TO_BUS']);
const staffRoles=['SECURITY_OFFICER','BUS_OPERATOR'];
const fail=(status,message)=>Object.assign(new Error(message),{status});
function csrf(req) {
 const a=Buffer.from(String(req.auth.claims.csrfToken||'')),b=Buffer.from(String(req.get('x-csrf-token')||''));
 return a.length>0&&a.length===b.length&&timingSafeEqual(a,b);
}
function actor(req) {
 const a=req.auth.account;
 return {id:a.id,schoolId:req.auth.claims.schoolId,campusId:a.campusId,roles:a.roles,permissions:a.permissions};
}
function scanner(a) {return a.campusId&&a.permissions.includes('safety.scan')&&a.roles.some(r=>staffRoles.includes(r))&&!a.roles.some(r=>['PARENT','STUDENT'].includes(r));}
function manager(a) {return a.campusId&&a.permissions.includes('safety.manage')&&a.roles.some(r=>['SCHOOL_ADMIN','CAMPUS_ADMIN','PRINCIPAL'].includes(r))&&!a.roles.some(r=>['PARENT','STUDENT'].includes(r));}

/** Read-only oversight is distinct from campus-bound scanning and approvals. */
export function supervisionScope(a) {
 if(!a.schoolId||!a.permissions.includes('safety.manage')||a.roles.some(r=>['PARENT','STUDENT'].includes(r)))return null;
 if(a.roles.includes('SCHOOL_ADMIN'))return {campusId:null};
 if(a.campusId&&a.roles.some(r=>['CAMPUS_ADMIN','PRINCIPAL'].includes(r)))return {campusId:a.campusId};
 return null;
}
export async function supervisionRoster(c,a) {
 const scope=supervisionScope(a);
 if(!scope)throw fail(403,'Student supervision oversight role required.');
 const q=await c.query(`SELECT s.id AS student_id,s.student_number,s.first_name,s.last_name,
  campus.name AS campus_name,COALESCE(e.state,'UNKNOWN') AS state,e.action,e.recorded_at
  FROM students s
  LEFT JOIN campuses campus ON campus.school_id=s.school_id AND campus.id=s.campus_id
  LEFT JOIN LATERAL (
    SELECT state,action,recorded_at,campus_id FROM safety_events
    WHERE school_id=s.school_id AND student_id=s.id ORDER BY version DESC LIMIT 1
  ) e ON true
  WHERE s.school_id=$1
    AND ($2::uuid IS NULL OR (s.campus_id=$2 AND (e.campus_id IS NULL OR e.campus_id=$2)))
    AND (s.status='ACTIVE' OR e.state IN ('CAMPUS','BUS_INBOUND','BUS_OUTBOUND'))
  ORDER BY s.last_name,s.first_name,s.student_number`,[a.schoolId,scope.campusId]);
 return q.rows;
}

function version(v){if(!Number.isSafeInteger(v)||v<0||v>2147483646)throw fail(400,'Invalid supervision version.');return v;}
function id(v){if(typeof v!=='string'||!uuid.test(v))throw fail(400,'Invalid reference.');return v.toLowerCase();}
function optionalId(v){return v==null||v===''?null:id(v);}
function publicEvent(row){return {id:row.id,action:row.action,state:row.state,version:row.version,recordedAt:row.recorded_at};}
async function end(req,res,status,payload,commit=true){
 const client=req.auth.client;req.auth.client=null;
 try{await client.query(commit?'COMMIT':'ROLLBACK');}catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
 return res.status(status).json(payload);
}
async function run(req,res,fn){
 try {if(req.auth.account.mustResetPassword)throw fail(403,'Complete the required password change first.');
   if(req.method!=='GET'&&!csrf(req))throw fail(403,'Session verification failed.');
   await fn(actor(req),req.auth.client);
 }catch(e){
   const c=req.auth?.client;req.auth.client=null;
   if(c){try{await c.query('ROLLBACK');}catch{}c.release();}
   const status=e instanceof SafetyPolicyError?409:e.status|| (e.code==='23505'?409:500);
   if(status===500)console.error('[student-safety]',{kind:e.name,code:e.code});
   if(!res.headersSent)res.status(status).json({error:status===500?'Safety request could not be completed.':e instanceof SafetyPolicyError?e.message:e.status?e.message:'Conflicting safety event.'});
 }
}
async function loadStudent(c,a,token,lock=false){
 const row=await resolveSafetyCredential(c,a.schoolId,token,{lock});
 if(!row||row.campus_id!==a.campusId)throw fail(404,'Credential unavailable for this assignment.');
 return {id:row.id,schoolId:row.school_id,campusId:row.campus_id,status:row.status,name:[row.first_name,row.last_name].filter(Boolean).join(' '),studentNumber:row.student_number};
}
async function latest(c,a,s){
 const q=await c.query('SELECT * FROM safety_events WHERE school_id=$1 AND student_id=$2 ORDER BY version DESC LIMIT 1',[a.schoolId,s.id]);
 const r=q.rows[0];return r?{schoolId:r.school_id,studentId:r.student_id,campusId:r.campus_id,version:r.version,state:r.state,recordedAt:new Date(r.recorded_at).getTime(),tripId:r.trip_id}:null;
}
async function assignedTrip(c,a,s,tripId,needOperator){
 if(!tripId)throw fail(400,'Choose an assigned active trip.');
 const q=await c.query(`SELECT t.*, EXISTS(SELECT 1 FROM safety_trip_operators o WHERE o.school_id=t.school_id AND o.trip_id=t.id AND o.user_id=$4) AS operator_assigned
 FROM safety_trips t JOIN safety_trip_students st ON st.school_id=t.school_id AND st.trip_id=t.id
 WHERE t.school_id=$1 AND t.id=$2 AND st.student_id=$3 AND t.campus_id=$5
 AND t.active AND now() BETWEEN t.starts_at AND t.ends_at`,[a.schoolId,tripId,s.id,a.id,a.campusId]);
 const t=q.rows[0];if(!t||needOperator&&!t.operator_assigned)throw fail(404,'Credential unavailable for this assignment.');
 return {id:t.id,schoolId:t.school_id,campusId:t.campus_id,direction:t.direction,active:true,studentAssigned:true,operatorAssigned:t.operator_assigned};
}
async function checkScanScope(c,a,s,tripId){
 if(!scanner(a))throw fail(403,'Safety scanning role required.');
 if(a.roles.includes('BUS_OPERATOR')&&!a.roles.includes('SECURITY_OFFICER'))await assignedTrip(c,a,s,tripId,true);
}
async function guardianOptions(c,a,s){
 const q=await c.query(`SELECT g.id, g.first_name, g.last_name FROM guardians g JOIN student_guardians sg ON sg.school_id=g.school_id AND sg.guardian_id=g.id
 WHERE sg.school_id=$1 AND sg.student_id=$2 AND g.active AND sg.authorized_pickup ORDER BY g.first_name,g.last_name`,[a.schoolId,s.id]);
 return q.rows.map(g=>({id:g.id,name:[g.first_name,g.last_name].join(' ')}));
}
async function queueNotifications(c,a,s,eventId){
 const q=await c.query(`SELECT g.id AS guardian_id,g.active,sg.communication_consent,cp.enabled,cp.consent_status, 
 (gc.verified_phone IS NOT NULL AND gc.verified_phone=g.phone AND gc.phone_verified_at IS NOT NULL) AS phone_verified
 FROM student_guardians sg JOIN guardians g ON g.school_id=sg.school_id AND g.id=sg.guardian_id
 JOIN safety_guardian_controls gc ON gc.school_id=sg.school_id AND gc.student_id=sg.student_id AND gc.guardian_id=sg.guardian_id AND gc.history_allowed
 JOIN communication_preferences cp ON cp.school_id=g.school_id AND cp.guardian_id=g.id AND cp.channel='SMS'
 WHERE sg.school_id=$1 AND sg.student_id=$2`,[a.schoolId,s.id]);
 const guardians=q.rows.map(g=>({schoolId:a.schoolId,studentId:s.id,guardianId:g.guardian_id,active:g.active,linked:true,communicationConsent:g.communication_consent,smsEnabled:g.enabled,smsConsent:g.consent_status,phoneVerified:g.phone_verified}));
 for(const guardianId of selectSmsRecipients({schoolId:a.schoolId,studentId:s.id},guardians))
   await c.query('INSERT INTO safety_sms_outbox(school_id,event_id,guardian_id) VALUES($1,$2,$3)',[a.schoolId,eventId,guardianId]);
}
// Request fingerprint includes the exact credential and evidence references (hash only).
export function safetyFingerprint(body){
 return createHash('sha256').update(JSON.stringify([body.action,body.token,body.tripId,body.guardianId,body.handoffId,body.approvalId,body.expectedVersion,body.identityMatched,body.guardianIdentityMatched])).digest('hex');
}
export function normalizeSafetyEvent(b){
 if(!actions.has(b?.action)||typeof b.token!=='string'||b.token.length>160||b.identityMatched!==true)
   throw fail(400,'Choose an event and confirm the student matches the verified ID.');
 return {action:b.action,token:b.token.trim(),requestId:id(b.requestId),expectedVersion:version(b.expectedVersion),tripId:optionalId(b.tripId),
   guardianId:optionalId(b.guardianId),handoffId:optionalId(b.handoffId),approvalId:optionalId(b.approvalId),identityMatched:true,guardianIdentityMatched:b.guardianIdentityMatched===true};
}
export function createStudentSafetyRouter({authenticate}){
 const router=express.Router();
 router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
 router.use(authenticate);
 router.get('/status',(req,res)=>run(req,res,async(a)=>{
   if(!scanner(a)&&!manager(a)&&!supervisionScope(a)&&!(a.roles.includes('PARENT')&&a.permissions.includes('guardian.portal.read')))throw fail(403,'Safety workspace unavailable.');
   await end(req,res,200,{enabled:true,scanner:Boolean(scanner(a)),manager:Boolean(manager(a)),supervision:Boolean(supervisionScope(a)),family:a.roles.includes('PARENT')});
 }));
 router.get('/supervision',(req,res)=>run(req,res,async(a,c)=>{
   const students=await supervisionRoster(c,a);
   await end(req,res,200,{students,updatedAt:new Date().toISOString()});
 }));
 router.get('/trips',(req,res)=>run(req,res,async(a,c)=>{
   if(!scanner(a))throw fail(403,'Safety scanning role required.');
   const q=await c.query(`SELECT t.id,t.label,t.direction FROM safety_trips t WHERE t.school_id=$1 AND t.campus_id=$2 AND t.active AND now() BETWEEN t.starts_at AND t.ends_at AND ($3 OR EXISTS (SELECT 1 FROM safety_trip_operators o WHERE o.school_id=t.school_id AND o.trip_id=t.id AND o.user_id=$4)) ORDER BY t.label`,[a.schoolId,a.campusId,a.roles.includes('SECURITY_OFFICER'),a.id]);
   await end(req,res,200,{trips:q.rows});
 }));
 router.post('/preview',(req,res)=>run(req,res,async(a,c)=>{
   if(!scanner(a)&&!manager(a))throw fail(403,'Safety staff role required.');
   const s=await loadStudent(c,a,req.body?.token);
   if(scanner(a))await checkScanScope(c,a,s,optionalId(req.body?.tripId));
   const current=await latest(c,a,s);
   await end(req,res,200,{student:{name:s.name,studentNumber:s.studentNumber},state:current?.state||'UNKNOWN',version:current?.version||0,guardians:scanner(a)?await guardianOptions(c,a,s):[]});
 }));
 router.post('/photo',(req,res)=>run(req,res,async(a,c)=>{
   if(!scanner(a))throw fail(403,'Safety scanning role required.');
   const s=await loadStudent(c,a,req.body?.token);
   await checkScanScope(c,a,s,optionalId(req.body?.tripId));
   await sendSafetyStudentPhoto(req,res,s.id);
 }));
 router.post('/handoffs',(req,res)=>run(req,res,async(a,c)=>{
   if(!scanner(a)||req.body?.identityMatched!==true)throw fail(403,'Verified student identity and safety role required.');
   const action=req.body?.action;
   if(!(action==='BUS_TO_CAMPUS'&&a.roles.includes('BUS_OPERATOR'))&&!(action==='CAMPUS_TO_BUS'&&a.roles.includes('SECURITY_OFFICER')))throw fail(403,'The counterpart must confirm this handover.');
   const s=await loadStudent(c,a,req.body?.token,true),tripId=id(req.body?.tripId),expected=version(req.body?.expectedVersion);
   const trip=await assignedTrip(c,a,s,tripId,action==='BUS_TO_CAMPUS'),current=await latest(c,a,s);
   if(!current||current.version!==expected||(action==='BUS_TO_CAMPUS'?(current.state!=='BUS_INBOUND'||current.tripId!==trip.id||trip.direction!=='INBOUND'):(current.state!=='CAMPUS'||trip.direction!=='OUTBOUND')))throw fail(409,'Handover conflicts with current supervision record.');
   const q=await c.query(`INSERT INTO safety_handoffs(school_id,student_id,trip_id,confirmed_by,action,expected_version,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '5 minutes') RETURNING id,expires_at`,[a.schoolId,s.id,trip.id,a.id,action,expected]);
   await end(req,res,201,{handoff:q.rows[0]});
 }));
 router.post('/departure-approvals',(req,res)=>run(req,res,async(a,c)=>{
   if(!manager(a)||req.body?.approved!==true)throw fail(403,'Campus safety manager approval required.');
   const action=req.body?.action;if(!['GATE_RELEASE','CAMPUS_TO_BUS'].includes(action))throw fail(400,'Invalid departure action.');
   const s=await loadStudent(c,a,req.body?.token,true),current=await latest(c,a,s);
   if(!current||current.state!=='CAMPUS'||current.version!==version(req.body?.expectedVersion))throw fail(409,'No matching campus supervision record.');
   const q=await c.query(`INSERT INTO safety_departure_approvals(school_id,student_id,campus_id,approved_by,action,expected_version,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '15 minutes') RETURNING id,expires_at`,[a.schoolId,s.id,a.campusId,a.id,action,current.version]);
   await end(req,res,201,{approval:q.rows[0]});
 }));
 router.post('/events',(req,res)=>run(req,res,async(a,c)=>{
   if(!scanner(a))throw fail(403,'Safety scanning role required.');
   const b=normalizeSafetyEvent(req.body),fp=safetyFingerprint(b);
   const s=await loadStudent(c,a,b.token,true);
   await checkScanScope(c,a,s,b.tripId);
   const prior=await c.query('SELECT * FROM safety_events WHERE school_id=$1 AND actor_id=$2 AND request_id=$3',[a.schoolId,a.id,b.requestId]);
   if(prior.rowCount){
     if(prior.rows[0].request_fingerprint!==fp||prior.rows[0].student_id!==s.id)throw fail(409,'Request ID already used for a different scan.');
     return await end(req,res,200,{event:publicEvent(prior.rows[0]),duplicate:true});
   }
   const current=await latest(c,a,s);
   if((current?.version||0)!==b.expectedVersion)throw fail(409,'Supervision record changed. Scan again.');
   const trip=busActions.has(b.action)?await assignedTrip(c,a,s,b.tripId,a.roles.includes('BUS_OPERATOR')&&!a.roles.includes('SECURITY_OFFICER')||['BUS_PICKUP','BUS_RELEASE','CAMPUS_TO_BUS'].includes(b.action)):null;
   let handoff=null,departure=null,pickup=null;
   if(['BUS_TO_CAMPUS','CAMPUS_TO_BUS'].includes(b.action)){
     const q=await c.query(`SELECT h.* FROM safety_handoffs h WHERE h.school_id=$1 AND h.id=$2 AND h.student_id=$3 AND h.trip_id=$4 AND h.action=$5 AND h.expected_version=$6 AND h.expires_at>now() AND NOT EXISTS(SELECT 1 FROM safety_events e WHERE e.school_id=h.school_id AND e.handoff_id=h.id)`,[a.schoolId,b.handoffId,s.id,trip.id,b.action,b.expectedVersion]);
     if(q.rowCount){const h=q.rows[0];handoff={id:h.id,schoolId:h.school_id,studentId:h.student_id,tripId:h.trip_id,action:h.action,confirmedBy:h.confirmed_by,verified:true,expiresAt:new Date(h.expires_at).getTime()};}
   }
   if(['GATE_RELEASE','CAMPUS_TO_BUS'].includes(b.action)){
     // Conservative startup: every campus departure requires distinct manager approval.
     const q=await c.query(`SELECT p.id FROM safety_departure_approvals p WHERE p.school_id=$1 AND p.id=$2 AND p.student_id=$3 AND p.campus_id=$4 AND p.action=$5 AND p.expected_version=$6 AND p.approved_by<>$7 AND p.expires_at>now() AND NOT EXISTS(SELECT 1 FROM safety_events e WHERE e.school_id=p.school_id AND e.departure_approval_id=p.id)`,[a.schoolId,b.approvalId,s.id,a.campusId,b.action,b.expectedVersion,a.id]);
     if(q.rowCount)departure={scheduleVerified:true,earlyDeparture:true,approved:true,approvalId:q.rows[0].id};
   }
   if(['GATE_RELEASE','BUS_RELEASE'].includes(b.action)){
     const q=await c.query(`SELECT g.id FROM guardians g JOIN student_guardians sg ON sg.school_id=g.school_id AND sg.guardian_id=g.id
       WHERE sg.school_id=$1 AND sg.student_id=$2 AND g.id=$3 AND sg.authorized_pickup AND g.active FOR SHARE OF g,sg`,[a.schoolId,s.id,b.guardianId]);
     if(q.rowCount&&b.guardianIdentityMatched)pickup={guardianId:q.rows[0].id,schoolId:a.schoolId,studentId:s.id,active:true,authorized:true,identityMatched:true};
   }
   const now=Date.now();
   const ev=decideSupervision({action:b.action,current,actor:a,student:s,verification:{valid:true,studentId:s.id,schoolId:a.schoolId,identityMatched:true},trip,pickup,handoff,departure,now});
   const q=await c.query(`INSERT INTO safety_events(school_id,student_id,campus_id,actor_id,request_id,request_fingerprint,action,prior_state,state,version,recorded_at,trip_id,guardian_id,handoff_id,departure_approval_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [ev.schoolId,ev.studentId,ev.campusId,ev.actorId,b.requestId,fp,ev.action,ev.priorState,ev.state,ev.version,new Date(ev.recordedAt),ev.tripId,ev.guardianId,ev.handoffId,ev.departureApprovalId]);
   await queueNotifications(c,a,s,q.rows[0].id);
   await end(req,res,201,{event:publicEvent(q.rows[0]),notificationStatus:'QUEUED_IF_ELIGIBLE_DELIVERY_NOT_CONFIRMED'});
 }));
 router.get('/family-history',(req,res)=>run(req,res,async(a,c)=>{
   if(!a.roles.includes('PARENT')||!a.permissions.includes('guardian.portal.read'))throw fail(403,'Linked guardian account required.');
   const q=await c.query(`SELECT e.id,e.action,e.state,e.version,e.recorded_at,s.first_name,s.last_name,s.student_number
    FROM safety_events e JOIN students s ON s.school_id=e.school_id AND s.id=e.student_id
    JOIN student_guardians sg ON sg.school_id=e.school_id AND sg.student_id=e.student_id
    JOIN guardians g ON g.school_id=sg.school_id AND g.id=sg.guardian_id AND g.user_id=$2 AND g.active
    JOIN safety_guardian_controls gc ON gc.school_id=sg.school_id AND gc.student_id=sg.student_id AND gc.guardian_id=sg.guardian_id AND gc.history_allowed
    WHERE e.school_id=$1 AND e.recorded_at>=now()-interval '30 days' ORDER BY e.recorded_at DESC LIMIT 200`,[a.schoolId,a.id]);
   await end(req,res,200,{events:q.rows});
 }));
 router.use((req,res)=>run(req,res,async()=>{await end(req,res,404,{error:'Safety route not found.'},false);}));
 return router;
}

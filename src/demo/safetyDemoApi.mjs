import { decideSupervision, selectSmsRecipients } from './studentSafetyCore.mjs';
export const SAMPLE_TOKEN='RIA1.00000000-0000-4000-8000-000000000001.'+'A'.repeat(43);
export const student={id:'demo-student-1',schoolId:'demo-school',campusId:'demo-campus',status:'ACTIVE',name:'Avery Sample',studentNumber:'DEMO-001'};
const guardian={id:'demo-guardian-1',name:'Jordan Sample (fictional guardian)'};
const trips=[{id:'demo-inbound',label:'Demo Bus 01 · Morning',direction:'INBOUND'},{id:'demo-outbound',label:'Demo Bus 01 · Afternoon',direction:'OUTBOUND'}];
const roles=['SECURITY_OFFICER','BUS_OPERATOR'];
const managers=['SCHOOL_ADMIN','PRINCIPAL'];
const labels={GATE_IN:'Campus arrival',BUS_PICKUP:'Board school bus',BUS_TO_CAMPUS:'Bus to campus handover',CAMPUS_TO_BUS:'Campus to bus handover',GATE_RELEASE:'Release to verified guardian',BUS_RELEASE:'Bus release to verified guardian'};
const photoData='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';
function response(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})}
const check=(ok,message)=>{if(!ok)throw Error(message)};
export function createSafetyDemo(){
 let events=[],handoffs=[],approvals=[],requests=new Map();
 const latest=()=>events.at(-1)||null;
 const history=()=>events.slice().reverse().map(e=>({id:'demo-event-'+e.version,...e,first_name:'Avery',last_name:'Sample',student_number:student.studentNumber,recorded_at:new Date(e.recordedAt).toISOString(),notification:'SIMULATED — no real SMS sent',message:'Demo alert: '+labels[e.action]+'. Last recorded supervision event only.'}));
 function handle(input,init,role){
  try{
   const url=typeof input==='string'?input:input.url;
   const path=url.split('/api/student-safety/')[1]?.split('?')[0];
   const body=init?.body?JSON.parse(init.body):{};
   const scan=roles.includes(role),manager=managers.includes(role);
   const current=latest(), version=current?.version??0, state=current?.state??'UNKNOWN';
   const now=Date.now();
   const assigned=trips.find(t=>t.id===body.tripId);
   const a={id:'demo-'+role,schoolId:student.schoolId,campusId:student.campusId,roles:[role],permissions:scan?['safety.scan']:manager?['safety.manage']:[]};
   const errors=(condition,msg)=>check(condition,msg);
   if(path==='family-history'){errors(role==='PARENT'||manager||role==='AUDITOR','Review access denied.');return response({events:history()})}
   if(path==='trips'){errors(scan,'Scanner role required.');return response({trips})}
   errors(scan||manager,'This role cannot perform student safety transactions.');
   errors(body.token===SAMPLE_TOKEN,'Use only the supplied fictional QR credential.');
   if(scan&&role==='BUS_OPERATOR')errors(!!assigned,'Select an assigned demonstration bus trip.');
   if(path==='preview'){
    const refs=(list)=>list.filter(v=>v.version===version&&!v.used&&v.expiresAt>now).map(v=>({id:v.id,action:v.action,tripId:v.tripId,actor:v.confirmedBy}));
    return response({student:{name:student.name,studentNumber:student.studentNumber},state,version,guardians:[guardian],handoffs:refs(handoffs),approvals:refs(approvals)});
   }
   if(path==='photo'){
    errors(scan,'Scan role required.');
    return new Response(Uint8Array.from(atob(photoData),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
   }
   errors(body.expectedVersion===version,'Supervision record changed. Scan again.');
   if(path==='handoffs'){
    errors(scan&&body.identityMatched===true,'Simulate matching the fictional learner ID.');
    errors(assigned&&((role==='BUS_OPERATOR'&&body.action==='BUS_TO_CAMPUS'&&state==='BUS_INBOUND'&&assigned.direction==='INBOUND'&&current.tripId===assigned.id)||(role==='SECURITY_OFFICER'&&body.action==='CAMPUS_TO_BUS'&&state==='CAMPUS'&&assigned.direction==='OUTBOUND')),'Wrong counterpart, trip or supervision state.');
    const h={id:'DEMO-H-'+crypto.randomUUID().slice(0,8),action:body.action,tripId:assigned.id,confirmedBy:a.id,version,expiresAt:now+300000,used:false};handoffs.push(h);return response({handoff:h},201);
   }
   if(path==='departure-approvals'){
    errors(manager&&body.approved===true&&state==='CAMPUS'&&['CAMPUS_TO_BUS','GATE_RELEASE'].includes(body.action),'Manager approval for a learner under campus supervision is required.');
    const p={id:'DEMO-A-'+crypto.randomUUID().slice(0,8),action:body.action,confirmedBy:a.id,version,expiresAt:now+900000,used:false};approvals.push(p);return response({approval:p},201);
   }
   if(path==='events'){
    errors(scan&&body.identityMatched===true&&body.requestId,'Role, identity match and request ID required.');
    const requestKey=a.id+':'+body.requestId,fp=JSON.stringify(body);
    if(requests.has(requestKey)){const seen=requests.get(requestKey);errors(seen.fp===fp,'Request already used for a different event.');return response({event:seen.event,duplicate:true})}
    const h=handoffs.find(h=>h.id===body.handoffId&&h.version===version&&!h.used);
    const p=approvals.find(p=>p.id===body.approvalId&&p.version===version&&!p.used&&p.expiresAt>now&&p.action===body.action&&p.confirmedBy!==a.id);
    const event=decideSupervision({action:body.action,current,actor:a,student,verification:{valid:true,studentId:student.id,schoolId:student.schoolId,identityMatched:body.identityMatched===true},trip:assigned&&{...assigned,schoolId:student.schoolId,campusId:student.campusId,active:true,studentAssigned:true,operatorAssigned:role==='BUS_OPERATOR'},pickup:body.guardianId===guardian.id?{guardianId:guardian.id,schoolId:student.schoolId,studentId:student.id,active:true,authorized:true,identityMatched:body.guardianIdentityMatched===true}:null,handoff:h&&{...h,schoolId:student.schoolId,studentId:student.id,verified:true},departure:p&&{scheduleVerified:true,earlyDeparture:true,approved:true,approvalId:p.id},now});
    const recipients=selectSmsRecipients(event,[{guardianId:guardian.id,schoolId:student.schoolId,studentId:student.id,active:true,linked:true,communicationConsent:true,smsEnabled:true,smsConsent:'GRANTED',phoneVerified:true}]);
    if(h&&event.handoffId===h.id)h.used=true;
    if(p&&event.departureApprovalId===p.id)p.used=true;
    events.push({...event,simulatedRecipients:recipients.length});requests.set(requestKey,{fp,event});
    return response({event,notificationStatus:'SIMULATED_NO_REAL_SMS'},201);
   }
   return response({error:'Unknown simulation action.'},404);
  }catch(e){return response({error:e.message},409)}
 }
 return {handle};
}

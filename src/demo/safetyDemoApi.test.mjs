import {test} from 'node:test';import assert from 'node:assert/strict';
import {createSafetyDemo,SAMPLE_TOKEN} from './safetyDemoApi.mjs';
const base={token:SAMPLE_TOKEN,identityMatched:true};
const role={bus:'BUS_OPERATOR',gate:'SECURITY_OFFICER',principal:'PRINCIPAL',parent:'PARENT'};
const api=(store,r,p,b)=>store.handle('/api/student-safety/'+p,b===undefined?{}:{body:JSON.stringify({...base,...b})},r);
const call=async(store,r,p,b,status=200)=>{const res=api(store,r,p,b);const json=await res.json();assert.equal(res.status,status,JSON.stringify(json));return json;};
test('bus-campus-bus-guardian full custody cycle with role switches and family/audit records',async()=>{
 const s=createSafetyDemo();
 await call(s,role.bus,'preview',{tripId:'demo-inbound',token:'invalid'},409);
 await call(s,role.bus,'events',{expectedVersion:0,action:'BUS_PICKUP',tripId:'demo-inbound',identityMatched:false,requestId:'0'},409);
 const evt=(r,action,version,extra)=>call(s,r,'events',{action,expectedVersion:version,requestId:'event-'+version,...extra},201);
 await evt(role.bus,'BUS_PICKUP',0,{tripId:'demo-inbound'});
 await call(s,role.gate,'events',{expectedVersion:1,action:'BUS_TO_CAMPUS',tripId:'demo-inbound',requestId:'no-handoff'},409);
 const {handoff:h}=await call(s,role.bus,'handoffs',{expectedVersion:1,action:'BUS_TO_CAMPUS',tripId:'demo-inbound'},201);
 await evt(role.gate,'BUS_TO_CAMPUS',1,{tripId:'demo-inbound',handoffId:h.id});
 let history=await call(s,role.parent,'family-history');assert.equal(history.events.length,2);assert.equal(history.events[0].state,'CAMPUS');
 const {handoff:h2}=await call(s,role.gate,'handoffs',{expectedVersion:2,action:'CAMPUS_TO_BUS',tripId:'demo-outbound'},201);
 await call(s,role.bus,'events',{expectedVersion:2,action:'CAMPUS_TO_BUS',tripId:'demo-outbound',handoffId:h2.id,requestId:'no-approval'},409);
 const {approval:p}=await call(s,role.principal,'departure-approvals',{expectedVersion:2,action:'CAMPUS_TO_BUS',approved:true},201);
 await evt(role.bus,'CAMPUS_TO_BUS',2,{tripId:'demo-outbound',handoffId:h2.id,approvalId:p.id});
 await call(s,role.bus,'events',{expectedVersion:3,action:'BUS_RELEASE',tripId:'demo-outbound',guardianId:'wrong',guardianIdentityMatched:true,requestId:'wrong-pickup'},409);
 await evt(role.bus,'BUS_RELEASE',3,{tripId:'demo-outbound',guardianId:'demo-guardian-1',guardianIdentityMatched:true});
 history=await call(s,role.parent,'family-history');assert.equal(history.events.length,4);assert.equal(history.events[0].state,'GUARDIAN');assert(history.events.every(e=>e.notification.includes('no real SMS')&&e.simulatedRecipients===1));
 const audit=await call(s,'SCHOOL_ADMIN','family-history');assert.equal(audit.events.length,4);
 await call(s,role.bus,'events',{expectedVersion:3,action:'BUS_RELEASE',tripId:'demo-outbound',guardianId:'demo-guardian-1',guardianIdentityMatched:true,requestId:'event-3'},409);
 assert.equal((await call(s,role.parent,'family-history')).events.length,4);
});
test('direct gate arrival and approved pickup, unauthorized role denied, session reset',async()=>{
 const s=createSafetyDemo();
 await call(s,role.parent,'events',{action:'GATE_IN',expectedVersion:0,requestId:'parent'},409);
 await call(s,role.gate,'events',{action:'GATE_IN',expectedVersion:0,requestId:'gate'},201);
 await call(s,role.gate,'events',{action:'GATE_RELEASE',expectedVersion:1,requestId:'release',guardianId:'demo-guardian-1',guardianIdentityMatched:true},409);
 const {approval}=await call(s,role.principal,'departure-approvals',{action:'GATE_RELEASE',expectedVersion:1,approved:true},201);
 await call(s,role.gate,'events',{action:'GATE_RELEASE',expectedVersion:1,requestId:'release',guardianId:'demo-guardian-1',guardianIdentityMatched:true,approvalId:approval.id},201);
 assert.equal((await call(s,role.parent,'family-history')).events[0].state,'GUARDIAN');
 assert.equal((await call(createSafetyDemo(),role.parent,'family-history')).events.length,0)
});

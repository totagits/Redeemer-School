import test from 'node:test';
import assert from 'node:assert/strict';
import { decideSupervision, State, Event, selectSmsRecipients, mayReplayOffline } from './studentSafetyCore.js';
const now = 1700000000000;
const student={id:'student-a',schoolId:'school-a',campusId:'campus-a',status:'ACTIVE'};
const officer={id:'officer-a',schoolId:student.schoolId,campusId:student.campusId,roles:['SECURITY_OFFICER'],permissions:['safety.scan']};
const driver={...officer,id:'driver-a',roles:['BUS_OPERATOR']};
const verification={valid:true,studentId:student.id,schoolId:student.schoolId,identityMatched:true};
const pickup={guardianId:'guardian-a',studentId:student.id,schoolId:student.schoolId,active:true,authorized:true,identityMatched:true};
const base={student,actor:officer,verification,now,departure:{scheduleVerified:true,earlyDeparture:false}};
const inbound={id:'trip-in',schoolId:student.schoolId,campusId:student.campusId,active:true,studentAssigned:true,operatorAssigned:true,direction:'INBOUND'};
const outbound={...inbound,id:'trip-out',direction:'OUTBOUND'};
const record=(action,extra={})=>decideSupervision({...base,action,...extra});
const handoff=(action,trip,confirmedBy)=>({id:'handoff-'+action,verified:true,schoolId:student.schoolId,studentId:student.id,tripId:trip.id,action,confirmedBy,expiresAt:now+1000});
const expectCode=(fn,code)=>assert.throws(fn,e=>e.code===code);
test('gate arrival and verified guardian release',()=> {
  const campus=record(Event.GATE_IN);
  assert.equal(campus.state,State.CAMPUS); assert.equal(campus.version,1);
  const released=record(Event.GATE_RELEASE,{current:campus,pickup});
  assert.equal(released.state,State.GUARDIAN); assert.equal(released.version,2);
});
test('bus trip lifecycle with distinct handover confirmation',()=>{
  const bus=record(Event.BUS_PICKUP,{actor:driver,trip:inbound});
  assert.equal(bus.state,State.BUS_INBOUND);
  const campus=record(Event.BUS_TO_CAMPUS,{current:bus,trip:inbound,handoff:handoff(Event.BUS_TO_CAMPUS,inbound,driver.id)});
  assert.equal(campus.state,State.CAMPUS);
  const home=record(Event.CAMPUS_TO_BUS,{actor:driver,current:campus,trip:outbound,handoff:handoff(Event.CAMPUS_TO_BUS,outbound,officer.id)});
  assert.equal(home.state,State.BUS_OUTBOUND);
  assert.equal(record(Event.BUS_RELEASE,{actor:driver,current:home,trip:outbound,pickup}).state,State.GUARDIAN);
});
test('duplicate arrival and unsolicited release rejected',()=>{
  const campus=record(Event.GATE_IN);
  expectCode(()=>record(Event.GATE_IN,{current:campus}),'INVALID_TRANSITION');
  expectCode(()=>record(Event.GATE_RELEASE,{pickup}),'INVALID_TRANSITION');
});
test('reject inactive students and cross-school/campus access',()=>{
  for(const s of [{...student,status:'WITHDRAWN'},{...student,schoolId:'other'},{...student,campusId:'other'}])
    expectCode(()=>record(Event.GATE_IN,{student:s}),'SCOPE_DENIED');
});
test('prevents role bypass and unverified QR/visual match',()=>{
  expectCode(()=>record(Event.GATE_IN,{actor:driver}),'ROLE_DENIED');
  expectCode(()=>record(Event.GATE_IN,{actor:{...officer,permissions:[]}}),'ROLE_DENIED');
  expectCode(()=>record(Event.GATE_IN,{verification:{...verification,valid:false}}),'ID_UNVERIFIED');
  expectCode(()=>record(Event.GATE_IN,{verification:{...verification,identityMatched:false}}),'ID_UNVERIFIED');
});
test('guardian pickup is not implied by a QR scan',()=>{
  const campus=record(Event.GATE_IN);
  for(const p of [undefined,{...pickup,authorized:false},{...pickup,studentId:'other'},{...pickup,identityMatched:false}])
    expectCode(()=>record(Event.GATE_RELEASE,{current:campus,pickup:p}),'PICKUP_DENIED');
});
test('early departure requires documented approval',()=>{
  const campus=record(Event.GATE_IN);
  expectCode(()=>record(Event.GATE_RELEASE,{current:campus,pickup,departure:{scheduleVerified:true,earlyDeparture:true}}),'DEPARTURE_APPROVAL');
  assert.equal(record(Event.GATE_RELEASE,{current:campus,pickup,departure:{scheduleVerified:true,earlyDeparture:true,approved:true,approvalId:'approval-a'}}).departureApprovalId,'approval-a');
});
test('wrong trip, wrong direction, self-confirmed handoff denied',()=>{
  const bus=record(Event.BUS_PICKUP,{actor:driver,trip:inbound});
  expectCode(()=>record(Event.BUS_PICKUP,{actor:driver,trip:{...inbound,operatorAssigned:false}}),'TRIP_DENIED');
  expectCode(()=>record(Event.BUS_PICKUP,{actor:driver,trip:outbound}),'TRIP_DENIED');
  expectCode(()=>record(Event.BUS_TO_CAMPUS,{current:bus,trip:{...inbound,id:'wrong'}}),'TRIP_CONFLICT');
  expectCode(()=>record(Event.BUS_TO_CAMPUS,{current:bus,trip:inbound,handoff:handoff(Event.BUS_TO_CAMPUS,inbound,officer.id)}),'HANDOFF_REQUIRED');
});
test('state cannot be reused for another student or future timestamp',()=>{
  const campus=record(Event.GATE_IN);
  for(const current of [{...campus,studentId:'wrong'},{...campus,recordedAt:now+1}])
    expectCode(()=>record(Event.GATE_RELEASE,{current,pickup}),'STATE_SCOPE');
});
test('SMS recipients require consent, active link and verified phone',()=>{
  const event=record(Event.GATE_IN);
  const g={...pickup,linked:true,communicationConsent:true,smsEnabled:true,smsConsent:'GRANTED',phoneVerified:true};
  assert.deepEqual(selectSmsRecipients(event,[g,g,{...g,guardianId:'no-consent',smsConsent:'WITHDRAWN'},{...g,guardianId:'unknown-phone',phoneVerified:false},{...g,guardianId:'other-child',studentId:'wrong'}]),['guardian-a']);
});
test('offline observation cannot automatically authorize stale/conflicting releases',()=>{
  const base={observedAt:now-1000,now,expectedVersion:1,currentVersion:1,onlineVerified:true};
  assert.equal(mayReplayOffline(base),true);
  for(const changed of [{onlineVerified:false},{currentVersion:2},{observedAt:now+1},{observedAt:now-301000}])
    assert.equal(mayReplayOffline({...base,...changed}),false);
});
test('rejects unknown event including inherited object property',()=>expectCode(()=>record('toString'),'INVALID_EVENT'));

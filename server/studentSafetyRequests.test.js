import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeSafetyEvent,safetyFingerprint} from './studentSafetyRouter.js';
const id='00000000-0000-4000-8000-000000000001';
const input={action:'GATE_IN',token:'RIA1.test',requestId:id,expectedVersion:0,identityMatched:true};
test('request normalizes known fields, ignores asserted auth facts',()=>{
 const r=normalizeSafetyEvent({...input,schoolId:'injected',actorId:'injected',verified:true});
 assert.equal(r.requestId,id);assert.equal(r.expectedVersion,0);assert.equal(r.schoolId,undefined);assert.equal(r.verified,undefined);
});
test('requires valid action, explicit match and nonnegative integer version',()=>{
 for(const delta of [{action:'x'},{identityMatched:false},{expectedVersion:-1},{expectedVersion:0.5},{requestId:'wrong'}])
 assert.throws(()=>normalizeSafetyEvent({...input,...delta}),e=>e.status===400);
});
test('idempotency fingerprint changes for distinct confirmed action or evidence',()=>{
 const a=normalizeSafetyEvent(input);
 assert.equal(safetyFingerprint(a),safetyFingerprint(normalizeSafetyEvent({...input})));
 assert.notEqual(safetyFingerprint(a),safetyFingerprint(normalizeSafetyEvent({...input,action:'GATE_RELEASE',guardianId:id,guardianIdentityMatched:true})));
});

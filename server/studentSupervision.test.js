import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {supervisionScope,supervisionRoster} from './studentSafetyRouter.js';
const school='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002', campus='00000000-0000-4000-8000-000000000003', campus2='00000000-0000-4000-8000-000000000004';
const admin={schoolId:school,campusId:null,roles:['SCHOOL_ADMIN'],permissions:['safety.manage']};
test('school admin can oversee without campus; others are campus-bound or denied',()=>{
 assert.deepEqual(supervisionScope(admin),{campusId:null});
 assert.deepEqual(supervisionScope({...admin,campusId:campus,roles:['PRINCIPAL']}),{campusId:campus});
 for(const actor of [{...admin,roles:['PRINCIPAL']},{...admin,roles:['SECURITY_OFFICER']},{...admin,roles:['BUS_OPERATOR']},{...admin,roles:['TEACHER']},{...admin,roles:['SCHOOL_ADMIN','PARENT']},{...admin,permissions:[]}])assert.equal(supervisionScope(actor),null);
});
test('latest event, unknown, school and campus scope, inactive open records',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`CREATE TABLE campuses(id uuid,school_id uuid,name text);
 CREATE TABLE students(id text,school_id uuid,campus_id uuid,student_number text,first_name text,last_name text,status text);
 CREATE TABLE safety_events(student_id text,school_id uuid,campus_id uuid,version int,state text,action text,recorded_at timestamptz);
 INSERT INTO campuses VALUES ('${campus}','${school}','Main'),('${campus2}','${school}','Second');
 INSERT INTO students VALUES
 ('a','${school}','${campus}','1','A','Test','ACTIVE'),
 ('b','${school}','${campus}','2','B','Test','ACTIVE'),
 ('c','${school}','${campus2}','3','C','Test','ACTIVE'),
 ('d','${other}','${campus}','4','D','Test','ACTIVE'),
 ('e','${school}','${campus}','5','E','Test','INACTIVE'),
 ('f','${school}','${campus}','6','F','Test','INACTIVE');
 INSERT INTO safety_events VALUES
 ('a','${school}','${campus}',1,'CAMPUS','GATE_IN',now()),
 ('a','${school}','${campus}',2,'GUARDIAN','GATE_RELEASE',now()),
 ('c','${school}','${campus2}',1,'BUS_INBOUND','BUS_PICKUP',now()),
 ('d','${other}','${campus}',1,'CAMPUS','GATE_IN',now()),
 ('e','${school}','${campus}',1,'CAMPUS','GATE_IN',now()),
 ('f','${school}','${campus}',1,'GUARDIAN','GATE_RELEASE',now());`);
 assert.deepEqual((await supervisionRoster(db,admin)).map(r=>[r.student_id,r.state]),[['a','GUARDIAN'],['b','UNKNOWN'],['c','BUS_INBOUND'],['e','CAMPUS']]);
 assert.deepEqual((await supervisionRoster(db,{...admin,campusId:campus,roles:['CAMPUS_ADMIN']})).map(r=>r.student_id),['a','b','e']);
 await assert.rejects(supervisionRoster(db,{...admin,roles:['PARENT']}),e=>e.status===403);
 }finally{await db.close();}
});

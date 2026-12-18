import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Only run against the explicitly designated disposable test database. Never
// infer a production URL from DATABASE_URL or RUNTIME_DATABASE_URL.
const url=process.env.SAFETY_TEST_DATABASE_URL;
test('SC-02 migration enforces tenant RLS, immutable events and duplicate protection', {skip:!url},async()=>{
 if(process.env.SAFETY_TEST_DISPOSABLE!=='true')throw new Error('Disposable database confirmation required.');
 const pg=(await import('pg')).default;
 const client=new pg.Client({connectionString:url});await client.connect();
 const school=randomUUID(),other=randomUUID(),campus=randomUUID(),student=randomUUID(),actor=randomUUID(),request=randomUUID();
 try{
   const name=(await client.query('SELECT current_database() AS name')).rows[0].name;
   assert.match(name,/^safety_test(?:_|$)/);
   await client.query('BEGIN');
   await client.query('INSERT INTO schools(id,code,name) VALUES($1,$2,$3),($4,$5,$6)',[school,'SC-'+school,'Synthetic Safety Test',other,'SC-'+other,'Synthetic Other School']);
   await client.query('INSERT INTO campuses(id,school_id,code,name) VALUES($1,$2,$3,$4)',[campus,school,'GATE','Synthetic gate']);
   await client.query('INSERT INTO students(id,school_id,campus_id,student_number,first_name,last_name) VALUES($1,$2,$3,$4,$5,$6)',[student,school,campus,'SAMPLE','Fictional','Learner']);
   await client.query('INSERT INTO user_accounts(id,school_id,campus_id,email,password_hash,full_name,role) VALUES($1,$2,$3,$4,$5,$6,$7)',[actor,school,campus,'test@example.invalid','not-a-real-login','Fictional Officer','SECURITY_OFFICER']);
   await client.query('SET LOCAL ROLE redeemer_runtime');
   await client.query("SELECT set_config('app.current_school_id',$1,true)",[school]);
   const insert=`INSERT INTO safety_events(school_id,student_id,campus_id,actor_id,request_id,request_fingerprint,action,prior_state,state,version,recorded_at) VALUES($1,$2,$3,$4,$5,$6,'GATE_IN','UNKNOWN','CAMPUS',1,now())`;
   const args=[school,student,campus,actor,request,'a'.repeat(64)];
   await client.query(insert,args);
   const rejected=async(sql,params,code)=>{
     await client.query('SAVEPOINT expected_failure');
     await assert.rejects(client.query(sql,params),e=>e.code===code);
     await client.query('ROLLBACK TO SAVEPOINT expected_failure');
     await client.query('RELEASE SAVEPOINT expected_failure');
   };
   await rejected(insert,args,'23505');
   await rejected('UPDATE safety_events SET state=$1 WHERE school_id=$2',['GUARDIAN',school],'42501');
   await rejected('DELETE FROM safety_events WHERE school_id=$1',[school],'42501');
   await client.query("SELECT set_config('app.current_school_id',$1,true)",[other]);
   assert.equal((await client.query('SELECT count(*)::int AS n FROM safety_events')).rows[0].n,0);
   await rejected(insert,args.slice(0,4).concat(randomUUID(),'b'.repeat(64)),'42501');
 }finally{try{await client.query('ROLLBACK');}finally{await client.end();}}
});

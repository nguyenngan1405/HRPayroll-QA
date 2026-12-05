import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockApi } from './lib/mock-api.mjs';

const h=await startMockApi({history:false});
const {call,db,login}=h;
const admin=await login('admin'), hr=await login('hr1'), staff=await login('nv010'), acc=await login('acc1');
const post=(path,token,body)=>call(path,{method:'POST',token,body});
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
const next=(n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
test.after(()=>h.cleanup());

test('five concurrent PIN failures are committed and later attempts are blocked',async()=>{
 const path='/payroll/my-payslips';
 assert.equal((await post('/payroll/pin',staff,{password:'Demo@12345678',pin:'123456'})).status,200);
 const results=await Promise.all(Array.from({length:8},()=>call(path,{token:staff,pin:'654321'})));
 assert.deepEqual(results.map(x=>x.status).sort(),[403,403,403,403,403,429,429,429]);
 assert.equal((await call(path,{token:staff,pin:'123456'})).status,429);
 const user=(await db.all('users')).find(u=>u.username==='nv010');
 assert.equal(user.pin_attempts,5);
 await db.update('users',user.id,{pin_locked_until:new Date(Date.now()-10000).toISOString()});
 assert.equal((await call(path,{token:staff,pin:'654321'})).status,403);
 assert.equal((await db.one('users',user.id)).pin_attempts,1);
 assert.equal((await call(path,{token:staff,pin:'123456'})).status,200);
});

test('technical administrator cannot lock, reset or replace a board account',async()=>{
 const owner=(await db.all('users')).find(u=>u.username==='ceo1');
 assert.equal((await post(`/accounts/${owner.id}/lock`,admin)).status,403);
 assert.equal((await post(`/accounts/${owner.id}/reset-password`,admin,{password:'NewTestPass@123'})).status,403);
 assert.equal((await call(`/accounts/${owner.id}`,{token:admin,method:'PUT',body:{role:'worker',employee_code:'SX011'}})).status,403);
 const before=await db.one('users',owner.id);
 assert.equal(before.role,'director');
 assert.equal(before.is_locked,false);
});

test('last working day preserves access, then finalization revokes it and cancels future shifts',async()=>{
 const profile=(await db.all('employees')).find(e=>e.code==='NV010');
 const path=`/employees/${profile.id}/resign`;
 const rosterDay=next(2);
 const shift=(await db.all('shifts')).find(s=>s.code==='HC');
 const row=await db.insert('assignments',{employee_id:profile.id,shift_id:shift.id,work_date:rosterDay});
 assert.equal((await post(path,hr,{effective_date:day})).data.status,'pending_resignation');
 assert.equal((await call('/auth/me',{token:staff})).status,200);
 assert.ok(await db.one('assignments',row.id));
 assert.equal((await post(path,hr,{effective_date:next(-1)})).data.status,'resigned');
 assert.equal((await call('/auth/me',{token:staff})).status,401);
 assert.equal((await db.one('assignments',row.id))??null,null);
});

test('payment confirmation is repeatable and preserves the published run',async()=>{
 const d=next(-1);
 const run=await db.insert('payroll_runs',{year:2026,month:6,status:'published',payment_date:d});
 const path=`/payroll/runs/${run.id}/payment`;
 const actual=next(-2);
 const first=await post(path,acc,{paid_on:actual,reference:'BANK-A'});
 assert.equal(first.status,200);
 assert.equal(first.data.tax_review_required,true);
 assert.equal((await post(path,acc,{paid_on:actual,reference:'BANK-A'})).status,200);
 assert.equal((await post(path,acc,{paid_on:d,reference:'BANK-A'})).status,409);
 assert.equal((await post(path,acc,{paid_on:d,reference:'BANK-B'})).status,409);
 const read=await call(`/payroll/runs/${run.id}`,{token:acc});
 assert.equal(read.data.summary.payment_confirmation.reference,'BANK-A');
 assert.equal((await db.one('payroll_runs',run.id)).status,'published');
});

test('PostgreSQL rolls back resignation when a later write fails',{skip:!process.env.HRP_REAL_DB},async()=>{
 const {default:postgres}=await import('postgres');
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 assert.equal(url.hostname,'127.0.0.1');
 assert.equal(url.pathname,'/hrp_qa_round4');
 const sql=postgres(url.toString(),{max:1,onnotice:()=>{}});
 const employee=(await db.all('employees')).find(e=>e.code==='NV011');
 const date=next(-1);
 const contract=await db.insert('contracts',{employee_id:employee.id,kind:'indefinite',contract_no:'QA-ROLLBACK-46',start_date:next(-90),salary:10000000,status:'active'});
 try{
   await sql.unsafe(`CREATE FUNCTION qa_block_resignation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN IF NEW.action='employee.resign' THEN RAISE EXCEPTION 'QA rollback' USING ERRCODE='XX000'; END IF; RETURN NEW; END $$;
     CREATE TRIGGER qa_block_resignation BEFORE INSERT ON hrp_audit FOR EACH ROW EXECUTE FUNCTION qa_block_resignation_audit()`);
   try{
     assert.equal((await post(`/employees/${employee.id}/resign`,hr,{effective_date:date})).status,500);
     assert.equal((await db.one('employees',employee.id)).status,'active');
     assert.equal((await db.one('contracts',contract.id)).status,'active');
     assert.equal((await db.all('users')).find(u=>u.employee_id===employee.id).is_active,true);
   }finally{
     await sql.unsafe('DROP TRIGGER qa_block_resignation ON hrp_audit; DROP FUNCTION qa_block_resignation_audit()');
   }
 }finally{await sql.end();}
});

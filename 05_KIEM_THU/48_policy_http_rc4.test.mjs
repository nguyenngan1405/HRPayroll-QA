import test from 'node:test';
import assert from 'node:assert/strict';
import {startMockApi} from './lib/mock-api.mjs';
const h=await startMockApi({history:false});test.after(()=>h.cleanup());
const acc=await h.login('acc1'),worker=await h.login('sx010');
const post=(token,body)=>h.call('/policies/config',{method:'POST',token,body});
test('configuration HTTP permissions, validation, inheritance and versioning',async()=>{
 const before=(await h.db.all('policies')).filter(p=>p.kind==='config');
 assert.equal((await post(worker,{ot_mult_weekday:2})).status,403);
 for(const body of [{grace_per_month:-1},{grace_per_month:1.5},{office_work_days:[1,1]},{ot_mult_weekday:1.4},{is_verified:true}])assert.equal((await post(acc,body)).status,422);
 assert.equal((await h.db.all('policies')).filter(p=>p.kind==='config').length,before.length);
 const r=await post(acc,{effective_from:'2027-01-01',ot_mult_weekday:2});assert.equal(r.status,200);assert.equal(r.data.demo_late_policy,true);assert.deepEqual(r.data.office_work_days,[1,2,3,4,5,6]);assert.equal(r.data.ot_mult_holiday,3);
 const rs=await Promise.all([post(acc,{effective_from:'2027-02-01',ot_mult_weekday:2.1}),post(acc,{effective_from:'2027-02-01',ot_mult_weekday:2.2})]);assert.ok(rs.every(r=>r.status===200));assert.notEqual(rs[0].data.version,rs[1].data.version);
 await h.db.insert('payroll_runs',{year:2027,month:3,status:'published'});assert.equal((await post(acc,{effective_from:'2027-03-01',ot_mult_weekday:2})).status,409);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {startMockApi} from './lib/mock-api.mjs';
const h=await startMockApi({history:false});test.after(()=>h.cleanup());
test('effective company OT limit blocks assignment below statutory maximum',async()=>{
 const acc=await h.login('acc1'),fm=await h.login('fm2');
 const e=(await h.db.all('employees')).find(x=>x.code==='SX010');
 const date='2027-06-15';
 const cfg=await h.call('/policies/config',{method:'POST',token:acc,body:{effective_from:'2027-06-01',ot_limit_month_hours:1}});assert.equal(cfg.status,200);
 const r=await h.call('/overtime-assignments',{method:'POST',token:fm,body:{employee_codes:[e.code],work_date:date,hours:2,production_team:e.production_team??''}});
 assert.equal(r.status,200);assert.equal(r.data.created,0);assert.ok(r.data.skipped.some(s=>s.includes('1 giờ/tháng')));
});

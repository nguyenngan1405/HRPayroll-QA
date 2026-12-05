import test from 'node:test';
import assert from 'node:assert/strict';
import {startMockApi} from './lib/mock-api.mjs';
const h=await startMockApi({history:false});test.after(()=>h.cleanup());
test('preview is read-only, assignment visible to employee and not to other employee',async()=>{
 const fm=await h.login('fm2'), worker=await h.login('sx010'),other=await h.login('nv010');
 const e=(await h.db.all('employees')).find(x=>x.code==='SX010');
 const body={employee_codes:[e.code],work_date:'2027-06-15',hours:2,production_team:e.production_team??''};
 const before=(await h.db.all('ot_assignments')).length;
 const p=await h.call('/overtime-assignments/preview',{method:'POST',token:fm,body});assert.equal(p.status,200);assert.deepEqual(p.data.eligible,[e.code]);assert.equal((await h.db.all('ot_assignments')).length,before);
 const r=await h.call('/overtime-assignments',{method:'POST',token:fm,body});assert.equal(r.status,200);assert.equal(r.data.created,1);
 const mine=await h.call('/overtime-assignments/mine',{token:worker});assert.equal(mine.status,200);assert.ok(mine.data.some(a=>a.id===r.data.assigned[0].id));
 const theirs=await h.call('/overtime-assignments/mine',{token:other});assert.equal(theirs.status,200);assert.ok(!theirs.data.some(a=>a.id===r.data.assigned[0].id));
 const again=await h.call('/overtime-assignments/preview',{method:'POST',token:fm,body});assert.equal(again.data.eligible.length,0);
});

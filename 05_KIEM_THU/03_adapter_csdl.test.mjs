// Offline database adapter test. Executes generated SQL against mock driver;
// NOT a substitute for live Supabase PostgreSQL integration.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hrp-db-'));
fs.writeFileSync(path.join(dir,'schema.mjs'),fs.readFileSync('03_BACKEND_API/lib/schema.mjs','utf8'));
fs.writeFileSync(path.join(dir,'db.mjs'),fs.readFileSync('03_BACKEND_API/lib/db.mjs','utf8').replace("const postgres = require('postgres');", "").replace("let client;", "import postgres from './mock.mjs';\nlet client;"));
fs.writeFileSync(path.join(dir,'mock.mjs'),`
export default function postgres(uri,opts){
 if(!uri.includes('localhost:6543')||opts.prepare!==false||opts.ssl!=='require') throw Error('Unsafe connection config');
 let calls=[];
 const sql=async(parts,...args)=>sql.unsafe(parts.join(''),args);
 sql.unsafe=async(q,args=[])=>{
   if(q.includes('hrp_invalid')) throw Error('whitelist bypass');
   calls.push({q,args});
   if(q.startsWith('SELECT * FROM public."hrp_employees"'))return [{id:'3',code:'NV003',full_name:'A',department_id:'1',block:'office',status:'active',base_salary:'12000000.00',extra:{custom_label:'X'}}];
   if(q.includes('count(*)'))return [{n:3}];
   if(q.includes("to_regclass('public.hrp_schema_migrations')"))return [{t:'hrp_schema_migrations'}];
   if(q.includes('AS adjustment_kinds'))return [{users:true,adjustments:true,adjustment_kinds:true,adjustment_guard:true,payroll_guard:true,regular_index:true,old_index_gone:true,team_index:true}];
   if(q.includes('hrp_schema_migrations'))return ['001-relational-core','002-published-payroll-guard','003-period-adjustments','004-locked-backfill-modules','005-regular-run-index','006-production-team'].map(version=>({version}));
   if(q.startsWith('INSERT')||q.startsWith('UPDATE'))return [{id:'3',code:'NV003',full_name:'A',department_id:'1',block:'office',status:'active',base_salary:'12000000.00',extra:{custom_label:'X'}}];
   return [];
  };
 sql.end=async()=>{};
 sql.calls=calls;return sql;
}
`);
process.env.SUPABASE_DATABASE_URL='postgresql://x:dummy@localhost:6543/db';
const db=await import(pathToFileURL(path.join(dir,'db.mjs')));
const rows=await db.all('employees');
assert.equal(rows[0].id,3);assert.equal(rows[0].department_id,1);assert.equal(rows[0].base_salary,12000000);assert.equal(rows[0].custom_label,'X');
assert.equal((await db.one('employees',3)).code,'NV003');
assert.equal((await db.insert('employees',{code:'NV004',full_name:'B',department_id:1,block:'office',custom_flag:true})).id,3);
assert.equal((await db.bulk('employees',[{code:'NV005',full_name:'C',department_id:1,block:'office'}])).length,1);
assert.equal((await db.update('employees',3,{base_salary:14000000,note:'ok'})).id,3);
assert.equal(await db.count('employees'),3);
assert.equal((await db.databaseHealth()).schema_ready,true);
assert.equal((await db.databaseHealth()).schema_version,'006-production-team');
await assert.rejects(()=>db.all('hrp_users; DROP TABLE public.hrp_users'),/Unsupported relational entity/);
console.log('PASS relational adapter (typed decode, allowlist, parameterized CRUD; mock driver)');
